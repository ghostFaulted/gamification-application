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
