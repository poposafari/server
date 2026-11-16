import { sql } from 'drizzle-orm';
import { userItem } from '../schema/user-item';
import { AppErrorCode } from '../types/error.type';
import type { QuestRewardItem } from '../constants/quest-reward';
import { AppError } from './error';
import type { Tx } from './audit';

const MAX_ITEM_QUANTITY = 9_999_999;

export async function addQuestItems(
  tx: Tx,
  accountId: number,
  items: readonly QuestRewardItem[],
): Promise<QuestRewardItem[]> {
  const grant = new Map<string, number>();
  for (const { itemId, quantity } of items) {
    grant.set(itemId, (grant.get(itemId) ?? 0) + quantity);
  }

  const totals: QuestRewardItem[] = [];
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
    totals.push(row);
  }
  return totals;
}
