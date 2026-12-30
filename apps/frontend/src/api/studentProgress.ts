import type { StudentGroupProgressDto } from '@gamification/shared';
import { apiFetch } from './client';

/**
 * Rank progress and anonymous leaderboard of the signed-in student in one group
 * (GET /api/student/groups/:id/progress, SCRUM-187). 403 when the student is not in the group,
 * also when the group does not exist; 400 for a malformed id.
 */
export function fetchStudentGroupProgress(
  groupId: string,
  signal?: AbortSignal,
): Promise<StudentGroupProgressDto> {
  return apiFetch<StudentGroupProgressDto>(
    `/api/student/groups/${encodeURIComponent(groupId)}/progress`,
    { signal },
  );
}
