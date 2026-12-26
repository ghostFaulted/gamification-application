import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  DuplicateGroupRankMinPointsError,
  DuplicateStudentNicknameError,
  GamificationRepository,
  GroupsRepository,
  type CreateGroupRankData,
  type GroupProgressMemberRecord,
  type GroupRankRecord,
  type StudentProfileRecord,
  type UpdateGroupRankData,
  type UpsertStudentProfileData,
} from '../db';
import { GamificationService } from './gamification.service';

const USER_ID = '44444444-4444-4444-8444-444444444444';
const GROUP_ID = '55555555-5555-4555-8555-555555555555';

class FakeGamificationRepository extends GamificationRepository {
  profile: StudentProfileRecord | null = null;
  duplicate = false;
  ranks: GroupRankRecord[] = [];

  async findStudentProfileByUserId(): Promise<StudentProfileRecord | null> {
    return this.profile;
  }

  async upsertStudentProfile(
    userId: string,
    data: UpsertStudentProfileData,
  ): Promise<StudentProfileRecord> {
    if (this.duplicate) {
      throw new DuplicateStudentNicknameError();
    }
    this.profile = {
      userId,
      nickname: data.nickname !== undefined ? data.nickname : (this.profile?.nickname ?? null),
      avatarId: data.avatarId !== undefined ? data.avatarId : (this.profile?.avatarId ?? null),
      updatedAt: new Date(),
    };
    return this.profile;
  }

  async listGroupRanks(groupId: string): Promise<GroupRankRecord[]> {
    return this.ranks
      .filter((rank) => rank.groupId === groupId)
      .sort((a, b) => a.minPoints - b.minPoints || a.id.localeCompare(b.id));
  }

  async createGroupRank(data: CreateGroupRankData): Promise<GroupRankRecord> {
    if (
      this.ranks.some((rank) => rank.groupId === data.groupId && rank.minPoints === data.minPoints)
    ) {
      throw new DuplicateGroupRankMinPointsError();
    }
    const now = new Date('2026-12-23T00:00:00.000Z');
    const created: GroupRankRecord = {
      id: `rank-${this.ranks.length + 1}`,
      ...data,
      createdAt: now,
      updatedAt: now,
    };
    this.ranks.push(created);
    return created;
  }

  async updateGroupRank(
    groupId: string,
    rankId: string,
    data: UpdateGroupRankData,
  ): Promise<GroupRankRecord | null> {
    const current = this.ranks.find((rank) => rank.id === rankId && rank.groupId === groupId);
    if (!current) {
      return null;
    }
    const nextMinPoints = data.minPoints ?? current.minPoints;
    if (
      this.ranks.some(
        (rank) =>
          rank.groupId === groupId && rank.id !== rankId && rank.minPoints === nextMinPoints,
      )
    ) {
      throw new DuplicateGroupRankMinPointsError();
    }
    Object.assign(current, data, { updatedAt: new Date('2026-12-23T01:00:00.000Z') });
    return current;
  }

  async deleteGroupRank(groupId: string, rankId: string): Promise<boolean> {
    const index = this.ranks.findIndex((rank) => rank.id === rankId && rank.groupId === groupId);
    if (index < 0) {
      return false;
    }
    this.ranks.splice(index, 1);
    return true;
  }

  members: GroupProgressMemberRecord[] = [];

  async listGroupProgressMembers(): Promise<GroupProgressMemberRecord[]> {
    return this.members;
  }
}

class FakeGroupsRepository {
  member = true;

  async isStudentInGroup(): Promise<boolean> {
    return this.member;
  }
}

