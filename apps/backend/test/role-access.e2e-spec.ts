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
  ActivityAwardNotFoundError,
  ActivityNotFoundError,
  CourseHasGroupsError,
  DuplicateCourseCodeError,
  GroupsRepository,
  GamificationRepository,
  UsersRepository,
  resolveActivityRewardUpdate,
  type ActivityAwardRecord,
  type ActivityTemplateRecord,
  type BulkAwardActivityData,
  type BulkAwardActivityResult,
  type ImportActivityAwardsData,
  type ImportActivityAwardsResult,
  type UpdateActivityAwardData,
  type BulkInsertStudentsResult,
  type CourseRecord,
  type CreateActivityTemplateData,
  type CreateCourseData,
  type CreateGroupActivityData,
  type CreateGroupData,
  type DeleteCourseOptions,
  type FindGroupCatalogFilter,
  type FindGroupsFilter,
  type GroupActivityRecord,
  type GroupCatalogRecord,
  type GroupRecord,
  type GroupStudentRecord,
  type ImportGroupStudentsResult,
  type AwardPointsInsertResult,
  type GroupPointTransactionRecord,
  type GroupPointsSnapshot,
  type InsertPointTransactionData,
  type UpdateActivityTemplateData,
  type UpdateCourseData,
  type UpdateGroupActivityData,
  type UpdateGroupData,
  type User,
  type UserSummary,
  type StudentPointsSnapshot,
  type StudentProfileRecord,
  type UpsertStudentProfileData,
  DuplicateGroupRankMinPointsError,
  type CreateGroupRankData,
  type GroupProgressMemberRecord,
  type GroupRankRecord,
  type UpdateGroupRankData,
} from '../src/db';
import { setupApp } from '../src/setup-app';

// Access matrix for every HTTP route of the API: anonymous / student / lecturer / admin.
// A route missing here fails the "every route is covered" test, so new endpoints must be added.

const STUDENT: UserSummary = {
  id: '44444444-4444-4444-8444-444444444444',
  login: 'student1',
  role: 'student',
};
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
const ALL_USERS = [STUDENT, LECTURER, OTHER_LECTURER, ADMIN];

const COURSE_ID = '66666666-6666-4666-8666-666666666666';
/** Empty course owned by LECTURER so DELETE /api/courses/:id returns 204 for lecturer and admin. */
const EMPTY_LECTURER_COURSE_ID = '77777777-7777-4777-8777-777777777777';
/** Owned by LECTURER. */
const GROUP_ID = '55555555-5555-4555-8555-555555555555';
/** Member of GROUP_ID so award-points returns 201 for staff. */
const ACTIVITY_ID = '88888888-8888-4888-8888-888888888888';
const TEMPLATE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MEMBER_STUDENT_ID = STUDENT.id;
const RANK_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

type Actor = 'anonymous' | Role;
const ACTORS: Actor[] = ['anonymous', 'student', 'lecturer', 'admin'];
const ACTOR_USERS: Record<Role, UserSummary> = {
  student: STUDENT,
  lecturer: LECTURER,
  admin: ADMIN,
};

class InMemoryRevokedTokensRepository extends RevokedTokensRepository {
  private readonly revoked = new Set<string>();

  async revoke(jti: string): Promise<void> {
    this.revoked.add(jti);
  }

  async isRevoked(jti: string): Promise<boolean> {
    return this.revoked.has(jti);
  }
}

class FakeUsersRepository extends UsersRepository {
  private find(predicate: (user: UserSummary) => boolean): User | null {
    const user = ALL_USERS.find(predicate);
    return user ? { ...user, createdAt: new Date() } : null;
  }

  async findByLogin(login: string): Promise<User | null> {
    return this.find((user) => user.login === login);
  }

  async findById(id: string): Promise<User | null> {
    return this.find((user) => user.id === id);
  }

  async bulkInsertStudents(rawLogins: readonly string[]): Promise<BulkInsertStudentsResult> {
    return {
      createdCount: rawLogins.length,
      skippedDuplicatesCount: 0,
      createdLogins: [...rawLogins],
      skippedLogins: [],
    };
  }
}

type StoredCourse = Omit<CourseRecord, 'groupCount'>;

type StoredGroup = Omit<
  GroupRecord,
  'courseName' | 'courseCode' | 'lecturerLogin' | 'studentCount'
>;

class FakeGroupsRepository extends GroupsRepository {
  private courses = new Map<string, StoredCourse>();
  private groups = new Map<string, StoredGroup>();
  /** studentId set per groupId — enough for award-points membership checks. */
  private members = new Map<string, Set<string>>();
  private activities = new Map<string, Omit<GroupActivityRecord, 'awardCount'>>();
  private templates = new Map<string, ActivityTemplateRecord>();
  /** Awarded student ids per activity id. */
  private awards = new Map<string, Set<string>>();

