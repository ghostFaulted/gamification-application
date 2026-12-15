import type { ActivityRewardType } from '@gamification/shared';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from './client.js';
import {
  activityAwards,
  activityTemplates,
  groupActivities,
  groupStudents,
  users,
  type ActivityTemplate,
  type GroupActivity,
} from './schema/index.js';
import type { AppDatabase } from './users.repository.js';

type QueryExecutor = Pick<AppDatabase, 'select'>;

export interface GroupActivityRecord extends GroupActivity {
  awardCount: number;
}

export type ActivityTemplateRecord = ActivityTemplate;

export interface CreateGroupActivityData {
  groupId: string;
  name: string;
  description: string | null;
  rewardType: ActivityRewardType;
  points: number | null;
  badgeName: string | null;
}

export interface UpdateGroupActivityData {
  name?: string;
  description?: string | null;
  rewardType?: ActivityRewardType;
  points?: number | null;
  badgeName?: string | null;
}

export interface CreateActivityFromTemplateData {
  groupId: string;
  templateId: string;
  name?: string;
  description?: string | null;
}

export interface CreateActivityTemplateData {
  name: string;
  description: string | null;
  rewardType: ActivityRewardType;
  points: number | null;
  badgeName: string | null;
  createdBy: string | null;
}

export interface UpdateActivityTemplateData {
  name?: string;
  description?: string | null;
  rewardType?: ActivityRewardType;
  points?: number | null;
  badgeName?: string | null;
}

export interface ResolvedRewardFields {
  rewardType: ActivityRewardType;
  points: number | null;
  badgeName: string | null;
}

export class ActivityHasAwardsError extends Error {
  constructor() {
    super('Cannot change rewardType of an activity that already has awards');
    this.name = 'ActivityHasAwardsError';
  }
}

export class InvalidActivityRewardPatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidActivityRewardPatchError';
  }
}

export class ActivityNotFoundError extends Error {
  constructor() {
    super('Activity not found');
    this.name = 'ActivityNotFoundError';
  }
}

export class ActivityAwardNotFoundError extends Error {
  constructor() {
    super('Activity award not found');
    this.name = 'ActivityAwardNotFoundError';
  }
}

export class BadgeActivityOverridePointsError extends Error {
  constructor() {
    super('overridePoints must be null for a badge activity');
    this.name = 'BadgeActivityOverridePointsError';
  }
}

export class ActivityRewardTypeChangedError extends Error {
  constructor() {
    super('Activity reward type changed during the import. Upload the file again');
    this.name = 'ActivityRewardTypeChangedError';
  }
}

export class UnknownStudentIdsError extends Error {
  constructor(readonly studentIds: string[]) {
    super(`Unknown student ids: ${studentIds.join(', ')}`);
    this.name = 'UnknownStudentIdsError';
  }
}

export interface BulkAwardActivityData {
  groupId: string;
  activityId: string;
  /** Deduplicated, lowercased ids in request order. */
  studentIds: string[];
  overridePoints: number | null;
  overwriteExisting: boolean;
  awardedBy: string;
}

export interface BulkAwardActivityResult {
  awardedLogins: string[];
  updatedLogins: string[];
  alreadyAwardedLogins: string[];
  notInGroupLogins: string[];
}

export interface UpdateActivityAwardData {
  groupId: string;
  activityId: string;
  studentId: string;
  overridePoints: number | null;
  awardedBy: string;
}

