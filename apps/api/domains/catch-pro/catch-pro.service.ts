import { and, eq, gt, gte, sql } from 'drizzle-orm';
import { db } from '@poposerver/lib/db';
import { user, userCatchPro, userPokemon } from '@poposerver/lib/schema';
import { AppError } from '@poposerver/lib/utils/error';
import { auditTx, type Tx } from '@poposerver/lib/utils/audit';
import { userLevelFromExp, utcDateString } from '@poposerver/lib/utils/user-exp-curve';
import { addQuestItems } from '@poposerver/lib/utils/quest-reward-grant';
import { grantUserExp } from '@poposerver/lib/utils/user-exp';
import { AppErrorCode, AuditAction } from '@poposerver/lib/types';
import {
  CATCH_PRO_DAILY_LIMIT,
  CATCH_PRO_DURATION_MS,
  catchProCompletedToday,
  drawCatchPro,
  pickCatchProRewardItem,
  type CatchProRng,
  type CatchProStar,
} from '@poposerver/lib/constants/catch-pro';
import { getCatchProConfig, getCatchProSpecies } from '@poposerver/lib/constants/quest-data';
import type { QuestRewardItem } from '@poposerver/lib/constants/quest-reward';
import type {
  CatchProCompleteData,
  CatchProQuestView,
  CatchProRerollData,
  CatchProTalkData,
} from './catch-pro.dto';

interface CatchProRow {
  star: number | null;
  pokedexId: string | null;
  expiresAt: Date | null;
  completedCount: number;
  completedDate: string | null;
}

interface CatchProQuest {
  star: CatchProStar;
  pokedexId: string;
  expiresAt: Date;
}

async function lockCatchProRow(tx: Tx, accountId: number): Promise<CatchProRow> {
  await tx.insert(userCatchPro).values({ accountId }).onConflictDoNothing();
  const [row] = await tx
    .select({
      star: userCatchPro.star,
      pokedexId: userCatchPro.pokedexId,
      expiresAt: userCatchPro.expiresAt,
      completedCount: userCatchPro.completedCount,
      completedDate: userCatchPro.completedDate,
    })
    .from(userCatchPro)
    .where(eq(userCatchPro.accountId, accountId))
    .for('update');
  return row;
}

async function userLevelOf(tx: Tx, accountId: number): Promise<number> {
  const [userRow] = await tx
    .select({ exp: user.exp })
    .from(user)
    .where(eq(user.accountId, accountId));
  if (!userRow) throw new AppError('User not found', 404, AppErrorCode.USER_NOT_FOUND);
  return userLevelFromExp(userRow.exp);
}

function questOf(row: CatchProRow): CatchProQuest | null {
  if (row.star === null || row.pokedexId === null || row.expiresAt === null) return null;
  return { star: row.star as CatchProStar, pokedexId: row.pokedexId, expiresAt: row.expiresAt };
}

function isExpired(quest: CatchProQuest, now: Date): boolean {
  return now.getTime() >= quest.expiresAt.getTime();
}

function newQuest(star: CatchProStar, pokedexId: string, now: Date): CatchProQuest {
  return { star, pokedexId, expiresAt: new Date(now.getTime() + CATCH_PRO_DURATION_MS) };
}

async function saveQuest(tx: Tx, accountId: number, quest: CatchProQuest | null): Promise<void> {
  await tx
    .update(userCatchPro)
    .set({
      star: quest?.star ?? null,
      pokedexId: quest?.pokedexId ?? null,
      expiresAt: quest?.expiresAt ?? null,
    })
    .where(eq(userCatchPro.accountId, accountId));
}

function toQuestView(quest: CatchProQuest, now: Date): CatchProQuestView {
  return {
    star: quest.star,
    pokedexId: quest.pokedexId,
    expiresAt: quest.expiresAt.toISOString(),
    remainingMs: Math.max(0, quest.expiresAt.getTime() - now.getTime()),
  };
}

