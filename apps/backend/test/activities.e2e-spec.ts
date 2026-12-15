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
  ActivityAwardNotFoundError,
  ActivityHasAwardsError,
  ActivityNotFoundError,
  ActivityRewardTypeChangedError,
  BadgeActivityOverridePointsError,
  GroupsRepository,
  UnknownStudentIdsError,
  resolveActivityRewardUpdate,
  type AwardPointsInsertResult,
  type ActivityAwardRecord,
  type ActivityTemplateRecord,
  type BulkAwardActivityData,
  type BulkAwardActivityResult,
  type CourseRecord,
  type CreateActivityTemplateData,
  type CreateCourseData,
  type CreateGroupActivityData,
  type CreateGroupData,
  type FindGroupsFilter,
  type GroupPointTransactionRecord,
  type GroupPointsSnapshot,
  type GroupStudentRecord,
  type InsertPointTransactionData,
  type PointTransactionRecord,
  type StudentPointsSnapshot,
  type GroupActivityRecord,
  type ImportActivityAwardsData,
  type ImportActivityAwardsResult,
  type GroupRecord,
  type UpdateActivityAwardData,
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
const STUDENT_2: UserSummary = {
  id: '55555555-5555-4555-8555-555555555555',
  login: 'student2',
  role: 'student',
};
/** Exists but is never added to a group. */
const OUTSIDER: UserSummary = {
  id: '66666666-6666-4666-8666-666666666666',
  login: 'outsider',
  role: 'student',
};
const SEED_USERS: readonly UserSummary[] = [
  LECTURER_1,
  LECTURER_2,
  ADMIN_1,
  STUDENT_1,
  STUDENT_2,
  OUTSIDER,
];

interface StoredAward {
  id: string;
  activityId: string;
  studentId: string;
  overridePoints?: number | null;
  awardedBy?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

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
  readonly awards: StoredAward[] = [];
  readonly templates = new Map<string, ActivityTemplateRecord>();
  /** Student ids per group id. */
  readonly members = new Map<string, Set<string>>();
  readonly pointTransactions: PointTransactionRecord[] = [];

  reset(): void {
    this.courses.clear();
    this.groups.clear();
    this.activities.clear();
    this.awards.length = 0;
    this.templates.clear();
    this.members.clear();
    this.pointTransactions.length = 0;
  }

  private findAward(activityId: string, studentId: string): StoredAward | undefined {
    return this.awards.find((a) => a.activityId === activityId && a.studentId === studentId);
  }

  private requireActivity(groupId: string, activityId: string) {
    const activity = this.activities.get(activityId);
    if (!activity || activity.groupId !== groupId) {
      throw new ActivityNotFoundError();
    }
    return activity;
  }

  private toAwardRecord(award: StoredAward): ActivityAwardRecord {
    const activity = this.activities.get(award.activityId)!;
    const overridePoints = award.overridePoints ?? null;
    const awardedBy = award.awardedBy ?? null;
    return {
      id: award.id,
      activityId: award.activityId,
      studentId: award.studentId,
      studentLogin: this.users.get(award.studentId)!.login,
      overridePoints,
      effectivePoints: overridePoints ?? activity.points,
      awardedBy,
      awardedByLogin: awardedBy ? (this.users.get(awardedBy)?.login ?? null) : null,
      createdAt: award.createdAt ?? new Date(),
      updatedAt: award.updatedAt ?? new Date(),
    };
  }

  async bulkAwardActivity(data: BulkAwardActivityData): Promise<BulkAwardActivityResult> {
    const activity = this.requireActivity(data.groupId, data.activityId);
    if (activity.rewardType === 'badge' && data.overridePoints !== null) {
      throw new BadgeActivityOverridePointsError();
    }
    const unknownIds = data.studentIds.filter((id) => !this.users.has(id));
    if (unknownIds.length > 0) {
      throw new UnknownStudentIdsError(unknownIds);
    }

    const members = this.members.get(data.groupId) ?? new Set<string>();
    const result: BulkAwardActivityResult = {
      awardedLogins: [],
      updatedLogins: [],
      alreadyAwardedLogins: [],
      notInGroupLogins: [],
    };
    for (const studentId of data.studentIds) {
      const login = this.users.get(studentId)!.login;
      if (!members.has(studentId)) {
        result.notInGroupLogins.push(login);
        continue;
      }
      const existing = this.findAward(data.activityId, studentId);
      if (!existing) {
        const now = new Date();
        this.awards.push({
          id: randomUUID(),
          activityId: data.activityId,
          studentId,
          overridePoints: data.overridePoints,
          awardedBy: data.awardedBy,
          createdAt: now,
          updatedAt: now,
        });
        result.awardedLogins.push(login);
      } else if (data.overwriteExisting) {
        existing.overridePoints = data.overridePoints;
        existing.awardedBy = data.awardedBy;
        existing.updatedAt = new Date();
        result.updatedLogins.push(login);
      } else {
        result.alreadyAwardedLogins.push(login);
      }
    }
    return result;
  }