export interface ActivityAwardRecord {
  id: string;
  activityId: string;
  studentId: string;
  studentLogin: string;
  overridePoints: number | null;
  effectivePoints: number | null;
  awardedBy: string | null;
  awardedByLogin: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export function resolveActivityRewardUpdate(
  existing: {
    rewardType: ActivityRewardType;
    points: number | null;
    badgeName: string | null;
  },
  input: {
    rewardType?: ActivityRewardType;
    points?: number | null;
    badgeName?: string | null;
  },
): ResolvedRewardFields {
  const nextType = input.rewardType ?? existing.rewardType;

  if (nextType === 'points') {
    if (input.badgeName !== undefined && input.badgeName !== null) {
      throw new InvalidActivityRewardPatchError('badgeName must be null when rewardType is points');
    }
    let nextPoints: number;
    if (input.points === null) {
      throw new InvalidActivityRewardPatchError(
        'points must be a positive number when rewardType is points',
      );
    }
    if (input.points !== undefined) {
      nextPoints = input.points;
    } else if (existing.rewardType === 'points' && existing.points !== null) {
      nextPoints = Number(existing.points);
    } else {
      throw new InvalidActivityRewardPatchError(
        'points is required when switching rewardType to points',
      );
    }
    return { rewardType: 'points', points: nextPoints, badgeName: null };
  }

  if (input.points !== undefined && input.points !== null) {
    throw new InvalidActivityRewardPatchError('points must be null when rewardType is badge');
  }
  let nextBadgeName: string;
  if (input.badgeName === null) {
    throw new InvalidActivityRewardPatchError(
      'badgeName must not be empty when rewardType is badge',
    );
  }
  if (input.badgeName !== undefined) {
    nextBadgeName = input.badgeName;
  } else if (existing.rewardType === 'badge' && existing.badgeName !== null) {
    nextBadgeName = existing.badgeName;
  } else {
    throw new InvalidActivityRewardPatchError(
      'badgeName is required when switching rewardType to badge',
    );
  }
  return { rewardType: 'badge', points: null, badgeName: nextBadgeName };
}

function hydrateActivity(row: GroupActivity, awardCount: number): GroupActivityRecord {
  return {
    ...row,
    points: row.points !== null ? Number(row.points) : null,
    awardCount,
  };
}

function hydrateTemplate(row: ActivityTemplate): ActivityTemplateRecord {
  return {
    ...row,
    points: row.points !== null ? Number(row.points) : null,
  };
}

export async function findGroupActivities(
  groupId: string,
  database: AppDatabase = db,
): Promise<GroupActivityRecord[]> {
  const rows = await database
    .select({
      id: groupActivities.id,
      groupId: groupActivities.groupId,
      name: groupActivities.name,
      description: groupActivities.description,
      rewardType: groupActivities.rewardType,
      points: groupActivities.points,
      badgeName: groupActivities.badgeName,
      createdAt: groupActivities.createdAt,
      updatedAt: groupActivities.updatedAt,
      awardCount: sql<number>`count(${activityAwards.id})::int`,
    })
    .from(groupActivities)
    .leftJoin(activityAwards, eq(groupActivities.id, activityAwards.activityId))
    .where(eq(groupActivities.groupId, groupId))
    .groupBy(groupActivities.id)
    .orderBy(asc(groupActivities.createdAt), asc(groupActivities.id));

  return rows.map((row) => ({
    ...row,
    points: row.points !== null ? Number(row.points) : null,
  }));
}

export async function createGroupActivity(
  data: CreateGroupActivityData,
  database: AppDatabase = db,
): Promise<GroupActivityRecord> {
  const [created] = await database
    .insert(groupActivities)
    .values({
      groupId: data.groupId,
      name: data.name,
      description: data.description,
      rewardType: data.rewardType,
      points: data.points,
      badgeName: data.badgeName,
    })
    .returning();

  return hydrateActivity(created, 0);
}

export async function updateGroupActivity(
  groupId: string,
  activityId: string,
  data: UpdateGroupActivityData,
  database: AppDatabase = db,
): Promise<GroupActivityRecord | null> {
  return database.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(groupActivities)
      .where(and(eq(groupActivities.id, activityId), eq(groupActivities.groupId, groupId)))
      .for('update');
    if (!existing) {
      return null;
    }

    const [countRow] = await tx
      .select({ awardCount: sql<number>`count(${activityAwards.id})::int` })
      .from(activityAwards)
      .where(eq(activityAwards.activityId, activityId));
    const awardCount = countRow?.awardCount ?? 0;

    if (
      data.rewardType !== undefined &&
      data.rewardType !== existing.rewardType &&
      awardCount > 0
    ) {
      throw new ActivityHasAwardsError();
    }

    const resolved = resolveActivityRewardUpdate(existing, data);

    const [updated] = await tx
      .update(groupActivities)
      .set({
        name: data.name ?? existing.name,
        description: data.description !== undefined ? data.description : existing.description,
        rewardType: resolved.rewardType,
        points: resolved.points,
        badgeName: resolved.badgeName,
        updatedAt: new Date(),
      })
      .where(eq(groupActivities.id, activityId))
      .returning();

    return hydrateActivity(updated, awardCount);
  });
}

