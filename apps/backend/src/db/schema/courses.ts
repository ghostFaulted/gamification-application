import { COURSE_SEMESTERS, DEGREE_LEVELS, STUDY_FORMS } from '@gamification/shared';
import { sql } from 'drizzle-orm';
import { pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { users } from './users.js';

export const courseSemester = pgEnum('course_semester', COURSE_SEMESTERS);
export const degreeLevel = pgEnum('degree_level', DEGREE_LEVELS);
export const studyForm = pgEnum('study_form', STUDY_FORMS);

export const courses = pgTable(
  'courses',
  {
    id: uuid().primaryKey().defaultRandom(),
    name: varchar({ length: 160 }).notNull(),
    code: varchar({ length: 64 }),
    academicYear: varchar({ length: 7 }).notNull(),
    semester: courseSemester().notNull(),
    degreeLevel: degreeLevel().notNull(),
    studyForm: studyForm().notNull(),
    description: text(),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('courses_code_unique')
      .on(sql`lower(${t.code})`)
      .where(sql`${t.code} is not null`),
  ],
);

export type Course = typeof courses.$inferSelect;
export type NewCourse = typeof courses.$inferInsert;