export class CatchProService {
  async talk(
    authId: string,
    ip?: string,
    now = new Date(),
    rng: CatchProRng = Math.random,
  ): Promise<CatchProTalkData> {
    const accountId = Number(authId);
    const config = getCatchProConfig();

    return db.transaction(async (tx): Promise<CatchProTalkData> => {
      const userLevel = await userLevelOf(tx, accountId);
      const row = await lockCatchProRow(tx, accountId);
      const completedToday = catchProCompletedToday(row, utcDateString(now));
      const daily = { completedToday, dailyLimit: CATCH_PRO_DAILY_LIMIT };

      let expired = false;
      const current = questOf(row);
      if (current) {
        if (!isExpired(current, now)) {
          return {
            state: 'active',
            expired: false,
            quest: toQuestView(current, now),
            rerollCost: config.rerollCost,
            ...daily,
          };
        }
        await saveQuest(tx, accountId, null);
        await auditTx(tx, {
          accountId,
          action: AuditAction.CATCH_PRO_EXPIRE,
          detail: {
            star: current.star,
            pokedexId: current.pokedexId,
            expiresAt: current.expiresAt.toISOString(),
          },
          ip: ip ?? null,
          source: 'api',
        });
        expired = true;
      }

      if (completedToday >= CATCH_PRO_DAILY_LIMIT) {
        return { state: 'dailyDone', expired, quest: null, rerollCost: null, ...daily };
      }

      const drawn = drawCatchPro({
        config,
        species: getCatchProSpecies(),
        userLevel,
        rng,
      });
      if (!drawn) {
        return { state: 'unavailable', expired, quest: null, rerollCost: null, ...daily };
      }

      const quest = newQuest(drawn.star, drawn.pokedexId, now);
      await saveQuest(tx, accountId, quest);
      await auditTx(tx, {
        accountId,
        action: AuditAction.CATCH_PRO_ASSIGN,
        detail: {
          star: quest.star,
          pokedexId: quest.pokedexId,
          level: userLevel,
          expiresAt: quest.expiresAt.toISOString(),
        },
        ip: ip ?? null,
        source: 'api',
      });

      return {
        state: 'assigned',
        expired,
        quest: toQuestView(quest, now),
        rerollCost: config.rerollCost,
        ...daily,
      };
    });
  }

  async reroll(
    authId: string,
    ip?: string,
    now = new Date(),
    rng: CatchProRng = Math.random,
  ): Promise<CatchProRerollData> {
    const accountId = Number(authId);
    const config = getCatchProConfig();

    return db.transaction(async (tx): Promise<CatchProRerollData> => {
      const userLevel = await userLevelOf(tx, accountId);
      const row = await lockCatchProRow(tx, accountId);
      const current = questOf(row);
      if (!current) {
        throw new AppError('Catch-pro quest is not active', 409, AppErrorCode.CATCH_PRO_NOT_ACTIVE);
      }
      if (isExpired(current, now)) {
        throw new AppError('Catch-pro quest expired', 409, AppErrorCode.CATCH_PRO_EXPIRED);
      }

      const cost = config.rerollCost;
      const drawn =
        cost === null
          ? null
          : drawCatchPro({
              config,
              species: getCatchProSpecies(),
              userLevel,
              excludePokedexId: current.pokedexId,
              rng,
            });
      if (cost === null || !drawn) {
        throw new AppError(
          'Catch-pro reroll is unavailable',
          409,
          AppErrorCode.CATCH_PRO_UNAVAILABLE,
        );
      }

      const [paid] = await tx
        .update(user)
        .set({ money: sql`${user.money} - ${cost}` })
        .where(and(eq(user.accountId, accountId), gte(user.money, cost)))
        .returning({ money: user.money });
      if (!paid) {
        throw new AppError('Insufficient money', 400, AppErrorCode.INSUFFICIENT_MONEY);
      }

      const quest = newQuest(drawn.star, drawn.pokedexId, now);
      await saveQuest(tx, accountId, quest);
      await auditTx(tx, {
        accountId,
        action: AuditAction.CATCH_PRO_REROLL,
        detail: {
          fromStar: current.star,
          fromPokedexId: current.pokedexId,
          toStar: quest.star,
          toPokedexId: quest.pokedexId,
          cost,
          money: paid.money,
        },
        ip: ip ?? null,
        source: 'api',
      });

      return { quest: toQuestView(quest, now), money: paid.money, rerollCost: cost };
    });
  }