export async function deleteGroupActivity(
  groupId: string,
  activityId: string,
  database: AppDatabase = db,
): Promise<boolean> {
  const rows = await database
    .delete(groupActivities)
    .where(and(eq(groupActivities.id, activityId), eq(groupActivities.groupId, groupId)))
    .returning({ id: groupActivities.id });
  return rows.length > 0;
}

/**
 * Locks the activity row FOR SHARE so its rewardType cannot change (updateGroupActivity takes
 * FOR UPDATE) while awards are written in the same transaction.
 */
async function lockGroupActivity(
  executor: QueryExecutor,
  groupId: string,
  activityId: string,
): Promise<{ rewardType: ActivityRewardType }> {
  const [activity] = await executor
    .select({ rewardType: groupActivities.rewardType })
    .from(groupActivities)
    .where(and(eq(groupActivities.id, activityId), eq(groupActivities.groupId, groupId)))
    .for('share');
  if (!activity) {
    throw new ActivityNotFoundError();
  }
  return activity;
}

async function findActivityAward(
  executor: QueryExecutor,
  activityId: string,
  studentId: string,
): Promise<ActivityAwardRecord | null> {
  const students = alias(users, 'award_students');
  const awardedByUsers = alias(users, 'awarded_by_users');
  const [row] = await executor
    .select({
      id: activityAwards.id,
      activityId: activityAwards.activityId,
      studentId: activityAwards.studentId,
      studentLogin: students.login,
      overridePoints: activityAwards.overridePoints,
      activityPoints: groupActivities.points,
      awardedBy: activityAwards.awardedBy,
      awardedByLogin: awardedByUsers.login,
      createdAt: activityAwards.createdAt,
      updatedAt: activityAwards.updatedAt,
    })
    .from(activityAwards)
    .innerJoin(students, eq(activityAwards.studentId, students.id))
    .innerJoin(groupActivities, eq(activityAwards.activityId, groupActivities.id))
    .leftJoin(awardedByUsers, eq(activityAwards.awardedBy, awardedByUsers.id))
    .where(and(eq(activityAwards.activityId, activityId), eq(activityAwards.studentId, studentId)))
    .limit(1);
  if (!row) {
    return null;
  }
  const { activityPoints, ...award } = row;
  const overridePoints = award.overridePoints !== null ? Number(award.overridePoints) : null;
  const basePoints = activityPoints !== null ? Number(activityPoints) : null;
  return { ...award, overridePoints, effectivePoints: overridePoints ?? basePoints };
}

/**
 * Awards of one activity of the group, ordered by student login. Throws ActivityNotFoundError
 * when the activity does not exist or belongs to another group.
 */
export async function findActivityAwards(
  groupId: string,
  activityId: string,
  database: AppDatabase = db,
): Promise<ActivityAwardRecord[]> {
  const [activity] = await database
    .select({ id: groupActivities.id, points: groupActivities.points })
    .from(groupActivities)
    .where(and(eq(groupActivities.id, activityId), eq(groupActivities.groupId, groupId)))
    .limit(1);
  if (!activity) {
    throw new ActivityNotFoundError();
  }
  const basePoints = activity.points !== null ? Number(activity.points) : null;

  const students = alias(users, 'award_students');
  const awardedByUsers = alias(users, 'awarded_by_users');
  const rows = await database
    .select({
      id: activityAwards.id,
      activityId: activityAwards.activityId,
      studentId: activityAwards.studentId,
      studentLogin: students.login,
      overridePoints: activityAwards.overridePoints,
      awardedBy: activityAwards.awardedBy,
      awardedByLogin: awardedByUsers.login,
      createdAt: activityAwards.createdAt,
      updatedAt: activityAwards.updatedAt,
    })
    .from(activityAwards)
    .innerJoin(students, eq(activityAwards.studentId, students.id))
    .leftJoin(awardedByUsers, eq(activityAwards.awardedBy, awardedByUsers.id))
    .where(eq(activityAwards.activityId, activityId))
    .orderBy(asc(students.login), asc(activityAwards.id));

  return rows.map((row) => {
    const overridePoints = row.overridePoints !== null ? Number(row.overridePoints) : null;
    return { ...row, overridePoints, effectivePoints: overridePoints ?? basePoints };
  });
}

