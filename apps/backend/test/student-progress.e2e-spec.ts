import type { INestApplication } from '@nestjs/common';
import type { Role } from '@gamification/shared';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AUTH_COOKIE_NAME } from '../src/auth/auth.constants';
import { RevokedTokensRepository } from '../src/auth/revoked-tokens.repository';
import { TokenService } from '../src/auth/token.service';
import {
  GamificationRepository,
  GroupsRepository,
  type CreateGroupRankData,
  type GroupProgressMemberRecord,
  type GroupRankRecord,
  type GroupRecord,
  type StudentProfileRecord,
  type UpdateGroupRankData,
  type UpsertStudentProfileData,
  type UserSummary,
} from '../src/db';
import { setupApp } from '../src/setup-app';

const LECTURER: UserSummary = {
  id: '11111111-1111-4111-8111-111111111111',
  login: 'lecturer1',
  role: 'lecturer',
};
const STUDENT: UserSummary = {
  id: '44444444-4444-4444-8444-444444444444',
  login: 'student1',
  role: 'student',
};
const OTHER_STUDENT: UserSummary = {
  id: '55555555-5555-4555-8555-555555555555',
  login: 'student2',
  role: 'student',
};
const GROUP_ID = '77777777-7777-4777-8777-777777777777';
/** A student who is not in GROUP_ID, which exists and has two other members. */
const OUTSIDE_STUDENT: UserSummary = {
  id: '99999999-9999-4999-8999-999999999999',
  login: 'student3',
  role: 'student',
};

class InMemoryRevokedTokensRepository extends RevokedTokensRepository {
  async revoke(): Promise<void> {}
  async isRevoked(): Promise<boolean> {
    return false;
  }
}

class FakeGroupsRepository extends GroupsRepository {
  async findGroupById(id: string): Promise<GroupRecord | null> {
    if (id !== GROUP_ID) {
      return null;
    }
    const now = new Date();
    return {
      id: GROUP_ID,
      courseId: '66666666-6666-4666-8666-666666666666',
      courseName: 'Inżynieria oprogramowania',
      courseCode: null,
      lecturerId: LECTURER.id,
      lecturerLogin: LECTURER.login,
      name: 'Grupa 1',
      semester: null,
      description: null,
      studentCount: 2,
      createdAt: now,
      updatedAt: now,
    };
  }

  async isStudentInGroup(groupId: string, studentId: string): Promise<boolean> {
    return groupId === GROUP_ID && (studentId === STUDENT.id || studentId === OTHER_STUDENT.id);
  }

  async findUserById(): Promise<UserSummary | null> {
    return null;
  }
  async findCourses() {
    return [];
  }
  async findCourseById() {
    return null;
  }
  async createCourse(): Promise<never> {
    throw new Error('unused');
  }
  async updateCourse() {
    return null;
  }
  async deleteCourse() {
    return false;
  }
  async findGroups() {
    return [];
  }
  async findStudentPointsSnapshot() {
    return { groups: [], transactions: [] };
  }
  async createGroup(): Promise<never> {
    throw new Error('unused');
  }
  async updateGroup() {
    return null;
  }
  async deleteGroup() {
    return false;
  }
  async findGroupStudents() {
    return [];
  }
  async findGroupCatalog() {
    return [];
  }
  async removeStudentFromGroup() {
    return false;
  }
  async insertPointTransaction(): Promise<never> {
    throw new Error('unused');
  }
  async findGroupPointTransactions() {
    return [];
  }
  async findGroupPointsSnapshot() {
    return { students: [], transactions: [] };
  }
  async importStudents(): Promise<never> {
    throw new Error('unused');
  }
  async findGroupActivities() {
    return [];
  }
  async createGroupActivity(): Promise<never> {
    throw new Error('unused');
  }
  async updateGroupActivity() {
    return null;
  }
  async deleteGroupActivity() {
    return false;
  }
  async bulkAwardActivity(): Promise<never> {
    throw new Error('unused');
  }
  async updateActivityAward(): Promise<never> {
    throw new Error('unused');
  }
  async deleteActivityAward(): Promise<void> {}
  async findActivityAwards() {
    return [];
  }
  async findActivityTemplates() {
    return [];
  }
  async findActivityTemplateById() {
    return null;
  }
  async createActivityTemplate(): Promise<never> {
    throw new Error('unused');
  }
  async updateActivityTemplate() {
    return null;
  }
  async deleteActivityTemplate() {
    return false;
  }
}

