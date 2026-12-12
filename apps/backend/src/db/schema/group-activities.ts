import { ACTIVITY_REWARD_TYPES } from '@gamification/shared';
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { groups } from './groups.js';

export const activityRewardType = pgEnum('activity_reward_type', ACTIVITY_REWARD_TYPES);

export const groupActivities = pgTable(
  'group_activities',
  {
    id: uuid().primaryKey().defaultRandom(),
    groupId: uuid()
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    name: varchar({ length: 160 }).notNull(),
    description: text(),
    rewardType: activityRewardType().notNull(),
    // Positive when rewardType = 'points'; null when 'badge'.
    points: numeric({ precision: 10, scale: 2, mode: 'number' }),
    // Non-blank when rewardType = 'badge'; null when 'points'.
    badgeName: varchar({ length: 120 }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('group_activities_group_id_idx').on(t.groupId),
    check('group_activities_name_not_blank', sql`length(btrim(${t.name})) > 0`),
    check(
      'group_activities_reward_check',
      sql`((${t.rewardType} = 'points' AND ${t.points} IS NOT NULL AND ${t.points} > 0 AND ${t.badgeName} IS NULL) OR (${t.rewardType} = 'badge' AND ${t.badgeName} IS NOT NULL AND length(btrim(${t.badgeName})) > 0 AND ${t.points} IS NULL))`,
    ),
  ],
);

export type GroupActivity = typeof groupActivities.$inferSelect;
export type NewGroupActivity = typeof groupActivities.$inferInsert;