/**
 * Gives one award to many students. Existing awards are skipped, or overwritten
 * (override_points, awarded_by, updated_at) when overwriteExisting is set.
 */
export async function bulkAwardActivity(
  data: BulkAwardActivityData,
  database: AppDatabase = db,
): Promise<BulkAwardActivityResult> {
  return database.transaction(async (tx) => {
    const activity = await lockGroupActivity(tx, data.groupId, data.activityId);
    if (activity.rewardType === 'badge' && data.overridePoints !== null) {
      throw new BadgeActivityOverridePointsError();
    }

    const found = await tx
      .select({ id: users.id, login: users.login })
      .from(users)
      .where(inArray(users.id, data.studentIds));
    const loginById = new Map(found.map((row) => [row.id, row.login]));
    const unknownIds = data.studentIds.filter((id) => !loginById.has(id));
    if (unknownIds.length > 0) {
      throw new UnknownStudentIdsError(unknownIds);
    }

    // FOR SHARE keeps a concurrent removal from the group from slipping past this check.
    const memberRows = await tx
      .select({ studentId: groupStudents.studentId })
      .from(groupStudents)
      .where(
        and(
          eq(groupStudents.groupId, data.groupId),
          inArray(groupStudents.studentId, data.studentIds),
        ),
      )
      .for('share');
    const memberIds = new Set(memberRows.map((row) => row.studentId));
    const members = data.studentIds.filter((id) => memberIds.has(id));

    const inserted = new Set<string>();
    const updated = new Set<string>();
    if (members.length > 0) {
      // Sorted, not request order: overlapping concurrent requests then lock rows in the same
      // order and wait on each other instead of deadlocking (40P01).
      const values = [...members].sort().map((studentId) => ({
        activityId: data.activityId,
        studentId,
        awardedBy: data.awardedBy,
        overridePoints: data.overridePoints,
      }));
      const insert = tx.insert(activityAwards).values(values);
      if (data.overwriteExisting) {
        const rows = await insert
          .onConflictDoUpdate({
            target: [activityAwards.activityId, activityAwards.studentId],
            set: {
              overridePoints: data.overridePoints,
              awardedBy: data.awardedBy,
              updatedAt: new Date(),
            },
          })
          // xmax = 0 only for rows this statement inserted; updated rows carry our xid.
          .returning({ studentId: activityAwards.studentId, isNew: sql<boolean>`(xmax = 0)` });
        for (const row of rows) {
          (row.isNew ? inserted : updated).add(row.studentId);
        }
      } else {
        const rows = await insert
          .onConflictDoNothing({ target: [activityAwards.activityId, activityAwards.studentId] })
          .returning({ studentId: activityAwards.studentId });
        for (const row of rows) {
          inserted.add(row.studentId);
        }
      }
    }

    const loginsOf = (ids: string[]) => ids.map((id) => loginById.get(id)!);
    return {
      awardedLogins: loginsOf(members.filter((id) => inserted.has(id))),
      updatedLogins: loginsOf(members.filter((id) => updated.has(id))),
      alreadyAwardedLogins: loginsOf(members.filter((id) => !inserted.has(id) && !updated.has(id))),
      notInGroupLogins: loginsOf(data.studentIds.filter((id) => !memberIds.has(id))),
    };
  });
}

/** Changes override_points of one award; awarded_by becomes the editing user. */
export async function updateActivityAward(
  data: UpdateActivityAwardData,
  database: AppDatabase = db,
): Promise<ActivityAwardRecord> {
  return database.transaction(async (tx) => {
    const activity = await lockGroupActivity(tx, data.groupId, data.activityId);
    if (activity.rewardType === 'badge' && data.overridePoints !== null) {
      throw new BadgeActivityOverridePointsError();
    }

    const rows = await tx
      .update(activityAwards)
      .set({
        overridePoints: data.overridePoints,
        awardedBy: data.awardedBy,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(activityAwards.activityId, data.activityId),
          eq(activityAwards.studentId, data.studentId),
        ),
      )
      .returning({ id: activityAwards.id });
    if (rows.length === 0) {
      throw new ActivityAwardNotFoundError();
    }

    const award = await findActivityAward(tx, data.activityId, data.studentId);
    if (!award) {
      throw new ActivityAwardNotFoundError();
    }
    return award;
  });
}

