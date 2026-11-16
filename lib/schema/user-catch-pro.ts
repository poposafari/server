import { pgTable, integer, smallint, varchar, timestamp, date, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { account } from './account';

export const userCatchPro = pgTable(
  'user_catch_pro',
  {
    accountId: integer('account_id')
      .primaryKey()
      .references(() => account.id, { onDelete: 'cascade' }),
    star: smallint('star'),
    pokedexId: varchar('pokedex_id', { length: 20 }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    completedCount: smallint('completed_count').notNull().default(0),
    completedDate: date('completed_date', { mode: 'string' }),
  },
  (table) => [
    check('ck_user_catch_pro_star', sql`${table.star} BETWEEN 1 AND 5`),
    check('ck_user_catch_pro_completed_count', sql`${table.completedCount} >= 0`),
    check(
      'ck_user_catch_pro_quest',
      sql`(${table.star} IS NULL) = (${table.pokedexId} IS NULL) AND (${table.star} IS NULL) = (${table.expiresAt} IS NULL)`,
    ),
  ],
);