  async complete(
    authId: string,
    pokemonId: number,
    ip?: string,
    now = new Date(),
    rng: CatchProRng = Math.random,
  ): Promise<CatchProCompleteData> {
    const accountId = Number(authId);
    const config = getCatchProConfig();
    const today = utcDateString(now);

    return db.transaction(async (tx): Promise<CatchProCompleteData> => {
      const row = await lockCatchProRow(tx, accountId);
      const current = questOf(row);
      if (!current) {
        throw new AppError('Catch-pro quest is not active', 409, AppErrorCode.CATCH_PRO_NOT_ACTIVE);
      }
      if (isExpired(current, now)) {
        throw new AppError('Catch-pro quest expired', 409, AppErrorCode.CATCH_PRO_EXPIRED);
      }
      const completedBefore = catchProCompletedToday(row, today);
      if (completedBefore >= CATCH_PRO_DAILY_LIMIT) {
        throw new AppError(
          'Catch-pro daily limit reached',
          409,
          AppErrorCode.CATCH_PRO_DAILY_LIMIT,
        );
      }

      const [handed] = await tx
        .delete(userPokemon)
        .where(
          and(
            eq(userPokemon.id, pokemonId),
            eq(userPokemon.accountId, accountId),
            eq(userPokemon.pokedexId, current.pokedexId),
          ),
        )
        .returning({
          id: userPokemon.id,
          partySlot: userPokemon.partySlot,
          heldItemId: userPokemon.heldItemId,
          isShiny: userPokemon.isShiny,
          level: userPokemon.level,
        });
      if (!handed) {
        const [owned] = await tx
          .select({ id: userPokemon.id })
          .from(userPokemon)
          .where(and(eq(userPokemon.id, pokemonId), eq(userPokemon.accountId, accountId)));
        if (owned) {
          throw new AppError(
            'Pokemon is not the requested species',
            400,
            AppErrorCode.CATCH_PRO_WRONG_POKEMON,
          );
        }
        throw new AppError('Pokemon not found', 404, AppErrorCode.POKEMON_NOT_FOUND);
      }

      if (handed.partySlot !== null) {
        await tx
          .update(userPokemon)
          .set({ partySlot: sql`${userPokemon.partySlot} - 1` })
          .where(
            and(eq(userPokemon.accountId, accountId), gt(userPokemon.partySlot, handed.partySlot)),
          );
      }

      const completedToday = completedBefore + 1;
      await saveQuest(tx, accountId, null);
      await tx
        .update(userCatchPro)
        .set({ completedCount: completedToday, completedDate: today })
        .where(eq(userCatchPro.accountId, accountId));

      const reward = config.rewards[current.star];
      const rewardItem = pickCatchProRewardItem(reward, rng);
      const grants: QuestRewardItem[] = rewardItem ? [rewardItem] : [];
      if (handed.heldItemId) grants.push({ itemId: handed.heldItemId, quantity: 1 });
      const items = await addQuestItems(tx, accountId, grants);
      const userExp =
        reward.exp > 0 ? await grantUserExp(tx, accountId, reward.exp, 'quest') : null;

      await auditTx(tx, {
        accountId,
        action: AuditAction.CATCH_PRO_COMPLETE,
        detail: {
          star: current.star,
          pokedexId: current.pokedexId,
          userPokemonId: handed.id,
          isShiny: handed.isShiny,
          level: handed.level,
          partySlot: handed.partySlot,
          heldItemId: handed.heldItemId,
          reward: { exp: reward.exp, item: rewardItem },
          expGained: userExp?.gained ?? 0,
          completedToday,
        },
        ip: ip ?? null,
        source: 'api',
      });

      return {
        star: current.star,
        pokedexId: current.pokedexId,
        reward: { exp: reward.exp, item: rewardItem },
        items,
        returnedHeldItemId: handed.heldItemId,
        userExp,
        completedToday,
        dailyLimit: CATCH_PRO_DAILY_LIMIT,
      };
    });
  }
}