  override async importActivityAwards(
    data: ImportActivityAwardsData,
  ): Promise<ImportActivityAwardsResult> {
    const activity = this.requireActivity(data.groupId, data.activityId);
    if (activity.rewardType !== data.rewardType) {
      throw new ActivityRewardTypeChangedError();
    }
    const members = this.members.get(data.groupId) ?? new Set<string>();
    const result: ImportActivityAwardsResult = {
      awardedLogins: [],
      alreadyAwardedLogins: [],
      notInGroupLogins: [],
    };
    for (const entry of data.entries) {
      const student = [...this.users.values()].find(
        (u) => u.login.toLowerCase() === entry.login && u.role === 'student',
      );
      if (!student || !members.has(student.id)) {
        result.notInGroupLogins.push(entry.login);
        continue;
      }
      if (this.findAward(data.activityId, student.id)) {
        result.alreadyAwardedLogins.push(entry.login);
        continue;
      }
      const overridePoints =
        activity.rewardType === 'badge' || entry.points === null || entry.points === activity.points
          ? null
          : entry.points;
      const now = new Date();
      this.awards.push({
        id: randomUUID(),
        activityId: data.activityId,
        studentId: student.id,
        overridePoints,
        awardedBy: data.awardedBy,
        createdAt: now,
        updatedAt: now,
      });
      result.awardedLogins.push(entry.login);
    }
    return result;
  }

  async updateActivityAward(data: UpdateActivityAwardData): Promise<ActivityAwardRecord> {
    const activity = this.requireActivity(data.groupId, data.activityId);
    if (activity.rewardType === 'badge' && data.overridePoints !== null) {
      throw new BadgeActivityOverridePointsError();
    }
    const award = this.findAward(data.activityId, data.studentId);
    if (!award) {
      throw new ActivityAwardNotFoundError();
    }
    award.overridePoints = data.overridePoints;
    award.awardedBy = data.awardedBy;
    award.updatedAt = new Date();
    return this.toAwardRecord(award);
  }

