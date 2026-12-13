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
  ActivityHasAwardsError,
  GroupsRepository,
  resolveActivityRewardUpdate,
  type ActivityTemplateRecord,
  type CourseRecord,
  type CreateActivityTemplateData,
  type CreateCourseData,
  type CreateGroupActivityData,
  type CreateGroupData,
  type FindGroupsFilter,
  type GroupActivityRecord,
  type GroupRecord,
  type UpdateActivityTemplateData,
  type UpdateGroupActivityData,
  type UserSummary,
} from '../src/db';
import { setupApp } from '../src/setup-app';

const LECTURER_1: UserSummary = {
  id: '11111111-1111-4111-8111-111111111111',
  login: 'lecturer1',
  role: 'lecturer',
};
const LECTURER_2: UserSummary = {
  id: '22222222-2222-4222-8222-222222222222',
  login: 'lecturer2',
  role: 'lecturer',
};
const ADMIN_1: UserSummary = {
  id: '33333333-3333-4333-8333-333333333333',
  login: 'admin1',
  role: 'admin',
};
const STUDENT_1: UserSummary = {
  id: '44444444-4444-4444-8444-444444444444',
  login: 'student1',
  role: 'student',
};
const SEED_USERS: readonly UserSummary[] = [LECTURER_1, LECTURER_2, ADMIN_1, STUDENT_1];

class NoRevokedTokensRepository extends RevokedTokensRepository {
  async revoke(): Promise<void> {}
  async isRevoked(): Promise<boolean> {
    return false;
  }
}

class InMemoryActivitiesRepository extends GroupsRepository {
  readonly users = new Map<string, UserSummary>(SEED_USERS.map((u) => [u.id, u]));
  readonly courses = new Map<string, Omit<CourseRecord, 'groupCount'>>();
  readonly groups = new Map<
    string,
    {
      id: string;
      courseId: string;
      lecturerId: string;
      name: string;
      semester: string | null;
      description: string | null;
      createdAt: Date;
      updatedAt: Date;
    }
  >();
  readonly activities = new Map<string, Omit<GroupActivityRecord, 'awardCount'>>();
  readonly awards: Array<{ id: string; activityId: string; studentId: string }> = [];
  readonly templates = new Map<string, ActivityTemplateRecord>();

  reset(): void {
    this.courses.clear();
    this.groups.clear();
    this.activities.clear();
    this.awards.length = 0;
    this.templates.clear();
  }

  private hydrateGroup(raw: {
    id: string;
    courseId: string;
    lecturerId: string;
    name: string;
    semester: string | null;
    description: string | null;
    createdAt: Date;
    updatedAt: Date;
  }): GroupRecord {
    const course = this.courses.get(raw.courseId)!;
    const lecturer = this.users.get(raw.lecturerId)!;
    return {
      ...raw,
      courseName: course.name,
      courseCode: course.code,
      lecturerLogin: lecturer.login,
      studentCount: 0,
    };
  }

  private hydrateActivity(raw: Omit<GroupActivityRecord, 'awardCount'>): GroupActivityRecord {
    const awardCount = this.awards.filter((a) => a.activityId === raw.id).length;
    return { ...raw, awardCount };
  }

  async findUserById(id: string): Promise<UserSummary | null> {
    return this.users.get(id) ?? null;
  }

  async findCourses(): Promise<CourseRecord[]> {
    return [];
  }

  async findCourseById(id: string): Promise<CourseRecord | null> {
    const course = this.courses.get(id);
    return course ? { ...course, groupCount: 0 } : null;
  }

  async createCourse(data: CreateCourseData): Promise<CourseRecord> {
    const now = new Date();
    const record: Omit<CourseRecord, 'groupCount'> = {
      id: randomUUID(),
      ...data,
      createdAt: now,
      updatedAt: now,
    };
    this.courses.set(record.id, record);
    return { ...record, groupCount: 0 };
  }

  async findGroups(filter: FindGroupsFilter = {}): Promise<GroupRecord[]> {
    return [...this.groups.values()]
      .filter(
        (g) =>
          (filter.lecturerId === undefined || g.lecturerId === filter.lecturerId) &&
          (filter.courseId === undefined || g.courseId === filter.courseId),
      )
      .map((g) => this.hydrateGroup(g));
  }