class InMemoryGamificationRepository extends GamificationRepository {
  async findStudentProfileByUserId(): Promise<StudentProfileRecord | null> {
    return null;
  }
  async upsertStudentProfile(
    userId: string,
    data: UpsertStudentProfileData,
  ): Promise<StudentProfileRecord> {
    return {
      userId,
      nickname: data.nickname ?? null,
      avatarId: data.avatarId ?? null,
      updatedAt: new Date(),
    };
  }
  async listGroupRanks(groupId: string): Promise<GroupRankRecord[]> {
    if (groupId !== GROUP_ID) {
      return [];
    }
    const now = new Date('2026-12-23T00:00:00.000Z');
    return [
      {
        id: 'rank-start',
        groupId: GROUP_ID,
        name: 'Start',
        minPoints: 0,
        didacticDescription: 'Początek',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'rank-adept',
        groupId: GROUP_ID,
        name: 'Adept',
        minPoints: 20,
        didacticDescription: null,
        createdAt: now,
        updatedAt: now,
      },
    ];
  }
  async createGroupRank(data: CreateGroupRankData): Promise<GroupRankRecord> {
    void data;
    throw new Error('unused');
  }
  async updateGroupRank(
    groupId: string,
    rankId: string,
    data: UpdateGroupRankData,
  ): Promise<GroupRankRecord | null> {
    void groupId;
    void rankId;
    void data;
    return null;
  }
  async deleteGroupRank(): Promise<boolean> {
    return false;
  }
  async listGroupProgressMembers(groupId: string): Promise<GroupProgressMemberRecord[]> {
    if (groupId !== GROUP_ID) {
      return [];
    }
    return [
      {
        studentId: STUDENT.id,
        assignedAt: new Date('2026-12-01T00:00:00.000Z'),
        displayNumber: 1,
        nickname: null,
        avatarId: 'fox',
        pointsTotal: 8,
      },
      {
        studentId: OTHER_STUDENT.id,
        assignedAt: new Date('2026-12-02T00:00:00.000Z'),
        displayNumber: 2,
        nickname: 'OlaKot',
        avatarId: null,
        pointsTotal: 25,
      },
    ];
  }
}

describe('Student group progress (e2e)', () => {
  let app: INestApplication;
  let tokenService: TokenService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RevokedTokensRepository)
      .useClass(InMemoryRevokedTokensRepository)
      .overrideProvider(GroupsRepository)
      .useClass(FakeGroupsRepository)
      .overrideProvider(GamificationRepository)
      .useClass(InMemoryGamificationRepository)
      .compile();

    app = moduleRef.createNestApplication();
    setupApp(app);
    await app.init();
    tokenService = moduleRef.get(TokenService);
  });

  afterAll(async () => {
    await app?.close();
  });

  function cookieFor(user: { id: string; login: string; role: Role }): string {
    const token = tokenService.signAccessToken({
      userId: user.id,
      login: user.login,
      role: user.role,
    });
    return `${AUTH_COOKIE_NAME}=${token}`;
  }

  it('returns rank progress and an anonymous leaderboard for a group member', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/student/groups/${GROUP_ID}/progress`)
      .set('Cookie', cookieFor(STUDENT))
      .expect(200);

    expect(res.body.pointsTotal).toBe(8);
    expect(res.body.currentRank).toEqual({
      name: 'Start',
      minPoints: 0,
      didacticDescription: 'Początek',
    });
    expect(res.body.nextRank).toEqual({ name: 'Adept', minPoints: 20, didacticDescription: null });
    expect(res.body.pointsToNextRank).toBe(12);
    expect(res.body.leaderboard).toEqual([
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
    expect(JSON.stringify(res.body)).not.toContain(OTHER_STUDENT.id);
    expect(JSON.stringify(res.body)).not.toContain(OTHER_STUDENT.login);
    expect(JSON.stringify(res.body)).not.toContain(STUDENT.login);
  });

  it('exposes only the documented fields, without any login or studentId (like the catalog)', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/student/groups/${GROUP_ID}/progress`)
      .set('Cookie', cookieFor(STUDENT))
      .expect(200);

    expect(Object.keys(res.body).sort()).toEqual([
      'currentRank',
      'leaderboard',
      'nextRank',
      'pointsToNextRank',
      'pointsTotal',
      'ranks',
    ]);
    const rankKeys = ['didacticDescription', 'minPoints', 'name'];
    expect(Object.keys(res.body.currentRank).sort()).toEqual(rankKeys);
    expect(Object.keys(res.body.nextRank).sort()).toEqual(rankKeys);
    for (const rank of res.body.ranks) {
      expect(Object.keys(rank).sort()).toEqual(rankKeys);
    }
    expect(res.body.leaderboard).toHaveLength(2);
    for (const entry of res.body.leaderboard) {
      expect(Object.keys(entry).sort()).toEqual([
        'avatarId',
        'displayName',
        'isMe',
        'pointsTotal',
        'position',
        'rankName',
      ]);
    }
    // Neither member's id or login, including the requesting student's own login.
    const serialized = JSON.stringify(res.body);
    for (const secret of [STUDENT.id, STUDENT.login, OTHER_STUDENT.id, OTHER_STUDENT.login]) {
      expect(serialized).not.toContain(secret);
    }
    expect(serialized).not.toMatch(/login|studentId/i);
  });

  it('returns 403 when the student is not a member of the group', async () => {
    await request(app.getHttpServer())
      .get('/api/student/groups/88888888-8888-4888-8888-888888888888/progress')
      .set('Cookie', cookieFor(STUDENT))
      .expect(403);
  });

  it('returns 403 to a student who is not a member of an existing group', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/student/groups/${GROUP_ID}/progress`)
      .set('Cookie', cookieFor(OUTSIDE_STUDENT))
      .expect(403);
    expect(res.body.leaderboard).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('OlaKot');
  });
});
