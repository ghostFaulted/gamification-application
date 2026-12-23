import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { db } from './client.js';
import { studentProfiles, type StudentProfile } from './schema/index.js';
import type { AppDatabase } from './users.repository.js';

export const STUDENT_PROFILE_NICKNAME_UNIQUE = 'student_profiles_nickname_unique';

export type StudentProfileRecord = StudentProfile;

/** Omitted fields stay unchanged on update and stay null when the profile row is created. */
export interface UpsertStudentProfileData {
  nickname?: string;
  avatarId?: string;
}

export class DuplicateStudentNicknameError extends Error {
  constructor() {
    super('Ten pseudonim jest już zajęty.');
    this.name = 'DuplicateStudentNicknameError';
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

export abstract class GamificationRepository {
  abstract findStudentProfileByUserId(userId: string): Promise<StudentProfileRecord | null>;
  abstract upsertStudentProfile(
    userId: string,
    data: UpsertStudentProfileData,
  ): Promise<StudentProfileRecord>;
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
}
