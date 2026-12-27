import { Injectable } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from './client.js';
import { pointsTotalsCte } from './groups.repository.js';
import {
  groupRanks,
  groupStudents,
  studentProfiles,
  type GroupRank,
  type StudentProfile,
} from './schema/index.js';
import type { AppDatabase } from './users.repository.js';

export const STUDENT_PROFILE_NICKNAME_UNIQUE = 'student_profiles_nickname_unique';
export const GROUP_RANKS_MIN_POINTS_UNIQUE = 'group_ranks_group_min_points_unique';

export type StudentProfileRecord = StudentProfile;
export type GroupRankRecord = GroupRank;

/** Omitted fields stay unchanged on update and stay null when the profile row is created. */
export interface UpsertStudentProfileData {
  nickname?: string;
  avatarId?: string;
}

export interface CreateGroupRankData {
  groupId: string;
  name: string;
  minPoints: number;
  didacticDescription: string | null;
}

export interface UpdateGroupRankData {
  name?: string;
  minPoints?: number;
  didacticDescription?: string | null;
}

/** Internal leaderboard row. studentId is used only to mark isMe and to break ties. */
export interface GroupProgressMemberRecord {
  studentId: string;
  assignedAt: Date;
  displayNumber: number;
  nickname: string | null;
  avatarId: string | null;
  pointsTotal: number;
}

export class DuplicateStudentNicknameError extends Error {
  constructor() {
    super('Ten pseudonim jest już zajęty.');
    this.name = 'DuplicateStudentNicknameError';
  }
}

export class DuplicateGroupRankMinPointsError extends Error {
  constructor() {
    super('Ranga z tym progiem punktowym już istnieje.');
    this.name = 'DuplicateGroupRankMinPointsError';
  }
}

interface PgErrorShape {
  code?: unknown;
  constraint?: unknown;
  cause?: unknown;
}

function extractPgError(error: unknown): { code?: string; constraint?: string } {
  if (!error || typeof error !== 'object') {
    return {};
  }
  const current = error as PgErrorShape;
  if (typeof current.code === 'string') {
    return {
      code: current.code,
      constraint: typeof current.constraint === 'string' ? current.constraint : undefined,
    };
  }
  if (current.cause && typeof current.cause === 'object') {
    const cause = current.cause as PgErrorShape;
    if (typeof cause.code === 'string') {
      return {
        code: cause.code,
        constraint: typeof cause.constraint === 'string' ? cause.constraint : undefined,
      };
    }
  }
  return {};
}

function rethrowRankWriteError(error: unknown): never {
  const pgError = extractPgError(error);
  if (pgError.code === '23505' && pgError.constraint === GROUP_RANKS_MIN_POINTS_UNIQUE) {
    throw new DuplicateGroupRankMinPointsError();
  }
  throw error;
}

export async function findStudentProfileByUserId(
  userId: string,
  database: AppDatabase = db,
): Promise<StudentProfileRecord | null> {
  const [row] = await database
    .select()
    .from(studentProfiles)
    .where(eq(studentProfiles.userId, userId))
    .limit(1);

  return row ?? null;
}

export async function upsertStudentProfile(
  userId: string,
  data: UpsertStudentProfileData,
  database: AppDatabase = db,
): Promise<StudentProfileRecord> {
  const updatedAt = new Date();
  const patch: { updatedAt: Date; nickname?: string; avatarId?: string } = { updatedAt };
  if (data.nickname !== undefined) {
    patch.nickname = data.nickname;
  }
  if (data.avatarId !== undefined) {
    patch.avatarId = data.avatarId;
  }

  try {
    const [row] = await database
      .insert(studentProfiles)
      .values({
        userId,
        nickname: data.nickname ?? null,
        avatarId: data.avatarId ?? null,
        updatedAt,
      })
      .onConflictDoUpdate({
        target: studentProfiles.userId,
        set: patch,
      })
      .returning();

    if (!row) {
      throw new Error('Student profile upsert returned no row');
    }
    return row;
  } catch (error) {
    const pgError = extractPgError(error);
    if (pgError.code === '23505' && pgError.constraint === STUDENT_PROFILE_NICKNAME_UNIQUE) {
      throw new DuplicateStudentNicknameError();
    }
    throw error;
  }
}

export async function listGroupRanks(
  groupId: string,
  database: AppDatabase = db,
): Promise<GroupRankRecord[]> {
  return database
    .select()
    .from(groupRanks)
    .where(eq(groupRanks.groupId, groupId))
    .orderBy(asc(groupRanks.minPoints), asc(groupRanks.id));
}

