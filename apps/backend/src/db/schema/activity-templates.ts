import { sql } from 'drizzle-orm';
import {
  check,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { activityRewardType } from './group-activities.js';
import { users } from './users.js';

export const activityTemplates = pgTable(
  'activity_templates',
  {
    id: uuid().primaryKey().defaultRandom(),
    name: varchar({ length: 160 }).notNull(),
    description: text(),
    rewardType: activityRewardType().notNull(),
    points: numeric({ precision: 10, scale: 2, mode: 'number' }),
    badgeName: varchar({ length: 120 }),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('activity_templates_created_by_idx').on(t.createdBy),
    check('activity_templates_name_not_blank', sql`length(btrim(${t.name})) > 0`),
    check(
      'activity_templates_reward_check',
      sql`((${t.rewardType} = 'points' AND ${t.points} IS NOT NULL AND ${t.points} > 0 AND ${t.badgeName} IS NULL) OR (${t.rewardType} = 'badge' AND ${t.badgeName} IS NOT NULL AND length(btrim(${t.badgeName})) > 0 AND ${t.points} IS NULL))`,
    ),
  ],
);

export type ActivityTemplate = typeof activityTemplates.$inferSelect;
export type NewActivityTemplate = typeof activityTemplates.$inferInsert;
