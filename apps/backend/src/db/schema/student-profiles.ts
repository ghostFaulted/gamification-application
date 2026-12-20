import { sql } from 'drizzle-orm';
import { check, pgTable, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { users } from './users.js';

/** Anonymous profile of a student (nickname and avatar shown in group rankings). */
export const studentProfiles = pgTable(
  'student_profiles',
  {
    userId: uuid()
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    // Null until the student sets one; allowed characters are validated by the API.
    nickname: varchar({ length: 32 }),
    // Id from the predefined avatar list in packages/shared; not an enum so the list can change.
    avatarId: varchar({ length: 32 }),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('student_profiles_nickname_unique').on(sql`lower(${t.nickname})`),
    check(
      'student_profiles_nickname_check',
      sql`${t.nickname} IS NULL OR (char_length(${t.nickname}) >= 3 AND ${t.nickname} = btrim(${t.nickname}))`,
    ),
  ],
);

export type StudentProfile = typeof studentProfiles.$inferSelect;
export type NewStudentProfile = typeof studentProfiles.$inferInsert;
