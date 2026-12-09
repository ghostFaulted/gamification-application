import type {
  CourseDto,
  CourseSemester,
  CreateCourseRequest,
  DegreeLevel,
  StudyForm,
} from '@gamification/shared';
import { normalizeSearchText } from './text';

/** Same limits as groups.validation.ts in the backend. */
export const MAX_COURSE_NAME_LENGTH = 160;
export const MAX_COURSE_CODE_LENGTH = 64;
export const MAX_COURSE_DESCRIPTION_LENGTH = 2000;

export const SEMESTER_LABELS: Record<CourseSemester, string> = {
  winter: 'zimowy',
  summer: 'letni',
};

export const DEGREE_LEVEL_LABELS: Record<DegreeLevel, string> = {
  bachelor: 'I stopnia (licencjackie)',
  engineer: 'I stopnia (inżynierskie)',
  master: 'II stopnia (magisterskie)',
  master_post_eng: 'II stopnia (magisterskie po inżynierskich)',
};

export const STUDY_FORM_LABELS: Record<StudyForm, string> = {
  full_time: 'stacjonarne',
  part_time: 'niestacjonarne',
};

/** Values of the course form; every field is kept as typed, trimmed only on submit. */
export interface CourseFormValues {
  name: string;
  code: string;
  academicYear: string;
  semester: CourseSemester;
  degreeLevel: DegreeLevel;
  studyForm: StudyForm;
  description: string;
}

export type CourseField = keyof CourseFormValues;
export type CourseFieldErrors = Partial<Record<CourseField, string>>;

const ACADEMIC_YEAR_PATTERN = /^(\d{4})\/(\d{2})$/;

/**
 * Current academic year as "YYYY/YY": from September on it is the year that starts now
 * (December 2026 -> "2026/27"), before September the one that started last year.
 */
export function defaultAcademicYear(now: Date = new Date()): string {
  const year = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  return `${year}/${String((year + 1) % 100).padStart(2, '0')}`;
}

/** Summer semester from February to June, winter otherwise (the next one is planned then). */
export function defaultSemester(now: Date = new Date()): CourseSemester {
  const month = now.getMonth();
  return month >= 1 && month <= 5 ? 'summer' : 'winter';
}

/** Empty form for a new course, or the values of an existing one. */
export function courseFormValues(
  course?: CourseDto | null,
  now: Date = new Date(),
): CourseFormValues {
  if (!course) {
    return {
      name: '',
      code: '',
      academicYear: defaultAcademicYear(now),
      semester: defaultSemester(now),
      degreeLevel: 'bachelor',
      studyForm: 'full_time',
      description: '',
    };
  }
  return {
    name: course.name,
    code: course.code ?? '',
    academicYear: course.academicYear,
    semester: course.semester,
    degreeLevel: course.degreeLevel,
    studyForm: course.studyForm,
    description: course.description ?? '',
  } satisfies CourseFormValues;
}

/** Mirrors parseAcademicYear in the backend: "YYYY/YY" spanning two consecutive years. */
export function academicYearError(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return 'Podaj rok akademicki, np. 2026/27.';
  const match = ACADEMIC_YEAR_PATTERN.exec(trimmed);
  if (!match) return 'Rok akademicki musi mieć format RRRR/RR, np. 2026/27.';
  if (Number(match[2]) !== (Number(match[1]) + 1) % 100) {
    return 'Rok akademicki musi obejmować dwa kolejne lata, np. 2026/27.';
  }
  return undefined;
}

/** Client-side check before POST/PATCH /api/courses; the server validates again. */
export function validateCourseValues(values: CourseFormValues): CourseFieldErrors {
  const errors: CourseFieldErrors = {};
  const name = values.name.trim();
  if (!name) errors.name = 'Podaj nazwę przedmiotu.';
  else if (name.length > MAX_COURSE_NAME_LENGTH) {
    errors.name = `Nazwa przedmiotu może mieć maksymalnie ${MAX_COURSE_NAME_LENGTH} znaków.`;
  }
  if (values.code.trim().length > MAX_COURSE_CODE_LENGTH) {
    errors.code = `Kod może mieć maksymalnie ${MAX_COURSE_CODE_LENGTH} znaki.`;
  }
  const yearError = academicYearError(values.academicYear);
  if (yearError) errors.academicYear = yearError;
  if (values.description.trim().length > MAX_COURSE_DESCRIPTION_LENGTH) {
    errors.description = `Opis może mieć maksymalnie ${MAX_COURSE_DESCRIPTION_LENGTH} znaków.`;
  }
  return errors;
}

/** Request body for create and edit: texts trimmed, empty code/description sent as null. */
export function toCourseRequest(values: CourseFormValues): CreateCourseRequest {
  return {
    name: values.name.trim(),
    code: values.code.trim() || null,
    academicYear: values.academicYear.trim(),
    semester: values.semester,
    degreeLevel: values.degreeLevel,
    studyForm: values.studyForm,
    description: values.description.trim() || null,
  };
}

/**
 * Other courses that already use `code` (compared trimmed and case-insensitively).
 * Used for the non-blocking duplicate warning; `excludeId` skips the course being edited.
 */
export function coursesWithCode(
  courses: readonly CourseDto[],
  code: string,
  excludeId?: string,
): CourseDto[] {
  const wanted = code.trim().toLowerCase();
  if (!wanted) return [];
  return courses.filter(
    (course) => course.id !== excludeId && course.code?.trim().toLowerCase() === wanted,
  );
}

/** "Programowanie obiektowe (PO)", or just the name when there is no code. */
export function courseLabel(course: Pick<CourseDto, 'name' | 'code'>): string {
  return course.code ? `${course.name} (${course.code})` : course.name;
}

// Polish plural: 1 / 2–4 (but not 12–14) / 5+.
function pluralForm(count: number, one: string, few: string, many: string): string {
  if (count === 1) return one;
  const lastDigit = count % 10;
  const lastTwo = count % 100;
  return lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14) ? few : many;
}

/** "1 przedmiot", "3 przedmioty", "5 przedmiotów". */
export function courseCountLabel(count: number): string {
  return `${count} ${pluralForm(count, 'przedmiot', 'przedmioty', 'przedmiotów')}`;
}

/** Accusative, as in "usunie także 1 grupę / 3 grupy / 5 grup". */
export function groupCountAccusative(count: number): string {
  return `${count} ${pluralForm(count, 'grupę', 'grupy', 'grup')}`;
}

/** Combobox search over a course's name and code (case- and diacritic-insensitive). */
export function courseMatchesQuery(course: Pick<CourseDto, 'name' | 'code'>, query: string) {
  const wanted = normalizeSearchText(query);
  if (!wanted) return true;
  return (
    normalizeSearchText(course.name).includes(wanted) ||
    (course.code !== null && normalizeSearchText(course.code).includes(wanted))
  );
}

/** "2026/27 · zimowy · I stopnia (licencjackie), stacjonarne", shown under a course option. */
export function courseDetails(
  course: Pick<CourseDto, 'academicYear' | 'semester' | 'degreeLevel' | 'studyForm'>,
): string {
  return `${course.academicYear} · ${SEMESTER_LABELS[course.semester]} · ${DEGREE_LEVEL_LABELS[course.degreeLevel]}, ${STUDY_FORM_LABELS[course.studyForm]}`;
}