  async deleteActivityAward(groupId: string, activityId: string, studentId: string): Promise<void> {
    this.requireActivity(groupId, activityId);
    const index = this.awards.findIndex(
      (a) => a.activityId === activityId && a.studentId === studentId,
    );
    if (index === -1) {
      throw new ActivityAwardNotFoundError();
    }
    this.awards.splice(index, 1);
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
      studentCount: this.members.get(raw.id)?.size ?? 0,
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

  async findActivityAwards(groupId: string, activityId: string): Promise<ActivityAwardRecord[]> {
    this.requireActivity(groupId, activityId);
    return this.awards
      .filter((a) => a.activityId === activityId)
      .map((a) => this.toAwardRecord(a))
      .sort((a, b) => a.studentLogin.localeCompare(b.studentLogin));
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

  private historyEntries(): Array<GroupPointTransactionRecord & { groupId: string }> {
    const loginOf = (id: string | null) => (id ? (this.users.get(id)?.login ?? null) : null);
    const manual = this.pointTransactions.map((row) => ({
      id: row.id,
      groupId: row.groupId,
      studentId: row.studentId,
      source: 'manual' as const,
      amount: Number(row.amount),
      comment: row.comment,
      awardedBy: row.awardedBy,
      awardedByLogin: loginOf(row.awardedBy),
      createdAt: row.createdAt,
      activityId: null,
      activityName: null,
      badgeName: null,
    }));
    const awards = this.awards.map((award) => {
      const activity = this.activities.get(award.activityId)!;
      const effective =
        activity.rewardType === 'badge' ? 0 : (award.overridePoints ?? activity.points ?? 0);
      return {
        id: award.id,
        groupId: activity.groupId,
        studentId: award.studentId,
        source: 'activity' as const,
        amount: effective,
        comment: null,
        awardedBy: award.awardedBy ?? null,
        awardedByLogin: loginOf(award.awardedBy ?? null),
        createdAt: award.createdAt ?? new Date(),
        activityId: activity.id,
        activityName: activity.name,
        badgeName: activity.badgeName,
      };
    });
    return [...manual, ...awards].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
    );
  }

  private sumPoints(groupId: string, studentId: string): number {
    return this.historyEntries()
      .filter((row) => row.groupId === groupId && row.studentId === studentId)
      .reduce((sum, row) => sum + row.amount, 0);
  }

  async findGroupStudents(groupId: string): Promise<GroupStudentRecord[]> {
    const memberIds = [...(this.members.get(groupId) ?? new Set<string>())];
    return memberIds
      .map((studentId) => ({
        id: studentId,
        login: this.users.get(studentId)!.login,
        assignedAt: new Date('2026-12-01T10:00:00.000Z'),
        pointsTotal: this.sumPoints(groupId, studentId),
      }))
      .sort((a, b) => a.login.localeCompare(b.login));
  }

  async isStudentInGroup(groupId: string, studentId: string): Promise<boolean> {
    return this.members.get(groupId)?.has(studentId) ?? false;
  }

  async removeStudentFromGroup(groupId: string, studentId: string): Promise<boolean> {
    return this.members.get(groupId)?.delete(studentId) ?? false;
  }

  async insertPointTransaction(data: InsertPointTransactionData): Promise<AwardPointsInsertResult> {
    const row: PointTransactionRecord = {
      id: randomUUID(),
      groupId: data.groupId,
      studentId: data.studentId,
      awardedBy: data.awardedBy,
      amount: data.amount,
      comment: data.comment,
      createdAt: new Date(),
    };
    this.pointTransactions.push(row);
    return { transaction: row, pointsTotal: this.sumPoints(data.groupId, data.studentId) };
  }

  async findGroupPointTransactions(groupId: string): Promise<GroupPointTransactionRecord[]> {
    return this.historyEntries().filter((row) => row.groupId === groupId);
  }

  async findGroupPointsSnapshot(groupId: string): Promise<GroupPointsSnapshot> {
    return {
      students: await this.findGroupStudents(groupId),
      transactions: await this.findGroupPointTransactions(groupId),
    };
  }

  async findStudentPointsSnapshot(studentId: string): Promise<StudentPointsSnapshot> {
    const enrolledGroups = [...this.groups.values()]
      .filter((raw) => this.members.get(raw.id)?.has(studentId))
      .map((raw) => {
        const hydrated = this.hydrateGroup(raw);
        return {
          groupId: hydrated.id,
          groupName: hydrated.name,
          courseId: hydrated.courseId,
          courseName: hydrated.courseName,
          courseCode: hydrated.courseCode,
          semester: hydrated.semester,
          lecturerLogin: hydrated.lecturerLogin,
          assignedAt: new Date('2026-12-01T10:00:00.000Z'),
          pointsTotal: this.sumPoints(raw.id, studentId),
        };
      });
    const enrolledIds = new Set(enrolledGroups.map((g) => g.groupId));
    const transactions = this.historyEntries().filter(
      (row) => row.studentId === studentId && enrolledIds.has(row.groupId),
    );
    return { groups: enrolledGroups, transactions };
  }

  updateCourse(): never {
    throw new Error('Not used in these tests');
  }
  deleteCourse(): never {
    throw new Error('Not used in these tests');
  }
  updateGroup(): never {
    throw new Error('Not used in these tests');
  }
  deleteGroup(): never {
    throw new Error('Not used in these tests');
  }
  findGroupCatalog(): never {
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

  describe('activity awards (bulk POST, GET, PATCH, DELETE)', () => {
    async function seedActivity(
      groupId: string,
      body: Record<string, unknown> = { name: 'Lab 1', rewardType: 'points', points: 5 },
    ): Promise<string> {
      const res = await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/activities`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send(body)
        .expect(201);
      return res.body.id as string;
    }

    function awardsPath(groupId: string, activityId: string): string {
      return `/api/groups/${groupId}/activities/${activityId}/awards`;
    }

    it('awards many students, reports non-members and skips or overwrites existing awards', async () => {
      const groupId = await seedGroup(LECTURER_1);
      repository.members.set(groupId, new Set([STUDENT_1.id, STUDENT_2.id]));
      const activityId = await seedActivity(groupId);

      const first = await request(app.getHttpServer())
        .post(awardsPath(groupId, activityId))
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ studentIds: [STUDENT_1.id, OUTSIDER.id, STUDENT_1.id] })
        .expect(200);
      expect(first.body).toEqual({
        awardedLogins: ['student1'],
        updatedLogins: [],
        alreadyAwardedLogins: [],
        notInGroupLogins: ['outsider'],
      });

      const second = await request(app.getHttpServer())
        .post(awardsPath(groupId, activityId))
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ studentIds: [STUDENT_2.id, STUDENT_1.id], overridePoints: 3.5 })
        .expect(200);
      expect(second.body).toEqual({
        awardedLogins: ['student2'],
        updatedLogins: [],
        alreadyAwardedLogins: ['student1'],
        notInGroupLogins: [],
      });
      expect(repository.awards.find((a) => a.studentId === STUDENT_1.id)?.overridePoints).toBe(
        null,
      );

      const overwrite = await request(app.getHttpServer())
        .post(awardsPath(groupId, activityId))
        .set('Cookie', cookieFor(ADMIN_1))
        .send({ studentIds: [STUDENT_1.id], overridePoints: 4, overwriteExisting: true })
        .expect(200);
      expect(overwrite.body.updatedLogins).toEqual(['student1']);
      expect(repository.awards.find((a) => a.studentId === STUDENT_1.id)).toEqual(
        expect.objectContaining({ overridePoints: 4, awardedBy: ADMIN_1.id }),
      );

      const list = await request(app.getHttpServer())
        .get(`/api/groups/${groupId}/activities`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);
      expect(list.body[0].awardCount).toBe(2);
    });

    it('updates and deletes a single award', async () => {
      const groupId = await seedGroup(LECTURER_1);
      repository.members.set(groupId, new Set([STUDENT_1.id]));
      const activityId = await seedActivity(groupId);
      await request(app.getHttpServer())
        .post(awardsPath(groupId, activityId))
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ studentIds: [STUDENT_1.id] })
        .expect(200);

      const patched = await request(app.getHttpServer())
        .patch(`${awardsPath(groupId, activityId)}/${STUDENT_1.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ overridePoints: 7.25 })
        .expect(200);
      expect(patched.body).toEqual(
        expect.objectContaining({
          activityId,
          studentId: STUDENT_1.id,
          studentLogin: 'student1',
          overridePoints: 7.25,
          effectivePoints: 7.25,
          awardedBy: LECTURER_1.id,
          awardedByLogin: 'lecturer1',
        }),
      );

      const reset = await request(app.getHttpServer())
        .patch(`${awardsPath(groupId, activityId)}/${STUDENT_1.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ overridePoints: null })
        .expect(200);
      expect(reset.body).toEqual(
        expect.objectContaining({ overridePoints: null, effectivePoints: 5 }),
      );

      await request(app.getHttpServer())
        .delete(`${awardsPath(groupId, activityId)}/${STUDENT_1.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(204);
      expect(repository.awards).toHaveLength(0);

      await request(app.getHttpServer())
        .delete(`${awardsPath(groupId, activityId)}/${STUDENT_1.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(404);
      await request(app.getHttpServer())
        .patch(`${awardsPath(groupId, activityId)}/${STUDENT_1.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ overridePoints: 1 })
        .expect(404);
    });

    it('returns 409 for overridePoints on a badge activity', async () => {
      const groupId = await seedGroup(LECTURER_1);
      repository.members.set(groupId, new Set([STUDENT_1.id]));
      const activityId = await seedActivity(groupId, {
        name: 'Odznaka',
        rewardType: 'badge',
        badgeName: 'Pionier',
      });

      await request(app.getHttpServer())
        .post(awardsPath(groupId, activityId))
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ studentIds: [STUDENT_1.id], overridePoints: 2 })
        .expect(409);
      expect(repository.awards).toHaveLength(0);

      await request(app.getHttpServer())
        .post(awardsPath(groupId, activityId))
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ studentIds: [STUDENT_1.id] })
        .expect(200);
      await request(app.getHttpServer())
        .patch(`${awardsPath(groupId, activityId)}/${STUDENT_1.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ overridePoints: 2 })
        .expect(409);
      await request(app.getHttpServer())
        .patch(`${awardsPath(groupId, activityId)}/${STUDENT_1.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ overridePoints: null })
        .expect(200);
    });

