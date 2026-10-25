import { pgTable, integer, varchar, timestamp, primaryKey } from 'drizzle-orm/pg-core';
import { account } from './account';

export const userPokedexReward = pgTable(
  'user_pokedex_reward',
  {
    accountId: integer('account_id')
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    rewardId: varchar('reward_id', { length: 20 }).notNull(),
    claimedAt: timestamp('claimed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.accountId, table.rewardId] })],
);
