import { pgTable, integer, varchar, primaryKey } from 'drizzle-orm/pg-core';
import { account } from './account';

export const userCostume = pgTable(
  'user_costume',
  {
    accountId: integer('account_id')
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    costumeId: varchar('costume_id', { length: 20 }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.accountId, table.costumeId] })],
);
