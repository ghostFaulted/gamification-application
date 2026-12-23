import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  isAvatarId,
  type GroupRankDto,
  type GroupRankProgressDto,
  type StudentGroupProgressDto,
  type StudentProfileDto,
} from '@gamification/shared';
import {
  DuplicateGroupRankMinPointsError,
  DuplicateStudentNicknameError,
  GamificationRepository,
  GroupsRepository,
  type GroupRankRecord,
  type StudentProfileRecord,
} from '../db';
import type {
  ValidatedCreateGroupRankInput,
  ValidatedUpdateGroupRankInput,
} from './group-ranks.validation';
import {
  compareLeaderboardMembers,
  resolveRankProgress,
  studentDisplayName,
} from './rank-progress';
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

function toGroupRankProgressDto(rank: GroupRankRecord): GroupRankProgressDto {
  return {
    name: rank.name,
    minPoints: rank.minPoints,
    didacticDescription: rank.didacticDescription,
  };
}

@Injectable()
export class GamificationService {
  constructor(
    private readonly repository: GamificationRepository,
    private readonly groupsRepository: GroupsRepository,
  ) {}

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

  async getStudentGroupProgress(
    studentId: string,
    groupId: string,
  ): Promise<StudentGroupProgressDto> {
    const inGroup = await this.groupsRepository.isStudentInGroup(groupId, studentId);
    if (!inGroup) {
      throw new ForbiddenException('You are not a member of this group');
    }

    const [rankRecords, members] = await Promise.all([
      this.repository.listGroupRanks(groupId),
      this.repository.listGroupProgressMembers(groupId),
    ]);
    const ranks = rankRecords.map(toGroupRankProgressDto);
    const mine = members.find((member) => member.studentId === studentId);
    const pointsTotal = mine?.pointsTotal ?? 0;
    const progress = resolveRankProgress(pointsTotal, ranks);

    const leaderboard = [...members].sort(compareLeaderboardMembers).map((member, index) => {
      const memberProgress = resolveRankProgress(member.pointsTotal, ranks);
      return {
        position: index + 1,
        displayName: studentDisplayName(member.nickname, member.displayNumber),
        avatarId: member.avatarId && isAvatarId(member.avatarId) ? member.avatarId : null,
        pointsTotal: member.pointsTotal,
        rankName: memberProgress.currentRank?.name ?? null,
        isMe: member.studentId === studentId,
      };
    });

    return {
      pointsTotal,
      currentRank: progress.currentRank,
      nextRank: progress.nextRank,
      pointsToNextRank: progress.pointsToNextRank,
      ranks,
      leaderboard,
    };
  }
}
