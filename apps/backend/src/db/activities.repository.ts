import type { ActivityRewardType } from '@gamification/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from './client.js';
import {
  activityAwards,
  activityTemplates,
  groupActivities,
  type ActivityTemplate,
  type GroupActivity,
} from './schema/index.js';
import type { AppDatabase } from './users.repository.js';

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
