import {
  COURSE_SEMESTERS,
  DEGREE_LEVELS,
  STUDY_FORMS,
  type CourseSemester,
  type DegreeLevel,
  type StudyForm,
} from '@gamification/shared';
import { db } from './client.js';
import { courses } from './schema/index.js';
import type { AppDatabase } from './users.repository.js';

export interface SeedCourseInput {
  code: string;
  name: string;
  academicYear: string;
  semester: CourseSemester;
  degreeLevel: DegreeLevel;
  studyForm: StudyForm;
  description?: string;
}

export interface SeedCoursesResult {
  createdCount: number;
  skippedCount: number;
  createdCodes: string[];
  skippedCodes: string[];
}

const MAX_CODE_LENGTH = 64;
const MAX_NAME_LENGTH = 160;
const ACADEMIC_YEAR_PATTERN = /^(\d{4})\/(\d{2})$/;

export const DEFAULT_DEV_SEED_COURSES: readonly SeedCourseInput[] = [
  {
    code: 'PO',
    name: 'Programowanie obiektowe',
    academicYear: '2026/27',
    semester: 'winter',
    degreeLevel: 'engineer',
    studyForm: 'full_time',
  },
  {
    code: 'BD',
    name: 'Bazy danych',
    academicYear: '2026/27',
    semester: 'winter',
    degreeLevel: 'engineer',
    studyForm: 'full_time',
  },
  {
    code: 'IO',
    name: 'Inżynieria oprogramowania',
    academicYear: '2026/27',
    semester: 'winter',
    degreeLevel: 'engineer',
    studyForm: 'full_time',
  },
  {
    code: 'MS',
    name: 'Modelowanie i symulacja',
    academicYear: '2026/27',
    semester: 'winter',
    degreeLevel: 'engineer',
    studyForm: 'full_time',
  },
];

/** Sample courses are development-only; any other NODE_ENV seeds none. */
export function resolveSeedCourses(env: NodeJS.ProcessEnv = process.env): SeedCourseInput[] {
  if (env.NODE_ENV !== 'development') {
    return [];
  }
  return DEFAULT_DEV_SEED_COURSES.map((entry) => ({ ...entry }));
}

function validateAcademicYear(raw: string, code: string): string {
  const trimmed = raw.trim();
  const match = ACADEMIC_YEAR_PATTERN.exec(trimmed);
  if (!match) {
    throw new Error(`Seed course "${code}" academicYear "${raw}" must match YYYY/YY`);
  }
  const startYear = Number(match[1]);
  const endShort = Number(match[2]);
  if (endShort !== (startYear + 1) % 100) {
    throw new Error(`Seed course "${code}" academicYear "${trimmed}" must span consecutive years`);
  }
  return trimmed;
}

function normalizeCourse(entry: SeedCourseInput): SeedCourseInput {
  const code = entry.code.trim();
  const name = entry.name.trim();
  if (code.length === 0 || code.length > MAX_CODE_LENGTH) {
    throw new Error(`Seed course code "${entry.code}" must be 1-${MAX_CODE_LENGTH} characters`);
  }
  if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
    throw new Error(`Seed course "${code}" name must be 1-${MAX_NAME_LENGTH} characters`);
  }
  if (!(COURSE_SEMESTERS as readonly string[]).includes(entry.semester)) {
    throw new Error(`Seed course "${code}" has invalid semester "${entry.semester}"`);
  }
  if (!(DEGREE_LEVELS as readonly string[]).includes(entry.degreeLevel)) {
    throw new Error(`Seed course "${code}" has invalid degreeLevel "${entry.degreeLevel}"`);
  }
  if (!(STUDY_FORMS as readonly string[]).includes(entry.studyForm)) {
    throw new Error(`Seed course "${code}" has invalid studyForm "${entry.studyForm}"`);
  }

  return {
    code,
    name,
    academicYear: validateAcademicYear(entry.academicYear, code),
    semester: entry.semester,
    degreeLevel: entry.degreeLevel,
    studyForm: entry.studyForm,
    description: entry.description?.trim() || undefined,
  };
}

export async function seedCourses(
  entries: readonly SeedCourseInput[],
  database: AppDatabase = db,
): Promise<SeedCoursesResult> {
  if (entries.length === 0) {
    return { createdCount: 0, skippedCount: 0, createdCodes: [], skippedCodes: [] };
  }

  const deduplicated = new Map<string, SeedCourseInput>();
  for (const entry of entries) {
    const course = normalizeCourse(entry);
    const key = course.code.toLowerCase();
    if (!deduplicated.has(key)) {
      deduplicated.set(key, course);
    }
  }

  const normalizedEntries = Array.from(deduplicated.values());

  const insertedCodes = await database.transaction(async (tx) => {
    const rows = await tx
      .insert(courses)
      .values(normalizedEntries)
      .onConflictDoNothing()
      .returning({ code: courses.code });

    return new Set(rows.map((row) => row.code?.toLowerCase()));
  });

  const codes = normalizedEntries.map((entry) => entry.code);
  const createdCodes = codes.filter((code) => insertedCodes.has(code.toLowerCase()));
  const skippedCodes = codes.filter((code) => !insertedCodes.has(code.toLowerCase()));

  return {
    createdCount: createdCodes.length,
    skippedCount: skippedCodes.length,
    createdCodes,
    skippedCodes,
  };
}
