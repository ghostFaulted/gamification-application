import type {
  CourseDto,
  CreateCourseRequest,
  GroupCatalogItemDto,
  UpdateCourseRequest,
} from '@gamification/shared';
import type { CourseField } from '../courses';
import { ApiError, apiFetch } from './client';

// GET /api/courses already lives in groups.ts (used by GroupFormPage); re-exported here so
// course screens import everything about courses from one module.
export { fetchCourses } from './groups';

/** POST /api/courses (lecturer or admin); 409 = a course with this code already exists. */
export function createCourse(body: CreateCourseRequest): Promise<CourseDto> {
  return apiFetch<CourseDto>('/api/courses', { method: 'POST', body });
}

/** PATCH /api/courses/:id; 404 for a missing course, 409 for a code that is already used. */
export function updateCourse(courseId: string, body: UpdateCourseRequest): Promise<CourseDto> {
  return apiFetch<CourseDto>(`/api/courses/${encodeURIComponent(courseId)}`, {
    method: 'PATCH',
    body,
  });
}

/**
 * DELETE /api/courses/:id; 204 on success. An admin also deletes the course's groups
 * (with students and points). A lecturer gets 403 for someone else's course and 409
 * for a course that still has groups.
 */
export function deleteCourse(courseId: string): Promise<void> {
  return apiFetch(`/api/courses/${encodeURIComponent(courseId)}`, { method: 'DELETE' });
}

export const DUPLICATE_COURSE_CODE_MESSAGE = 'Przedmiot o tym kodzie już istnieje.';

/** A failed save: `field` is set when the message belongs next to one form field. */
export interface CourseSaveError {
  field: CourseField | null;
  message: string;
}

/** Polish message for a failed POST/PATCH /api/courses. */
export function courseSaveError(error: unknown): CourseSaveError {
  if (error instanceof ApiError) {
    if (error.status === 0 || error.status === 401) return { field: null, message: error.message };
    if (error.status === 409) return { field: 'code', message: DUPLICATE_COURSE_CODE_MESSAGE };
    if (error.status === 403) {
      return { field: null, message: 'Nie masz uprawnień do zarządzania przedmiotami.' };
    }
    if (error.status === 404) {
      return { field: null, message: 'Przedmiot nie istnieje lub został usunięty. Odśwież listę.' };
    }
    if (error.status === 400) return badRequestError(error.message);
  }
  return { field: null, message: 'Nie udało się zapisać przedmiotu. Spróbuj ponownie.' };
}

// Backend validation messages start with the field name, e.g. "academicYear must match ...".
function badRequestError(message: string): CourseSaveError {
  if (/academicYear/i.test(message)) {
    return {
      field: 'academicYear',
      message: 'Rok akademicki musi mieć format RRRR/RR i obejmować dwa kolejne lata, np. 2026/27.',
    };
  }
  for (const field of ['semester', 'degreeLevel', 'studyForm'] as const) {
    if (new RegExp(`\\b${field}\\b`).test(message)) {
      return { field, message: 'Wybierz wartość z listy.' };
    }
  }
  if (/\bdescription\b/.test(message)) {
    return { field: 'description', message: 'Opis może mieć maksymalnie 2000 znaków.' };
  }
  if (/\bcode\b/.test(message)) {
    return { field: 'code', message: 'Kod może mieć maksymalnie 64 znaki.' };
  }
  if (/\bname\b/.test(message)) {
    return { field: 'name', message: 'Podaj nazwę przedmiotu (maksymalnie 160 znaków).' };
  }
  return { field: null, message: 'Sprawdź poprawność danych w formularzu.' };
}

/** Polish message for a failed DELETE /api/courses/:id. */
export function deleteCourseErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0 || error.status === 401) return error.message;
    if (error.status === 403) return 'Możesz usuwać tylko przedmioty utworzone przez siebie.';
    if (error.status === 409) {
      return 'Nie można usunąć przedmiotu, do którego są przypisane grupy. Może to zrobić administrator.';
    }
    if (error.status === 404) return 'Przedmiot nie istnieje lub został już usunięty.';
    if (error.status === 400) return 'Nieprawidłowy identyfikator przedmiotu.';
  }
  return 'Nie udało się usunąć przedmiotu. Spróbuj ponownie.';
}

/** Polish message for a failed GET /api/courses. */
export function coursesLoadErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0 || error.status === 401) return error.message;
    if (error.status === 403) return 'Nie masz dostępu do listy przedmiotów.';
  }
  return 'Nie udało się pobrać listy przedmiotów. Spróbuj ponownie.';
}

/**
 * Groups of one course (GET /api/groups/catalog?courseId=), shown in the group form so a new
 * group gets a consistent name. Kept here instead of extending fetchGroupCatalog in groups.ts.
 */
export function fetchCourseGroups(
  courseId: string,
  signal?: AbortSignal,
): Promise<GroupCatalogItemDto[]> {
  return apiFetch<GroupCatalogItemDto[]>(
    `/api/groups/catalog?courseId=${encodeURIComponent(courseId)}`,
    { signal },
  );
}

/** Polish message for a failed GET /api/groups/catalog?courseId=. */
export function courseGroupsErrorMessage(error: unknown): string {
  if (error instanceof ApiError && (error.status === 0 || error.status === 401)) {
    return error.message;
  }
  return 'Nie udało się pobrać grup tego przedmiotu.';
}