    it('validates input and enforces group access', async () => {
      const groupId = await seedGroup(LECTURER_1);
      const otherGroupId = await seedGroup(LECTURER_1, 'Grupa 2');
      repository.members.set(groupId, new Set([STUDENT_1.id]));
      const activityId = await seedActivity(groupId);
      const path = awardsPath(groupId, activityId);
      const valid = { studentIds: [STUDENT_1.id] };

      for (const body of [
        {},
        { studentIds: [] },
        { studentIds: ['not-a-uuid'] },
        { studentIds: [STUDENT_1.id], overridePoints: -1 },
        { studentIds: [STUDENT_1.id], overridePoints: 1.234 },
        { studentIds: [STUDENT_1.id], overridePoints: 100_000_000 },
        { studentIds: [STUDENT_1.id], overwriteExisting: 'yes' },
        { studentIds: Array.from({ length: 501 }, () => STUDENT_1.id) },
      ]) {
        await request(app.getHttpServer())
          .post(path)
          .set('Cookie', cookieFor(LECTURER_1))
          .send(body)
          .expect(400);
      }
      await request(app.getHttpServer())
        .post(path)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ studentIds: ['99999999-9999-4999-8999-999999999999'] })
        .expect(400);
      await request(app.getHttpServer())
        .post(path)
        .set('Cookie', cookieFor(LECTURER_1))
        .set('Content-Type', 'text/plain')
        .send('{}')
        .expect(415);
      await request(app.getHttpServer())
        .patch(`${path}/${STUDENT_1.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({})
        .expect(400);

      // Activity of another group -> 404.
      await request(app.getHttpServer())
        .post(awardsPath(otherGroupId, activityId))
        .set('Cookie', cookieFor(LECTURER_1))
        .send(valid)
        .expect(404);

      await request(app.getHttpServer())
        .post(path)
        .set('Cookie', cookieFor(LECTURER_2))
        .send(valid)
        .expect(403);
      await request(app.getHttpServer())
        .post(path)
        .set('Cookie', cookieFor(STUDENT_1))
        .send(valid)
        .expect(403);
      await request(app.getHttpServer()).post(path).send(valid).expect(401);
      expect(repository.awards).toHaveLength(0);
    });
    it('lists awards of an activity with override and effective points (GET awards)', async () => {
      const groupId = await seedGroup(LECTURER_1);
      const otherGroupId = await seedGroup(LECTURER_1, 'Grupa 2');
      repository.members.set(groupId, new Set([STUDENT_1.id, STUDENT_2.id]));
      const activityId = await seedActivity(groupId);

      const empty = await request(app.getHttpServer())
        .get(awardsPath(groupId, activityId))
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);
      expect(empty.body).toEqual([]);

      await request(app.getHttpServer())
        .post(awardsPath(groupId, activityId))
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ studentIds: [STUDENT_2.id] })
        .expect(200);
      await request(app.getHttpServer())
        .post(awardsPath(groupId, activityId))
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ studentIds: [STUDENT_1.id], overridePoints: 3.5 })
        .expect(200);

      const list = await request(app.getHttpServer())
        .get(awardsPath(groupId, activityId))
        .set('Cookie', cookieFor(ADMIN_1))
        .expect(200);
      expect(
        list.body.map(
          (a: {
            studentId: string;
            studentLogin: string;
            overridePoints: number | null;
            effectivePoints: number | null;
          }) => ({
            studentId: a.studentId,
            studentLogin: a.studentLogin,
            overridePoints: a.overridePoints,
            effectivePoints: a.effectivePoints,
          }),
        ),
      ).toEqual([
        {
          studentId: STUDENT_1.id,
          studentLogin: 'student1',
          overridePoints: 3.5,
          effectivePoints: 3.5,
        },
        {
          studentId: STUDENT_2.id,
          studentLogin: 'student2',
          overridePoints: null,
          effectivePoints: 5,
        },
      ]);

      // Reset to base is visible as overridePoints null.
      await request(app.getHttpServer())
        .patch(`${awardsPath(groupId, activityId)}/${STUDENT_1.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ overridePoints: null })
        .expect(200);
      const afterReset = await request(app.getHttpServer())
        .get(awardsPath(groupId, activityId))
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);
      expect(afterReset.body[0]).toEqual(
        expect.objectContaining({
          studentLogin: 'student1',
          overridePoints: null,
          effectivePoints: 5,
        }),
      );

      // Activity of another group or missing -> 404.
      await request(app.getHttpServer())
        .get(awardsPath(otherGroupId, activityId))
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(404);
      await request(app.getHttpServer())
        .get(awardsPath(groupId, '99999999-9999-4999-8999-999999999999'))
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(404);
      await request(app.getHttpServer())
        .get(awardsPath(groupId, 'not-a-uuid'))
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(400);

      // Same access rules as the other award endpoints.
      await request(app.getHttpServer())
        .get(awardsPath(groupId, activityId))
        .set('Cookie', cookieFor(LECTURER_2))
        .expect(403);
      await request(app.getHttpServer())
        .get(awardsPath(groupId, activityId))
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(403);
      await request(app.getHttpServer()).get(awardsPath(groupId, activityId)).expect(401);
    });
  });

  describe('activity results CSV import (SCRUM-147)', () => {
    async function seedActivity(
      groupId: string,
      body: Record<string, unknown> = { name: 'Lab 1', rewardType: 'points', points: 5 },
    ): Promise<string> {
      const res = await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/activities`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send(body)
        .expect(201);
      return res.body.id as string;
    }

    function upload(
      groupId: string,
      activityId: string,
      csv: string,
      fields: Record<string, string> = {
        studentColumn: 'login',
        studentIdentifier: 'login',
        resultColumn: 'wynik',
      },
      user: UserSummary | null = LECTURER_1,
    ) {
      let req = request(app.getHttpServer()).post(
        `/api/groups/${groupId}/activities/${activityId}/import`,
      );
      if (user) req = req.set('Cookie', cookieFor(user));
      for (const [key, value] of Object.entries(fields)) req = req.field(key, value);
      return req.attach('file', Buffer.from(csv, 'utf-8'), 'wyniki.csv');
    }

    function overrideOf(activityId: string, studentId: string): number | null | undefined {
      return repository.awards.find((a) => a.activityId === activityId && a.studentId === studentId)
        ?.overridePoints;
    }

    it('imports points: base result, override, skipped, invalid and students outside the group', async () => {
      const groupId = await seedGroup(LECTURER_1);
      repository.members.set(groupId, new Set([STUDENT_1.id, STUDENT_2.id]));
      const activityId = await seedActivity(groupId);

      const res = await upload(
        groupId,
        activityId,
        'login;wynik\nSTUDENT1;5\nstudent2;3,5\noutsider;2\nnieznany;2\nstudent2;4\n;3\nstudent1;-\n',
      ).expect(200);

      expect(res.body).toEqual({
        activityId,
        awarded: 2,
        awardedLogins: ['student1', 'student2'],
        alreadyAwarded: 0,
        alreadyAwardedLogins: [],
        notInGroupLogins: ['outsider', 'nieznany'],
        skipped: 1,
        invalid: 2,
        errors: [
          { row: 6, value: 'student2', reason: 'Duplicate student in file (first in row 3)' },
          { row: 7, value: '', reason: 'Login is empty' },
        ],
      });
      // Equal to the base points -> inherits them (override NULL); a different result is stored.
      expect(overrideOf(activityId, STUDENT_1.id)).toBeNull();
      expect(overrideOf(activityId, STUDENT_2.id)).toBe(3.5);
    });

    it('does not change existing awards on repeated import', async () => {
      const groupId = await seedGroup(LECTURER_1);
      repository.members.set(groupId, new Set([STUDENT_1.id, STUDENT_2.id]));
      const activityId = await seedActivity(groupId);

      await upload(groupId, activityId, 'login,wynik\nstudent1,3\n').expect(200);
      const again = await upload(
        groupId,
        activityId,
        'login,wynik\nstudent1,4\nstudent2,5\n',
      ).expect(200);

      expect(again.body).toMatchObject({
        awarded: 1,
        awardedLogins: ['student2'],
        alreadyAwarded: 1,
        alreadyAwardedLogins: ['student1'],
      });
      expect(overrideOf(activityId, STUDENT_1.id)).toBe(3);
      expect(repository.awards).toHaveLength(2);
    });

    it('imports badges from an e-mail column with positive and skipped markers', async () => {
      const groupId = await seedGroup(LECTURER_1);
      repository.members.set(groupId, new Set([STUDENT_1.id, STUDENT_2.id]));
      const activityId = await seedActivity(groupId, {
        name: 'Odznaka',
        rewardType: 'badge',
        badgeName: 'Aktywny',
      });

      const res = await upload(
        groupId,
        activityId,
        'E-mail,Odznaka\nstudent1@st.amu.edu.pl,TAK\nstudent2@st.amu.edu.pl,nie\noutsider@x,x\nbad,tak\n',
        { studentColumn: 'e-mail', studentIdentifier: 'email', resultColumn: 'Odznaka' },
        ADMIN_1,
      ).expect(200);

      expect(res.body).toMatchObject({
        awardedLogins: ['student1'],
        notInGroupLogins: ['outsider'],
        skipped: 1,
        errors: [{ row: 5, value: 'bad', reason: 'E-mail is not a valid address' }],
      });
      expect(overrideOf(activityId, STUDENT_1.id)).toBeNull();
    });

    it('rejects a missing mapping field, an unknown column and a missing file with 400', async () => {
      const groupId = await seedGroup(LECTURER_1);
      const activityId = await seedActivity(groupId);

      await upload(groupId, activityId, 'login,wynik\nstudent1,5\n', {
        studentColumn: 'login',
        resultColumn: 'wynik',
      }).expect(400);
      await upload(groupId, activityId, 'login,wynik\nstudent1,5\n', {
        studentColumn: 'login',
        studentIdentifier: 'pesel',
        resultColumn: 'wynik',
      }).expect(400);
      await upload(groupId, activityId, 'login,wynik\nstudent1,5\n', {
        studentColumn: 'login',
        studentIdentifier: 'login',
        resultColumn: 'ocena',
      }).expect(400);

      const noFile = await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/activities/${activityId}/import`)
        .set('Cookie', cookieFor(LECTURER_1))
        .field('studentColumn', 'login')
        .field('studentIdentifier', 'login')
        .field('resultColumn', 'wynik')
        .expect(400);
      expect(noFile.body.message).toBe('CSV file is required');
      expect(repository.awards).toHaveLength(0);
    });

    it('checks access: 401 without a session, 403 for a student and another lecturer, 404 for a missing activity', async () => {
      const groupId = await seedGroup(LECTURER_1);
      const activityId = await seedActivity(groupId);
      const csv = 'login,wynik\nstudent1,5\n';

      await upload(groupId, activityId, csv, undefined, null).expect(401);
      await upload(groupId, activityId, csv, undefined, STUDENT_1).expect(403);
      await upload(groupId, activityId, csv, undefined, LECTURER_2).expect(403);
      await upload(groupId, '77777777-7777-4777-8777-777777777777', csv).expect(404);
      await upload(groupId, 'not-a-uuid', csv).expect(400);
      expect(repository.awards).toHaveLength(0);
    });
  });

  describe('SCRUM-143: activity awards end-to-end with pointsTotal, COALESCE, history and edge cases', () => {
    async function seedActivity(groupId: string, body: Record<string, unknown>): Promise<string> {
      const res = await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/activities`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send(body)
        .expect(201);
      return res.body.id as string;
    }

    it('awards the same custom overridePoints (incl. 0) to multiple students and overwrites all selected', async () => {
      const groupId = await seedGroup(LECTURER_1);
      repository.members.set(groupId, new Set([STUDENT_1.id, STUDENT_2.id]));
      const activityId = await seedActivity(groupId, {
        name: 'Projekt',
        rewardType: 'points',
        points: 10,
      });

      // Bulk custom score 4.25 for two students + staff/outsider ignored in notInGroupLogins.
      const bulkCustom = await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/activities/${activityId}/awards`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({
          studentIds: [STUDENT_1.id, LECTURER_1.id, STUDENT_2.id, OUTSIDER.id],
          overridePoints: 4.25,
        })
        .expect(200);
      expect(bulkCustom.body).toEqual({
        awardedLogins: ['student1', 'student2'],
        updatedLogins: [],
        alreadyAwardedLogins: [],
        notInGroupLogins: ['lecturer1', 'outsider'],
      });

      const studentsAfterCustom = await request(app.getHttpServer())
        .get(`/api/groups/${groupId}/students`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);
      expect(studentsAfterCustom.body).toEqual([
        expect.objectContaining({ id: STUDENT_1.id, pointsTotal: 4.25 }),
        expect.objectContaining({ id: STUDENT_2.id, pointsTotal: 4.25 }),
      ]);

      // Overwrite both students with 0 points (must not fall back to base 10).
      const bulkZero = await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/activities/${activityId}/awards`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({
          studentIds: [STUDENT_1.id, STUDENT_2.id],
          overridePoints: 0,
          overwriteExisting: true,
        })
        .expect(200);
      expect(bulkZero.body.updatedLogins).toEqual(['student1', 'student2']);

      const s1Points = await request(app.getHttpServer())
        .get('/api/student/points')
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(200);
      expect(s1Points.body[0].pointsTotal).toBe(0);
      expect(s1Points.body[0].transactions).toEqual([
        expect.objectContaining({ source: 'activity', amount: 0, activityId }),
      ]);
    });

    it('recalculates pointsTotal retroactively via COALESCE, merges manual points and badges, and unlocks rewardType on delete', async () => {
      const groupId = await seedGroup(LECTURER_1);
      repository.members.set(groupId, new Set([STUDENT_1.id, STUDENT_2.id]));

      const pointsActivityId = await seedActivity(groupId, {
        name: 'Lab 1',
        rewardType: 'points',
        points: 5,
      });
      const badgeActivityId = await seedActivity(groupId, {
        name: 'Obecność',
        rewardType: 'badge',
        badgeName: 'Pionier',
      });

      // Student 1 inherits base points (5); Student 2 gets custom override (3.5).
      await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/activities/${pointsActivityId}/awards`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ studentIds: [STUDENT_1.id] })
        .expect(200);
      await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/activities/${pointsActivityId}/awards`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ studentIds: [STUDENT_2.id], overridePoints: 3.5 })
        .expect(200);
      await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/activities/${badgeActivityId}/awards`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ studentIds: [STUDENT_1.id] })
        .expect(200);

      // Manual points regression: response pointsTotal includes base activity points (5 + 2 = 7).
      const manualRes = await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/students/${STUDENT_1.id}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 2, comment: 'Aktywność' })
        .expect(201);
      expect(manualRes.body.pointsTotal).toBe(7);

      // Editing base points of Lab 1 (5 -> 8) retroactively updates Student 1 (7 -> 10),
      // while keeping Student 2 at override 3.5.
      await request(app.getHttpServer())
        .patch(`/api/groups/${groupId}/activities/${pointsActivityId}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ points: 8 })
        .expect(200);

      const groupPoints = await request(app.getHttpServer())
        .get(`/api/groups/${groupId}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);
      expect(groupPoints.body).toEqual([
        expect.objectContaining({
          studentId: STUDENT_1.id,
          pointsTotal: 10,
          transactions: expect.arrayContaining([
            expect.objectContaining({
              source: 'activity',
              activityId: pointsActivityId,
              amount: 8,
            }),
            expect.objectContaining({
              source: 'activity',
              activityId: badgeActivityId,
              amount: 0,
              badgeName: 'Pionier',
            }),
            expect.objectContaining({
              source: 'manual',
              amount: 2,
              comment: 'Aktywność',
            }),
          ]),
        }),
        expect.objectContaining({
          studentId: STUDENT_2.id,
          pointsTotal: 3.5,
        }),
      ]);

      // Resetting Student 2 overridePoints to null makes them inherit the updated base (8).
      const resetRes = await request(app.getHttpServer())
        .patch(`/api/groups/${groupId}/activities/${pointsActivityId}/awards/${STUDENT_2.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ overridePoints: null })
        .expect(200);
      expect(resetRes.body.effectivePoints).toBe(8);

      const s2Points = await request(app.getHttpServer())
        .get('/api/student/points')
        .set('Cookie', cookieFor(STUDENT_2))
        .expect(200);
      expect(s2Points.body[0].pointsTotal).toBe(8);

      // While awards exist, switching rewardType fails with 409.
      await request(app.getHttpServer())
        .patch(`/api/groups/${groupId}/activities/${pointsActivityId}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ rewardType: 'badge', badgeName: 'Zmieniona' })
        .expect(409);

      // Revoking both awards decreases pointsTotal, removes history rows, and unlocks rewardType.
      await request(app.getHttpServer())
        .delete(`/api/groups/${groupId}/activities/${pointsActivityId}/awards/${STUDENT_1.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(204);
      await request(app.getHttpServer())
        .delete(`/api/groups/${groupId}/activities/${pointsActivityId}/awards/${STUDENT_2.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(204);

      const afterRevoke = await request(app.getHttpServer())
        .get(`/api/groups/${groupId}/students`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);
      expect(afterRevoke.body).toEqual([
        expect.objectContaining({ id: STUDENT_1.id, pointsTotal: 2 }),
        expect.objectContaining({ id: STUDENT_2.id, pointsTotal: 0 }),
      ]);

      await request(app.getHttpServer())
        .patch(`/api/groups/${groupId}/activities/${pointsActivityId}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ rewardType: 'badge', badgeName: 'Zmieniona' })
        .expect(200);
    });

    it('hides activity awards when a student is removed from the group', async () => {
      const groupId = await seedGroup(LECTURER_1);
      repository.members.set(groupId, new Set([STUDENT_1.id]));
      const activityId = await seedActivity(groupId, {
        name: 'Kolokwium',
        rewardType: 'points',
        points: 6,
      });

      await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/activities/${activityId}/awards`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ studentIds: [STUDENT_1.id] })
        .expect(200);

      await request(app.getHttpServer())
        .delete(`/api/groups/${groupId}/students/${STUDENT_1.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(204);

      const studentView = await request(app.getHttpServer())
        .get('/api/student/points')
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(200);
      expect(studentView.body).toEqual([]);
    });

    it('enforces validation, content-type, cross-group 404 and RBAC on PATCH/DELETE single award', async () => {
      const groupId = await seedGroup(LECTURER_1, 'G1');
      const otherGroupId = await seedGroup(LECTURER_1, 'G2');
      repository.members.set(groupId, new Set([STUDENT_1.id]));
      const activityId = await seedActivity(groupId, {
        name: 'Lab',
        rewardType: 'points',
        points: 5,
      });
      await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/activities/${activityId}/awards`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ studentIds: [STUDENT_1.id] })
        .expect(200);

      const singlePath = `/api/groups/${groupId}/activities/${activityId}/awards/${STUDENT_1.id}`;

      for (const badBody of [
        {},
        { overridePoints: -0.01 },
        { overridePoints: 1.234 },
        { overridePoints: 100_000_000 },
        { overridePoints: '5' },
      ]) {
        await request(app.getHttpServer())
          .patch(singlePath)
          .set('Cookie', cookieFor(LECTURER_1))
          .send(badBody)
          .expect(400);
      }

      await request(app.getHttpServer())
        .patch(singlePath)
        .set('Cookie', cookieFor(LECTURER_1))
        .set('Content-Type', 'text/plain')
        .send('{"overridePoints":1}')
        .expect(415);

      await request(app.getHttpServer())
        .patch(`/api/groups/${groupId}/activities/${activityId}/awards/not-a-uuid`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ overridePoints: 1 })
        .expect(400);

      await request(app.getHttpServer())
        .delete(`/api/groups/${groupId}/activities/${activityId}/awards/not-a-uuid`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(400);

      // Cross-group 404.
      await request(app.getHttpServer())
        .patch(`/api/groups/${otherGroupId}/activities/${activityId}/awards/${STUDENT_1.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ overridePoints: 1 })
        .expect(404);
      await request(app.getHttpServer())
        .delete(`/api/groups/${otherGroupId}/activities/${activityId}/awards/${STUDENT_1.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(404);

      // RBAC: 401 anonymous, 403 student & foreign lecturer.
      await request(app.getHttpServer()).patch(singlePath).send({ overridePoints: 1 }).expect(401);
      await request(app.getHttpServer()).delete(singlePath).expect(401);
      await request(app.getHttpServer())
        .patch(singlePath)
        .set('Cookie', cookieFor(STUDENT_1))
        .send({ overridePoints: 1 })
        .expect(403);
      await request(app.getHttpServer())
        .delete(singlePath)
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(403);
      await request(app.getHttpServer())
        .patch(singlePath)
        .set('Cookie', cookieFor(LECTURER_2))
        .send({ overridePoints: 1 })
        .expect(403);
      await request(app.getHttpServer())
        .delete(singlePath)
        .set('Cookie', cookieFor(LECTURER_2))
        .expect(403);
    });
  });
});