describe('GamificationService', () => {
  let repository: FakeGamificationRepository;
  let groups: FakeGroupsRepository;
  let service: GamificationService;

  beforeEach(() => {
    repository = new FakeGamificationRepository();
    groups = new FakeGroupsRepository();
    service = new GamificationService(repository, groups as unknown as GroupsRepository);
  });

  it('returns null nickname and avatar until the student sets a profile', async () => {
    await expect(service.getStudentProfile(USER_ID)).resolves.toEqual({
      nickname: null,
      avatarId: null,
    });
  });

  it('creates a profile and keeps omitted fields on a later patch', async () => {
    await expect(service.updateStudentProfile(USER_ID, { nickname: 'AlaKot' })).resolves.toEqual({
      nickname: 'AlaKot',
      avatarId: null,
    });
    await expect(service.updateStudentProfile(USER_ID, { avatarId: 'fox' })).resolves.toEqual({
      nickname: 'AlaKot',
      avatarId: 'fox',
    });
  });

  it('maps a duplicate nickname to 409 Conflict with the Polish message', async () => {
    repository.duplicate = true;

    await expect(service.updateStudentProfile(USER_ID, { nickname: 'AlaKot' })).rejects.toEqual(
      new ConflictException('Ten pseudonim jest już zajęty.'),
    );
  });

  it('lists ranks sorted by minPoints and maps duplicate thresholds to 409', async () => {
    await service.createGroupRank(GROUP_ID, {
      name: 'Mistrz',
      minPoints: 50,
      didacticDescription: null,
    });
    await service.createGroupRank(GROUP_ID, {
      name: 'Start',
      minPoints: 0,
      didacticDescription: 'Początek',
    });

    await expect(service.listGroupRanks(GROUP_ID)).resolves.toEqual([
      expect.objectContaining({ name: 'Start', minPoints: 0 }),
      expect.objectContaining({ name: 'Mistrz', minPoints: 50 }),
    ]);
    await expect(
      service.createGroupRank(GROUP_ID, {
        name: 'Inna',
        minPoints: 50,
        didacticDescription: null,
      }),
    ).rejects.toEqual(new ConflictException('Ranga z tym progiem punktowym już istnieje.'));
  });

  it('returns 404 when updating or deleting a missing rank', async () => {
    await expect(
      service.updateGroupRank(GROUP_ID, 'missing', { name: 'X' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.deleteGroupRank(GROUP_ID, 'missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('returns masked leaderboard progress for a group member', async () => {
    repository.ranks = [
      {
        id: 'rank-1',
        groupId: GROUP_ID,
        name: 'Start',
        minPoints: 0,
        didacticDescription: 'Początek',
        createdAt: new Date('2026-12-23T00:00:00.000Z'),
        updatedAt: new Date('2026-12-23T00:00:00.000Z'),
      },
      {
        id: 'rank-2',
        groupId: GROUP_ID,
        name: 'Adept',
        minPoints: 20,
        didacticDescription: null,
        createdAt: new Date('2026-12-23T00:00:00.000Z'),
        updatedAt: new Date('2026-12-23T00:00:00.000Z'),
      },
    ];
    repository.members = [
      {
        studentId: USER_ID,
        assignedAt: new Date('2026-12-01T00:00:00.000Z'),
        displayNumber: 1,
        nickname: null,
        avatarId: 'fox',
        pointsTotal: 8,
      },
      {
        studentId: '66666666-6666-4666-8666-666666666666',
        assignedAt: new Date('2026-12-02T00:00:00.000Z'),
        displayNumber: 2,
        nickname: 'OlaKot',
        avatarId: null,
        pointsTotal: 25,
      },
    ];

    const progress = await service.getStudentGroupProgress(USER_ID, GROUP_ID);

    expect(progress.pointsTotal).toBe(8);
    expect(progress.currentRank).toEqual({
      name: 'Start',
      minPoints: 0,
      didacticDescription: 'Początek',
    });
    expect(progress.nextRank).toEqual({ name: 'Adept', minPoints: 20, didacticDescription: null });
    expect(progress.pointsToNextRank).toBe(12);
    expect(progress.leaderboard).toEqual([
      {
        position: 1,
        displayName: 'OlaKot',
        avatarId: null,
        pointsTotal: 25,
        rankName: 'Adept',
        isMe: false,
      },
      {
        position: 2,
        displayName: 'Student #1',
        avatarId: 'fox',
        pointsTotal: 8,
        rankName: 'Start',
        isMe: true,
      },
    ]);
    expect(JSON.stringify(progress)).not.toContain('66666666-6666-4666-8666-666666666666');
    expect(JSON.stringify(progress)).not.toContain('login');
  });

  it('forbids progress for a student who is not in the group', async () => {
    groups.member = false;

    await expect(service.getStudentGroupProgress(USER_ID, GROUP_ID)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
