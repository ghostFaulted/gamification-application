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

/** Upper bound on entries in one bulk award request. */
export const MAX_BULK_ACTIVITY_AWARDS = 500;

/** Largest overridePoints value that fits activity_awards.override_points (numeric(10,2)). */
export const MAX_ACTIVITY_AWARD_OVERRIDE_POINTS = 99_999_999.99;

/** One student in POST /api/groups/:id/activities/:activityId/awards. */
export interface BulkActivityAwardEntry {
  studentId: string;
  /**
   * Custom points for this student: 0..MAX_ACTIVITY_AWARD_OVERRIDE_POINTS, at most 2 decimal
   * places. Only for 'points' activities; omitted or null inherits the activity's base points.
   */
  overridePoints?: number | null;
}

/** Body of POST /api/groups/:id/activities/:activityId/awards. */
export interface BulkActivityAwardRequest {
  /** 1..MAX_BULK_ACTIVITY_AWARDS entries. */
  awards: BulkActivityAwardEntry[];
}

/**
 * Response body of POST /api/groups/:id/activities/:activityId/awards.
 * Student ids keep request order; each id appears in at most one list.
 */
export interface BulkActivityAwardReport {
  activityId: string;
  /** Awards created by this request. */
  awarded: ActivityAwardDto[];
  /** Students who already had an award for this activity; their award is left unchanged. */
  alreadyAwardedStudentIds: string[];
  /** Ids that are not students of the group; nothing was awarded to them. */
  notInGroupStudentIds: string[];
  /** Extra occurrences of a studentId repeated in the request (only the first one is used). */
  duplicatesCount: number;
}