  async findGroupById(id: string): Promise<GroupRecord | null> {
    const raw = this.groups.get(id);
    return raw ? this.hydrateGroup(raw) : null;
  }

  async createGroup(data: CreateGroupData): Promise<GroupRecord> {
    const now = new Date();
    const raw = { id: randomUUID(), ...data, createdAt: now, updatedAt: now };
    this.groups.set(raw.id, raw);
    return this.hydrateGroup(raw);
  }

  async findGroupActivities(groupId: string): Promise<GroupActivityRecord[]> {
    return [...this.activities.values()]
      .filter((a) => a.groupId === groupId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
      .map((a) => this.hydrateActivity(a));
  }

  async createGroupActivity(data: CreateGroupActivityData): Promise<GroupActivityRecord> {
    const now = new Date();
    const record: Omit<GroupActivityRecord, 'awardCount'> = {
      id: randomUUID(),
      groupId: data.groupId,
      name: data.name,
      description: data.description,
      rewardType: data.rewardType,
      points: data.points,
      badgeName: data.badgeName,
      createdAt: now,
      updatedAt: now,
    };
    this.activities.set(record.id, record);
    return this.hydrateActivity(record);
  }

  async updateGroupActivity(
    groupId: string,
    activityId: string,
    data: UpdateGroupActivityData,
  ): Promise<GroupActivityRecord | null> {
    const existing = this.activities.get(activityId);
    if (!existing || existing.groupId !== groupId) {
      return null;
    }
    const awardCount = this.awards.filter((a) => a.activityId === activityId).length;
    if (
      data.rewardType !== undefined &&
      data.rewardType !== existing.rewardType &&
      awardCount > 0
    ) {
      throw new ActivityHasAwardsError();
    }
    const resolved = resolveActivityRewardUpdate(existing, data);
    const updated: Omit<GroupActivityRecord, 'awardCount'> = {
      ...existing,
      name: data.name ?? existing.name,
      description: data.description !== undefined ? data.description : existing.description,
      rewardType: resolved.rewardType,
      points: resolved.points,
      badgeName: resolved.badgeName,
      updatedAt: new Date(),
    };
    this.activities.set(activityId, updated);
    return this.hydrateActivity(updated);
  }

  async deleteGroupActivity(groupId: string, activityId: string): Promise<boolean> {
    const existing = this.activities.get(activityId);
    if (!existing || existing.groupId !== groupId) {
      return false;
    }
    for (let i = this.awards.length - 1; i >= 0; i -= 1) {
      if (this.awards[i].activityId === activityId) {
        this.awards.splice(i, 1);
      }
    }
    return this.activities.delete(activityId);
  }

  async findActivityTemplates(createdBy?: string): Promise<ActivityTemplateRecord[]> {
    return [...this.templates.values()]
      .filter((t) => createdBy === undefined || t.createdBy === createdBy)
      .sort(
        (a, b) => a.name.localeCompare(b.name) || a.createdAt.getTime() - b.createdAt.getTime(),
      );
  }

  async findActivityTemplateById(id: string): Promise<ActivityTemplateRecord | null> {
    return this.templates.get(id) ?? null;
  }

  async createActivityTemplate(data: CreateActivityTemplateData): Promise<ActivityTemplateRecord> {
    const now = new Date();
    const record: ActivityTemplateRecord = {
      id: randomUUID(),
      name: data.name,
      description: data.description,
      rewardType: data.rewardType,
      points: data.points,
      badgeName: data.badgeName,
      createdBy: data.createdBy,
      createdAt: now,
      updatedAt: now,
    };
    this.templates.set(record.id, record);
    return record;
  }

  async updateActivityTemplate(
    id: string,
    data: UpdateActivityTemplateData,
  ): Promise<ActivityTemplateRecord | null> {
    const existing = this.templates.get(id);
    if (!existing) {
      return null;
    }
    const resolved = resolveActivityRewardUpdate(existing, data);
    const updated: ActivityTemplateRecord = {
      ...existing,
      name: data.name ?? existing.name,
      description: data.description !== undefined ? data.description : existing.description,
      rewardType: resolved.rewardType,
      points: resolved.points,
      badgeName: resolved.badgeName,
      updatedAt: new Date(),
    };
    this.templates.set(id, updated);
    return updated;
  }

  async deleteActivityTemplate(id: string): Promise<boolean> {
    return this.templates.delete(id);
  }

  updateCourse(): never {
    throw new Error('Not used in these tests');
  }
  deleteCourse(): never {
    throw new Error('Not used in these tests');
  }
  findStudentPointsSnapshot(): never {
    throw new Error('Not used in these tests');
  }
  updateGroup(): never {
    throw new Error('Not used in these tests');
  }
  deleteGroup(): never {
    throw new Error('Not used in these tests');
  }
  findGroupStudents(): never {
    throw new Error('Not used in these tests');
  }
  findGroupCatalog(): never {
    throw new Error('Not used in these tests');
  }
  isStudentInGroup(): never {
    throw new Error('Not used in these tests');
  }
  removeStudentFromGroup(): never {
    throw new Error('Not used in these tests');
  }
  insertPointTransaction(): never {
    throw new Error('Not used in these tests');
  }
  findGroupPointTransactions(): never {
    throw new Error('Not used in these tests');
  }
  findGroupPointsSnapshot(): never {
    throw new Error('Not used in these tests');
  }
  importStudents(): never {
    throw new Error('Not used in these tests');
  }
}

describe('Activities and Activity Templates (e2e)', () => {
  let app: INestApplication;
  let tokenService: TokenService;
  let repository: InMemoryActivitiesRepository;

  function cookieFor(user: { id: string; login: string; role: Role }): string {
    const token = tokenService.signAccessToken({
      userId: user.id,
      login: user.login,
      role: user.role,
    });
    return `${AUTH_COOKIE_NAME}=${token}`;
  }

  async function seedGroup(owner: UserSummary, name = 'Grupa 1'): Promise<string> {
    const course = await repository.createCourse({
      name: 'Inżynieria oprogramowania',
      code: null,
      academicYear: '2026/27',
      semester: 'winter',
      degreeLevel: 'engineer',
      studyForm: 'full_time',
      description: null,
      createdBy: owner.id,
    });
    const group = await repository.createGroup({
      courseId: course.id,
      lecturerId: owner.id,
      name,
      semester: null,
      description: null,
    });
    return group.id;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RevokedTokensRepository)
      .useClass(NoRevokedTokensRepository)
      .overrideProvider(GroupsRepository)
      .useClass(InMemoryActivitiesRepository)
      .compile();

    app = moduleRef.createNestApplication();
    setupApp(app);
    await app.init();

    tokenService = moduleRef.get(TokenService);
    repository = moduleRef.get(GroupsRepository) as InMemoryActivitiesRepository;
  });

