import { sql, eq } from 'drizzle-orm';
import { db } from '@poposerver/lib/db';
import { userItem, userPokedex, userPokedexReward } from '@poposerver/lib/schema';
import { AppError } from '@poposerver/lib/utils/error';
import { auditTx } from '@poposerver/lib/utils/audit';
import { grantUserExp } from '@poposerver/lib/utils/user-exp';
import { AppErrorCode, AuditAction } from '@poposerver/lib/types';
import { countRegisteredRows, getPokedexTotals } from '@poposerver/lib/constants/pokedex-list';
import {
  POKEDEX_REWARDS,
  getPokedexRewardStep,
  isPokedexRewardEmpty,
  isPokedexRewardReached,
  type PokedexRewardStep,
} from '@poposerver/lib/constants/pokedex-reward';
import { PokedexRepository } from './pokedex.repository';

const MAX_ITEM_QUANTITY = 9_999_999;

function notClaimable(message: string): AppError {
  return new AppError(message, 400, AppErrorCode.POKEDEX_REWARD_NOT_CLAIMABLE);
}

export class PokedexService {
  constructor(private readonly repo: PokedexRepository) {}

  async getAll(authId: string) {
    return this.repo.findAllByAccountId(Number(authId));
  }

  async claimRewards(authId: string, rewardIds: string[], ip?: string) {
    const accountId = Number(authId);

    const steps: PokedexRewardStep[] = [...new Set(rewardIds)].map((id) => {
      const step = getPokedexRewardStep(id);
      if (!step) throw notClaimable(`Unknown pokedex reward ${id}`);
      if (isPokedexRewardEmpty(POKEDEX_REWARDS[step.id])) {
        throw notClaimable(`Pokedex reward ${id} is empty`);
      }
      return step;
    });

    return db.transaction(async (tx) => {
      const pokedexRows = await tx
        .select({ pokedexId: userPokedex.pokedexId })
        .from(userPokedex)
        .where(eq(userPokedex.accountId, accountId));
      const registered = countRegisteredRows(pokedexRows.map((r) => r.pokedexId));
      const totals = getPokedexTotals();

      for (const step of steps) {
        if (!isPokedexRewardReached(step, registered, totals)) {
          throw notClaimable(
            `Pokedex reward ${step.id} not reached: ${registered[step.scope]}/${totals[step.scope]}`,
          );
        }
      }

      const inserted = await tx
        .insert(userPokedexReward)
        .values(steps.map((s) => ({ accountId, rewardId: s.id })))
        .onConflictDoNothing()
        .returning({ rewardId: userPokedexReward.rewardId });

      const claimedSteps = steps.filter((s) => inserted.some((r) => r.rewardId === s.id));
      if (claimedSteps.length === 0) {
        return { claimedRewardIds: [], items: [], userExp: null };
      }

      const grant = new Map<string, number>();
      let exp = 0;
      for (const step of claimedSteps) {
        const reward = POKEDEX_REWARDS[step.id];
        for (const { itemId, quantity } of reward.items) {
          grant.set(itemId, (grant.get(itemId) ?? 0) + quantity);
        }
        exp += reward.exp;
      }

      const items: { itemId: string; quantity: number }[] = [];
      for (const [itemId, quantity] of grant) {
        const [row] = await tx
          .insert(userItem)
          .values({ accountId, itemId, quantity })
          .onConflictDoUpdate({
            target: [userItem.accountId, userItem.itemId],
            set: { quantity: sql`${userItem.quantity} + ${quantity}` },
          })
          .returning({ itemId: userItem.itemId, quantity: userItem.quantity });
        if (row.quantity > MAX_ITEM_QUANTITY) {
          throw new AppError(
            'Item quantity limit exceeded',
            400,
            AppErrorCode.ITEM_QUANTITY_LIMIT_EXCEEDED,
          );
        }
        items.push(row);
      }

      const userExp = exp > 0 ? await grantUserExp(tx, accountId, exp, 'pokedex') : null;
      const claimedRewardIds = claimedSteps.map((s) => s.id);

      await auditTx(tx, {
        accountId,
        action: AuditAction.POKEDEX_REWARD_CLAIM,
        detail: {
          rewardIds: claimedRewardIds,
          granted: [...grant].map(([itemId, quantity]) => ({ itemId, quantity })),
          exp,
          expGained: userExp?.gained ?? 0,
          registered,
          totals,
        },
        ip: ip ?? null,
        source: 'api',
      });

      return { claimedRewardIds, items, userExp };
    });
  }
}