  reset(): void {
    const now = new Date();
    this.courses = new Map([
      [
        COURSE_ID,
        {
          id: COURSE_ID,
          name: 'Inżynieria oprogramowania',
          code: null,
          academicYear: '2026/27',
          semester: 'winter',
          degreeLevel: 'engineer',
          studyForm: 'full_time',
          description: null,
          createdBy: ADMIN.id,
          createdAt: now,
          updatedAt: now,
        },
      ],
      [
        EMPTY_LECTURER_COURSE_ID,
        {
          id: EMPTY_LECTURER_COURSE_ID,
          name: 'Pusty przedmiot',
          code: 'EMPTY',
          academicYear: '2026/27',
          semester: 'summer',
          degreeLevel: 'bachelor',
          studyForm: 'part_time',
          description: null,
          createdBy: LECTURER.id,
          createdAt: now,
          updatedAt: now,
        },
      ],
    ]);
    this.groups = new Map([
      [
        GROUP_ID,
        {
          id: GROUP_ID,
          courseId: COURSE_ID,
          lecturerId: LECTURER.id,
          name: 'Grupa 1',
          semester: null,
          description: null,
          createdAt: now,
          updatedAt: now,
        },
      ],
    ]);
    this.members = new Map([[GROUP_ID, new Set([MEMBER_STUDENT_ID])]]);
    this.awards = new Map([[ACTIVITY_ID, new Set([MEMBER_STUDENT_ID])]]);
    this.activities = new Map([
      [
        ACTIVITY_ID,
        {
          id: ACTIVITY_ID,
          groupId: GROUP_ID,
          name: 'Lab 1',
          description: null,
          rewardType: 'points',
          points: 5,
          badgeName: null,
          createdAt: now,
          updatedAt: now,
        },
      ],
    ]);
    this.templates = new Map([
      [
        TEMPLATE_ID,
        {
          id: TEMPLATE_ID,
          name: 'Szablon aktywności',
          description: null,
          rewardType: 'points',
          points: 3,
          badgeName: null,
          createdBy: LECTURER.id,
          createdAt: now,
          updatedAt: now,
        },
      ],
    ]);
  }

  private hydrateCourse(course: StoredCourse): CourseRecord {
    const groupCount = [...this.groups.values()].filter((g) => g.courseId === course.id).length;
    return { ...course, groupCount };
  }

  private hydrate(group: StoredGroup): GroupRecord {
    const course = this.courses.get(group.courseId)!;
    const lecturer = ALL_USERS.find((user) => user.id === group.lecturerId)!;
    return {
      ...group,
      courseName: course.name,
      courseCode: course.code,
      lecturerLogin: lecturer.login,
      studentCount: 0,
    };
  }

  async findUserById(id: string): Promise<UserSummary | null> {
    return ALL_USERS.find((user) => user.id === id) ?? null;
  }

  async findCourses(): Promise<CourseRecord[]> {
    return [...this.courses.values()].map((course) => this.hydrateCourse(course));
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
    const course: StoredCourse = { id: randomUUID(), ...data, createdAt: now, updatedAt: now };
    this.courses.set(course.id, course);
    return this.hydrateCourse(course);
  }

  async findStudentPointsSnapshot(studentId: string): Promise<StudentPointsSnapshot> {
    const enrolled = [...this.groups.values()]
      .filter((group) => this.members.get(group.id)?.has(studentId))
      .map((group) => {
        const hydrated = this.hydrate(group);
        return {
          groupId: hydrated.id,
          groupName: hydrated.name,
          courseId: hydrated.courseId,
          courseName: hydrated.courseName,
          courseCode: hydrated.courseCode,
          semester: hydrated.semester,
          lecturerLogin: hydrated.lecturerLogin,
          assignedAt: group.createdAt,
          pointsTotal: 0,
        };
      });
    return { groups: enrolled, transactions: [] };
  }

  async updateCourse(id: string, data: UpdateCourseData): Promise<CourseRecord | null> {
    const course = this.courses.get(id);
    if (!course) {
      return null;
    }
    if (data.code !== undefined && data.code !== null) {
      const normalized = data.code.toLowerCase();
      for (const existing of this.courses.values()) {
        if (existing.id !== id && existing.code?.toLowerCase() === normalized) {
          throw new DuplicateCourseCodeError();
        }
      }
    }
    Object.assign(course, data, { updatedAt: new Date() });
    return this.hydrateCourse(course);
  }

