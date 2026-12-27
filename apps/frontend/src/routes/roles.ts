import type { Role } from '@gamification/shared';

/** Roles allowed to import students from CSV (same as RolesGuard on POST /api/users/import). */
export const IMPORT_ROLES: readonly Role[] = ['lecturer', 'admin'];

/** Start page of each role; the user lands here after signing in. */
export const ROLE_HOME: Record<Role, string> = {
  student: '/student',
  lecturer: '/lecturer',
  admin: '/admin',
};

/** Start page of the signed-in role, or /login when nobody is signed in. */
export function homePath(user: { role: Role } | null | undefined): string {
  return user ? ROLE_HOME[user.role] : '/login';
}

/** Group list (SCRUM-76). Lecturers land here after login; admins can open it too. */
export const GROUPS_LIST_PATH = '/lecturer';

/** Student catalog of all groups (SCRUM-105); also the student start page. */
export const STUDENT_GROUPS_PATH = '/student';

/** Rank progress and leaderboard of one of the student's groups (SCRUM-188). */
export function studentGroupPath(groupId: string): string {
  return `/student/groups/${encodeURIComponent(groupId)}`;
}

/** Group create/edit form routes (SCRUM-77). */
export const GROUP_NEW_PATH = '/lecturer/groups/new';

export function groupEditPath(groupId: string): string {
  return `/lecturer/groups/${encodeURIComponent(groupId)}/edit`;
}

/** CSV import into one group (POST /api/groups/:id/students/import, SCRUM-75). */
export function groupImportPath(groupId: string): string {
  return `/lecturer/groups/${encodeURIComponent(groupId)}/import`;
}

export const ROLE_LABELS: Record<Role, string> = {
  student: 'Student',
  lecturer: 'Prowadzący',
  admin: 'Administrator',
};

/** Roles allowed to open a group's details (same as @Auth on GET /api/groups/:id). */
export const GROUP_VIEW_ROLES: readonly Role[] = ['lecturer', 'admin'];

/** Path of the group view (SCRUM-78), e.g. for a link from the group list. */
export function groupPath(groupId: string): string {
  return `/lecturer/groups/${encodeURIComponent(groupId)}`;
}

/** Course management (SCRUM-117); same roles as @Auth on /api/courses. Students do not use it. */
export const COURSE_MANAGE_ROLES: readonly Role[] = ['lecturer', 'admin'];

export const COURSES_PATH = '/courses';
