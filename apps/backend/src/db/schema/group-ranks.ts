import { sql } from 'drizzle-orm';
import { check, numeric, pgTable, timestamp, unique, uuid, varchar } from 'drizzle-orm/pg-core';
import { groups } from './groups.js';

/** Rank (milestone) defined by a lecturer for a group, ordered by minPoints. */
export const groupRanks = pgTable(
  'group_ranks',
  {
    id: uuid().primaryKey().defaultRandom(),
    groupId: uuid()
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    name: varchar({ length: 120 }).notNull(),
    // Threshold in the same fixed-point scale as other point columns.
    minPoints: numeric({ precision: 10, scale: 2, mode: 'number' }).notNull(),
    didacticDescription: varchar({ length: 1000 }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('group_ranks_group_min_points_unique').on(t.groupId, t.minPoints),
    check('group_ranks_min_points_non_negative', sql`${t.minPoints} >= 0`),
  ],
);

export type GroupRank = typeof groupRanks.$inferSelect;
export type NewGroupRank = typeof groupRanks.$inferInsert;
