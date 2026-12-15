import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { Role } from '@gamification/shared';
import { Test } from '@nestjs/testing';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AUTH_COOKIE_NAME, getJwtSecret } from '../src/auth/auth.constants';
import { RevokedTokensRepository } from '../src/auth/revoked-tokens.repository';
import { TokenService } from '../src/auth/token.service';
import {
  CourseHasGroupsError,
  DuplicateCourseCodeError,
  DuplicateGroupNameError,
  GroupNotFoundError,
  GroupsRepository,
  type CourseRecord,
  type CreateCourseData,
  type CreateGroupData,
  type DeleteCourseOptions,
  type FindGroupsFilter,
  type FindGroupCatalogFilter,
  type GroupCatalogRecord,
  type GroupRecord,
  type GroupStudentRecord,
  type ImportGroupStudentsResult,
  type AwardPointsInsertResult,
  type GroupPointTransactionRecord,
  type GroupPointsSnapshot,
  type InsertPointTransactionData,
  type PointTransactionRecord,
  type UpdateGroupData,
  type UpdateCourseData,
  type UserSummary,
  type StudentPointsSnapshot,
  classifyImportedStudents,
  prepareImportLogins,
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

interface SeededActivityAward {
  id: string;
  groupId: string;
  studentId: string;
  activityId: string;
  activityName: string;
  /** Base points of a 'points' activity; null for a badge. */
  points: number | null;
  badgeName: string | null;
  overridePoints: number | null;
  awardedBy: string | null;
  createdAt: Date;
}

class NoRevokedTokensRepository extends RevokedTokensRepository {
  async revoke(): Promise<void> {}
  async isRevoked(): Promise<boolean> {
    return false;
  }
}

const SEED_USERS: readonly UserSummary[] = [LECTURER_1, LECTURER_2, ADMIN_1, STUDENT_1];

/** Activity fields of a manual history row. */
const MANUAL_HISTORY_FIELDS = {
  source: 'manual',
  activityId: null,
  activityName: null,
  badgeName: null,
} as const;

function coursePayload(
  overrides: Partial<{
    name: string;
    code: string | null;
    academicYear: string;
    semester: string;
    degreeLevel: string;
    studyForm: string;
    description: string | null;
  }> = {},
) {
  return {
    name: 'Inżynieria oprogramowania',
    academicYear: '2026/27',
    semester: 'winter',
    degreeLevel: 'engineer',
    studyForm: 'full_time',
    ...overrides,
  };
}

class InMemoryGroupsRepository extends GroupsRepository {
  readonly users = new Map<string, UserSummary>(SEED_USERS.map((user) => [user.id, user]));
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
  /** Students of each group, keyed by group id (pointsTotal is computed on read). */
  readonly students = new Map<string, Array<Omit<GroupStudentRecord, 'pointsTotal'>>>();
  /** Point awards; each awardPoints call appends a row. */
  readonly pointTransactions: PointTransactionRecord[] = [];
  /** Activity awards seeded directly by tests (the award endpoints live in activities.e2e). */
  readonly activityAwards: SeededActivityAward[] = [];

  reset(): void {
    this.courses.clear();
    this.groups.clear();
    this.students.clear();
    this.pointTransactions.length = 0;
    this.activityAwards.length = 0;
    this.users.clear();
    for (const user of SEED_USERS) {
      this.users.set(user.id, user);
    }
  }

  private hydrateCourse(course: Omit<CourseRecord, 'groupCount'>): CourseRecord {
    const groupCount = Array.from(this.groups.values()).filter(
      (g) => g.courseId === course.id,
    ).length;
    return { ...course, groupCount };
  }

  async findUserById(id: string): Promise<UserSummary | null> {
    return this.users.get(id) ?? null;
  }

  async findCourses(): Promise<CourseRecord[]> {
    return Array.from(this.courses.values())
      .map((course) => this.hydrateCourse(course))
      .sort((a, b) => a.name.localeCompare(b.name) || a.academicYear.localeCompare(b.academicYear));
  }

  async findCourseById(id: string): Promise<CourseRecord | null> {
    const course = this.courses.get(id);
    return course ? this.hydrateCourse(course) : null;
  }

  async createCourse(data: CreateCourseData): Promise<CourseRecord> {
    if (data.code !== null) {
      const normalized = data.code.toLowerCase();
      for (const existing of this.courses.values()) {
        if (existing.code?.toLowerCase() === normalized) {
          throw new DuplicateCourseCodeError();
        }
      }
    }
    const now = new Date();
    const record: Omit<CourseRecord, 'groupCount'> = {
      id: randomUUID(),
      name: data.name,
      code: data.code,
      academicYear: data.academicYear,
      semester: data.semester,
      degreeLevel: data.degreeLevel,
      studyForm: data.studyForm,
      description: data.description,
      createdBy: data.createdBy,
      createdAt: now,
      updatedAt: now,
    };
    this.courses.set(record.id, record);
    return { ...record, groupCount: 0 };
  }

  async updateCourse(id: string, data: UpdateCourseData): Promise<CourseRecord | null> {
    const existing = this.courses.get(id);
    if (!existing) {
      return null;
    }
    if (data.code !== undefined && data.code !== null) {
      const normalized = data.code.toLowerCase();
      for (const other of this.courses.values()) {
        if (other.id !== id && other.code?.toLowerCase() === normalized) {
          throw new DuplicateCourseCodeError();
        }
      }
    }
    Object.assign(existing, data, { updatedAt: new Date() });
    return this.hydrateCourse(existing);
  }

  async deleteCourse(id: string, options: DeleteCourseOptions = {}): Promise<boolean> {
    if (!this.courses.has(id)) {
      return false;
    }
    const courseGroupIds = Array.from(this.groups.values())
      .filter((g) => g.courseId === id)
      .map((g) => g.id);
    if (options.onlyIfEmpty && courseGroupIds.length > 0) {
      throw new CourseHasGroupsError();
    }
    for (const groupId of courseGroupIds) {
      await this.deleteGroup(groupId);
    }
    return this.courses.delete(id);
  }

  async findStudentPointsSnapshot(studentId: string): Promise<StudentPointsSnapshot> {
    const enrolledGroups = Array.from(this.groups.values())
      .filter((raw) => (this.students.get(raw.id) ?? []).some((s) => s.id === studentId))
      .map((raw) => {
        const hydrated = this.hydrateGroup(raw);
        const member = (this.students.get(raw.id) ?? []).find((s) => s.id === studentId)!;
        return {
          groupId: hydrated.id,
          groupName: hydrated.name,
          courseId: hydrated.courseId,
          courseName: hydrated.courseName,
          courseCode: hydrated.courseCode,
          semester: hydrated.semester,
          lecturerLogin: hydrated.lecturerLogin,
          assignedAt: member.assignedAt,
          pointsTotal: this.sumPoints(raw.id, studentId),
        };
      })
      .sort(
        (a, b) =>
          a.courseName.localeCompare(b.courseName) || a.groupName.localeCompare(b.groupName),
      );

    const enrolledGroupIds = new Set(enrolledGroups.map((g) => g.groupId));
    const transactions = this.historyEntries().filter(
      (row) => row.studentId === studentId && enrolledGroupIds.has(row.groupId),
    );

    return { groups: enrolledGroups, transactions };
  }

  /** Manual transactions and activity awards of all groups, oldest first (then by id). */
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
    const awards = this.activityAwards.map((award) => ({
      id: award.id,
      groupId: award.groupId,
      studentId: award.studentId,
      source: 'activity' as const,
      amount: award.overridePoints ?? award.points ?? 0,
      comment: null,
      awardedBy: award.awardedBy,
      awardedByLogin: loginOf(award.awardedBy),
      createdAt: award.createdAt,
      activityId: award.activityId,
      activityName: award.activityName,
      badgeName: award.badgeName,
    }));
    return [...manual, ...awards].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
    );
  }

  async findGroupCatalog(filter: FindGroupCatalogFilter = {}): Promise<GroupCatalogRecord[]> {
    return this.findGroups({ courseId: filter.courseId }).then((items) =>
      items.map(({ id, courseId, courseName, courseCode, name, semester, lecturerLogin }) => ({
        id,
        courseId,
        courseName,
        courseCode,
        name,
        semester,
        lecturerLogin,
      })),
    );
  }

  async findGroups(filter: FindGroupsFilter = {}): Promise<GroupRecord[]> {
    return Array.from(this.groups.values())
      .filter(
        (g) =>
          (filter.lecturerId === undefined || g.lecturerId === filter.lecturerId) &&
          (filter.courseId === undefined || g.courseId === filter.courseId),
      )
      .map((g) => this.hydrateGroup(g))
      .sort((a, b) => a.courseName.localeCompare(b.courseName) || a.name.localeCompare(b.name));
  }

  async findGroupById(id: string): Promise<GroupRecord | null> {
    const raw = this.groups.get(id);
    return raw ? this.hydrateGroup(raw) : null;
  }

  async createGroup(data: CreateGroupData): Promise<GroupRecord> {
    const normalizedName = data.name.toLowerCase();
    for (const existing of this.groups.values()) {
      if (existing.courseId === data.courseId && existing.name.toLowerCase() === normalizedName) {
        throw new DuplicateGroupNameError();
      }
    }
    const now = new Date();
    const raw = {
      id: randomUUID(),
      courseId: data.courseId,
      lecturerId: data.lecturerId,
      name: data.name,
      semester: data.semester,
      description: data.description,
      createdAt: now,
      updatedAt: now,
    };
    this.groups.set(raw.id, raw);
    return this.hydrateGroup(raw);
  }

  async updateGroup(id: string, data: UpdateGroupData): Promise<GroupRecord | null> {
    const raw = this.groups.get(id);
    if (!raw) {
      return null;
    }
    if (data.name !== undefined) {
      const normalizedName = data.name.toLowerCase();
      for (const existing of this.groups.values()) {
        if (
          existing.id !== id &&
          existing.courseId === raw.courseId &&
          existing.name.toLowerCase() === normalizedName
        ) {
          throw new DuplicateGroupNameError();
        }
      }
      raw.name = data.name;
    }
    if (data.semester !== undefined) {
      raw.semester = data.semester;
    }
    if (data.description !== undefined) {
      raw.description = data.description;
    }
    raw.updatedAt = new Date();
    return this.hydrateGroup(raw);
  }

  async deleteGroup(id: string): Promise<boolean> {
    const deleted = this.groups.delete(id);
    this.students.delete(id);
    for (let i = this.pointTransactions.length - 1; i >= 0; i -= 1) {
      if (this.pointTransactions[i].groupId === id) {
        this.pointTransactions.splice(i, 1);
      }
    }
    for (let i = this.activityAwards.length - 1; i >= 0; i -= 1) {
      if (this.activityAwards[i].groupId === id) {
        this.activityAwards.splice(i, 1);
      }
    }
    return deleted;
  }

  async findGroupStudents(groupId: string): Promise<GroupStudentRecord[]> {
    return (this.students.get(groupId) ?? []).map((student) => ({
      ...student,
      pointsTotal: this.sumPoints(groupId, student.id),
    }));
  }

  async isStudentInGroup(groupId: string, studentId: string): Promise<boolean> {
    return (this.students.get(groupId) ?? []).some((student) => student.id === studentId);
  }

  async removeStudentFromGroup(groupId: string, studentId: string): Promise<boolean> {
    const members = this.students.get(groupId) ?? [];
    const remaining = members.filter((student) => student.id !== studentId);
    this.students.set(groupId, remaining);
    return remaining.length < members.length;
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

  private sumPoints(groupId: string, studentId: string): number {
    return this.historyEntries()
      .filter((row) => row.groupId === groupId && row.studentId === studentId)
      .reduce((sum, row) => sum + row.amount, 0);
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

  async importStudents(
    groupId: string,
    rawLogins: readonly string[],
  ): Promise<ImportGroupStudentsResult> {
    if (!this.groups.has(groupId)) {
      throw new GroupNotFoundError();
    }

    const { uniqueLogins, duplicatesCount } = prepareImportLogins(rawLogins);
    const members = this.students.get(groupId) ?? [];
    const memberIds = new Set(members.map((student) => student.id));
    const accounts = new Map<string, { id: string; role: UserSummary['role'] }>();
    const created = new Set<string>();
    const added = new Set<string>();

    for (const login of uniqueLogins) {
      let account = [...this.users.values()].find((user) => user.login.toLowerCase() === login);
      if (!account) {
        account = { id: randomUUID(), login, role: 'student' };
        this.users.set(account.id, account);
        created.add(login);
      }
      accounts.set(login, { id: account.id, role: account.role });
      if (account.role === 'student' && !memberIds.has(account.id)) {
        members.push({ id: account.id, login: account.login, assignedAt: new Date() });
        memberIds.add(account.id);
        added.add(account.id);
      }
    }

    this.students.set(groupId, members);
    return classifyImportedStudents({
      uniqueLogins,
      accounts,
      created,
      added,
      duplicatesCount,
    });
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
      studentCount: this.students.get(raw.id)?.length ?? 0,
    };
  }

  findGroupActivities(): never {
    throw new Error('Not used in these tests');
  }
  createGroupActivity(): never {
    throw new Error('Not used in these tests');
  }
  updateGroupActivity(): never {
    throw new Error('Not used in these tests');
  }
  deleteGroupActivity(): never {
    throw new Error('Not used in these tests');
  }
  bulkAwardActivity(): never {
    throw new Error('Not used in these tests');
  }
  updateActivityAward(): never {
    throw new Error('Not used in these tests');
  }
  deleteActivityAward(): never {
    throw new Error('Not used in these tests');
  }
  findActivityAwards(): never {
    throw new Error('Not used in these tests');
  }
  findActivityTemplates(): never {
    throw new Error('Not used in these tests');
  }
  findActivityTemplateById(): never {
    throw new Error('Not used in these tests');
  }
  createActivityTemplate(): never {
    throw new Error('Not used in these tests');
  }
  updateActivityTemplate(): never {
    throw new Error('Not used in these tests');
  }
  deleteActivityTemplate(): never {
    throw new Error('Not used in these tests');
  }
}

