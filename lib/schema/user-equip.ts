import { pgTable, integer, varchar, primaryKey } from 'drizzle-orm/pg-core';
import { account } from './account';

export const userEquip = pgTable(
  'user_equip',
  {
    accountId: integer('account_id')
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    slot: varchar('slot', { length: 10 }).notNull(),
    costumeId: varchar('costume_id', { length: 20 }).notNull(),
    colorA: varchar('color_a', { length: 12 }),
    colorB: varchar('color_b', { length: 12 }),
  },
  (table) => [primaryKey({ columns: [table.accountId, table.slot] })],
);
