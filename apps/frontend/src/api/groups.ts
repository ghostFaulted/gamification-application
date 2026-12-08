import type {
  AwardPointsRequest,
  AwardPointsResponse,
  CourseDto,
  CreateGroupRequest,
  GroupCatalogItemDto,
  GroupDto,
  GroupStudentDto,
  GroupStudentPointsDto,
  GroupStudentsImportReport,
  StudentGroupPointsDto,
  UpdateGroupRequest,
} from '@gamification/shared';
import { ApiError, apiFetch, userFacingApiError } from './client';
import { ImportError, translateImportMessage } from './users';

/**
 * Groups visible to the signed-in user (GET /api/groups): a lecturer gets only their own
 * groups, an admin gets all of them. Throws ApiError (e.g. 403 for a student).
 */
export function fetchGroups(signal?: AbortSignal): Promise<GroupDto[]> {
  return apiFetch<GroupDto[]>('/api/groups', { signal });
}

/** All groups visible to a student (GET /api/groups/catalog); no roster or private data. */
export function fetchGroupCatalog(signal?: AbortSignal): Promise<GroupCatalogItemDto[]> {
  return apiFetch<GroupCatalogItemDto[]>('/api/groups/catalog', { signal });
}

/** One group (GET /api/groups/:id); 403 for someone else's group, 404 for a missing one. */
export function fetchGroup(groupId: string, signal?: AbortSignal): Promise<GroupDto> {
  return apiFetch<GroupDto>(`/api/groups/${encodeURIComponent(groupId)}`, { signal });
}

/** Students of a group (GET /api/groups/:id/students); same access rules as fetchGroup. */
export function fetchGroupStudents(
  groupId: string,
  signal?: AbortSignal,
): Promise<GroupStudentDto[]> {
  return apiFetch<GroupStudentDto[]>(`/api/groups/${encodeURIComponent(groupId)}/students`, {
    signal,
  }).then((students) =>
    students.map((student) => ({ ...student, pointsTotal: studentPointsTotal(student) })),
  );
}

/** Points total shown in the table; a missing or non-finite `pointsTotal` counts as 0. */
export function studentPointsTotal(student: Pick<GroupStudentDto, 'pointsTotal'>): number {
  return typeof student.pointsTotal === 'number' && Number.isFinite(student.pointsTotal)
    ? student.pointsTotal
    : 0;
}

/**
 * Totals and transaction history of every student in a group (GET /api/groups/:id/points).
 * Same access rules as fetchGroup; transactions are listed oldest first.
 */
export function fetchGroupPoints(
  groupId: string,
  signal?: AbortSignal,
): Promise<GroupStudentPointsDto[]> {
  return apiFetch<GroupStudentPointsDto[]>(`/api/groups/${encodeURIComponent(groupId)}/points`, {
    signal,
  });
}

/** The history row for one student, or null when they have no transactions in the snapshot. */
export function studentPointsEntry(
  entries: readonly GroupStudentPointsDto[],
  studentId: string,
): GroupStudentPointsDto | null {
  return entries.find((item) => item.studentId === studentId) ?? null;
}

/** Polish message for a failed history load (403/404/network, or a generic 5xx). */
export function pointsHistoryErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) return error.message;
    if (error.status === 400) return 'Nieprawidłowy adres grupy.';
    if (error.status === 403) return 'Nie masz uprawnień do historii punktów w tej grupie.';
    if (error.status === 404) return 'Nie znaleziono grupy.';
  }
  return userFacingApiError(error, 'Nie udało się wczytać historii punktów. Spróbuj ponownie.');
}

/**
 * Enrolled groups of the signed-in student with their points total and transaction history
 * (GET /api/student/points, SCRUM-125). Groups are ordered by course name, then group name;
 * transactions oldest first. Students only: 401 anonymous, 403 for lecturers and admins.
 */
export function fetchStudentPoints(signal?: AbortSignal): Promise<StudentGroupPointsDto[]> {
  return apiFetch<StudentGroupPointsDto[]>('/api/student/points', { signal });
}

/** Polish message for a failed load of the student's own points (403/network, or a generic 5xx). */
export function studentPointsErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) return error.message;
    if (error.status === 403) return 'Nie masz uprawnień do podglądu swoich punktów.';
  }
  return userFacingApiError(error, 'Nie udało się wczytać Twoich punktów. Spróbuj ponownie.');
}

/**
 * POST /api/groups/:groupId/students/:studentId/points.
 * 201 with the new transaction and `pointsTotal`; 400/403/404 or a network error throw ApiError.
 */
export function awardStudentPoints(
  groupId: string,
  studentId: string,
  body: AwardPointsRequest,
): Promise<AwardPointsResponse> {
  return apiFetch<AwardPointsResponse>(
    `/api/groups/${encodeURIComponent(groupId)}/students/${encodeURIComponent(studentId)}/points`,
    { method: 'POST', body },
  );
}