describe('Courses and Groups CRUD (e2e)', () => {
  let app: INestApplication;
  let tokenService: TokenService;
  let repository: InMemoryGroupsRepository;

  function cookieFor(user: { id: string; login: string; role: Role }): string {
    const token = tokenService.signAccessToken({
      userId: user.id,
      login: user.login,
      role: user.role,
    });
    return `${AUTH_COOKIE_NAME}=${token}`;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RevokedTokensRepository)
      .useClass(NoRevokedTokensRepository)
      .overrideProvider(GroupsRepository)
      .useClass(InMemoryGroupsRepository)
      .compile();

    app = moduleRef.createNestApplication();
    setupApp(app);
    await app.init();

    tokenService = moduleRef.get(TokenService);
    repository = moduleRef.get(GroupsRepository);
  });

  beforeEach(() => {
    repository.reset();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('rejects unauthenticated requests with 401 and student requests with 403', async () => {
    await request(app.getHttpServer()).get('/api/groups').expect(401);
    await request(app.getHttpServer()).get('/api/courses').expect(401);

    await request(app.getHttpServer())
      .get('/api/groups')
      .set('Cookie', cookieFor(STUDENT_1))
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/courses')
      .set('Cookie', cookieFor(STUDENT_1))
      .send(coursePayload({ name: 'IO' }))
      .expect(403);
  });

  it('creates and lists courses with syllabus fields and rejects duplicate course codes', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/courses')
      .set('Cookie', cookieFor(LECTURER_1))
      .send(
        coursePayload({
          name: 'Inżynieria oprogramowania',
          code: '06INFS',
          academicYear: '2026/27',
          semester: 'winter',
          degreeLevel: 'engineer',
          studyForm: 'full_time',
        }),
      )
      .expect(201);

    expect(created.body).toEqual(
      expect.objectContaining({
        name: 'Inżynieria oprogramowania',
        code: '06INFS',
        academicYear: '2026/27',
        semester: 'winter',
        degreeLevel: 'engineer',
        studyForm: 'full_time',
        groupCount: 0,
        createdBy: LECTURER_1.id,
      }),
    );

    await request(app.getHttpServer())
      .post('/api/courses')
      .set('Cookie', cookieFor(LECTURER_1))
      .send(coursePayload({ name: 'Inny przedmiot', code: '06infs' }))
      .expect(409);

    const list = await request(app.getHttpServer())
      .get('/api/courses')
      .set('Cookie', cookieFor(LECTURER_2))
      .expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].groupCount).toBe(0);
  });

  it('supports full CRUD for lecturer own groups and isolates groups between lecturers', async () => {
    const courseRes = await request(app.getHttpServer())
      .post('/api/courses')
      .set('Cookie', cookieFor(LECTURER_1))
      .send(coursePayload({ name: 'Inżynieria oprogramowania' }))
      .expect(201);
    const courseId = courseRes.body.id as string;

    const createRes = await request(app.getHttpServer())
      .post('/api/groups')
      .set('Cookie', cookieFor(LECTURER_1))
      .send({ courseId, name: 'Grupa 1', semester: '2026/27-Z', description: 'Wtorek 10:15' })
      .expect(201);
    const groupId = createRes.body.id as string;

    expect(createRes.body).toEqual(
      expect.objectContaining({
        id: groupId,
        courseId,
        courseName: 'Inżynieria oprogramowania',
        lecturerId: LECTURER_1.id,
        lecturerLogin: 'lecturer1',
        name: 'Grupa 1',
        semester: '2026/27-Z',
        studentCount: 0,
      }),
    );

    // Duplicate group name in same course (case-insensitive) -> 409
    await request(app.getHttpServer())
      .post('/api/groups')
      .set('Cookie', cookieFor(LECTURER_1))
      .send({ courseId, name: 'grupa 1' })
      .expect(409);

    // Lecturer 1 sees own group; Lecturer 2 sees empty list; Admin sees all
    const l1List = await request(app.getHttpServer())
      .get('/api/groups')
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(200);
    expect(l1List.body).toHaveLength(1);

    const l2List = await request(app.getHttpServer())
      .get('/api/groups')
      .set('Cookie', cookieFor(LECTURER_2))
      .expect(200);
    expect(l2List.body).toHaveLength(0);

    const adminList = await request(app.getHttpServer())
      .get(`/api/groups?courseId=${courseId}`)
      .set('Cookie', cookieFor(ADMIN_1))
      .expect(200);
    expect(adminList.body).toHaveLength(1);

    // IDOR protection: Lecturer 2 cannot read, update, or delete Lecturer 1's group
    await request(app.getHttpServer())
      .get(`/api/groups/${groupId}`)
      .set('Cookie', cookieFor(LECTURER_2))
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/groups/${groupId}`)
      .set('Cookie', cookieFor(LECTURER_2))
      .send({ name: 'Przejęta grupa' })
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/api/groups/${groupId}`)
      .set('Cookie', cookieFor(LECTURER_2))
      .expect(403);

    // Lecturer 1 updates own group
    const updated = await request(app.getHttpServer())
      .patch(`/api/groups/${groupId}`)
      .set('Cookie', cookieFor(LECTURER_1))
      .send({ name: 'Grupa 1A', semester: null })
      .expect(200);
    expect(updated.body).toEqual(expect.objectContaining({ name: 'Grupa 1A', semester: null }));

    // Lecturer 1 deletes own group
    await request(app.getHttpServer())
      .delete(`/api/groups/${groupId}`)
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(204);

    await request(app.getHttpServer())
      .get(`/api/groups/${groupId}`)
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(404);
  });

  it('prevents lecturer from assigning another owner, allows admin to assign lecturer, and validates inputs', async () => {
    const courseRes = await request(app.getHttpServer())
      .post('/api/courses')
      .set('Cookie', cookieFor(ADMIN_1))
      .send(coursePayload({ name: 'Algorytmy' }))
      .expect(201);
    const courseId = courseRes.body.id as string;

    // Lecturer cannot create a group for another lecturer
    await request(app.getHttpServer())
      .post('/api/groups')
      .set('Cookie', cookieFor(LECTURER_1))
      .send({ courseId, name: 'G1', lecturerId: LECTURER_2.id })
      .expect(403);

    // Admin cannot assign a student as group owner
    await request(app.getHttpServer())
      .post('/api/groups')
      .set('Cookie', cookieFor(ADMIN_1))
      .send({ courseId, name: 'G1', lecturerId: STUDENT_1.id })
      .expect(400);

    // Admin can assign Lecturer 2 as group owner
    const adminCreated = await request(app.getHttpServer())
      .post('/api/groups')
      .set('Cookie', cookieFor(ADMIN_1))
      .send({ courseId, name: 'G1', lecturerId: LECTURER_2.id })
      .expect(201);
    expect(adminCreated.body.lecturerId).toBe(LECTURER_2.id);

    // Non-existent course -> 404
    await request(app.getHttpServer())
      .post('/api/groups')
      .set('Cookie', cookieFor(LECTURER_1))
      .send({ courseId: '99999999-9999-4999-8999-999999999999', name: 'G2' })
      .expect(404);

    // Invalid UUID -> 400
    await request(app.getHttpServer())
      .get('/api/groups/not-a-uuid')
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(400);

    // Non-JSON content-type -> 415
    await request(app.getHttpServer())
      .post('/api/groups')
      .set('Cookie', cookieFor(LECTURER_1))
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send('name=G3')
      .expect(415);
  });

  describe('SCRUM-108: Courses GET/PATCH/DELETE and catalog courseId filter', () => {
    it('supports GET/PATCH /api/courses/:id for any lecturer and validates inputs', async () => {
      const created = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(LECTURER_1))
        .send(coursePayload({ name: 'Bazy danych', code: 'BD' }))
        .expect(201);
      const courseId = created.body.id as string;

      await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(LECTURER_2))
        .send(coursePayload({ name: 'Sieci', code: 'SK' }))
        .expect(201);

      // Any lecturer can read and edit any course.
      const got = await request(app.getHttpServer())
        .get(`/api/courses/${courseId}`)
        .set('Cookie', cookieFor(LECTURER_2))
        .expect(200);
      expect(got.body.name).toBe('Bazy danych');

      const patched = await request(app.getHttpServer())
        .patch(`/api/courses/${courseId}`)
        .set('Cookie', cookieFor(LECTURER_2))
        .send({
          name: 'Bazy danych II',
          academicYear: '2027/28',
          semester: 'summer',
          degreeLevel: 'master_post_eng',
          studyForm: 'part_time',
          code: null,
        })
        .expect(200);

      expect(patched.body).toEqual(
        expect.objectContaining({
          id: courseId,
          name: 'Bazy danych II',
          code: null,
          academicYear: '2027/28',
          semester: 'summer',
          degreeLevel: 'master_post_eng',
          studyForm: 'part_time',
        }),
      );

      // Re-assigning an existing code from another course -> 409.
      await request(app.getHttpServer())
        .patch(`/api/courses/${courseId}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ code: 'sk' })
        .expect(409);

      // Invalid academicYear, empty patch, invalid UUID, missing course, wrong Content-Type.
      await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(LECTURER_1))
        .send(coursePayload({ academicYear: '2026/28' }))
        .expect(400);

      await request(app.getHttpServer())
        .patch(`/api/courses/${courseId}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({})
        .expect(400);

      await request(app.getHttpServer())
        .patch(`/api/courses/${courseId}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .set('Content-Type', 'text/plain')
        .send('{"name":"X"}')
        .expect(415);

      await request(app.getHttpServer())
        .get('/api/courses/not-a-uuid')
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(400);

      await request(app.getHttpServer())
        .get('/api/courses/99999999-9999-4999-8999-999999999999')
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(404);
    });

    it('enforces DELETE /api/courses/:id RBAC (lecturer own empty vs 403/409, admin cascade)', async () => {
      const courseRes = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(LECTURER_1))
        .send(coursePayload({ name: 'Algorytmy' }))
        .expect(201);
      const courseId = courseRes.body.id as string;

      // Another lecturer gets 403 even on an empty course.
      await request(app.getHttpServer())
        .delete(`/api/courses/${courseId}`)
        .set('Cookie', cookieFor(LECTURER_2))
        .expect(403);

      // Add a group -> groupCount becomes 1; owner lecturer gets 409 Conflict.
      const groupRes = await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ courseId, name: 'Grupa 1' })
        .expect(201);
      const groupId = groupRes.body.id as string;

      const withGroup = await request(app.getHttpServer())
        .get(`/api/courses/${courseId}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);
      expect(withGroup.body.groupCount).toBe(1);

      await request(app.getHttpServer())
        .delete(`/api/courses/${courseId}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(409);

      // Admin cascade-deletes the non-empty course together with its groups.
      await request(app.getHttpServer())
        .delete(`/api/courses/${courseId}`)
        .set('Cookie', cookieFor(ADMIN_1))
        .expect(204);

      await request(app.getHttpServer())
        .get(`/api/courses/${courseId}`)
        .set('Cookie', cookieFor(ADMIN_1))
        .expect(404);
      await request(app.getHttpServer())
        .get(`/api/groups/${groupId}`)
        .set('Cookie', cookieFor(ADMIN_1))
        .expect(404);

      // Owner lecturer can delete their own empty course.
      const emptyRes = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(LECTURER_1))
        .send(coursePayload({ name: 'Pusty przedmiot' }))
        .expect(201);

      await request(app.getHttpServer())
        .delete(`/api/courses/${emptyRes.body.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(204);
    });

    it('filters GET /api/groups/catalog by ?courseId without exposing roster', async () => {
      const c1 = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(LECTURER_1))
        .send(coursePayload({ name: 'Algorytmy', code: 'ALG' }))
        .expect(201);
      const c2 = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(LECTURER_2))
        .send(coursePayload({ name: 'Bazy danych', code: 'BD' }))
        .expect(201);

      const g1 = await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ courseId: c1.body.id, name: 'Grupa ALG' })
        .expect(201);
      await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(LECTURER_2))
        .send({ courseId: c2.body.id, name: 'Grupa BD' })
        .expect(201);

      const filtered = await request(app.getHttpServer())
        .get(`/api/groups/catalog?courseId=${c1.body.id}`)
        .set('Cookie', cookieFor(LECTURER_2))
        .expect(200);

      expect(filtered.body).toEqual([
        {
          id: g1.body.id,
          courseId: c1.body.id,
          courseName: 'Algorytmy',
          courseCode: 'ALG',
          name: 'Grupa ALG',
          semester: null,
          lecturerLogin: 'lecturer1',
        },
      ]);

      await request(app.getHttpServer())
        .get('/api/groups/catalog?courseId=not-a-uuid')
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(400);
    });
  });

  describe('GET /api/groups/:id/students', () => {
    async function createGroupOf(owner: UserSummary): Promise<string> {
      const courseRes = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(ADMIN_1))
        .send(coursePayload({ name: 'Programowanie obiektowe' }))
        .expect(201);
      const groupRes = await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(ADMIN_1))
        .send({ courseId: courseRes.body.id, name: 'Grupa 2', lecturerId: owner.id })
        .expect(201);
      return groupRes.body.id as string;
    }

    it('returns the students of the lecturer own group with ISO assignment dates', async () => {
      const groupId = await createGroupOf(LECTURER_1);
      repository.students.set(groupId, [
        { id: STUDENT_1.id, login: 's500001', assignedAt: new Date('2026-11-18T10:00:00.000Z') },
        {
          id: '55555555-5555-4555-8555-555555555555',
          login: 's500002',
          assignedAt: new Date('2026-11-18T10:00:00.000Z'),
        },
      ]);

      const res = await request(app.getHttpServer())
        .get(`/api/groups/${groupId}/students`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);

      expect(res.body).toEqual([
        {
          id: STUDENT_1.id,
          login: 's500001',
          assignedAt: '2026-11-18T10:00:00.000Z',
          pointsTotal: 0,
        },
        {
          id: '55555555-5555-4555-8555-555555555555',
          login: 's500002',
          assignedAt: '2026-11-18T10:00:00.000Z',
          pointsTotal: 0,
        },
      ]);
    });

    it('returns an empty list for a group without students', async () => {
      const groupId = await createGroupOf(LECTURER_1);

      const res = await request(app.getHttpServer())
        .get(`/api/groups/${groupId}/students`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);

      expect(res.body).toEqual([]);
    });

    it('lets an admin read the students of any group', async () => {
      const groupId = await createGroupOf(LECTURER_2);

      await request(app.getHttpServer())
        .get(`/api/groups/${groupId}/students`)
        .set('Cookie', cookieFor(ADMIN_1))
        .expect(200);
    });

    it('returns 403 for another lecturer group, 404 for a missing group and 400 for a bad id', async () => {
      const groupId = await createGroupOf(LECTURER_2);

      await request(app.getHttpServer())
        .get(`/api/groups/${groupId}/students`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/groups/99999999-9999-4999-8999-999999999999/students')
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(404);

      await request(app.getHttpServer())
        .get('/api/groups/not-a-uuid/students')
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(400);
    });

    it('returns 401 without a session and 403 for a student', async () => {
      const groupId = await createGroupOf(LECTURER_1);

      await request(app.getHttpServer()).get(`/api/groups/${groupId}/students`).expect(401);
      await request(app.getHttpServer())
        .get(`/api/groups/${groupId}/students`)
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(403);
    });
  });

  describe('GET /api/groups/catalog', () => {
    it('returns 401 without a session', async () => {
      await request(app.getHttpServer()).get('/api/groups/catalog').expect(401);
    });

    it('returns an empty list when no groups exist', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/groups/catalog')
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(200);

      expect(res.body).toEqual([]);
    });

    it('lists all groups across lecturers for a student without roster or private fields', async () => {
      const algRes = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(ADMIN_1))
        .send(coursePayload({ name: 'Algorytmy', code: 'ALG' }))
        .expect(201);
      const ioRes = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(LECTURER_1))
        .send(coursePayload({ name: 'Inżynieria oprogramowania', code: null }))
        .expect(201);

      const gIoRes = await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ courseId: ioRes.body.id, name: 'Grupa B', semester: '2026/27-Z' })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/groups/${gIoRes.body.id}/students/import`)
        .set('Cookie', cookieFor(LECTURER_1))
        .attach('file', Buffer.from('login\ns500101\ns500102\n'), 'students.csv')
        .expect(200);

      const resBeforeNew = await request(app.getHttpServer())
        .get('/api/groups/catalog')
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(200);

      expect(resBeforeNew.body).toEqual([
        {
          id: gIoRes.body.id,
          courseId: ioRes.body.id,
          courseName: 'Inżynieria oprogramowania',
          courseCode: null,
          name: 'Grupa B',
          semester: '2026/27-Z',
          lecturerLogin: 'lecturer1',
        },
      ]);

      // Newly created group by another lecturer appears immediately.
      const gAlgRes = await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(ADMIN_1))
        .send({
          courseId: algRes.body.id,
          name: 'Grupa A',
          semester: null,
          lecturerId: LECTURER_2.id,
        })
        .expect(201);

      const resAfterNew = await request(app.getHttpServer())
        .get('/api/groups/catalog')
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(200);

      expect(resAfterNew.body).toEqual([
        {
          id: gAlgRes.body.id,
          courseId: algRes.body.id,
          courseName: 'Algorytmy',
          courseCode: 'ALG',
          name: 'Grupa A',
          semester: null,
          lecturerLogin: 'lecturer2',
        },
        {
          id: gIoRes.body.id,
          courseId: ioRes.body.id,
          courseName: 'Inżynieria oprogramowania',
          courseCode: null,
          name: 'Grupa B',
          semester: '2026/27-Z',
          lecturerLogin: 'lecturer1',
        },
      ]);

      const serialized = JSON.stringify(resAfterNew.body);
      expect(serialized).not.toContain('s500101');
      expect(serialized).not.toContain('studentCount');
      expect(serialized).not.toContain('lecturerId');
    });

    it('returns 401 for an expired, foreign-signed or malformed session cookie', async () => {
      const expired = jwt.sign({ login: STUDENT_1.login, role: 'student' }, getJwtSecret(), {
        subject: STUDENT_1.id,
        jwtid: randomUUID(),
        expiresIn: -10,
      });
      const foreign = jwt.sign(
        { login: STUDENT_1.login, role: 'student' },
        'not-the-server-secret',
        {
          subject: STUDENT_1.id,
          jwtid: randomUUID(),
          expiresIn: 60,
        },
      );

      for (const token of [expired, foreign, 'not-a-jwt']) {
        await request(app.getHttpServer())
          .get('/api/groups/catalog')
          .set('Cookie', `${AUTH_COOKIE_NAME}=${token}`)
          .expect(401);
      }
    });

    it('returns the same full catalog to every signed-in role, regardless of ownership or membership', async () => {
      const courseRes = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(ADMIN_1))
        .send(coursePayload({ name: 'Sieci komputerowe', code: 'SK' }))
        .expect(201);

      const ownRes = await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ courseId: courseRes.body.id, name: 'Grupa 1' })
        .expect(201);
      await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(LECTURER_2))
        .send({ courseId: courseRes.body.id, name: 'Grupa 2' })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/groups/${ownRes.body.id}/students/import`)
        .set('Cookie', cookieFor(LECTURER_1))
        .attach('file', Buffer.from(`login\n${STUDENT_1.login}\n`), 'students.csv')
        .expect(200);

      const bodies = [];
      for (const user of [STUDENT_1, LECTURER_1, LECTURER_2, ADMIN_1]) {
        const res = await request(app.getHttpServer())
          .get('/api/groups/catalog')
          .set('Cookie', cookieFor(user))
          .expect(200);
        bodies.push(res.body);
      }

      expect(bodies[0].map((item: { name: string }) => item.name)).toEqual(['Grupa 1', 'Grupa 2']);
      for (const body of bodies.slice(1)) {
        expect(body).toEqual(bodies[0]);
      }
    });

    it('exposes only the catalog fields, even for a group with a description and students', async () => {
      const courseRes = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(LECTURER_1))
        .send(coursePayload({ name: 'Bazy danych', code: 'BD', description: 'Opis przedmiotu' }))
        .expect(201);
      const groupRes = await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(LECTURER_1))
        .send({
          courseId: courseRes.body.id,
          name: 'Grupa 1',
          semester: '2026/27-Z',
          description: 'Wewnętrzna notatka prowadzącego',
        })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/groups/${groupRes.body.id}/students/import`)
        .set('Cookie', cookieFor(LECTURER_1))
        .attach('file', Buffer.from('login\ns500201\n'), 'students.csv')
        .expect(200);

      const res = await request(app.getHttpServer())
        .get('/api/groups/catalog')
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(200);

      expect(res.body).toHaveLength(1);
      expect(Object.keys(res.body[0]).sort()).toEqual([
        'courseCode',
        'courseId',
        'courseName',
        'id',
        'lecturerLogin',
        'name',
        'semester',
      ]);
      const serialized = JSON.stringify(res.body);
      expect(serialized).not.toContain('s500201');
      expect(serialized).not.toContain('Wewnętrzna notatka');
      expect(serialized).not.toContain(LECTURER_1.id);
    });

    it('reflects renamed and deleted groups', async () => {
      const courseRes = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(LECTURER_1))
        .send(coursePayload({ name: 'Analiza matematyczna' }))
        .expect(201);
      const groupRes = await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ courseId: courseRes.body.id, name: 'Grupa 1' })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/api/groups/${groupRes.body.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ name: 'Grupa 1A', semester: '2026/27-L' })
        .expect(200);

      const renamed = await request(app.getHttpServer())
        .get('/api/groups/catalog')
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(200);
      expect(renamed.body).toEqual([
        expect.objectContaining({ id: groupRes.body.id, name: 'Grupa 1A', semester: '2026/27-L' }),
      ]);

      await request(app.getHttpServer())
        .delete(`/api/groups/${groupRes.body.id}`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(204);

      const afterDelete = await request(app.getHttpServer())
        .get('/api/groups/catalog')
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(200);
      expect(afterDelete.body).toEqual([]);
    });

    it('does not let a student reach the roster or group details next to the catalog', async () => {
      const courseRes = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(LECTURER_1))
        .send(coursePayload({ name: 'Algorytmy' }))
        .expect(201);
      const groupRes = await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ courseId: courseRes.body.id, name: 'Grupa 1' })
        .expect(201);

      await request(app.getHttpServer())
        .get(`/api/groups/${groupRes.body.id}`)
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(403);
      await request(app.getHttpServer())
        .get(`/api/groups/${groupRes.body.id}/students`)
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(403);
    });
  });

  it('validates create and update payloads and returns 404 for a missing group', async () => {
    const courseRes = await request(app.getHttpServer())
      .post('/api/courses')
      .set('Cookie', cookieFor(LECTURER_1))
      .send(coursePayload({ name: 'Inżynieria oprogramowania' }))
      .expect(201);
    const courseId = courseRes.body.id as string;

    await request(app.getHttpServer())
      .post('/api/groups')
      .set('Cookie', cookieFor(LECTURER_1))
      .send({ courseId, name: '   ' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/groups')
      .set('Cookie', cookieFor(LECTURER_1))
      .send({ name: 'Grupa 1' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/groups')
      .set('Cookie', cookieFor(STUDENT_1))
      .send({ courseId, name: 'Grupa 1' })
      .expect(403);

    const first = await request(app.getHttpServer())
      .post('/api/groups')
      .set('Cookie', cookieFor(LECTURER_1))
      .send({ courseId, name: 'Grupa 1' })
      .expect(201);
    const groupId = first.body.id as string;

    await request(app.getHttpServer())
      .post('/api/groups')
      .set('Cookie', cookieFor(LECTURER_1))
      .send({ courseId, name: 'Grupa 2' })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/groups/${groupId}`)
      .set('Cookie', cookieFor(LECTURER_1))
      .send({})
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/api/groups/${groupId}`)
      .set('Cookie', cookieFor(LECTURER_1))
      .send({ name: '  ' })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/api/groups/${groupId}`)
      .set('Cookie', cookieFor(LECTURER_1))
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send('name=Grupa%201A')
      .expect(415);

    await request(app.getHttpServer())
      .patch(`/api/groups/${groupId}`)
      .set('Cookie', cookieFor(LECTURER_1))
      .send({ name: 'grupa 2' })
      .expect(409);

    const missingId = '99999999-9999-4999-8999-999999999999';
    for (const user of [LECTURER_1, ADMIN_1]) {
      await request(app.getHttpServer())
        .get(`/api/groups/${missingId}`)
        .set('Cookie', cookieFor(user))
        .expect(404);

      await request(app.getHttpServer())
        .patch(`/api/groups/${missingId}`)
        .set('Cookie', cookieFor(user))
        .send({ name: 'Nieistniejąca' })
        .expect(404);

      await request(app.getHttpServer())
        .delete(`/api/groups/${missingId}`)
        .set('Cookie', cookieFor(user))
        .expect(404);
    }

    await request(app.getHttpServer())
      .get('/api/groups?courseId=not-a-uuid')
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(400);
  });

  it('filters a lecturer list by course and lets an admin manage another lecturer group', async () => {
    const courseARes = await request(app.getHttpServer())
      .post('/api/courses')
      .set('Cookie', cookieFor(LECTURER_1))
      .send(coursePayload({ name: 'Inżynieria oprogramowania' }))
      .expect(201);
    const courseA = courseARes.body.id as string;

    const courseBRes = await request(app.getHttpServer())
      .post('/api/courses')
      .set('Cookie', cookieFor(LECTURER_1))
      .send(coursePayload({ name: 'Algorytmy' }))
      .expect(201);
    const courseB = courseBRes.body.id as string;

    const groupARes = await request(app.getHttpServer())
      .post('/api/groups')
      .set('Cookie', cookieFor(LECTURER_1))
      .send({ courseId: courseA, name: 'Grupa 1' })
      .expect(201);
    const groupA = groupARes.body.id as string;

    const groupBRes = await request(app.getHttpServer())
      .post('/api/groups')
      .set('Cookie', cookieFor(LECTURER_1))
      .send({ courseId: courseB, name: 'Grupa 2' })
      .expect(201);
    const groupB = groupBRes.body.id as string;

    const filtered = await request(app.getHttpServer())
      .get(`/api/groups?courseId=${courseA}`)
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(200);
    expect(filtered.body).toEqual([expect.objectContaining({ id: groupA, name: 'Grupa 1' })]);

    const ownList = await request(app.getHttpServer())
      .get('/api/groups')
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(200);
    expect(ownList.body).toHaveLength(2);

    const otherList = await request(app.getHttpServer())
      .get('/api/groups')
      .set('Cookie', cookieFor(LECTURER_2))
      .expect(200);
    expect(otherList.body).toHaveLength(0);

    const adminList = await request(app.getHttpServer())
      .get('/api/groups')
      .set('Cookie', cookieFor(ADMIN_1))
      .expect(200);
    expect(adminList.body).toHaveLength(2);

    const adminGet = await request(app.getHttpServer())
      .get(`/api/groups/${groupA}`)
      .set('Cookie', cookieFor(ADMIN_1))
      .expect(200);
    expect(adminGet.body).toEqual(
      expect.objectContaining({ id: groupA, lecturerId: LECTURER_1.id }),
    );

    const adminPatch = await request(app.getHttpServer())
      .patch(`/api/groups/${groupA}`)
      .set('Cookie', cookieFor(ADMIN_1))
      .send({ description: 'Poprawka administratora' })
      .expect(200);
    expect(adminPatch.body.description).toBe('Poprawka administratora');

    const ownerGet = await request(app.getHttpServer())
      .get(`/api/groups/${groupA}`)
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(200);
    expect(ownerGet.body.description).toBe('Poprawka administratora');

    await request(app.getHttpServer())
      .delete(`/api/groups/${groupA}`)
      .set('Cookie', cookieFor(ADMIN_1))
      .expect(204);

    await request(app.getHttpServer())
      .get(`/api/groups/${groupA}`)
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(404);

    const remaining = await request(app.getHttpServer())
      .get('/api/groups')
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(200);
    expect(remaining.body).toEqual([expect.objectContaining({ id: groupB })]);
  });

  it('imports students into a group, skips them on re-import, and rejects an invalid CSV', async () => {
    const courseRes = await request(app.getHttpServer())
      .post('/api/courses')
      .set('Cookie', cookieFor(LECTURER_1))
      .send(coursePayload({ name: 'Inżynieria oprogramowania' }))
      .expect(201);
    const courseId = courseRes.body.id as string;

    const groupRes = await request(app.getHttpServer())
      .post('/api/groups')
      .set('Cookie', cookieFor(LECTURER_1))
      .send({ courseId, name: 'Grupa 1' })
      .expect(201);
    const groupId = groupRes.body.id as string;

    const csv = Buffer.from(
      [
        'login;name',
        's1;Jan',
        'S2;Anna',
        's1;Jan ponownie',
        'student1;Istniejący',
        'lecturer1;Prowadzący',
        'bad login;Ola',
      ].join('\n'),
    );

    const first = await request(app.getHttpServer())
      .post(`/api/groups/${groupId}/students/import`)
      .set('Cookie', cookieFor(LECTURER_1))
      .attach('file', csv, 'students.csv')
      .expect(200);

    expect(first.body).toEqual({
      added: 3,
      addedLogins: ['s1', 's2', 'student1'],
      createdAccounts: 2,
      createdLogins: ['s1', 's2'],
      alreadyInGroup: 0,
      alreadyInGroupLogins: [],
      notStudentLogins: ['lecturer1'],
      duplicatesInFile: 1,
      invalid: 1,
      errors: [{ row: 7, value: 'bad login', reason: 'Login contains invalid characters' }],
    });

    const afterImport = await request(app.getHttpServer())
      .get(`/api/groups/${groupId}`)
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(200);
    expect(afterImport.body.studentCount).toBe(3);

    const second = await request(app.getHttpServer())
      .post(`/api/groups/${groupId}/students/import`)
      .set('Cookie', cookieFor(LECTURER_1))
      .attach('file', csv, 'students.csv')
      .expect(200);

    expect(second.body).toEqual({
      added: 0,
      addedLogins: [],
      createdAccounts: 0,
      createdLogins: [],
      alreadyInGroup: 3,
      alreadyInGroupLogins: ['s1', 's2', 'student1'],
      notStudentLogins: ['lecturer1'],
      duplicatesInFile: 1,
      invalid: 1,
      errors: [{ row: 7, value: 'bad login', reason: 'Login contains invalid characters' }],
    });

    const afterReimport = await request(app.getHttpServer())
      .get(`/api/groups/${groupId}`)
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(200);
    expect(afterReimport.body.studentCount).toBe(3);

    await request(app.getHttpServer())
      .post(`/api/groups/${groupId}/students/import`)
      .set('Cookie', cookieFor(LECTURER_2))
      .attach('file', csv, 'students.csv')
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/groups/${groupId}/students/import`)
      .set('Cookie', cookieFor(LECTURER_1))
      .attach('file', Buffer.from('user\ns1\n'), 'students.csv')
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/groups/${groupId}/students/import`)
      .attach('file', csv, 'students.csv')
      .expect(401);
  });

  it('maps Moodle E-mail to login: creates, links, skips staff, and does not duplicate', async () => {
    const courseRes = await request(app.getHttpServer())
      .post('/api/courses')
      .set('Cookie', cookieFor(LECTURER_1))
      .send(coursePayload({ name: 'Inżynieria oprogramowania' }))
      .expect(201);

    const groupRes = await request(app.getHttpServer())
      .post('/api/groups')
      .set('Cookie', cookieFor(LECTURER_1))
      .send({ courseId: courseRes.body.id, name: 'Grupa Moodle' })
      .expect(201);
    const groupId = groupRes.body.id as string;

    // Mapping (SCRUM-99): login = local-part of E-mail; Numer ID only marks the format.
    const moodle = Buffer.from(
      [
        '"Imię","Nazwisko","Numer ID","E-mail","Suma ocen w kursie (Punkty)","Ostatnio pobrane z tego kursu"',
        '"Jan","Kowalski","s500001","s1@st.amu.edu.pl","4,50","1795871103"',
        '"Anna","Nowak","s500002","S2@ST.AMU.EDU.PL","-","-"',
        '"Istniejący","Student","s500003","student1@st.amu.edu.pl","10,00","-"',
        '"Prowadzący","Jeden","p1","lecturer1@amu.edu.pl","-","-"',
        '"Admin","Jeden","a1","admin1@amu.edu.pl","-","-"',
        '"Ola","Brak","s500004","","-","-"',
      ].join('\n'),
    );

    const first = await request(app.getHttpServer())
      .post(`/api/groups/${groupId}/students/import`)
      .set('Cookie', cookieFor(LECTURER_1))
      .attach('file', moodle, 'Oceny.csv')
      .expect(200);

    expect(first.body).toEqual({
      added: 3,
      addedLogins: ['s1', 's2', 'student1'],
      createdAccounts: 2,
      createdLogins: ['s1', 's2'],
      alreadyInGroup: 0,
      alreadyInGroupLogins: [],
      notStudentLogins: ['lecturer1', 'admin1'],
      duplicatesInFile: 0,
      invalid: 1,
      errors: [{ row: 7, value: '', reason: 'E-mail is empty' }],
    });

    const afterImport = await request(app.getHttpServer())
      .get(`/api/groups/${groupId}`)
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(200);
    expect(afterImport.body.studentCount).toBe(3);

    const members = await request(app.getHttpServer())
      .get(`/api/groups/${groupId}/students`)
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(200);
    expect(members.body.map((row: { login: string }) => row.login).sort()).toEqual([
      's1',
      's2',
      'student1',
    ]);

    const second = await request(app.getHttpServer())
      .post(`/api/groups/${groupId}/students/import`)
      .set('Cookie', cookieFor(LECTURER_1))
      .attach('file', moodle, 'Oceny.csv')
      .expect(200);

    expect(second.body).toEqual({
      added: 0,
      addedLogins: [],
      createdAccounts: 0,
      createdLogins: [],
      alreadyInGroup: 3,
      alreadyInGroupLogins: ['s1', 's2', 'student1'],
      notStudentLogins: ['lecturer1', 'admin1'],
      duplicatesInFile: 0,
      invalid: 1,
      errors: [{ row: 7, value: '', reason: 'E-mail is empty' }],
    });

    const afterReimport = await request(app.getHttpServer())
      .get(`/api/groups/${groupId}`)
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(200);
    expect(afterReimport.body.studentCount).toBe(3);
  });

  it('imports full 24-column Moodle export (CRLF, -0 grades), ignores scores, and keeps login regression intact', async () => {
    const courseRes = await request(app.getHttpServer())
      .post('/api/courses')
      .set('Cookie', cookieFor(LECTURER_1))
      .send(coursePayload({ name: 'Inżynieria oprogramowania' }))
      .expect(201);

    const groupRes = await request(app.getHttpServer())
      .post('/api/groups')
      .set('Cookie', cookieFor(LECTURER_1))
      .send({ courseId: courseRes.body.id, name: 'Grupa Moodle Full' })
      .expect(201);
    const groupId = groupRes.body.id as string;

    const fullHeader = [
      'Imię',
      'Nazwisko',
      'Numer ID',
      'Instytucja',
      'Wydział',
      'E-mail',
      'w całym kursie (Punkty)',
      'Ocena w I terminie (Punkty)',
      'Suma Wejściówki (Punkty)',
      'Wejściówka nr 1 (Punkty)',
      'Wejściówka nr 2 (Punkty)',
      'Wejściówka nr 3 (Punkty)',
      'Wejściówka nr 4 (Punkty)',
      'Wejściówka nr 5 (Punkty)',
      'Wejściówka nr 6 (Punkty)',
      'Wejściówka nr 7 (Punkty)',
      'Wejściówka nr 8 (Punkty)',
      'Wejściówka nr 9 (Punkty)',
      'Wejściówka nr 10 (Punkty)',
      'Wejściówka nr 11 (Punkty)',
      'Wejściówka nr 12 (Punkty)',
      'Wejściówka nr 13 (Punkty)',
      'KOLOKWIUM (Punkty)',
      'Ostatnio pobrane z tego kursu',
    ].join(',');
    const scores =
      '26.25,2.00,26.25,5.00,5.00,5.00,2.75,4.00,4.50,-0,-0,-0,-0,-0,-0,-0,-0,1795169168';

    const moodle = Buffer.from(
      [
        fullHeader,
        `Jan,Kowalski,123456,,,s500010@st.amu.edu.pl,${scores}`,
        `Anna,Nowak,123457,,,S500011@ST.AMU.EDU.PL,${scores}`,
        `Jan,Kowalski,123456,,,s500010@st.amu.edu.pl,${scores}`,
        `Istniejący,Student,123458,,,student1@st.amu.edu.pl,${scores}`,
        `Prowadzący,Jeden,,,,lecturer1@amu.edu.pl,${scores}`,
        `anonymised,anonymised,123459,,,anonymised,${scores}`,
      ].join('\r\n'),
    );

    const first = await request(app.getHttpServer())
      .post(`/api/groups/${groupId}/students/import`)
      .set('Cookie', cookieFor(LECTURER_1))
      .attach('file', moodle, 'dane.csv')
      .expect(200);

    expect(first.body).toEqual({
      added: 3,
      addedLogins: ['s500010', 's500011', 'student1'],
      createdAccounts: 2,
      createdLogins: ['s500010', 's500011'],
      alreadyInGroup: 0,
      alreadyInGroupLogins: [],
      notStudentLogins: ['lecturer1'],
      duplicatesInFile: 1,
      invalid: 1,
      errors: [{ row: 7, value: 'anonymised', reason: 'E-mail is not a valid address' }],
    });

    // Grade columns are ignored: student entries keep only membership metadata and 0 points.
    const studentsRes = await request(app.getHttpServer())
      .get(`/api/groups/${groupId}/students`)
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(200);
    expect(studentsRes.body).toHaveLength(3);
    for (const row of studentsRes.body as Array<Record<string, unknown>>) {
      expect(Object.keys(row).sort()).toEqual(['assignedAt', 'id', 'login', 'pointsTotal']);
      expect(row.pointsTotal).toBe(0);
    }

    // Re-import does not duplicate memberships.
    const second = await request(app.getHttpServer())
      .post(`/api/groups/${groupId}/students/import`)
      .set('Cookie', cookieFor(LECTURER_1))
      .attach('file', moodle, 'dane.csv')
      .expect(200);

    expect(second.body).toEqual({
      added: 0,
      addedLogins: [],
      createdAccounts: 0,
      createdLogins: [],
      alreadyInGroup: 3,
      alreadyInGroupLogins: ['s500010', 's500011', 'student1'],
      notStudentLogins: ['lecturer1'],
      duplicatesInFile: 1,
      invalid: 1,
      errors: [{ row: 7, value: 'anonymised', reason: 'E-mail is not a valid address' }],
    });

    // Regression: legacy "login" CSV still works on the same group.
    const legacy = await request(app.getHttpServer())
      .post(`/api/groups/${groupId}/students/import`)
      .set('Cookie', cookieFor(LECTURER_1))
      .attach('file', Buffer.from('login;name\ns500012;Piotr\n'), 'legacy.csv')
      .expect(200);
    expect(legacy.body.addedLogins).toEqual(['s500012']);
  });

  it('deletes a group, unenrolls its students and keeps their accounts', async () => {
    const courseRes = await request(app.getHttpServer())
      .post('/api/courses')
      .set('Cookie', cookieFor(LECTURER_1))
      .send(coursePayload({ name: 'Bazy danych' }))
      .expect(201);

    const groupRes = await request(app.getHttpServer())
      .post('/api/groups')
      .set('Cookie', cookieFor(LECTURER_1))
      .send({ courseId: courseRes.body.id, name: 'Grupa do usunięcia' })
      .expect(201);
    const groupId = groupRes.body.id as string;

    await request(app.getHttpServer())
      .post(`/api/groups/${groupId}/students/import`)
      .set('Cookie', cookieFor(LECTURER_1))
      .attach('file', Buffer.from('login\ns500101\ns500102\n'), 'students.csv')
      .expect(200);

    const before = await request(app.getHttpServer())
      .get(`/api/groups/${groupId}/students`)
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(200);
    expect(before.body).toHaveLength(2);
    const importedIds = (before.body as Array<{ id: string }>).map((row) => row.id);
    for (const id of importedIds) {
      expect(repository.users.has(id)).toBe(true);
    }

    await request(app.getHttpServer())
      .delete(`/api/groups/${groupId}`)
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(204);

    await request(app.getHttpServer())
      .get(`/api/groups/${groupId}`)
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/groups/${groupId}/students`)
      .set('Cookie', cookieFor(LECTURER_1))
      .expect(404);

    expect(repository.students.has(groupId)).toBe(false);
    expect(repository.groups.has(groupId)).toBe(false);
    for (const id of importedIds) {
      expect(repository.users.has(id)).toBe(true);
    }
  });

  describe('POST /api/groups/:id/students/:studentId/points', () => {
    async function createGroupWithStudent(): Promise<{ groupId: string }> {
      const courseRes = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(LECTURER_1))
        .send(coursePayload({ name: 'Punkty' }))
        .expect(201);
      const groupRes = await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ courseId: courseRes.body.id, name: 'Grupa punktów' })
        .expect(201);
      const groupId = groupRes.body.id as string;
      repository.students.set(groupId, [
        { id: STUDENT_1.id, login: STUDENT_1.login, assignedAt: new Date() },
      ]);
      return { groupId };
    }

    it('awards points, appends a second transaction, and returns 201', async () => {
      const { groupId } = await createGroupWithStudent();

      const first = await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/students/${STUDENT_1.id}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 1.5, comment: 'Aktywność' })
        .expect(201);

      expect(first.body).toEqual({
        id: expect.any(String),
        studentId: STUDENT_1.id,
        awardedBy: LECTURER_1.id,
        amount: 1.5,
        comment: 'Aktywność',
        createdAt: expect.any(String),
        pointsTotal: 1.5,
      });
      expect(repository.pointTransactions).toHaveLength(1);

      const second = await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/students/${STUDENT_1.id}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: -0.5 })
        .expect(201);

      expect(second.body.id).not.toBe(first.body.id);
      expect(second.body.amount).toBe(-0.5);
      expect(second.body.comment).toBeNull();
      expect(second.body.pointsTotal).toBe(1);
      expect(repository.pointTransactions).toHaveLength(2);
      expect(repository.pointTransactions.map((row) => row.amount)).toEqual([1.5, -0.5]);

      const students = await request(app.getHttpServer())
        .get(`/api/groups/${groupId}/students`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);
      expect(students.body).toEqual([
        expect.objectContaining({
          id: STUDENT_1.id,
          pointsTotal: 1,
        }),
      ]);
    });

    it('lets an admin award points in another lecturer group', async () => {
      const { groupId } = await createGroupWithStudent();

      const res = await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/students/${STUDENT_1.id}/points`)
        .set('Cookie', cookieFor(ADMIN_1))
        .send({ amount: 2 })
        .expect(201);

      expect(res.body.awardedBy).toBe(ADMIN_1.id);
    });

    it('returns 404 when the student is not in the group', async () => {
      const { groupId } = await createGroupWithStudent();
      const outsider = '55555555-5555-4555-8555-555555555555';

      await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/students/${outsider}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 1 })
        .expect(404);

      expect(repository.pointTransactions).toHaveLength(0);
    });

    it('returns 403 for another lecturer, 401 without a session and 403 for a student', async () => {
      const { groupId } = await createGroupWithStudent();
      const path = `/api/groups/${groupId}/students/${STUDENT_1.id}/points`;

      await request(app.getHttpServer())
        .post(path)
        .set('Cookie', cookieFor(LECTURER_2))
        .send({ amount: 1 })
        .expect(403);

      await request(app.getHttpServer()).post(path).send({ amount: 1 }).expect(401);

      await request(app.getHttpServer())
        .post(path)
        .set('Cookie', cookieFor(STUDENT_1))
        .send({ amount: 1 })
        .expect(403);
    });

    it('returns 400 for invalid amount and 415 for a non-JSON body', async () => {
      const { groupId } = await createGroupWithStudent();
      const path = `/api/groups/${groupId}/students/${STUDENT_1.id}/points`;

      await request(app.getHttpServer())
        .post(path)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 0 })
        .expect(400);

      await request(app.getHttpServer())
        .post(path)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 1.234 })
        .expect(400);

      await request(app.getHttpServer())
        .post(path)
        .set('Cookie', cookieFor(LECTURER_1))
        .set('Content-Type', 'application/x-www-form-urlencoded')
        .send('amount=1')
        .expect(415);
    });
  });

  describe('GET /api/groups/:id/points', () => {
    async function createGroupWithStudent(): Promise<{ groupId: string }> {
      const courseRes = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(LECTURER_1))
        .send(coursePayload({ name: 'Historia punktów' }))
        .expect(201);
      const groupRes = await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ courseId: courseRes.body.id, name: 'Grupa historii' })
        .expect(201);
      const groupId = groupRes.body.id as string;
      repository.students.set(groupId, [
        { id: STUDENT_1.id, login: STUDENT_1.login, assignedAt: new Date() },
      ]);
      return { groupId };
    }

    it('returns totals and chronological history after awards', async () => {
      const { groupId } = await createGroupWithStudent();

      const empty = await request(app.getHttpServer())
        .get(`/api/groups/${groupId}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);
      expect(empty.body).toEqual([
        {
          studentId: STUDENT_1.id,
          login: STUDENT_1.login,
          pointsTotal: 0,
          transactions: [],
        },
      ]);

      await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/students/${STUDENT_1.id}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 1.5, comment: 'Pierwsza' })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/students/${STUDENT_1.id}/points`)
        .set('Cookie', cookieFor(ADMIN_1))
        .send({ amount: -0.5, comment: 'Korekta' })
        .expect(201);

      // Distinct timestamps so order is not tied to random UUID tie-break when createdAt collides.
      const awards = repository.pointTransactions.filter((row) => row.groupId === groupId);
      expect(awards).toHaveLength(2);
      awards[0].createdAt = new Date('2026-01-01T10:00:00.000Z');
      awards[1].createdAt = new Date('2026-01-01T10:00:01.000Z');

      const res = await request(app.getHttpServer())
        .get(`/api/groups/${groupId}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);

      expect(res.body).toEqual([
        {
          studentId: STUDENT_1.id,
          login: STUDENT_1.login,
          pointsTotal: 1,
          transactions: [
            {
              id: expect.any(String),
              amount: 1.5,
              comment: 'Pierwsza',
              awardedBy: LECTURER_1.id,
              awardedByLogin: LECTURER_1.login,
              createdAt: expect.any(String),
              ...MANUAL_HISTORY_FIELDS,
            },
            {
              id: expect.any(String),
              amount: -0.5,
              comment: 'Korekta',
              awardedBy: ADMIN_1.id,
              awardedByLogin: ADMIN_1.login,
              createdAt: expect.any(String),
              ...MANUAL_HISTORY_FIELDS,
            },
          ],
        },
      ]);
      expect(res.body[0].transactions[0].createdAt <= res.body[0].transactions[1].createdAt).toBe(
        true,
      );
    });

    it('adds activity awards (override, base points, badge as 0) to totals and history (SCRUM-155)', async () => {
      const { groupId } = await createGroupWithStudent();
      await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/students/${STUDENT_1.id}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 2, comment: 'Ręcznie' })
        .expect(201);
      const [manual] = repository.pointTransactions.filter((row) => row.groupId === groupId);
      manual.createdAt = new Date('2026-12-01T10:00:00.000Z');

      const award = (overrides: Partial<SeededActivityAward>): SeededActivityAward => ({
        id: randomUUID(),
        groupId,
        studentId: STUDENT_1.id,
        activityId: randomUUID(),
        activityName: 'Lab',
        points: 5,
        badgeName: null,
        overridePoints: null,
        awardedBy: LECTURER_1.id,
        createdAt: new Date('2026-12-01T09:00:00.000Z'),
        ...overrides,
      });
      const baseAward = award({ activityName: 'Lab 1' });
      const overrideAward = award({
        activityName: 'Lab 2',
        overridePoints: 3.5,
        awardedBy: ADMIN_1.id,
        createdAt: new Date('2026-12-01T11:00:00.000Z'),
      });
      const badgeAward = award({
        activityName: 'Odznaka',
        points: null,
        badgeName: 'Pionier',
        createdAt: new Date('2026-12-01T12:00:00.000Z'),
      });
      repository.activityAwards.push(overrideAward, badgeAward, baseAward);

      const res = await request(app.getHttpServer())
        .get(`/api/groups/${groupId}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);

      expect(res.body).toEqual([
        {
          studentId: STUDENT_1.id,
          login: STUDENT_1.login,
          pointsTotal: 10.5,
          transactions: [
            {
              id: baseAward.id,
              amount: 5,
              comment: null,
              awardedBy: LECTURER_1.id,
              awardedByLogin: LECTURER_1.login,
              createdAt: '2026-12-01T09:00:00.000Z',
              source: 'activity',
              activityId: baseAward.activityId,
              activityName: 'Lab 1',
              badgeName: null,
            },
            {
              id: manual.id,
              amount: 2,
              comment: 'Ręcznie',
              awardedBy: LECTURER_1.id,
              awardedByLogin: LECTURER_1.login,
              createdAt: '2026-12-01T10:00:00.000Z',
              ...MANUAL_HISTORY_FIELDS,
            },
            {
              id: overrideAward.id,
              amount: 3.5,
              comment: null,
              awardedBy: ADMIN_1.id,
              awardedByLogin: ADMIN_1.login,
              createdAt: '2026-12-01T11:00:00.000Z',
              source: 'activity',
              activityId: overrideAward.activityId,
              activityName: 'Lab 2',
              badgeName: null,
            },
            {
              id: badgeAward.id,
              amount: 0,
              comment: null,
              awardedBy: LECTURER_1.id,
              awardedByLogin: LECTURER_1.login,
              createdAt: '2026-12-01T12:00:00.000Z',
              source: 'activity',
              activityId: badgeAward.activityId,
              activityName: 'Odznaka',
              badgeName: 'Pionier',
            },
          ],
        },
      ]);

      const students = await request(app.getHttpServer())
        .get(`/api/groups/${groupId}/students`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);
      expect(students.body[0].pointsTotal).toBe(10.5);

      const awarded = await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/students/${STUDENT_1.id}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: -1 })
        .expect(201);
      expect(awarded.body.pointsTotal).toBe(9.5);
    });

    it('returns 403 for another lecturer, 401 without a session and 403 for a student', async () => {
      const { groupId } = await createGroupWithStudent();
      const path = `/api/groups/${groupId}/points`;

      await request(app.getHttpServer()).get(path).set('Cookie', cookieFor(LECTURER_2)).expect(403);
      await request(app.getHttpServer()).get(path).expect(401);
      await request(app.getHttpServer()).get(path).set('Cookie', cookieFor(STUDENT_1)).expect(403);
    });

    it('returns 404 for a missing group', async () => {
      await request(app.getHttpServer())
        .get('/api/groups/99999999-9999-4999-8999-999999999999/points')
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(404);
    });
  });

  describe('SCRUM-95: points validation boundaries and multi-student/group isolation', () => {
    const STUDENT_2_ID = '55555555-5555-4555-8555-555555555555';

    async function createTwoGroupsWithStudents(): Promise<{ groupA: string; groupB: string }> {
      const courseRes = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(LECTURER_1))
        .send(coursePayload({ name: 'Izolacja punktów' }))
        .expect(201);
      const courseId = courseRes.body.id as string;

      const groupARes = await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ courseId, name: 'Grupa A' })
        .expect(201);
      const groupBRes = await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ courseId, name: 'Grupa B' })
        .expect(201);

      const groupA = groupARes.body.id as string;
      const groupB = groupBRes.body.id as string;
      const now = new Date();

      repository.students.set(groupA, [
        { id: STUDENT_1.id, login: STUDENT_1.login, assignedAt: now },
        { id: STUDENT_2_ID, login: 's500002', assignedAt: now },
      ]);
      repository.students.set(groupB, [
        { id: STUDENT_1.id, login: STUDENT_1.login, assignedAt: now },
      ]);
      return { groupA, groupB };
    }

    it('sums sequential entries per student and isolates totals between students and groups', async () => {
      const { groupA, groupB } = await createTwoGroupsWithStudents();

      await request(app.getHttpServer())
        .post(`/api/groups/${groupA}/students/${STUDENT_1.id}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 1.25, comment: '  Aktywność  ' })
        .expect(201);

      const blankComment = await request(app.getHttpServer())
        .post(`/api/groups/${groupA}/students/${STUDENT_1.id}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 2.5, comment: '   ' })
        .expect(201);
      expect(blankComment.body.comment).toBeNull();
      expect(blankComment.body.pointsTotal).toBe(3.75);

      const correction = await request(app.getHttpServer())
        .post(`/api/groups/${groupA}/students/${STUDENT_1.id}/points`)
        .set('Cookie', cookieFor(ADMIN_1))
        .send({ amount: -0.75, comment: 'Korekta' })
        .expect(201);
      expect(correction.body.pointsTotal).toBe(3);

      await request(app.getHttpServer())
        .post(`/api/groups/${groupA}/students/${STUDENT_2_ID}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 4.5 })
        .expect(201);

      const groupAPoints = await request(app.getHttpServer())
        .get(`/api/groups/${groupA}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);
      expect(groupAPoints.body).toHaveLength(2);
      expect(groupAPoints.body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            studentId: STUDENT_1.id,
            pointsTotal: 3,
            transactions: expect.arrayContaining([
              expect.objectContaining({ amount: 1.25, comment: 'Aktywność' }),
              expect.objectContaining({ amount: 2.5, comment: null }),
              expect.objectContaining({ amount: -0.75, comment: 'Korekta' }),
            ]),
          }),
          expect.objectContaining({
            studentId: STUDENT_2_ID,
            pointsTotal: 4.5,
            transactions: [expect.objectContaining({ amount: 4.5, comment: null })],
          }),
        ]),
      );

      // Student 1's second group stays untouched at 0 points.
      const groupBPoints = await request(app.getHttpServer())
        .get(`/api/groups/${groupB}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);
      expect(groupBPoints.body).toEqual([
        {
          studentId: STUDENT_1.id,
          login: STUDENT_1.login,
          pointsTotal: 0,
          transactions: [],
        },
      ]);
    });

    it.each([
      ['missing amount', {}],
      ['string amount', { amount: '1.5' }],
      ['null amount', { amount: null }],
      ['sub-cent amount', { amount: 0.001 }],
      ['amount reaching 100_000_000', { amount: 100_000_000 }],
      ['amount reaching -100_000_000', { amount: -100_000_000 }],
      ['non-string comment', { amount: 1, comment: 123 }],
      ['comment over 500 characters', { amount: 1, comment: 'a'.repeat(501) }],
    ])('returns 400 for %s without creating a transaction', async (_label, body) => {
      const { groupA } = await createTwoGroupsWithStudents();

      await request(app.getHttpServer())
        .post(`/api/groups/${groupA}/students/${STUDENT_1.id}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send(body)
        .expect(400);

      expect(repository.pointTransactions).toHaveLength(0);
    });

    it('accepts maximum numeric(10,2) boundary and rejects invalid UUIDs, missing group, or staff target', async () => {
      const { groupA } = await createTwoGroupsWithStudents();
      const missingId = '99999999-9999-4999-8999-999999999999';

      await request(app.getHttpServer())
        .post(`/api/groups/not-a-uuid/students/${STUDENT_1.id}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 1 })
        .expect(400);

      await request(app.getHttpServer())
        .post(`/api/groups/${groupA}/students/not-a-uuid/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 1 })
        .expect(400);

      await request(app.getHttpServer())
        .post(`/api/groups/${missingId}/students/${STUDENT_1.id}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 1 })
        .expect(404);

      await request(app.getHttpServer())
        .post(`/api/groups/${groupA}/students/${LECTURER_1.id}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 1 })
        .expect(404);

      expect(repository.pointTransactions).toHaveLength(0);

      await request(app.getHttpServer())
        .post(`/api/groups/${groupA}/students/${STUDENT_1.id}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 99_999_999.99 })
        .expect(201);
    });
  });

  describe('GET /api/student/points (SCRUM-125)', () => {
    const STUDENT_2_ID = '55555555-5555-4555-8555-555555555555';

    it('enforces student-only access (401 anonymous, 403 lecturer/admin) and returns [] when unenrolled', async () => {
      await request(app.getHttpServer()).get('/api/student/points').expect(401);
      await request(app.getHttpServer())
        .get('/api/student/points')
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(403);
      await request(app.getHttpServer())
        .get('/api/student/points')
        .set('Cookie', cookieFor(ADMIN_1))
        .expect(403);

      const empty = await request(app.getHttpServer())
        .get('/api/student/points')
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(200);
      expect(empty.body).toEqual([]);
    });

    it('returns only enrolled groups with chronological history and never leaks other students or foreign groups', async () => {
      const algRes = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(LECTURER_1))
        .send(coursePayload({ name: 'Algorytmy', code: 'ALG' }))
        .expect(201);
      const bdRes = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(LECTURER_2))
        .send(coursePayload({ name: 'Bazy danych', code: null }))
        .expect(201);

      const groupA = (
        await request(app.getHttpServer())
          .post('/api/groups')
          .set('Cookie', cookieFor(LECTURER_1))
          .send({ courseId: algRes.body.id, name: 'Grupa A', semester: '2026/27-Z' })
          .expect(201)
      ).body.id as string;

      const groupB = (
        await request(app.getHttpServer())
          .post('/api/groups')
          .set('Cookie', cookieFor(LECTURER_2))
          .send({ courseId: bdRes.body.id, name: 'Grupa B' })
          .expect(201)
      ).body.id as string;

      const foreignGroup = (
        await request(app.getHttpServer())
          .post('/api/groups')
          .set('Cookie', cookieFor(LECTURER_2))
          .send({ courseId: bdRes.body.id, name: 'Tajna grupa' })
          .expect(201)
      ).body.id as string;

      const now = new Date('2026-12-01T10:00:00.000Z');
      repository.users.set(STUDENT_2_ID, {
        id: STUDENT_2_ID,
        login: 's500999',
        role: 'student',
      });
      repository.students.set(groupA, [
        { id: STUDENT_1.id, login: STUDENT_1.login, assignedAt: now },
        { id: STUDENT_2_ID, login: 's500999', assignedAt: now },
      ]);
      repository.students.set(groupB, [
        { id: STUDENT_1.id, login: STUDENT_1.login, assignedAt: now },
      ]);
      repository.students.set(foreignGroup, [
        { id: STUDENT_2_ID, login: 's500999', assignedAt: now },
      ]);

      // Awards for STUDENT_1 in groupA
      await request(app.getHttpServer())
        .post(`/api/groups/${groupA}/students/${STUDENT_1.id}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 2.5, comment: 'Aktywność' })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/groups/${groupA}/students/${STUDENT_1.id}/points`)
        .set('Cookie', cookieFor(ADMIN_1))
        .send({ amount: -0.5, comment: 'Korekta' })
        .expect(201);

      // Awards for STUDENT_2 (must never appear in STUDENT_1 response)
      await request(app.getHttpServer())
        .post(`/api/groups/${groupA}/students/${STUDENT_2_ID}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 10, comment: 'Cudzy wpis w tej samej grupie' })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/groups/${foreignGroup}/students/${STUDENT_2_ID}/points`)
        .set('Cookie', cookieFor(LECTURER_2))
        .send({ amount: 7, comment: 'Cudzy wpis w obcej grupie' })
        .expect(201);

      // Simulate deleted awarding user on second transaction and ensure distinct timestamps.
      const ownAwards = repository.pointTransactions.filter(
        (tx) => tx.groupId === groupA && tx.studentId === STUDENT_1.id,
      );
      ownAwards[0].createdAt = new Date('2026-12-01T11:00:00.000Z');
      ownAwards[1].createdAt = new Date('2026-12-01T11:05:00.000Z');
      ownAwards[1].awardedBy = null;

      const res = await request(app.getHttpServer())
        .get('/api/student/points')
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(200);

      expect(res.body).toEqual([
        {
          groupId: groupA,
          groupName: 'Grupa A',
          courseId: algRes.body.id,
          courseName: 'Algorytmy',
          courseCode: 'ALG',
          semester: '2026/27-Z',
          lecturerLogin: 'lecturer1',
          assignedAt: '2026-12-01T10:00:00.000Z',
          pointsTotal: 2,
          transactions: [
            {
              id: ownAwards[0].id,
              amount: 2.5,
              comment: 'Aktywność',
              awardedBy: LECTURER_1.id,
              awardedByLogin: 'lecturer1',
              createdAt: '2026-12-01T11:00:00.000Z',
              ...MANUAL_HISTORY_FIELDS,
            },
            {
              id: ownAwards[1].id,
              amount: -0.5,
              comment: 'Korekta',
              awardedBy: null,
              awardedByLogin: null,
              createdAt: '2026-12-01T11:05:00.000Z',
              ...MANUAL_HISTORY_FIELDS,
            },
          ],
        },
        {
          groupId: groupB,
          groupName: 'Grupa B',
          courseId: bdRes.body.id,
          courseName: 'Bazy danych',
          courseCode: null,
          semester: null,
          lecturerLogin: 'lecturer2',
          assignedAt: '2026-12-01T10:00:00.000Z',
          pointsTotal: 0,
          transactions: [],
        },
      ]);

      const serialized = JSON.stringify(res.body);
      expect(serialized).not.toContain(STUDENT_2_ID);
      expect(serialized).not.toContain('s500999');
      expect(serialized).not.toContain('Tajna grupa');
      expect(serialized).not.toContain('Cudzy wpis');

      // Unenroll STUDENT_1 from groupA -> groupA and its points are excluded.
      repository.students.set(groupA, [{ id: STUDENT_2_ID, login: 's500999', assignedAt: now }]);
      const afterUnenroll = await request(app.getHttpServer())
        .get('/api/student/points')
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(200);
      expect(afterUnenroll.body.map((g: { groupId: string }) => g.groupId)).toEqual([groupB]);
    });

    it('includes own activity awards and badges, but not other students or groups (SCRUM-155)', async () => {
      const courseRes = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(LECTURER_1))
        .send(coursePayload({ name: 'Algorytmy', code: 'ALG' }))
        .expect(201);
      const groupId = (
        await request(app.getHttpServer())
          .post('/api/groups')
          .set('Cookie', cookieFor(LECTURER_1))
          .send({ courseId: courseRes.body.id, name: 'Grupa A' })
          .expect(201)
      ).body.id as string;
      const now = new Date('2026-12-01T10:00:00.000Z');
      repository.users.set(STUDENT_2_ID, { id: STUDENT_2_ID, login: 's500999', role: 'student' });
      repository.students.set(groupId, [
        { id: STUDENT_1.id, login: STUDENT_1.login, assignedAt: now },
        { id: STUDENT_2_ID, login: 's500999', assignedAt: now },
      ]);

      const base = {
        groupId,
        activityId: randomUUID(),
        activityName: 'Lab',
        points: 4,
        badgeName: null,
        overridePoints: null,
        awardedBy: LECTURER_1.id,
        createdAt: now,
      };
      const own = { ...base, id: randomUUID(), studentId: STUDENT_1.id, overridePoints: 1.5 };
      const badge = {
        ...base,
        id: randomUUID(),
        studentId: STUDENT_1.id,
        activityId: randomUUID(),
        activityName: 'Odznaka',
        points: null,
        badgeName: 'Pionier',
        createdAt: new Date('2026-12-01T11:00:00.000Z'),
      };
      const foreign = { ...base, id: randomUUID(), studentId: STUDENT_2_ID };
      repository.activityAwards.push(own, badge, foreign);

      const res = await request(app.getHttpServer())
        .get('/api/student/points')
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(200);

      expect(res.body).toHaveLength(1);
      expect(res.body[0].pointsTotal).toBe(1.5);
      expect(res.body[0].transactions).toEqual([
        expect.objectContaining({ id: own.id, source: 'activity', amount: 1.5, badgeName: null }),
        expect.objectContaining({
          id: badge.id,
          source: 'activity',
          amount: 0,
          badgeName: 'Pionier',
        }),
      ]);
      expect(JSON.stringify(res.body)).not.toContain(foreign.id);
    });
  });

  describe('DELETE /api/groups/:id/students/:studentId (SCRUM-120)', () => {
    const STUDENT_2_ID = '55555555-5555-4555-8555-555555555555';
    const MISSING_ID = '99999999-9999-4999-8999-999999999999';

    async function createGroupWithTwoStudents(): Promise<string> {
      const courseRes = await request(app.getHttpServer())
        .post('/api/courses')
        .set('Cookie', cookieFor(LECTURER_1))
        .send(coursePayload({ name: 'Wypisanie' }))
        .expect(201);
      const groupRes = await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ courseId: courseRes.body.id, name: 'Grupa wypisań' })
        .expect(201);
      const groupId = groupRes.body.id as string;
      const now = new Date('2026-12-01T10:00:00.000Z');
      repository.users.set(STUDENT_2_ID, { id: STUDENT_2_ID, login: 's500998', role: 'student' });
      repository.students.set(groupId, [
        { id: STUDENT_1.id, login: STUDENT_1.login, assignedAt: now },
        { id: STUDENT_2_ID, login: 's500998', assignedAt: now },
      ]);
      return groupId;
    }

    function removeAs(user: UserSummary | null, groupId: string, studentId: string) {
      const req = request(app.getHttpServer()).delete(
        `/api/groups/${groupId}/students/${studentId}`,
      );
      return user ? req.set('Cookie', cookieFor(user)) : req;
    }

    it('removes only that student: 204, account and other members stay', async () => {
      const groupId = await createGroupWithTwoStudents();

      const res = await removeAs(LECTURER_1, groupId, STUDENT_1.id).expect(204);
      expect(res.body).toEqual({});

      const students = await request(app.getHttpServer())
        .get(`/api/groups/${groupId}/students`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);
      expect(students.body.map((student: { id: string }) => student.id)).toEqual([STUDENT_2_ID]);
      expect(repository.users.has(STUDENT_1.id)).toBe(true);
      expect(repository.groups.has(groupId)).toBe(true);
    });

    it('lets an admin remove a student from any group', async () => {
      const groupId = await createGroupWithTwoStudents();

      await removeAs(ADMIN_1, groupId, STUDENT_1.id).expect(204);

      expect(await repository.isStudentInGroup(groupId, STUDENT_1.id)).toBe(false);
    });

    it('rejects anonymous (401), students (403) and a lecturer who does not own the group (403)', async () => {
      const groupId = await createGroupWithTwoStudents();

      await removeAs(null, groupId, STUDENT_1.id).expect(401);
      await removeAs(STUDENT_1, groupId, STUDENT_1.id).expect(403);
      await removeAs(LECTURER_2, groupId, STUDENT_1.id).expect(403);

      expect(await repository.isStudentInGroup(groupId, STUDENT_1.id)).toBe(true);
    });

    it('returns 404 for an unknown group, a student outside the group and a staff account', async () => {
      const groupId = await createGroupWithTwoStudents();

      await removeAs(LECTURER_1, MISSING_ID, STUDENT_1.id).expect(404);
      await removeAs(LECTURER_1, groupId, MISSING_ID).expect(404);
      await removeAs(LECTURER_1, groupId, LECTURER_1.id).expect(404);

      expect(repository.students.get(groupId)).toHaveLength(2);
    });

    it('returns 400 for malformed ids', async () => {
      const groupId = await createGroupWithTwoStudents();

      await removeAs(LECTURER_1, 'not-a-uuid', STUDENT_1.id).expect(400);
      await removeAs(LECTURER_1, groupId, 'not-a-uuid').expect(400);

      expect(repository.students.get(groupId)).toHaveLength(2);
    });

    it('answers 404 on a second delete of the same student', async () => {
      const groupId = await createGroupWithTwoStudents();

      await removeAs(LECTURER_1, groupId, STUDENT_1.id).expect(204);
      await removeAs(LECTURER_1, groupId, STUDENT_1.id).expect(404);

      expect(repository.students.get(groupId)).toHaveLength(1);
    });

    it('hides the group from GET /api/student/points and keeps the awarded points for a later re-enrolment', async () => {
      const groupId = await createGroupWithTwoStudents();
      await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/students/${STUDENT_1.id}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 3, comment: 'Kolokwium' })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/groups/${groupId}/students/${STUDENT_2_ID}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .send({ amount: 2 })
        .expect(201);

      const before = await request(app.getHttpServer())
        .get('/api/student/points')
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(200);
      expect(before.body).toHaveLength(1);
      expect(before.body[0].pointsTotal).toBe(3);

      await removeAs(LECTURER_1, groupId, STUDENT_1.id).expect(204);

      const after = await request(app.getHttpServer())
        .get('/api/student/points')
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(200);
      expect(after.body).toEqual([]);

      // The lecturer's view no longer lists the student either; the other member is untouched.
      const groupPoints = await request(app.getHttpServer())
        .get(`/api/groups/${groupId}/points`)
        .set('Cookie', cookieFor(LECTURER_1))
        .expect(200);
      expect(groupPoints.body).toEqual([
        expect.objectContaining({ studentId: STUDENT_2_ID, pointsTotal: 2 }),
      ]);

      // Transactions are kept (no FK to group_students), so re-adding the student restores them.
      expect(repository.pointTransactions).toHaveLength(2);
      repository.students.set(groupId, [
        ...(repository.students.get(groupId) ?? []),
        { id: STUDENT_1.id, login: STUDENT_1.login, assignedAt: new Date() },
      ]);
      const restored = await request(app.getHttpServer())
        .get('/api/student/points')
        .set('Cookie', cookieFor(STUDENT_1))
        .expect(200);
      expect(restored.body[0].pointsTotal).toBe(3);
    });
  });
});
