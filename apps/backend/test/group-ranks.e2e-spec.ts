import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { Role } from '@gamification/shared';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AUTH_COOKIE_NAME } from '../src/auth/auth.constants';
import { RevokedTokensRepository } from '../src/auth/revoked-tokens.repository';
import { TokenService } from '../src/auth/token.service';
import {
  DuplicateGroupRankMinPointsError,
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
const OTHER_LECTURER: UserSummary = {
  id: '22222222-2222-4222-8222-222222222222',
  login: 'lecturer2',
  role: 'lecturer',
};
const ADMIN: UserSummary = {
  id: '33333333-3333-4333-8333-333333333333',
  login: 'admin1',
  role: 'admin',
};
const STUDENT: UserSummary = {
  id: '44444444-4444-4444-8444-444444444444',
  login: 'student1',
  role: 'student',
};
const GROUP_ID = '55555555-5555-4555-8555-555555555555';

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
      studentCount: 0,
      createdAt: now,
      updatedAt: now,
    };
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
  async isStudentInGroup() {
    return false;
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
  private ranks = new Map<string, GroupRankRecord>();

  reset(): void {
    this.ranks = new Map();
  }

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
    return [...this.ranks.values()]
      .filter((rank) => rank.groupId === groupId)
      .sort((a, b) => a.minPoints - b.minPoints || a.id.localeCompare(b.id));
  }

  async createGroupRank(data: CreateGroupRankData): Promise<GroupRankRecord> {
    if (
      [...this.ranks.values()].some(
        (rank) => rank.groupId === data.groupId && rank.minPoints === data.minPoints,
      )
    ) {
      throw new DuplicateGroupRankMinPointsError();
    }
    const now = new Date();
    const created: GroupRankRecord = {
      id: randomUUID(),
      ...data,
      createdAt: now,
      updatedAt: now,
    };
    this.ranks.set(created.id, created);
    return created;
  }

  async updateGroupRank(
    groupId: string,
    rankId: string,
    data: UpdateGroupRankData,
  ): Promise<GroupRankRecord | null> {
    const current = this.ranks.get(rankId);
    if (!current || current.groupId !== groupId) {
      return null;
    }
    const nextMinPoints = data.minPoints ?? current.minPoints;
    if (
      [...this.ranks.values()].some(
        (rank) =>
          rank.groupId === groupId && rank.id !== rankId && rank.minPoints === nextMinPoints,
      )
    ) {
      throw new DuplicateGroupRankMinPointsError();
    }
    const updated = { ...current, ...data, updatedAt: new Date() };
    this.ranks.set(rankId, updated);
    return updated;
  }

  async deleteGroupRank(groupId: string, rankId: string): Promise<boolean> {
    const current = this.ranks.get(rankId);
    if (!current || current.groupId !== groupId) {
      return false;
    }
    return this.ranks.delete(rankId);
  }

  async listGroupProgressMembers(): Promise<GroupProgressMemberRecord[]> {
    return [];
  }
}

