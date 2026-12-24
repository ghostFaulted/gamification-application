import type { StudentProfileDto, UpdateStudentProfileRequest } from '@gamification/shared';
import { apiFetch } from './client';

const path = '/api/student/profile';

export function fetchStudentProfile(signal: AbortSignal) {
  return apiFetch<StudentProfileDto>(path, { signal });
}

export function updateStudentProfile(body: UpdateStudentProfileRequest) {
  return apiFetch<StudentProfileDto>(path, { method: 'PATCH', body });
}