  async deleteCourse(id: string, options: DeleteCourseOptions = {}): Promise<boolean> {
    if (!this.courses.has(id)) {
      return false;
    }
    const courseGroupIds = [...this.groups.values()]
      .filter((group) => group.courseId === id)
      .map((group) => group.id);
    if (options.onlyIfEmpty && courseGroupIds.length > 0) {
      throw new CourseHasGroupsError();
    }
    for (const groupId of courseGroupIds) {
      this.groups.delete(groupId);
      this.members.delete(groupId);
    }
    return this.courses.delete(id);
  }

  async findGroups(filter: FindGroupsFilter = {}): Promise<GroupRecord[]> {
    return [...this.groups.values()]
      .filter(
        (group) =>
          (filter.lecturerId === undefined || group.lecturerId === filter.lecturerId) &&
          (filter.courseId === undefined || group.courseId === filter.courseId),
      )
      .map((group) => this.hydrate(group));
  }

  async findGroupById(id: string): Promise<GroupRecord | null> {
    const group = this.groups.get(id);
    return group ? this.hydrate(group) : null;
  }

  async createGroup(data: CreateGroupData): Promise<GroupRecord> {
    const now = new Date();
    const group = { id: randomUUID(), ...data, createdAt: now, updatedAt: now };
    this.groups.set(group.id, group);
    return this.hydrate(group);
  }

  async updateGroup(id: string, data: UpdateGroupData): Promise<GroupRecord | null> {
    const group = this.groups.get(id);
    if (!group) {
      return null;
    }
    Object.assign(group, data, { updatedAt: new Date() });
    return this.hydrate(group);
  }

  async deleteGroup(id: string): Promise<boolean> {
    return this.groups.delete(id);
  }

  async findGroupCatalog(filter: FindGroupCatalogFilter = {}): Promise<GroupCatalogRecord[]> {
    return [...this.groups.values()]
      .filter((group) => filter.courseId === undefined || group.courseId === filter.courseId)
      .map((group) => {
        const { id, courseId, courseName, courseCode, name, semester, lecturerLogin } =
          this.hydrate(group);
        return { id, courseId, courseName, courseCode, name, semester, lecturerLogin };
      });
  }

  async findGroupStudents(): Promise<GroupStudentRecord[]> {
    return [];
  }

  async isStudentInGroup(groupId: string, studentId: string): Promise<boolean> {
    return this.members.get(groupId)?.has(studentId) ?? false;
  }

  async removeStudentFromGroup(groupId: string, studentId: string): Promise<boolean> {
    return this.members.get(groupId)?.delete(studentId) ?? false;
  }

  async insertPointTransaction(data: InsertPointTransactionData): Promise<AwardPointsInsertResult> {
    return {
      transaction: {
        id: randomUUID(),
        groupId: data.groupId,
        studentId: data.studentId,
        awardedBy: data.awardedBy,
        amount: data.amount,
        comment: data.comment,
        createdAt: new Date(),
      },
      pointsTotal: data.amount,
    };
  }

  async findGroupPointTransactions(): Promise<GroupPointTransactionRecord[]> {
    return [];
  }

  async findGroupPointsSnapshot(): Promise<GroupPointsSnapshot> {
    return { students: [], transactions: [] };
  }

  async importStudents(
    _groupId: string,
    rawLogins: readonly string[],
  ): Promise<ImportGroupStudentsResult> {
    return {
      addedLogins: [...rawLogins],
      createdLogins: [],
      alreadyInGroupLogins: [],
      notStudentLogins: [],
      duplicatesCount: 0,
    };
  }

  async findGroupActivities(groupId: string): Promise<GroupActivityRecord[]> {
    return [...this.activities.values()]
      .filter((activity) => activity.groupId === groupId)
      .map((activity) => ({ ...activity, awardCount: 0 }));
  }

