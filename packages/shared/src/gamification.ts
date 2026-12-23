/**
 * Predefined avatars a student can pick for the anonymous profile.
 * The id is stored in student_profiles.avatar_id (varchar(32)), so every id must stay within
 * AVATAR_ID_MAX_LENGTH. The frontend maps each id to its SVG; the backend accepts only these ids.
 */
export const AVATAR_IDS = [
  'fox',
  'owl',
  'cat',
  'panda',
  'penguin',
  'koala',
  'robot',
  'rocket',
  'wizard',
  'knight',
  'dragon',
  'unicorn',
] as const;
export type AvatarId = (typeof AVATAR_IDS)[number];

/** Length of student_profiles.avatar_id; no avatar id may be longer. */
export const AVATAR_ID_MAX_LENGTH = 32;

/** Nickname length limits in characters, after trimming (min matches the DB check constraint). */
export const NICKNAME_MIN_LENGTH = 3;
export const NICKNAME_MAX_LENGTH = 32;

/**
 * Allowed nickname characters: letters (also Polish ones), digits, "_", "-" and "." in words
 * separated by single spaces. Rules out leading/trailing and repeated whitespace, tabs, newlines
 * and any other symbols. Check the length separately (NICKNAME_MIN_LENGTH..NICKNAME_MAX_LENGTH).
 */
export const NICKNAME_PATTERN = /^[\p{L}\p{N}_.-]+(?: [\p{L}\p{N}_.-]+)*$/u;

export function isAvatarId(value: unknown): value is AvatarId {
  return typeof value === 'string' && (AVATAR_IDS as readonly string[]).includes(value);
}

/**
 * Anonymous profile of a student: response body of GET /api/student/profile and
 * PATCH /api/student/profile.
 */
export interface StudentProfileDto {
  /** Null until the student sets one; masking as "Student #N" happens in the group context. */
  nickname: string | null;
  /** Null until the student picks an avatar. */
  avatarId: AvatarId | null;
}

/**
 * Body of PATCH /api/student/profile. Send at least one field; omitted fields stay unchanged.
 * A nickname already used by another student (case-insensitive) is rejected with 409 Conflict.
 */
export interface UpdateStudentProfileRequest {
  /** NICKNAME_MIN_LENGTH..NICKNAME_MAX_LENGTH characters, matching NICKNAME_PATTERN. */
  nickname?: string;
  avatarId?: AvatarId;
}

/** Rank name length in characters after trimming. */
export const GROUP_RANK_NAME_MIN_LENGTH = 1;
export const GROUP_RANK_NAME_MAX_LENGTH = 120;

/** Optional didactic description length in characters after trimming. */
export const GROUP_RANK_DESCRIPTION_MAX_LENGTH = 1000;

/** Rank returned by GET/POST/PATCH /api/groups/:id/ranks. */
export interface GroupRankDto {
  id: string;
  groupId: string;
  name: string;
  /** Threshold in points; unique within the group, at most 2 decimal places. */
  minPoints: number;
  didacticDescription: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Body of POST /api/groups/:id/ranks. Duplicate minPoints in the same group is 409. */
export interface CreateGroupRankRequest {
  name: string;
  minPoints: number;
  didacticDescription?: string | null;
}

/** Body of PATCH /api/groups/:id/ranks/:rankId. Omitted fields stay unchanged. */
export interface UpdateGroupRankRequest {
  name?: string;
  minPoints?: number;
  didacticDescription?: string | null;
}

/** Rank snapshot shown in student progress: name, threshold and didactic description. */
export interface GroupRankProgressDto {
  name: string;
  minPoints: number;
  didacticDescription: string | null;
}

/** One anonymous leaderboard row. Never includes another student's login or id. */
export interface GroupLeaderboardEntryDto {
  position: number;
  /** Nickname when set; otherwise `Student #N` with N from assignment order. */
  displayName: string;
  avatarId: AvatarId | null;
  pointsTotal: number;
  rankName: string | null;
  isMe: boolean;
}

/** Response of GET /api/student/groups/:id/progress. */
export interface StudentGroupProgressDto {
  pointsTotal: number;
  currentRank: GroupRankProgressDto | null;
  nextRank: GroupRankProgressDto | null;
  /** Points still needed for nextRank; null when there is no next rank. */
  pointsToNextRank: number | null;
  ranks: GroupRankProgressDto[];
  leaderboard: GroupLeaderboardEntryDto[];
}