/** Polish message for a failed points award (400/403/404/network, or a generic 5xx). */
export function awardPointsErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) return error.message;
    if (error.status === 403) return 'Nie masz uprawnień, żeby przyznać punkty w tej grupie.';
    if (error.status === 404) return 'Nie znaleziono grupy lub studenta.';
    if (error.status === 400) {
      return 'Nie udało się przyznać punktów. Sprawdź dane i spróbuj ponownie.';
    }
  }
  return userFacingApiError(error, 'Nie udało się przyznać punktów. Spróbuj ponownie.');
}

/** Courses to choose from when creating a group (GET /api/courses). */
export function fetchCourses(signal?: AbortSignal): Promise<CourseDto[]> {
  return apiFetch<CourseDto[]>('/api/courses', { signal });
}

/** POST /api/groups; a lecturer always becomes the owner. 409 = name already used in the course. */
export function createGroup(body: CreateGroupRequest): Promise<GroupDto> {
  return apiFetch<GroupDto>('/api/groups', { method: 'POST', body });
}

/** PATCH /api/groups/:id; the course cannot be changed. 409 = name already used in the course. */
export function updateGroup(groupId: string, body: UpdateGroupRequest): Promise<GroupDto> {
  return apiFetch<GroupDto>(`/api/groups/${encodeURIComponent(groupId)}`, {
    method: 'PATCH',
    body,
  });
}

/** DELETE /api/groups/:id; 204 on success, 403 for someone else's group, 404 if missing. */
export function deleteGroup(groupId: string): Promise<void> {
  return apiFetch(`/api/groups/${encodeURIComponent(groupId)}`, { method: 'DELETE' });
}

/**
 * Removes a student from a group (DELETE /api/groups/:id/students/:studentId, SCRUM-120).
 * 204 on success; 404 when the group is missing or the student is not a member of it.
 * The student's account and awarded points stay in the database.
 */
export function removeGroupStudent(groupId: string, studentId: string): Promise<void> {
  return apiFetch(
    `/api/groups/${encodeURIComponent(groupId)}/students/${encodeURIComponent(studentId)}`,
    { method: 'DELETE' },
  );
}

/**
 * True for the 404 that DELETE /api/groups/:id/students/:studentId returns when the student is
 * not (or no longer) a member of the group. A 404 for a missing group is not matched.
 */
export function isStudentNotInGroupError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 404 &&
    /student is not a member of this group/i.test(error.message)
  );
}

/** Polish message for a failed removal of a student from a group (403/404/400, or a generic 5xx). */
export function removeStudentErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) return error.message;
    if (error.status === 403) return 'Nie masz dostępu do tej grupy.';
    if (error.status === 404) {
      return isStudentNotInGroupError(error)
        ? 'Student nie należy już do tej grupy.'
        : 'Grupa nie istnieje lub została usunięta.';
    }
    if (error.status === 400 && /must be a valid UUID/i.test(error.message)) {
      return 'Nieprawidłowy adres grupy lub studenta.';
    }
  }
  return userFacingApiError(error, 'Nie udało się wypisać studenta. Spróbuj ponownie.');
}

/** Polish message for a failed group deletion (403/404/400, or a generic 5xx). */
export function deleteGroupErrorMessage(error: unknown): string {
  if (
    error instanceof ApiError &&
    (error.status === 400 || error.status === 403 || error.status === 404)
  ) {
    return groupErrorMessage(error);
  }
  return userFacingApiError(error, 'Nie udało się usunąć grupy. Spróbuj ponownie.');
}

/** Polish message for a failed request about a single group (403/404/400 for a bad id). */
export function groupErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return 'Nie masz dostępu do tej grupy.';
    if (error.status === 404) return 'Grupa nie istnieje lub została usunięta.';
    // Not a bare /\bid\b/: Moodle import errors mention the "Numer ID" column.
    if (error.status === 400 && /id must be a valid UUID/i.test(error.message)) {
      return 'Nieprawidłowy adres grupy.';
    }
    return translateImportMessage(error.message);
  }
  return 'Wystąpił nieoczekiwany błąd. Spróbuj ponownie.';
}

/**
 * Sends the file to POST /api/groups/:id/students/import (SCRUM-75): creates missing student
 * accounts and adds them to the group. Throws ImportError with a Polish message.
 */
export async function importGroupStudents(
  groupId: string,
  file: File,
): Promise<GroupStudentsImportReport> {
  const body = new FormData();
  body.append('file', file);

  try {
    const report = await apiFetch<GroupStudentsImportReport>(
      `/api/groups/${encodeURIComponent(groupId)}/students/import`,
      { method: 'POST', body },
    );
    return {
      ...report,
      errors: report.errors.map((e) => ({ ...e, reason: translateImportMessage(e.reason) })),
    };
  } catch (error) {
    if (error instanceof ApiError) throw new ImportError(groupErrorMessage(error));
    throw error;
  }
}