  async createGroupActivity(data: CreateGroupActivityData): Promise<GroupActivityRecord> {
    const now = new Date();
    const activity: Omit<GroupActivityRecord, 'awardCount'> = {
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
    this.activities.set(activity.id, activity);
    return { ...activity, awardCount: 0 };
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
    return { ...updated, awardCount: 0 };
  }

  async deleteGroupActivity(groupId: string, activityId: string): Promise<boolean> {
    const existing = this.activities.get(activityId);
    if (!existing || existing.groupId !== groupId) {
      return false;
    }
    return this.activities.delete(activityId);
  }

  private requireActivity(groupId: string, activityId: string): void {
    if (this.activities.get(activityId)?.groupId !== groupId) {
      throw new ActivityNotFoundError();
    }
  }

  override async importActivityAwards(
    data: ImportActivityAwardsData,
  ): Promise<ImportActivityAwardsResult> {
    this.requireActivity(data.groupId, data.activityId);
    return { awardedLogins: [], alreadyAwardedLogins: [], notInGroupLogins: [] };
  }

  async bulkAwardActivity(data: BulkAwardActivityData): Promise<BulkAwardActivityResult> {
    this.requireActivity(data.groupId, data.activityId);
    const awarded = this.awards.get(data.activityId) ?? new Set<string>();
    this.awards.set(data.activityId, awarded);
    const login = (id: string) => ALL_USERS.find((user) => user.id === id)?.login ?? id;
    const result: BulkAwardActivityResult = {
      awardedLogins: [],
      updatedLogins: [],
      alreadyAwardedLogins: [],
      notInGroupLogins: [],
    };
    for (const studentId of data.studentIds) {
      if (!this.members.get(data.groupId)?.has(studentId)) {
        result.notInGroupLogins.push(login(studentId));
      } else if (!awarded.has(studentId)) {
        awarded.add(studentId);
        result.awardedLogins.push(login(studentId));
      } else if (data.overwriteExisting) {
        result.updatedLogins.push(login(studentId));
      } else {
        result.alreadyAwardedLogins.push(login(studentId));
      }
    }
    return result;
  }

  async updateActivityAward(data: UpdateActivityAwardData): Promise<ActivityAwardRecord> {
    this.requireActivity(data.groupId, data.activityId);
    if (!this.awards.get(data.activityId)?.has(data.studentId)) {
      throw new ActivityAwardNotFoundError();
    }
    const now = new Date();
    return {
      id: randomUUID(),
      activityId: data.activityId,
      studentId: data.studentId,
      studentLogin: STUDENT.login,
      overridePoints: data.overridePoints,
      effectivePoints: data.overridePoints ?? this.activities.get(data.activityId)!.points,
      awardedBy: data.awardedBy,
      awardedByLogin: null,
      createdAt: now,
      updatedAt: now,
    };
  }

  async deleteActivityAward(groupId: string, activityId: string, studentId: string): Promise<void> {
    this.requireActivity(groupId, activityId);
    if (!this.awards.get(activityId)?.delete(studentId)) {
      throw new ActivityAwardNotFoundError();
    }
  }

  async findActivityAwards(groupId: string, activityId: string): Promise<ActivityAwardRecord[]> {
    this.requireActivity(groupId, activityId);
    return [];
  }

  async findActivityTemplates(createdBy?: string): Promise<ActivityTemplateRecord[]> {
    return [...this.templates.values()].filter(
      (template) => createdBy === undefined || template.createdBy === createdBy,
    );
  }

  async findActivityTemplateById(id: string): Promise<ActivityTemplateRecord | null> {
    return this.templates.get(id) ?? null;
  }

  async createActivityTemplate(data: CreateActivityTemplateData): Promise<ActivityTemplateRecord> {
    const now = new Date();
    const template: ActivityTemplateRecord = {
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
    this.templates.set(template.id, template);
    return template;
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
}

class FakeGamificationRepository extends GamificationRepository {
  private profiles = new Map<string, StudentProfileRecord>();
  private ranks = new Map<string, GroupRankRecord>();

  reset(): void {
    this.profiles = new Map();
    const now = new Date();
    this.ranks = new Map([
      [
        RANK_ID,
        {
          id: RANK_ID,
          groupId: GROUP_ID,
          name: 'Adept',
          minPoints: 0,
          didacticDescription: null,
          createdAt: now,
          updatedAt: now,
        },
      ],
    ]);
  }

  async findStudentProfileByUserId(userId: string): Promise<StudentProfileRecord | null> {
    return this.profiles.get(userId) ?? null;
  }

  async upsertStudentProfile(
    userId: string,
    data: UpsertStudentProfileData,
  ): Promise<StudentProfileRecord> {
    const current = this.profiles.get(userId);
    const saved: StudentProfileRecord = {
      userId,
      nickname: data.nickname !== undefined ? data.nickname : (current?.nickname ?? null),
      avatarId: data.avatarId !== undefined ? data.avatarId : (current?.avatarId ?? null),
      updatedAt: new Date(),
    };
    this.profiles.set(userId, saved);
    return saved;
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
    const updated: GroupRankRecord = { ...current, ...data, updatedAt: new Date() };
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

  async listGroupProgressMembers(groupId: string): Promise<GroupProgressMemberRecord[]> {
    if (groupId !== GROUP_ID) {
      return [];
    }
    return [
      {
        studentId: MEMBER_STUDENT_ID,
        assignedAt: new Date('2026-12-01T00:00:00.000Z'),
        displayNumber: 1,
        nickname: null,
        avatarId: null,
        pointsTotal: 0,
      },
    ];
  }
}

interface RouteCase {
  /** Route as registered in the app, e.g. "PATCH /api/groups/:id". */
  route: string;
  /** Sends a valid request, so an allowed actor gets a success status. */
  send: (req: request.Agent) => request.Test;
  expected: Record<Actor, number>;
}

const STAFF_ONLY = { anonymous: 401, student: 403 } as const;

const ROUTES: RouteCase[] = [
  {
    route: 'GET /api/health',
    send: (r) => r.get('/api/health'),
    expected: { anonymous: 200, student: 200, lecturer: 200, admin: 200 },
  },
  {
    // Public: an empty body is rejected by validation (400), never by authorization.
    route: 'POST /api/auth/login',
    send: (r) => r.post('/api/auth/login').send({}),
    expected: { anonymous: 400, student: 400, lecturer: 400, admin: 400 },
  },
  {
    route: 'POST /api/auth/logout',
    send: (r) => r.post('/api/auth/logout'),
    expected: { anonymous: 200, student: 200, lecturer: 200, admin: 200 },
  },
  {
    route: 'GET /api/auth/me',
    send: (r) => r.get('/api/auth/me'),
    expected: { anonymous: 401, student: 200, lecturer: 200, admin: 200 },
  },
  {
    route: 'POST /api/users/import',
    send: (r) => r.post('/api/users/import').attach('file', Buffer.from('login\ns1\n'), 'u.csv'),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'GET /api/courses',
    send: (r) => r.get('/api/courses'),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'GET /api/courses/:id',
    send: (r) => r.get(`/api/courses/${COURSE_ID}`),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'POST /api/courses',
    send: (r) =>
      r.post('/api/courses').send({
        name: 'Algorytmy',
        academicYear: '2026/27',
        semester: 'winter',
        degreeLevel: 'engineer',
        studyForm: 'full_time',
      }),
    expected: { ...STAFF_ONLY, lecturer: 201, admin: 201 },
  },
  {
    route: 'PATCH /api/courses/:id',
    send: (r) => r.patch(`/api/courses/${COURSE_ID}`).send({ name: 'Inżynieria II' }),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'DELETE /api/courses/:id',
    send: (r) => r.delete(`/api/courses/${EMPTY_LECTURER_COURSE_ID}`),
    expected: { ...STAFF_ONLY, lecturer: 204, admin: 204 },
  },
  {
    route: 'GET /api/groups',
    send: (r) => r.get('/api/groups'),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'GET /api/groups/catalog',
    send: (r) => r.get('/api/groups/catalog'),
    expected: { anonymous: 401, student: 200, lecturer: 200, admin: 200 },
  },
  {
    route: 'POST /api/groups',
    send: (r) => r.post('/api/groups').send({ courseId: COURSE_ID, name: 'Grupa 2' }),
    expected: { ...STAFF_ONLY, lecturer: 201, admin: 201 },
  },
  {
    route: 'GET /api/groups/:id',
    send: (r) => r.get(`/api/groups/${GROUP_ID}`),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'PATCH /api/groups/:id',
    send: (r) => r.patch(`/api/groups/${GROUP_ID}`).send({ name: 'Grupa 1A' }),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'DELETE /api/groups/:id',
    send: (r) => r.delete(`/api/groups/${GROUP_ID}`),
    expected: { ...STAFF_ONLY, lecturer: 204, admin: 204 },
  },
  {
    route: 'GET /api/groups/:id/students',
    send: (r) => r.get(`/api/groups/${GROUP_ID}/students`),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'GET /api/groups/:id/points',
    send: (r) => r.get(`/api/groups/${GROUP_ID}/points`),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'POST /api/groups/:id/students/import',
    send: (r) =>
      r
        .post(`/api/groups/${GROUP_ID}/students/import`)
        .attach('file', Buffer.from('login\ns1\n'), 'g.csv'),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'POST /api/groups/:id/students/:studentId/points',
    send: (r) =>
      r.post(`/api/groups/${GROUP_ID}/students/${MEMBER_STUDENT_ID}/points`).send({ amount: 1 }),
    expected: { ...STAFF_ONLY, lecturer: 201, admin: 201 },
  },
  {
    route: 'DELETE /api/groups/:id/students/:studentId',
    send: (r) => r.delete(`/api/groups/${GROUP_ID}/students/${MEMBER_STUDENT_ID}`),
    expected: { ...STAFF_ONLY, lecturer: 204, admin: 204 },
  },
  {
    route: 'GET /api/student/points',
    send: (r) => r.get('/api/student/points'),
    expected: { anonymous: 401, student: 200, lecturer: 403, admin: 403 },
  },
  {
    route: 'GET /api/student/profile',
    send: (r) => r.get('/api/student/profile'),
    expected: { anonymous: 401, student: 200, lecturer: 403, admin: 403 },
  },
  {
    route: 'PATCH /api/student/profile',
    send: (r) => r.patch('/api/student/profile').send({ nickname: 'AlaKot' }),
    expected: { anonymous: 401, student: 200, lecturer: 403, admin: 403 },
  },
  {
    route: 'GET /api/student/groups/:id/progress',
    send: (r) => r.get(`/api/student/groups/${GROUP_ID}/progress`),
    expected: { anonymous: 401, student: 200, lecturer: 403, admin: 403 },
  },
  {
    route: 'GET /api/groups/:id/ranks',
    send: (r) => r.get(`/api/groups/${GROUP_ID}/ranks`),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'POST /api/groups/:id/ranks',
    send: (r) => r.post(`/api/groups/${GROUP_ID}/ranks`).send({ name: 'Mistrz', minPoints: 50 }),
    expected: { ...STAFF_ONLY, lecturer: 201, admin: 201 },
  },
  {
    route: 'PATCH /api/groups/:id/ranks/:rankId',
    send: (r) => r.patch(`/api/groups/${GROUP_ID}/ranks/${RANK_ID}`).send({ name: 'Adept II' }),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'DELETE /api/groups/:id/ranks/:rankId',
    send: (r) => r.delete(`/api/groups/${GROUP_ID}/ranks/${RANK_ID}`),
    expected: { ...STAFF_ONLY, lecturer: 204, admin: 204 },
  },
  {
    route: 'GET /api/groups/:id/activities',
    send: (r) => r.get(`/api/groups/${GROUP_ID}/activities`),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'POST /api/groups/:id/activities',
    send: (r) =>
      r
        .post(`/api/groups/${GROUP_ID}/activities`)
        .send({ name: 'Lab 2', rewardType: 'points', points: 2 }),
    expected: { ...STAFF_ONLY, lecturer: 201, admin: 201 },
  },
  {
    route: 'POST /api/groups/:id/activities/from-template',
    send: (r) =>
      r.post(`/api/groups/${GROUP_ID}/activities/from-template`).send({ templateId: TEMPLATE_ID }),
    expected: { ...STAFF_ONLY, lecturer: 201, admin: 201 },
  },
  {
    route: 'PATCH /api/groups/:id/activities/:activityId',
    send: (r) =>
      r.patch(`/api/groups/${GROUP_ID}/activities/${ACTIVITY_ID}`).send({ name: 'Lab 1A' }),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'DELETE /api/groups/:id/activities/:activityId',
    send: (r) => r.delete(`/api/groups/${GROUP_ID}/activities/${ACTIVITY_ID}`),
    expected: { ...STAFF_ONLY, lecturer: 204, admin: 204 },
  },
  {
    route: 'GET /api/groups/:id/activities/:activityId/awards',
    send: (r) => r.get('/api/groups/' + GROUP_ID + '/activities/' + ACTIVITY_ID + '/awards'),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'POST /api/groups/:id/activities/:activityId/awards',
    send: (r) =>
      r
        .post(`/api/groups/${GROUP_ID}/activities/${ACTIVITY_ID}/awards`)
        .send({ studentIds: [MEMBER_STUDENT_ID] }),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'POST /api/groups/:id/activities/:activityId/import',
    send: (r) =>
      r
        .post(`/api/groups/${GROUP_ID}/activities/${ACTIVITY_ID}/import`)
        .field('studentColumn', 'login')
        .field('studentIdentifier', 'login')
        .field('resultColumn', 'wynik')
        .attach('file', Buffer.from('login,wynik\nstudent1,5\n'), 'wyniki.csv'),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'PATCH /api/groups/:id/activities/:activityId/awards/:studentId',
    send: (r) =>
      r
        .patch(`/api/groups/${GROUP_ID}/activities/${ACTIVITY_ID}/awards/${MEMBER_STUDENT_ID}`)
        .send({ overridePoints: 2 }),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'DELETE /api/groups/:id/activities/:activityId/awards/:studentId',
    send: (r) =>
      r.delete(`/api/groups/${GROUP_ID}/activities/${ACTIVITY_ID}/awards/${MEMBER_STUDENT_ID}`),
    expected: { ...STAFF_ONLY, lecturer: 204, admin: 204 },
  },
  {
    route: 'GET /api/activity-templates',
    send: (r) => r.get('/api/activity-templates'),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'POST /api/activity-templates',
    send: (r) =>
      r
        .post('/api/activity-templates')
        .send({ name: 'Nowy szablon', rewardType: 'badge', badgeName: 'Pionier' }),
    expected: { ...STAFF_ONLY, lecturer: 201, admin: 201 },
  },
  {
    route: 'PATCH /api/activity-templates/:id',
    send: (r) => r.patch(`/api/activity-templates/${TEMPLATE_ID}`).send({ name: 'Zmieniony' }),
    expected: { ...STAFF_ONLY, lecturer: 200, admin: 200 },
  },
  {
    route: 'DELETE /api/activity-templates/:id',
    send: (r) => r.delete(`/api/activity-templates/${TEMPLATE_ID}`),
    expected: { ...STAFF_ONLY, lecturer: 204, admin: 204 },
  },
];

/** Routes acting on GROUP_ID: another lecturer must get 403, not the group. */
const OWNED_GROUP_ROUTES = [
  'GET /api/groups/:id',
  'PATCH /api/groups/:id',
  'DELETE /api/groups/:id',
  'GET /api/groups/:id/students',
  'GET /api/groups/:id/points',
  'POST /api/groups/:id/students/import',
  'POST /api/groups/:id/students/:studentId/points',
  'DELETE /api/groups/:id/students/:studentId',
  'GET /api/groups/:id/ranks',
  'POST /api/groups/:id/ranks',
  'PATCH /api/groups/:id/ranks/:rankId',
  'DELETE /api/groups/:id/ranks/:rankId',
  'GET /api/groups/:id/activities',
  'POST /api/groups/:id/activities',
  'POST /api/groups/:id/activities/from-template',
  'PATCH /api/groups/:id/activities/:activityId',
  'DELETE /api/groups/:id/activities/:activityId',
  'GET /api/groups/:id/activities/:activityId/awards',
  'POST /api/groups/:id/activities/:activityId/awards',
  'POST /api/groups/:id/activities/:activityId/import',
  'PATCH /api/groups/:id/activities/:activityId/awards/:studentId',
  'DELETE /api/groups/:id/activities/:activityId/awards/:studentId',
];

interface ExpressLayer {
  route?: { path: string; methods: Record<string, boolean> };
}

function registeredRoutes(app: INestApplication): string[] {
  const express = app.getHttpAdapter().getInstance() as { router: { stack: ExpressLayer[] } };
  return express.router.stack.flatMap(({ route }) =>
    route
      ? Object.keys(route.methods)
          .filter((method) => method !== '_all')
          .map((method) => `${method.toUpperCase()} ${route.path}`)
      : [],
  );
}

describe('Role-based access to every endpoint (e2e)', () => {
  let app: INestApplication;
  let tokenService: TokenService;
  let groups: FakeGroupsRepository;
  let profiles: FakeGamificationRepository;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RevokedTokensRepository)
      .useClass(InMemoryRevokedTokensRepository)
      .overrideProvider(UsersRepository)
      .useClass(FakeUsersRepository)
      .overrideProvider(GroupsRepository)
      .useClass(FakeGroupsRepository)
      .overrideProvider(GamificationRepository)
      .useClass(FakeGamificationRepository)
      .compile();

    app = moduleRef.createNestApplication();
    setupApp(app);
    await app.init();

    tokenService = moduleRef.get(TokenService);
    groups = moduleRef.get(GroupsRepository) as FakeGroupsRepository;
    profiles = moduleRef.get(GamificationRepository) as FakeGamificationRepository;
  });

  beforeEach(() => {
    groups.reset();
    profiles.reset();
  });

  afterAll(async () => {
    await app?.close();
  });

  function cookieFor(user: UserSummary): string {
    const token = tokenService.signAccessToken({
      userId: user.id,
      login: user.login,
      role: user.role,
    });
    return `${AUTH_COOKIE_NAME}=${token}`;
  }

  function sendAs(actor: Actor | UserSummary, routeCase: RouteCase): request.Test {
    const req = routeCase.send(request.agent(app.getHttpServer()));
    if (actor === 'anonymous') {
      return req;
    }
    const user = typeof actor === 'string' ? ACTOR_USERS[actor] : actor;
    return req.set('Cookie', cookieFor(user));
  }

  function routeCase(route: string): RouteCase {
    const found = ROUTES.find((r) => r.route === route);
    if (!found) {
      throw new Error(`No access case for ${route}`);
    }
    return found;
  }

  it('covers every route registered in the app', () => {
    const covered = ROUTES.map((r) => r.route).sort();

    expect(registeredRoutes(app).sort()).toEqual(covered);
  });

  describe.each(ROUTES)('$route', (routeCase) => {
    it.each(ACTORS)('%s', async (actor) => {
      await sendAs(actor, routeCase).expect(routeCase.expected[actor]);
    });
  });

  describe('course RBAC and ownership', () => {
    it('allows any lecturer to edit any course', async () => {
      await sendAs(OTHER_LECTURER, routeCase('PATCH /api/courses/:id')).expect(200);
    });

    it('forbids a lecturer from deleting a course created by someone else', async () => {
      await sendAs(OTHER_LECTURER, routeCase('DELETE /api/courses/:id')).expect(403);
      await sendAs(LECTURER, {
        route: 'DELETE /api/courses/:id',
        send: (r) => r.delete(`/api/courses/${COURSE_ID}`),
        expected: { anonymous: 401, student: 403, lecturer: 403, admin: 204 },
      }).expect(403);
    });

    it('forbids a lecturer from deleting their own course when it still has groups (409)', async () => {
      await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(LECTURER))
        .send({ courseId: EMPTY_LECTURER_COURSE_ID, name: 'Grupa blokująca' })
        .expect(201);

      await sendAs(LECTURER, routeCase('DELETE /api/courses/:id')).expect(409);
    });

    it('filters catalog by courseId for any signed-in user and rejects anonymous', async () => {
      await request(app.getHttpServer())
        .get(`/api/groups/catalog?courseId=${COURSE_ID}`)
        .expect(401);

      const res = await request(app.getHttpServer())
        .get(`/api/groups/catalog?courseId=${COURSE_ID}`)
        .set('Cookie', cookieFor(STUDENT))
        .expect(200);
      expect(res.body).toHaveLength(1);
    });
  });

  describe('group of another lecturer', () => {
    it.each(OWNED_GROUP_ROUTES)('%s returns 403 to a lecturer who does not own it', async (r) => {
      await sendAs(OTHER_LECTURER, routeCase(r)).expect(403);
      expect(await groups.findGroupById(GROUP_ID)).toEqual(
        expect.objectContaining({ name: 'Grupa 1' }),
      );
    });

    it('is not listed for a lecturer who does not own it', async () => {
      const res = await sendAs(OTHER_LECTURER, routeCase('GET /api/groups')).expect(200);

      expect(res.body).toEqual([]);
    });

    it('cannot be created for another lecturer by a lecturer', async () => {
      await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(OTHER_LECTURER))
        .send({ courseId: COURSE_ID, name: 'Grupa 3', lecturerId: LECTURER.id })
        .expect(403);
    });
  });

