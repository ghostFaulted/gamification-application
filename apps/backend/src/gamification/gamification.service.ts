import { ConflictException, Injectable } from '@nestjs/common';
import { isAvatarId, type StudentProfileDto } from '@gamification/shared';
import {
  DuplicateStudentNicknameError,
  GamificationRepository,
  type StudentProfileRecord,
} from '../db';
import type { ValidatedUpdateStudentProfileInput } from './student-profile.validation';

function toStudentProfileDto(record: StudentProfileRecord | null): StudentProfileDto {
  return {
    nickname: record?.nickname ?? null,
    avatarId: record?.avatarId && isAvatarId(record.avatarId) ? record.avatarId : null,
  };
}

@Injectable()
export class GamificationService {
  constructor(private readonly repository: GamificationRepository) {}

  async getStudentProfile(userId: string): Promise<StudentProfileDto> {
    const record = await this.repository.findStudentProfileByUserId(userId);
    return toStudentProfileDto(record);
  }

  async updateStudentProfile(
    userId: string,
    input: ValidatedUpdateStudentProfileInput,
  ): Promise<StudentProfileDto> {
    const current = await this.repository.findStudentProfileByUserId(userId);
    try {
      const saved = await this.repository.upsertStudentProfile(userId, {
        nickname: input.nickname !== undefined ? input.nickname : (current?.nickname ?? null),
        avatarId: input.avatarId !== undefined ? input.avatarId : (current?.avatarId ?? null),
      });
      return toStudentProfileDto(saved);
    } catch (error) {
      if (error instanceof DuplicateStudentNicknameError) {
        throw new ConflictException(error.message);
      }
      throw error;
    }
  }
}
