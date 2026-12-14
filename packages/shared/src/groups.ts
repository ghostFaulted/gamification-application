import type { UsersImportRowError } from './users-import.js';

export const COURSE_SEMESTERS = ['winter', 'summer'] as const;
export type CourseSemester = (typeof COURSE_SEMESTERS)[number];

export const DEGREE_LEVELS = ['bachelor', 'engineer', 'master', 'master_post_eng'] as const;
export type DegreeLevel = (typeof DEGREE_LEVELS)[number];

export const STUDY_FORMS = ['full_time', 'part_time'] as const;
export type StudyForm = (typeof STUDY_FORMS)[number];

export interface CourseDto {
  id: string;
  name: string;
  code: string | null;
  academicYear: string;
  semester: CourseSemester;
  degreeLevel: DegreeLevel;
  studyForm: StudyForm;
  description: string | null;
  createdBy: string | null;
  groupCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCourseRequest {
  name: string;
  code?: string | null;
  academicYear: string;
  semester: CourseSemester;
  degreeLevel: DegreeLevel;
  studyForm: StudyForm;
  description?: string | null;
}

export interface UpdateCourseRequest {
  name?: string;
  code?: string | null;
  academicYear?: string;
  semester?: CourseSemester;
  degreeLevel?: DegreeLevel;
  studyForm?: StudyForm;
  description?: string | null;
}

export interface GroupDto {
  id: string;
  courseId: string;
  courseName: string;
  courseCode: string | null;
  lecturerId: string;
  lecturerLogin: string;
  name: string;
  semester: string | null;
  description: string | null;
  studentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateGroupRequest {
  courseId: string;
  name: string;
  semester?: string | null;
  description?: string | null;
  /** Allowed only for admins; lecturers are always assigned as the owner. */
  lecturerId?: string;
}

export interface UpdateGroupRequest {
  name?: string;
  semester?: string | null;
  description?: string | null;
}

/** Response body of POST /api/groups/:id/students/import. Logins are lowercased, in file order. */
export interface GroupStudentsImportReport {
  /** Students added to the group by this import. */
  added: number;
  addedLogins: string[];
  /** Student accounts created by this import (all of them are also in `addedLogins`). */
  createdAccounts: number;
  createdLogins: string[];
  /** Students that were already in the group; nothing changed for them. */
  alreadyInGroup: number;
  alreadyInGroupLogins: string[];
  /** Lecturer or admin accounts listed in the file; they are never added as students. */
  notStudentLogins: string[];
  /** Extra occurrences of a login repeated in the file. */
  duplicatesInFile: number;
  /** Rows rejected by validation, listed in `errors`. */
  invalid: number;
  errors: UsersImportRowError[];
}

/** One student of a group, as returned by GET /api/groups/:id/students. */
export interface GroupStudentDto {
  /** User id of the student. */
  id: string;
  login: string;
  /** ISO timestamp of adding the student to the group. */
  assignedAt: string;
  /**
   * Manual point transactions plus activity awards (override or base points; badges add 0)
   * for this student in the group.
   * The API always sends it (0 when there are no awards). Optional only so older
   * clients/types without the field still compile; the frontend treats missing as 0.
   */
  pointsTotal?: number;
}

/** Read-only group overview visible to students (without roster or private data). */
export interface GroupCatalogItemDto {
  id: string;
  courseId: string;
  courseName: string;
  courseCode: string | null;
  name: string;
  semester: string | null;
  lecturerLogin: string;
}

/** Body of POST /api/groups/:id/students/:studentId/points. */
export interface AwardPointsRequest {
  /** Points delta; non-zero, at most 2 decimal places. Negative values correct earlier awards. */
  amount: number;
  comment?: string | null;
}

/** 201 response of POST /api/groups/:id/students/:studentId/points. */
export interface AwardPointsResponse {
  id: string;
  studentId: string;
  amount: number;
  comment: string | null;
  /** User id of the lecturer or admin who awarded the points. */
  awardedBy: string;
  createdAt: string;
  /** New total for this student in the group after applying `amount` (same as GroupStudentDto.pointsTotal). */
  pointsTotal: number;
}

/** Where a history row comes from: a manual point award or an activity award. */
export type PointHistorySource = 'manual' | 'activity';

/**
 * One history row from GET /api/groups/:id/points and GET /api/student/points (chronological).
 * Manual awards and activity awards share one list; amounts always add up to pointsTotal.
 */
export interface PointTransactionHistoryItem {
  /** point_transactions id for manual rows, activity_awards id for activity rows. */
  id: string;
  /** Manual delta; for activities override or base points, 0 for a badge. */
  amount: number;
  /** Always null for activity rows. */
  comment: string | null;
  /** Null if the awarding account was deleted. */
  awardedBy: string | null;
  /** Login of the awarding user; null if the account was deleted. */
  awardedByLogin: string | null;
  createdAt: string;
  /**
   * The API always sends source, activityId, activityName and badgeName. They are optional
   * only so older clients/types without them still compile; missing source means 'manual'.
   */
  source?: PointHistorySource;
  /** Null for manual rows. */
  activityId?: string | null;
  /** Null for manual rows. */
  activityName?: string | null;
  /** Set only for badge activities. */
  badgeName?: string | null;
}

/**
 * One student with total and transaction history in a group
 * (GET /api/groups/:id/points).
 */
export interface GroupStudentPointsDto {
  studentId: string;
  login: string;
  /** Manual transactions plus activity awards for this student in the group. */
  pointsTotal: number;
  /** Manual and activity awards, oldest first. */
  transactions: PointTransactionHistoryItem[];
}

/**
 * One enrolled group with total and transaction history for the signed-in student
 * (GET /api/student/points).
 */
export interface StudentGroupPointsDto {
  groupId: string;
  groupName: string;
  courseId: string;
  courseName: string;
  courseCode: string | null;
  semester: string | null;
  lecturerLogin: string;
  assignedAt: string;
  pointsTotal: number;
  transactions: PointTransactionHistoryItem[];
}