  describe('invalid sessions on a staff-only route', () => {
    const coursesRoute = () => request(app.getHttpServer()).get('/api/courses');

    it('rejects a student token with the role changed to admin', async () => {
      const token = cookieFor(STUDENT).slice(AUTH_COOKIE_NAME.length + 1);
      const [header, payload, signature] = token.split('.');
      const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as object;
      const forgedPayload = Buffer.from(JSON.stringify({ ...claims, role: 'admin' })).toString(
        'base64url',
      );

      await coursesRoute()
        .set('Cookie', `${AUTH_COOKIE_NAME}=${header}.${forgedPayload}.${signature}`)
        .expect(401);
    });

    it('rejects an admin token signed with another secret', async () => {
      const token = jwt.sign({ login: ADMIN.login, role: 'admin' }, 'not-the-server-secret!!', {
        algorithm: 'HS256',
        subject: ADMIN.id,
        jwtid: randomUUID(),
        expiresIn: 60,
      });

      await coursesRoute().set('Cookie', `${AUTH_COOKIE_NAME}=${token}`).expect(401);
    });

    it('rejects an expired admin token', async () => {
      const token = jwt.sign({ login: ADMIN.login, role: 'admin' }, getJwtSecret(), {
        algorithm: 'HS256',
        subject: ADMIN.id,
        jwtid: randomUUID(),
        expiresIn: -10,
      });

      await coursesRoute().set('Cookie', `${AUTH_COOKIE_NAME}=${token}`).expect(401);
    });

    it('rejects an admin token after logout', async () => {
      const cookie = cookieFor(ADMIN);
      await coursesRoute().set('Cookie', cookie).expect(200);

      await request(app.getHttpServer()).post('/api/auth/logout').set('Cookie', cookie).expect(200);

      await coursesRoute().set('Cookie', cookie).expect(401);
    });
  });

  describe('activity template RBAC and ownership', () => {
    it('isolates templates between lecturers while letting admins manage all of them', async () => {
      const otherList = await sendAs(
        OTHER_LECTURER,
        routeCase('GET /api/activity-templates'),
      ).expect(200);
      expect(otherList.body).toEqual([]);

      await sendAs(OTHER_LECTURER, routeCase('PATCH /api/activity-templates/:id')).expect(403);
      await sendAs(OTHER_LECTURER, routeCase('DELETE /api/activity-templates/:id')).expect(403);

      const otherGroupRes = await request(app.getHttpServer())
        .post('/api/groups')
        .set('Cookie', cookieFor(OTHER_LECTURER))
        .send({ courseId: COURSE_ID, name: 'Grupa innego prowadzącego' })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/groups/${otherGroupRes.body.id}/activities/from-template`)
        .set('Cookie', cookieFor(OTHER_LECTURER))
        .send({ templateId: TEMPLATE_ID })
        .expect(403);

      const adminList = await sendAs(ADMIN, routeCase('GET /api/activity-templates')).expect(200);
      expect(adminList.body).toHaveLength(1);
    });
  });
});
