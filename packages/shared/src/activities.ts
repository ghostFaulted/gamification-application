export const ACTIVITY_REWARD_TYPES = ['points', 'badge'] as const;
export type ActivityRewardType = (typeof ACTIVITY_REWARD_TYPES)[number];

/** Group activity returned by GET/POST/PATCH /api/groups/:id/activities. */
export interface GroupActivityDto {
  id: string;
  groupId: string;
  name: string;
  description: string | null;
  rewardType: ActivityRewardType;
  /** Positive base points when rewardType is 'points', otherwise null. */
  points: number | null;
  /** Non-empty badge name when rewardType is 'badge', otherwise null. */
  badgeName: string | null;
  /** Number of student awards linked to this activity (0 when none). */
  awardCount: number;
  createdAt: string;
  updatedAt: string;
}

/** Body of POST /api/groups/:id/activities (direct creation). */
export type CreateGroupActivityRequest = {
  name: string;
  description?: string | null;
} & (
  | { rewardType: 'points'; points: number; badgeName?: null }
  | { rewardType: 'badge'; badgeName: string; points?: null }
);

/** Body of POST /api/groups/:id/activities/from-template (copies template into group). */
export interface CreateGroupActivityFromTemplateRequest {
  templateId: string;
  /** Optional name override; defaults to the template name. */
  name?: string;
  /** Optional description override; defaults to the template description. */
  description?: string | null;
}

/** Body of PATCH /api/groups/:id/activities/:activityId. */
export interface UpdateGroupActivityRequest {
  name?: string;
  description?: string | null;
  rewardType?: ActivityRewardType;
  points?: number | null;
  badgeName?: string | null;
}

/** Reusable activity template returned by /api/activity-templates. */
export interface ActivityTemplateDto {
  id: string;
  name: string;
  description: string | null;
  rewardType: ActivityRewardType;
  points: number | null;
  badgeName: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Body of POST /api/activity-templates. */
export type CreateActivityTemplateRequest = {
  name: string;
  description?: string | null;
} & (
  | { rewardType: 'points'; points: number; badgeName?: null }
  | { rewardType: 'badge'; badgeName: string; points?: null }
);

/** Body of PATCH /api/activity-templates/:id. */
export interface UpdateActivityTemplateRequest {
  name?: string;
  description?: string | null;
  rewardType?: ActivityRewardType;
  points?: number | null;
  badgeName?: string | null;
}

/** Single student award record for a group activity (activity_awards). */
export interface ActivityAwardDto {
  id: string;
  activityId: string;
  studentId: string;
  studentLogin: string;
  /** Custom points overriding activity.points; null inherits the base points. */
  overridePoints: number | null;
  /** Effective points: COALESCE(overridePoints, activity.points), or null for badges. */
  effectivePoints: number | null;
  awardedBy: string | null;
  awardedByLogin: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Upper bound on studentIds in one bulk award request. */
export const MAX_BULK_ACTIVITY_AWARDS = 500;

/** Largest overridePoints value that fits activity_awards.override_points (numeric(10,2)). */
export const MAX_ACTIVITY_AWARD_OVERRIDE_POINTS = 99_999_999.99;

/**
 * Body of POST /api/groups/:id/activities/:activityId/awards: gives the same award to every
 * listed student.
 */
export interface BulkActivityAwardRequest {
  /** 1..MAX_BULK_ACTIVITY_AWARDS student ids; a repeated id counts once. */
  studentIds: string[];
  /**
   * Custom points for every listed student: 0..MAX_ACTIVITY_AWARD_OVERRIDE_POINTS, at most
   * 2 decimal places. Only for 'points' activities; omitted or null inherits the activity's
   * base points.
   */
  overridePoints?: number | null;
  /**
   * When true, students who already have this award get override_points, awarded_by and
   * updated_at replaced. When false or omitted, their award is left unchanged.
   */
  overwriteExisting?: boolean;
}

/**
 * Response body of POST /api/groups/:id/activities/:activityId/awards.
 * Logins keep request order; each student appears in at most one list.
 */
export interface BulkActivityAwardReport {
  /** Students who received a new award. */
  awardedLogins: string[];
  /** Students whose existing award was overwritten (overwriteExisting = true). */
  updatedLogins: string[];
  /** Students who already had the award and were left unchanged (overwriteExisting not set). */
  alreadyAwardedLogins: string[];
  /** Requested users who are not students of the group; nothing was awarded to them. */
  notInGroupLogins: string[];
}

/** Body of PATCH /api/groups/:id/activities/:activityId/awards/:studentId. */
export interface UpdateActivityAwardRequest {
  /** Same range as BulkActivityAwardRequest.overridePoints; null inherits the base points. */
  overridePoints: number | null;
}

/** How the student column of an activity results CSV identifies the student. */
export const ACTIVITY_STUDENT_IDENTIFIERS = ['login', 'email'] as const;
export type ActivityStudentIdentifier = (typeof ACTIVITY_STUDENT_IDENTIFIERS)[number];

/**
 * Text fields of the multipart body of POST /api/groups/:id/activities/:activityId/import,
 * sent next to the `file` part. Columns are named by their header (case-insensitive).
 */
export interface ActivityImportMappingFields {
  studentColumn: string;
  studentIdentifier: ActivityStudentIdentifier;
  resultColumn: string;
}

/** One row of an activity results CSV that was not imported, with the reason. */
export interface ActivityImportRowError {
  /** 1-based line in the file where the row ends; the header is line 1. */
  row: number;
  /** Student column value as written in the file; the login for result errors. */
  value: string;
  reason: string;
}

/**
 * Response body of POST /api/groups/:id/activities/:activityId/import.
 * `awarded`, `alreadyAwarded` and `invalid` are counts; logins keep file order.
 */
export interface ActivityImportReport {
  activityId: string;
  /** Students who received a new award. */
  awarded: number;
  awardedLogins: string[];
  /** Students who already had this award; it was left unchanged. */
  alreadyAwarded: number;
  alreadyAwardedLogins: string[];
  /** Logins (from the student column) that are not students of this group; nothing awarded. */
  notInGroupLogins: string[];
  /** Rows with a result but no award, e.g. empty, "-" or "nie"; not errors. */
  skipped: number;
  /** Number of rows in `errors`. */
  invalid: number;
  errors: ActivityImportRowError[];
}