describe('Group ranks (e2e)', () => {
  let app: INestApplication;
  let tokenService: TokenService;
  let ranks: InMemoryGamificationRepository;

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
    ranks = moduleRef.get(GamificationRepository) as InMemoryGamificationRepository;
  });

  beforeEach(() => {
    ranks.reset();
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

  it('lets the owner create, list, update and delete ranks sorted by minPoints', async () => {
    await request(app.getHttpServer())
      .post(`/api/groups/${GROUP_ID}/ranks`)
      .set('Cookie', cookieFor(LECTURER))
      .send({ name: 'Mistrz', minPoints: 50, didacticDescription: 'Najwyższy próg' })
      .expect(201);

    const created = await request(app.getHttpServer())
      .post(`/api/groups/${GROUP_ID}/ranks`)
      .set('Cookie', cookieFor(LECTURER))
      .send({ name: 'Start', minPoints: 0 })
      .expect(201);

    const listed = await request(app.getHttpServer())
      .get(`/api/groups/${GROUP_ID}/ranks`)
      .set('Cookie', cookieFor(LECTURER))
      .expect(200);
    expect(listed.body.map((rank: { name: string }) => rank.name)).toEqual(['Start', 'Mistrz']);

    await request(app.getHttpServer())
      .patch(`/api/groups/${GROUP_ID}/ranks/${created.body.id}`)
      .set('Cookie', cookieFor(ADMIN))
      .send({ name: 'Nowicjusz', didacticDescription: null })
      .expect(200)
      .expect((res) => {
        expect(res.body.name).toBe('Nowicjusz');
        expect(res.body.minPoints).toBe(0);
      });

    await request(app.getHttpServer())
      .delete(`/api/groups/${GROUP_ID}/ranks/${created.body.id}`)
      .set('Cookie', cookieFor(LECTURER))
      .expect(204);

    const afterDelete = await request(app.getHttpServer())
      .get(`/api/groups/${GROUP_ID}/ranks`)
      .set('Cookie', cookieFor(LECTURER))
      .expect(200);
    expect(afterDelete.body).toHaveLength(1);
  });

  it('returns 409 when two ranks share the same minPoints', async () => {
    await request(app.getHttpServer())
      .post(`/api/groups/${GROUP_ID}/ranks`)
      .set('Cookie', cookieFor(LECTURER))
      .send({ name: 'Start', minPoints: 10 })
      .expect(201);

    const conflict = await request(app.getHttpServer())
      .post(`/api/groups/${GROUP_ID}/ranks`)
      .set('Cookie', cookieFor(LECTURER))
      .send({ name: 'Inna', minPoints: 10 })
      .expect(409);
    expect(conflict.body.message).toBe('Ranga z tym progiem punktowym już istnieje.');
  });

  it('returns 403 to another lecturer and to a student', async () => {
    await request(app.getHttpServer())
      .get(`/api/groups/${GROUP_ID}/ranks`)
      .set('Cookie', cookieFor(OTHER_LECTURER))
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/groups/${GROUP_ID}/ranks`)
      .set('Cookie', cookieFor(STUDENT))
      .send({ name: 'Start', minPoints: 0 })
      .expect(403);
  });

  it('returns 403 on PATCH and DELETE to another lecturer and to a student', async () => {
    const created = await request(app.getHttpServer())
      .post(`/api/groups/${GROUP_ID}/ranks`)
      .set('Cookie', cookieFor(LECTURER))
      .send({ name: 'Start', minPoints: 0 })
      .expect(201);
    const rankUrl = `/api/groups/${GROUP_ID}/ranks/${created.body.id}`;

    for (const user of [OTHER_LECTURER, STUDENT]) {
      await request(app.getHttpServer())
        .patch(rankUrl)
        .set('Cookie', cookieFor(user))
        .send({ name: 'Przejęta' })
        .expect(403);
      await request(app.getHttpServer()).delete(rankUrl).set('Cookie', cookieFor(user)).expect(403);
    }

    // The rejected requests must not change or remove the rank.
    const listed = await request(app.getHttpServer())
      .get(`/api/groups/${GROUP_ID}/ranks`)
      .set('Cookie', cookieFor(LECTURER))
      .expect(200);
    expect(listed.body).toEqual([expect.objectContaining({ id: created.body.id, name: 'Start' })]);
  });

  it('returns 409 when PATCH moves a rank to a threshold used by another rank', async () => {
    await request(app.getHttpServer())
      .post(`/api/groups/${GROUP_ID}/ranks`)
      .set('Cookie', cookieFor(LECTURER))
      .send({ name: 'Start', minPoints: 0 })
      .expect(201);
    const adept = await request(app.getHttpServer())
      .post(`/api/groups/${GROUP_ID}/ranks`)
      .set('Cookie', cookieFor(LECTURER))
      .send({ name: 'Adept', minPoints: 20 })
      .expect(201);

    const conflict = await request(app.getHttpServer())
      .patch(`/api/groups/${GROUP_ID}/ranks/${adept.body.id}`)
      .set('Cookie', cookieFor(LECTURER))
      .send({ minPoints: 0 })
      .expect(409);
    expect(conflict.body.message).toBe('Ranga z tym progiem punktowym już istnieje.');

    // Keeping its own threshold is not a conflict.
    await request(app.getHttpServer())
      .patch(`/api/groups/${GROUP_ID}/ranks/${adept.body.id}`)
      .set('Cookie', cookieFor(LECTURER))
      .send({ minPoints: 20, name: 'Adept II' })
      .expect(200);
  });

  it('returns 400 for a negative minPoints on POST and PATCH', async () => {
    const negative = await request(app.getHttpServer())
      .post(`/api/groups/${GROUP_ID}/ranks`)
      .set('Cookie', cookieFor(LECTURER))
      .send({ name: 'Ujemna', minPoints: -1 })
      .expect(400);
    expect(negative.body.message).toBe('minPoints must be greater than or equal to 0');

    const created = await request(app.getHttpServer())
      .post(`/api/groups/${GROUP_ID}/ranks`)
      .set('Cookie', cookieFor(LECTURER))
      .send({ name: 'Start', minPoints: 0 })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/api/groups/${GROUP_ID}/ranks/${created.body.id}`)
      .set('Cookie', cookieFor(LECTURER))
      .send({ minPoints: -0.5 })
      .expect(400);

    const listed = await request(app.getHttpServer())
      .get(`/api/groups/${GROUP_ID}/ranks`)
      .set('Cookie', cookieFor(LECTURER))
      .expect(200);
    expect(listed.body).toEqual([
      expect.objectContaining({ id: created.body.id, name: 'Start', minPoints: 0 }),
    ]);
  });

  it('returns 400 for invalid payloads and 404 for a missing rank', async () => {
    await request(app.getHttpServer())
      .post(`/api/groups/${GROUP_ID}/ranks`)
      .set('Cookie', cookieFor(LECTURER))
      .send({ name: '', minPoints: 1 })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/api/groups/${GROUP_ID}/ranks/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb`)
      .set('Cookie', cookieFor(LECTURER))
      .send({ name: 'Brak' })
      .expect(404);
  });
});