export async function deleteActivityAward(
  groupId: string,
  activityId: string,
  studentId: string,
  database: AppDatabase = db,
): Promise<void> {
  await database.transaction(async (tx) => {
    await lockGroupActivity(tx, groupId, activityId);
    const rows = await tx
      .delete(activityAwards)
      .where(
        and(eq(activityAwards.activityId, activityId), eq(activityAwards.studentId, studentId)),
      )
      .returning({ id: activityAwards.id });
    if (rows.length === 0) {
      throw new ActivityAwardNotFoundError();
    }
  });
}

export async function findActivityTemplates(
  createdBy?: string,
  database: AppDatabase = db,
): Promise<ActivityTemplateRecord[]> {
  const rows = await database
    .select()
    .from(activityTemplates)
    .where(createdBy !== undefined ? eq(activityTemplates.createdBy, createdBy) : undefined)
    .orderBy(asc(activityTemplates.name), asc(activityTemplates.createdAt));

  return rows.map(hydrateTemplate);
}

export async function findActivityTemplateById(
  id: string,
  database: AppDatabase = db,
): Promise<ActivityTemplateRecord | null> {
  const [row] = await database
    .select()
    .from(activityTemplates)
    .where(eq(activityTemplates.id, id))
    .limit(1);

  return row ? hydrateTemplate(row) : null;
}

export async function createActivityTemplate(
  data: CreateActivityTemplateData,
  database: AppDatabase = db,
): Promise<ActivityTemplateRecord> {
  const [created] = await database
    .insert(activityTemplates)
    .values({
      name: data.name,
      description: data.description,
      rewardType: data.rewardType,
      points: data.points,
      badgeName: data.badgeName,
      createdBy: data.createdBy,
    })
    .returning();

  return hydrateTemplate(created);
}

export async function updateActivityTemplate(
  id: string,
  data: UpdateActivityTemplateData,
  database: AppDatabase = db,
): Promise<ActivityTemplateRecord | null> {
  return database.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(activityTemplates)
      .where(eq(activityTemplates.id, id))
      .for('update');
    if (!existing) {
      return null;
    }

    const resolved = resolveActivityRewardUpdate(existing, data);

    const [updated] = await tx
      .update(activityTemplates)
      .set({
        name: data.name ?? existing.name,
        description: data.description !== undefined ? data.description : existing.description,
        rewardType: resolved.rewardType,
        points: resolved.points,
        badgeName: resolved.badgeName,
        updatedAt: new Date(),
      })
      .where(eq(activityTemplates.id, id))
      .returning();

    return hydrateTemplate(updated);
  });
}

export async function deleteActivityTemplate(
  id: string,
  database: AppDatabase = db,
): Promise<boolean> {
  const rows = await database
    .delete(activityTemplates)
    .where(eq(activityTemplates.id, id))
    .returning({ id: activityTemplates.id });
  return rows.length > 0;
}

/** One student of an activity results import and the points written for them. */
export interface ImportActivityAwardEntry {
  login: string;
  /** Points from the file for a 'points' activity; null for a badge. */
  points: number | null;
}

export interface ImportActivityAwardsData {
  groupId: string;
  activityId: string;
  /** Unique logins (lowercased) in file order. */
  entries: ImportActivityAwardEntry[];
  awardedBy: string;
  /** Reward type the results were interpreted for; a different current type rejects the import. */
  rewardType: ActivityRewardType;
}

export interface ImportActivityAwardsResult {
  awardedLogins: string[];
  alreadyAwardedLogins: string[];
  /** Logins without an account, of a non-student account, or of a student not in the group. */
  notInGroupLogins: string[];
}

/**
 * Rows per statement in the import. The INSERT binds 4 parameters per row and the lookups one
 * per login, so 5000 keeps every statement far below PostgreSQL's limit of 65535 parameters.
 */
const IMPORT_BATCH_SIZE = 5000;

