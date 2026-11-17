import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { db } from '../db';
import { userPokemon } from '../schema';
import type { Tx } from './audit';

export async function countBoxPokemon(
  executor: typeof db | Tx,
  accountId: number,
): Promise<number> {
  const [row] = await executor
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(userPokemon)
    .where(and(eq(userPokemon.accountId, accountId), isNotNull(userPokemon.boxNumber)));
  return row?.count ?? 0;
}