  beforeEach(() => {
    repository.reset();
  });

  afterAll(async () => {
    await app?.close();
  });

  describe('group activities CRUD, RBAC and 409 lock', () => {
    it('supports full CRUD for points and badge activities and cascades award deletion', async () => {
      const groupId = await seedGroup(LECTURER_1);

      const initial = await request(app.getHttpServer())
        .get(`/api/groups/${groupId}/activities`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);
      expect(initial.body).toEqual([]);

      const pointsRes = await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/activities`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ name: 'Lab 1', description: 'Zadanie 1', rewardType: 'points', points: 2.5 })
        .expect(201);

      expect(pointsRes.body).toEqual(
        expect.objectContaining({
          groupId,
          name: 'Lab 1',
          description: 'Zadanie 1',
          rewardType: 'points',
          points: 2.5,
          badgeName: null,
          awardCount: 0,
        }),
      );

      const badgeRes = await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/activities`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ name: 'Frekwencja 100%', rewardType: 'badge', badgeName: 'Obecny' })
        .expect(201);

      expect(badgeRes.body).toEqual(
        expect.objectContaining({
          groupId,
          name: 'Frekwencja 100%',
          rewardType: 'badge',
          points: null,
          badgeName: 'Obecny',
          awardCount: 0,
        }),
      );

      // Switching rewardType before any awards exist is allowed.
      const switched = await request(app.getHttpServer())
        .patch(`/api/groups/${groupId}/activities/${pointsRes.body.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ rewardType: 'badge', badgeName: 'Przejściowy' })
        .expect(200);
      expect(switched.body).toEqual(
        expect.objectContaining({ rewardType: 'badge', points: null, badgeName: 'Przejściowy' }),
      );

      const switchedBack = await request(app.getHttpServer())
        .patch(`/api/groups/${groupId}/activities/${pointsRes.body.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ rewardType: 'points', points: 4 })
        .expect(200);
      expect(switchedBack.body).toEqual(
        expect.objectContaining({ rewardType: 'points', points: 4, badgeName: null }),
      );

      // Delete cascades awards.
      repository.awards.push({
        id: randomUUID(),
        activityId: badgeRes.body.id as string,
        studentId: STUDENT_1.id,
      });
      await request(app.getHttpServer())
        .delete(`/api/groups/${groupId}/activities/${badgeRes.body.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(204);
      expect(repository.awards).toHaveLength(0);

      await request(app.getHttpServer())
        .delete(`/api/groups/${groupId}/activities/${badgeRes.body.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(404);
    });

    it('blocks changing rewardType with 409 when activity already has awards, while allowing points/name updates', async () => {
      const groupId = await seedGroup(LECTURER_1);

      const created = await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/activities`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ name: 'Kolokwium', rewardType: 'points', points: 10 })
        .expect(201);
      const activityId = created.body.id as string;

      repository.awards.push({
        id: randomUUID(),
        activityId,
        studentId: STUDENT_1.id,
      });

      const conflict = await request(app.getHttpServer())
        .patch(`/api/groups/${groupId}/activities/${activityId}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ rewardType: 'badge', badgeName: 'Zaliczone' })
        .expect(409);
      expect(conflict.body.message).toBe(
        'Cannot change rewardType of an activity that already has awards',
      );

      // Updating base points or name with the same rewardType succeeds.
      const updated = await request(app.getHttpServer())
        .patch(`/api/groups/${groupId}/activities/${activityId}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ name: 'Kolokwium I', rewardType: 'points', points: 12.5 })
        .expect(200);
      expect(updated.body).toEqual(
        expect.objectContaining({
          name: 'Kolokwium I',
          rewardType: 'points',
          points: 12.5,
          awardCount: 1,
        }),
      );
    });

    it('enforces group isolation (cross-group 404, foreign lecturer 403, admin allowed, validation 400/415)', async () => {
      const group1 = await seedGroup(LECTURER_1, 'Grupa 1');
      const group2 = await seedGroup(LECTURER_1, 'Grupa 2');

      const created = await request(app.getHttpServer())
        .post(`/api/groups/${group1}/activities`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ name: 'Lab 1', rewardType: 'points', points: 2 })
        .expect(201);
      const activityId = created.body.id as string;

      // Activity from group1 cannot be patched/deleted under group2's URL.
      await request(app.getHttpServer())
        .patch(`/api/groups/${group2}/activities/${activityId}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ name: 'Cross-group' })
        .expect(404);
      await request(app.getHttpServer())
        .delete(`/api/groups/${group2}/activities/${activityId}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(404);

      // Foreign lecturer -> 403; Student -> 403; Anonymous -> 401; Admin -> 200.
      await request(app.getHttpServer())
        .get(`/api/groups/${group1}/activities`)
        .set('Cookie', cookieFor(LECTURER_2))
        .expect(403);
      await request(app.getHttpServer())
        .get(`/api/groups/${group1}/activities`)
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(403);
      await request(app.getHttpServer()).get(`/api/groups/${group1}/activities`).expect(401);
      await request(app.getHttpServer())
        .get(`/api/groups/${group1}/activities`)
        .set('Cookie', cookieFor(ADMIN_1))
        .expect(200);

      // Validation 400 & 415.
      await request(app.getHttpServer())
        .post(`/api/groups/${group1}/activities`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ name: 'Zero', rewardType: 'points', points: 0 })
        .expect(400);
      await request(app.getHttpServer())
        .post(`/api/groups/${group1}/activities`)
        .set('Cookie', cookieFor(LECTURER_1))
        .set('Content-Type', 'text/plain')
        .send('{"name":"X"}')
        .expect(415);
      await request(app.getHttpServer())
        .patch(`/api/groups/${group1}/activities/not-a-uuid`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ name: 'X' })
        .expect(400);
    });
  });

  describe('activity templates CRUD and independent copy into groups', () => {
    it('creates, edits, deletes templates and copies them into groups as independent instances', async () => {
      const groupA = await seedGroup(LECTURER_1, 'Grupa A');
      const groupB = await seedGroup(LECTURER_1, 'Grupa B');

      const tplRes = await request(app.getHttpServer())
        .post('/api/activity-templates')
        .set('Cookie', cookieFor(LECTURER_1))
        .send({
          name: 'Wejściówka',
          description: 'Krótka kartkówka',
          rewardType: 'points',
          points: 2,
        })
        .expect(201);
      const templateId = tplRes.body.id as string;

      expect(tplRes.body).toEqual(
        expect.objectContaining({
          id: templateId,
          name: 'Wejściówka',
          description: 'Krótka kartkówka',
          rewardType: 'points',
          points: 2,
          badgeName: null,
          createdBy: LECTURER_1.id,
        }),
      );

      // Reuse template in two groups (with optional override in groupB).
      const copyA = await request(app.getHttpServer())
        .post(`/api/groups/${groupA}/activities/from-template`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ templateId })
        .expect(201);
      expect(copyA.body).toEqual(
        expect.objectContaining({
          groupId: groupA,
          name: 'Wejściówka',
          description: 'Krótka kartkówka',
          rewardType: 'points',
          points: 2,
        }),
      );

      const copyB = await request(app.getHttpServer())
        .post(`/api/groups/${groupB}/activities/from-template`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ templateId, name: 'Wejściówka nr 1', description: null })
        .expect(201);
      expect(copyB.body).toEqual(
        expect.objectContaining({
          groupId: groupB,
          name: 'Wejściówka nr 1',
          description: null,
          rewardType: 'points',
          points: 2,
        }),
      );

      // Updating and deleting the template does NOT affect copied group activities.
      await request(app.getHttpServer())
        .patch(`/api/activity-templates/${templateId}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ name: 'Zmieniony szablon', rewardType: 'badge', badgeName: 'Nowa odznaka' })
        .expect(200);
      await request(app.getHttpServer())
        .delete(`/api/activity-templates/${templateId}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(204);

      const groupAActivities = await request(app.getHttpServer())
        .get(`/api/groups/${groupA}/activities`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);
      expect(groupAActivities.body).toEqual([
        expect.objectContaining({
          id: copyA.body.id,
          name: 'Wejściówka',
          rewardType: 'points',
          points: 2,
        }),
      ]);

      // Missing template -> 404.
      await request(app.getHttpServer())
        .post(`/api/groups/${groupA}/activities/from-template`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ templateId })
        .expect(404);
    });

    it('restricts templates to owner or admin and validates inputs', async () => {
      const group2 = await seedGroup(LECTURER_2, 'Grupa L2');

      const tplRes = await request(app.getHttpServer())
        .post('/api/activity-templates')
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ name: 'Szablon L1', rewardType: 'badge', badgeName: 'Odznaka' })
        .expect(201);
      const templateId = tplRes.body.id as string;

      const l2List = await request(app.getHttpServer())
        .get('/api/activity-templates')
        .set('Cookie', cookieFor(LECTURER_2))
        .expect(200);
      expect(l2List.body).toEqual([]);

      await request(app.getHttpServer())
        .patch(`/api/activity-templates/${templateId}`)
        .set('Cookie', cookieFor(LECTURER_2))
        .send({ name: 'Przejęty' })
        .expect(403);
      await request(app.getHttpServer())
        .delete(`/api/activity-templates/${templateId}`)
        .set('Cookie', cookieFor(LECTURER_2))
        .expect(403);
      await request(app.getHttpServer())
        .post(`/api/groups/${group2}/activities/from-template`)
        .set('Cookie', cookieFor(LECTURER_2))
        .send({ templateId })
        .expect(403);

      // Admin sees and can update any template.
      const adminList = await request(app.getHttpServer())
        .get('/api/activity-templates')
        .set('Cookie', cookieFor(ADMIN_1))
        .expect(200);
      expect(adminList.body).toHaveLength(1);

      await request(app.getHttpServer())
        .patch(`/api/activity-templates/${templateId}`)
        .set('Cookie', cookieFor(ADMIN_1))
        .send({ name: 'Szablon admina' })
        .expect(200);

      // Validation errors.
      await request(app.getHttpServer())
        .patch(`/api/activity-templates/${templateId}`)
        .set('Cookie', cookieFor(ADMIN_1))
        .send({})
        .expect(400);
      await request(app.getHttpServer())
        .delete('/api/activity-templates/not-a-uuid')
        .set('Cookie', cookieFor(ADMIN_1))
        .expect(400);
    });
  });
});