function batches<T>(items: readonly T[]): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < items.length; start += IMPORT_BATCH_SIZE) {
    result.push(items.slice(start, start + IMPORT_BATCH_SIZE));
  }
  return result;
}

/**
 * Awards imported results (SCRUM-147) in one transaction. Existing awards are never changed
 * (ON CONFLICT DO NOTHING). For a 'points' activity a result equal to the current base points
 * is stored as override_points = NULL, any other result as that value.
 */
export async function importActivityAwards(
  data: ImportActivityAwardsData,
  database: AppDatabase = db,
): Promise<ImportActivityAwardsResult> {
  return database.transaction(async (tx) => {
    const [activity] = await tx
      .select({ rewardType: groupActivities.rewardType, points: groupActivities.points })
      .from(groupActivities)
      .where(
        and(eq(groupActivities.id, data.activityId), eq(groupActivities.groupId, data.groupId)),
      )
      // FOR SHARE conflicts with the FOR UPDATE of a concurrent edit, so the base points
      // compared below cannot change before the awards are written.
      .for('share');
    if (!activity) {
      throw new ActivityNotFoundError();
    }
    // The results were interpreted for data.rewardType before this lock was taken; a concurrent
    // edit may have switched the type (possible while the activity had no awards).
    if (activity.rewardType !== data.rewardType) {
      throw new ActivityRewardTypeChangedError();
    }
    const basePoints = activity.points !== null ? Number(activity.points) : null;

    const logins = data.entries.map((entry) => entry.login);
    const accounts: Array<{ id: string; login: string; role: string }> = [];
    for (const batch of batches(logins)) {
      accounts.push(
        ...(await tx
          .select({ id: users.id, login: users.login, role: users.role })
          .from(users)
          .where(inArray(sql`lower(${users.login})`, batch))),
      );
    }
    const studentByLogin = new Map(
      accounts.filter((row) => row.role === 'student').map((row) => [row.login.toLowerCase(), row]),
    );

    const studentIds = [...studentByLogin.values()].map((row) => row.id);
    const memberRows: Array<{ studentId: string }> = [];
    for (const batch of batches(studentIds)) {
      memberRows.push(
        ...(await tx
          .select({ studentId: groupStudents.studentId })
          .from(groupStudents)
          .where(
            and(eq(groupStudents.groupId, data.groupId), inArray(groupStudents.studentId, batch)),
          )
          .for('share')),
      );
    }
    const memberIds = new Set(memberRows.map((row) => row.studentId));

    const result: ImportActivityAwardsResult = {
      awardedLogins: [],
      alreadyAwardedLogins: [],
      notInGroupLogins: [],
    };
    const candidates: Array<{ login: string; studentId: string; overridePoints: number | null }> =
      [];
    for (const entry of data.entries) {
      const student = studentByLogin.get(entry.login);
      if (!student || !memberIds.has(student.id)) {
        result.notInGroupLogins.push(entry.login);
        continue;
      }
      const overridePoints =
        activity.rewardType === 'badge' || entry.points === null || entry.points === basePoints
          ? null
          : entry.points;
      candidates.push({ login: entry.login, studentId: student.id, overridePoints });
    }

    const inserted = new Set<string>();
    if (candidates.length > 0) {
      // Sorted like bulkAwardActivity, so overlapping concurrent awards lock rows in one order.
      const values = [...candidates]
        .sort((a, b) => (a.studentId < b.studentId ? -1 : a.studentId > b.studentId ? 1 : 0))
        .map((candidate) => ({
          activityId: data.activityId,
          studentId: candidate.studentId,
          awardedBy: data.awardedBy,
          overridePoints: candidate.overridePoints,
        }));
      // Batches follow the global student id order, so concurrent awards still lock in one order.
      for (const batch of batches(values)) {
        const rows = await tx
          .insert(activityAwards)
          .values(batch)
          .onConflictDoNothing({ target: [activityAwards.activityId, activityAwards.studentId] })
          .returning({ studentId: activityAwards.studentId });
        for (const row of rows) inserted.add(row.studentId);
      }
    }

    for (const candidate of candidates) {
      (inserted.has(candidate.studentId) ? result.awardedLogins : result.alreadyAwardedLogins).push(
        candidate.login,
      );
    }
    return result;
  });
}
