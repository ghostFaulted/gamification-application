import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { isAvatarId, type GroupRankDto, type StudentProfileDto } from '@gamification/shared';
import {
  DuplicateGroupRankMinPointsError,
  DuplicateStudentNicknameError,
  GamificationRepository,
  type GroupRankRecord,
  type StudentProfileRecord,
} from '../db';
import type {
  ValidatedCreateGroupRankInput,
  ValidatedUpdateGroupRankInput,
} from './group-ranks.validation';
import type { ValidatedUpdateStudentProfileInput } from './student-profile.validation';

function toStudentProfileDto(record: StudentProfileRecord | null): StudentProfileDto {
  return {
    nickname: record?.nickname ?? null,
    avatarId: record?.avatarId && isAvatarId(record.avatarId) ? record.avatarId : null,
  };
}

function toGroupRankDto(record: GroupRankRecord): GroupRankDto {
  return {
    id: record.id,
    groupId: record.groupId,
    name: record.name,
    minPoints: record.minPoints,
    didacticDescription: record.didacticDescription,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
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
    try {
      const saved = await this.repository.upsertStudentProfile(userId, input);
      return toStudentProfileDto(saved);
    } catch (error) {
      if (error instanceof DuplicateStudentNicknameError) {
        throw new ConflictException(error.message);
      }
      throw error;
    }
  }

  async listGroupRanks(groupId: string): Promise<GroupRankDto[]> {
    const records = await this.repository.listGroupRanks(groupId);
    return records.map(toGroupRankDto);
  }

  async createGroupRank(
    groupId: string,
    input: ValidatedCreateGroupRankInput,
  ): Promise<GroupRankDto> {
    try {
      const created = await this.repository.createGroupRank({
        groupId,
        name: input.name,
        minPoints: input.minPoints,
        didacticDescription: input.didacticDescription,
      });
      return toGroupRankDto(created);
    } catch (error) {
      if (error instanceof DuplicateGroupRankMinPointsError) {
        throw new ConflictException(error.message);
      }
      throw error;
    }
  }

  async updateGroupRank(
    groupId: string,
    rankId: string,
    input: ValidatedUpdateGroupRankInput,
  ): Promise<GroupRankDto> {
    try {
      const updated = await this.repository.updateGroupRank(groupId, rankId, input);
      if (!updated) {
        throw new NotFoundException('Rank not found');
      }
      return toGroupRankDto(updated);
    } catch (error) {
      if (error instanceof DuplicateGroupRankMinPointsError) {
        throw new ConflictException(error.message);
      }
      throw error;
    }
  }

  async deleteGroupRank(groupId: string, rankId: string): Promise<void> {
    const deleted = await this.repository.deleteGroupRank(groupId, rankId);
    if (!deleted) {
      throw new NotFoundException('Rank not found');
    }
  }
}
