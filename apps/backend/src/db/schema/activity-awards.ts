import { sql } from 'drizzle-orm';
import { check, index, numeric, pgTable, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { groupActivities } from './group-activities.js';
import { users } from './users.js';

export const activityAwards = pgTable(
  'activity_awards',
  {
    id: uuid().primaryKey().defaultRandom(),
    activityId: uuid()
      .notNull()
      .references(() => groupActivities.id, { onDelete: 'cascade' }),
    studentId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    awardedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    // Optional points override (>= 0) for 'points' activities; null inherits base points.
    overridePoints: numeric({ precision: 10, scale: 2, mode: 'number' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('activity_awards_activity_student_unique').on(t.activityId, t.studentId),
    index('activity_awards_student_id_idx').on(t.studentId),
    check(
      'activity_awards_override_points_non_negative',
      sql`${t.overridePoints} IS NULL OR ${t.overridePoints} >= 0`,
    ),
  ],
);

export type ActivityAward = typeof activityAwards.$inferSelect;
export type NewActivityAward = typeof activityAwards.$inferInsert;