export async function createGroupRank(
  data: CreateGroupRankData,
  database: AppDatabase = db,
): Promise<GroupRankRecord> {
  try {
    const [row] = await database
      .insert(groupRanks)
      .values({
        groupId: data.groupId,
        name: data.name,
        minPoints: data.minPoints,
        didacticDescription: data.didacticDescription,
      })
      .returning();

    if (!row) {
      throw new Error('Group rank insert returned no row');
    }
    return row;
  } catch (error) {
    rethrowRankWriteError(error);
  }
}

export async function updateGroupRank(
  groupId: string,
  rankId: string,
  data: UpdateGroupRankData,
  database: AppDatabase = db,
): Promise<GroupRankRecord | null> {
  const patch: {
    updatedAt: Date;
    name?: string;
    minPoints?: number;
    didacticDescription?: string | null;
  } = { updatedAt: new Date() };
  if (data.name !== undefined) {
    patch.name = data.name;
  }
  if (data.minPoints !== undefined) {
    patch.minPoints = data.minPoints;
  }
  if (data.didacticDescription !== undefined) {
    patch.didacticDescription = data.didacticDescription;
  }

  try {
    const [row] = await database
      .update(groupRanks)
      .set(patch)
      .where(and(eq(groupRanks.id, rankId), eq(groupRanks.groupId, groupId)))
      .returning();

    return row ?? null;
  } catch (error) {
    rethrowRankWriteError(error);
  }
}

export async function deleteGroupRank(
  groupId: string,
  rankId: string,
  database: AppDatabase = db,
): Promise<boolean> {
  const deleted = await database
    .delete(groupRanks)
    .where(and(eq(groupRanks.id, rankId), eq(groupRanks.groupId, groupId)))
    .returning({ id: groupRanks.id });

  return deleted.length > 0;
}

export async function listGroupProgressMembers(
  groupId: string,
  database: AppDatabase = db,
): Promise<GroupProgressMemberRecord[]> {
  const totals = pointsTotalsCte(database, { groupId });
  return database
    .with(totals)
    .select({
      studentId: groupStudents.studentId,
      assignedAt: groupStudents.assignedAt,
      displayNumber:
        sql<number>`row_number() over (order by ${groupStudents.assignedAt} asc, ${groupStudents.studentId} asc)`.mapWith(
          Number,
        ),
      nickname: studentProfiles.nickname,
      avatarId: studentProfiles.avatarId,
      pointsTotal: sql<number>`coalesce(${totals.pointsTotal}, 0)`.mapWith(Number),
    })
    .from(groupStudents)
    .leftJoin(studentProfiles, eq(studentProfiles.userId, groupStudents.studentId))
    .leftJoin(
      totals,
      and(eq(totals.groupId, groupStudents.groupId), eq(totals.studentId, groupStudents.studentId)),
    )
    .where(eq(groupStudents.groupId, groupId));
}

export abstract class GamificationRepository {
  abstract findStudentProfileByUserId(userId: string): Promise<StudentProfileRecord | null>;
  abstract upsertStudentProfile(
    userId: string,
    data: UpsertStudentProfileData,
  ): Promise<StudentProfileRecord>;
  abstract listGroupRanks(groupId: string): Promise<GroupRankRecord[]>;
  abstract createGroupRank(data: CreateGroupRankData): Promise<GroupRankRecord>;
  abstract updateGroupRank(
    groupId: string,
    rankId: string,
    data: UpdateGroupRankData,
  ): Promise<GroupRankRecord | null>;
  abstract deleteGroupRank(groupId: string, rankId: string): Promise<boolean>;
  abstract listGroupProgressMembers(groupId: string): Promise<GroupProgressMemberRecord[]>;
}

@Injectable()
export class DrizzleGamificationRepository extends GamificationRepository {
  findStudentProfileByUserId(userId: string): Promise<StudentProfileRecord | null> {
    return findStudentProfileByUserId(userId);
  }

  upsertStudentProfile(
    userId: string,
    data: UpsertStudentProfileData,
  ): Promise<StudentProfileRecord> {
    return upsertStudentProfile(userId, data);
  }

  listGroupRanks(groupId: string): Promise<GroupRankRecord[]> {
    return listGroupRanks(groupId);
  }

  createGroupRank(data: CreateGroupRankData): Promise<GroupRankRecord> {
    return createGroupRank(data);
  }

  updateGroupRank(
    groupId: string,
    rankId: string,
    data: UpdateGroupRankData,
  ): Promise<GroupRankRecord | null> {
    return updateGroupRank(groupId, rankId, data);
  }

  deleteGroupRank(groupId: string, rankId: string): Promise<boolean> {
    return deleteGroupRank(groupId, rankId);
  }

  listGroupProgressMembers(groupId: string): Promise<GroupProgressMemberRecord[]> {
    return listGroupProgressMembers(groupId);
  }
}
