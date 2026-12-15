import { Injectable } from '@nestjs/common';
import type {
  CourseSemester,
  DegreeLevel,
  PointHistorySource,
  Role,
  StudyForm,
} from '@gamification/shared';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from './client.js';
import {
  classifyImportedStudents,
  prepareImportLogins,
  type ImportGroupStudentsResult,
} from './group-students-import.js';
import {
  activityAwards,
  courses,
  groupActivities,
  groups,
  groupStudents,
  pointTransactions,
  users,
  type Course,
  type PointTransaction,
} from './schema/index.js';
import type { AppDatabase } from './users.repository.js';
import {
  bulkAwardActivity,
  createActivityTemplate,
  createGroupActivity,
  deleteActivityAward,
  deleteActivityTemplate,
  deleteGroupActivity,
  findActivityTemplateById,
  findActivityAwards,
  findActivityTemplates,
  findGroupActivities,
  importActivityAwards,
  updateActivityAward,
  updateActivityTemplate,
  updateGroupActivity,
  type ActivityAwardRecord,
  type ActivityTemplateRecord,
  type BulkAwardActivityData,
  type BulkAwardActivityResult,
  type CreateActivityTemplateData,
  type CreateGroupActivityData,
  type GroupActivityRecord,
  type ImportActivityAwardsData,
  type ImportActivityAwardsResult,
  type UpdateActivityAwardData,
  type UpdateActivityTemplateData,
  type UpdateGroupActivityData,
} from './activities.repository.js';

export {
  classifyImportedStudents,
  prepareImportLogins,
  type ImportGroupStudentsResult,
} from './group-students-import.js';

export interface CourseRecord extends Course {
  groupCount: number;
}

export interface GroupRecord {
  id: string;
  courseId: string;
  courseName: string;
  courseCode: string | null;
  lecturerId: string;
  lecturerLogin: string;
  name: string;
  semester: string | null;
  description: string | null;
  studentCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface GroupCatalogRecord {
  id: string;
  courseId: string;
  courseName: string;
  courseCode: string | null;
  name: string;
  semester: string | null;
  lecturerLogin: string;
}

export interface CreateCourseData {
  name: string;
  code: string | null;
  academicYear: string;
  semester: CourseSemester;
  degreeLevel: DegreeLevel;
  studyForm: StudyForm;
  description: string | null;
  createdBy: string | null;
}

export interface UpdateCourseData {
  name?: string;
  code?: string | null;
  academicYear?: string;
  semester?: CourseSemester;
  degreeLevel?: DegreeLevel;
  studyForm?: StudyForm;
  description?: string | null;
}

export interface DeleteCourseOptions {
  onlyIfEmpty?: boolean;
}

export interface CreateGroupData {
  courseId: string;
  lecturerId: string;
  name: string;
  semester: string | null;
  description: string | null;
}

export interface UpdateGroupData {
  name?: string;
  semester?: string | null;
  description?: string | null;
}

export interface FindGroupsFilter {
  lecturerId?: string;
  courseId?: string;
}

export interface FindGroupCatalogFilter {
  courseId?: string;
}

export interface UserSummary {
  id: string;
  login: string;
  role: Role;
}

export interface GroupStudentRecord {
  id: string;
  login: string;
  assignedAt: Date;
  /** Manual transactions plus activity awards for this student in the group (0 when none). */
  pointsTotal: number;
}

export type PointTransactionRecord = PointTransaction;

export interface InsertPointTransactionData {
  groupId: string;
  studentId: string;
  awardedBy: string;
  amount: number;
  comment: string | null;
}

/** Insert result: new row plus the student's points total in that group. */
export interface AwardPointsInsertResult {
  transaction: PointTransactionRecord;
  pointsTotal: number;
}

/**
 * One history entry: a point_transactions row (source 'manual') or an activity_awards row
 * (source 'activity'), with the awarding user's login (null if deleted).
 */
export interface PointHistoryEntryRecord {
  id: string;
  source: PointHistorySource;
  /** Manual delta, or override/base points of the activity (0 for a badge). */
  amount: number;
  comment: string | null;
  awardedBy: string | null;
  awardedByLogin: string | null;
  createdAt: Date;
  activityId: string | null;
  activityName: string | null;
  badgeName: string | null;
}

export interface GroupPointTransactionRecord extends PointHistoryEntryRecord {
  studentId: string;
}

/** Students + history from one REPEATABLE READ snapshot (for GET .../points). */
export interface GroupPointsSnapshot {
  students: GroupStudentRecord[];
  transactions: GroupPointTransactionRecord[];
}

export interface StudentGroupBalanceRecord {
  groupId: string;
  groupName: string;
  courseId: string;
  courseName: string;
  courseCode: string | null;
  semester: string | null;
  lecturerLogin: string;
  assignedAt: Date;
  pointsTotal: number;
}

export interface StudentPointTransactionRecord extends PointHistoryEntryRecord {
  groupId: string;
}

/** Enrolled groups and their point transactions for one student under REPEATABLE READ. */
export interface StudentPointsSnapshot {
  groups: StudentGroupBalanceRecord[];
  transactions: StudentPointTransactionRecord[];
}

export class GroupNotFoundError extends Error {
  constructor() {
    super('Group not found');
    this.name = 'GroupNotFoundError';
  }
}

export class DuplicateCourseCodeError extends Error {
  constructor() {
    super('A course with this code already exists');
    this.name = 'DuplicateCourseCodeError';
  }
}

export class CourseHasGroupsError extends Error {
  constructor() {
    super('Cannot delete a course that still has groups');
    this.name = 'CourseHasGroupsError';
  }
}

export class DuplicateGroupNameError extends Error {
  constructor() {
    super('A group with this name already exists in the selected course');
    this.name = 'DuplicateGroupNameError';
  }
}

interface PgErrorShape {
  code?: unknown;
  constraint?: unknown;
  cause?: unknown;
}

function extractPgError(error: unknown): { code?: string; constraint?: string } {
  if (!error || typeof error !== 'object') {
    return {};
  }
  const current = error as PgErrorShape;
  if (typeof current.code === 'string') {
    return {
      code: current.code,
      constraint: typeof current.constraint === 'string' ? current.constraint : undefined,
    };
  }
  if (current.cause && typeof current.cause === 'object') {
    const cause = current.cause as PgErrorShape;
    if (typeof cause.code === 'string') {
      return {
        code: cause.code,
        constraint: typeof cause.constraint === 'string' ? cause.constraint : undefined,
      };
    }
  }
  return {};
}

const IMPORT_CHUNK_SIZE = 1000;

function chunks<T>(items: readonly T[]): T[][] {
  const result: T[][] = [];
  for (let offset = 0; offset < items.length; offset += IMPORT_CHUNK_SIZE) {
    result.push(items.slice(offset, offset + IMPORT_CHUNK_SIZE));
  }
  return result;
}

/**
 * Adds students to a group in one transaction: creates missing student accounts, then links
 * every student login to the group. Lecturer/admin accounts are reported, never linked.
 * Only adds; students missing from the input stay in the group.
 */
export async function importGroupStudents(
  groupId: string,
  rawLogins: readonly string[],
  database: AppDatabase = db,
): Promise<ImportGroupStudentsResult> {
  const { uniqueLogins, duplicatesCount } = prepareImportLogins(rawLogins);
  // Rows are written in sorted order, not file order: concurrent imports of overlapping logins
  // then wait on each other in the same order instead of deadlocking (40P01).
  const sortedLogins = [...uniqueLogins].sort();

  return database.transaction(async (tx) => {
    // FOR SHARE keeps the group from being deleted until the import commits.
    const [group] = await tx
      .select({ id: groups.id })
      .from(groups)
      .where(eq(groups.id, groupId))
      .for('share');
    if (!group) {
      throw new GroupNotFoundError();
    }

    const created = new Set<string>();
    const accounts = new Map<string, { id: string; role: Role }>();
    const added = new Set<string>();

    for (const chunk of chunks(sortedLogins)) {
      const inserted = await tx
        .insert(users)
        .values(chunk.map((login) => ({ login, role: 'student' as const })))
        .onConflictDoNothing()
        .returning({ login: users.login });
      for (const row of inserted) {
        created.add(row.login);
      }

      const rows = await tx
        .select({ id: users.id, login: users.login, role: users.role })
        .from(users)
        .where(inArray(sql`lower(${users.login})`, chunk));
      for (const row of rows) {
        accounts.set(row.login.toLowerCase(), { id: row.id, role: row.role });
      }
    }

    const studentIds = uniqueLogins
      .flatMap((login) => {
        const account = accounts.get(login);
        return account?.role === 'student' ? [account.id] : [];
      })
      .sort();

    for (const chunk of chunks(studentIds)) {
      const linked = await tx
        .insert(groupStudents)
        .values(chunk.map((studentId) => ({ groupId, studentId })))
        .onConflictDoNothing()
        .returning({ studentId: groupStudents.studentId });
      for (const row of linked) {
        added.add(row.studentId);
      }
    }

    return classifyImportedStudents({
      uniqueLogins,
      accounts,
      created,
      added,
      duplicatesCount,
    });
  });
}

/** Points one activity award is worth: the override, else the activity's points, 0 for a badge. */
function awardPointsSql() {
  return sql<number>`coalesce(${activityAwards.overridePoints}, ${groupActivities.points}, 0)`;
}

interface PointsTotalsFilter {
  groupId?: string;
  studentId?: string;
}

/**
 * CTE points_totals(group_id, student_id, points_total): manual point_transactions plus
 * activity awards (awardPointsSql). Both kinds are stacked with UNION ALL and summed once;
 * joining both tables to a student row instead would multiply the sums.
 * Membership is not checked here; callers join group_students.
 */
function pointsTotalsCte(database: AppDatabase, filter: PointsTotalsFilter) {
  const manual = database
    .select({
      groupId: pointTransactions.groupId,
      studentId: pointTransactions.studentId,
      amount: sql<number>`${pointTransactions.amount}`.as('amount'),
    })
    .from(pointTransactions)
    .where(
      and(
        filter.groupId === undefined ? undefined : eq(pointTransactions.groupId, filter.groupId),
        filter.studentId === undefined
          ? undefined
          : eq(pointTransactions.studentId, filter.studentId),
      ),
    );
  const awards = database
    .select({
      groupId: groupActivities.groupId,
      studentId: activityAwards.studentId,
      amount: awardPointsSql().as('amount'),
    })
    .from(activityAwards)
    .innerJoin(groupActivities, eq(activityAwards.activityId, groupActivities.id))
    .where(
      and(
        filter.groupId === undefined ? undefined : eq(groupActivities.groupId, filter.groupId),
        filter.studentId === undefined ? undefined : eq(activityAwards.studentId, filter.studentId),
      ),
    );
  const entries = manual.unionAll(awards).as('points_entries');

  return database.$with('points_totals').as(
    database
      .select({
        groupId: entries.groupId,
        studentId: entries.studentId,
        pointsTotal: sql<number>`sum(${entries.amount})`.as('points_total'),
      })
      .from(entries)
      .groupBy(entries.groupId, entries.studentId),
  );
}

/** Manual transactions plus activity awards of one student in one group (0 when none). */
async function findStudentPointsTotal(
  groupId: string,
  studentId: string,
  database: AppDatabase,
): Promise<number> {
  const totals = pointsTotalsCte(database, { groupId, studentId });
  const [row] = await database
    .with(totals)
    .select({ pointsTotal: sql<number>`${totals.pointsTotal}`.mapWith(Number) })
    .from(totals);
  return row?.pointsTotal ?? 0;
}

/** Oldest first, then by id, like ORDER BY created_at, id over both history tables. */
function compareHistoryEntries(
  a: { createdAt: Date; id: string },
  b: { createdAt: Date; id: string },
): number {
  return a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * Students of a group, oldest assignment first (one import shares the timestamp, so then by
 * login), with pointsTotal from pointsTotalsCte (0 when none).
 */
export async function findGroupStudents(
  groupId: string,
  database: AppDatabase = db,
): Promise<GroupStudentRecord[]> {
  const totals = pointsTotalsCte(database, { groupId });
  return database
    .with(totals)
    .select({
      id: users.id,
      login: users.login,
      assignedAt: groupStudents.assignedAt,
      pointsTotal: sql<number>`coalesce(${totals.pointsTotal}, 0)`.mapWith(Number),
    })
    .from(groupStudents)
    .innerJoin(users, eq(groupStudents.studentId, users.id))
    .leftJoin(
      totals,
      and(eq(totals.groupId, groupStudents.groupId), eq(totals.studentId, groupStudents.studentId)),
    )
    .where(eq(groupStudents.groupId, groupId))
    .orderBy(asc(groupStudents.assignedAt), asc(users.login));
}

/**
 * Read-only catalog of groups (optionally filtered by courseId) ordered by course and group name.
 * Intentionally omits group_students to avoid exposing membership or counts.
 */
export async function findGroupCatalog(
  filter: FindGroupCatalogFilter = {},
  database: AppDatabase = db,
): Promise<GroupCatalogRecord[]> {
  return database
    .select({
      id: groups.id,
      courseId: groups.courseId,
      courseName: courses.name,
      courseCode: courses.code,
      name: groups.name,
      semester: groups.semester,
      lecturerLogin: users.login,
    })
    .from(groups)
    .innerJoin(courses, eq(groups.courseId, courses.id))
    .innerJoin(users, eq(groups.lecturerId, users.id))
    .where(filter.courseId !== undefined ? eq(groups.courseId, filter.courseId) : undefined)
    .orderBy(asc(courses.name), asc(groups.name));
}

/** True when the user is linked to the group in group_students. */
export async function isStudentInGroup(
  groupId: string,
  studentId: string,
  database: AppDatabase = db,
): Promise<boolean> {
  const [row] = await database
    .select({ studentId: groupStudents.studentId })
    .from(groupStudents)
    .where(and(eq(groupStudents.groupId, groupId), eq(groupStudents.studentId, studentId)))
    .limit(1);
  return row !== undefined;
}

/**
 * Removes one student from one group (deletes the group_students row only). The user account
 * stays. The student's point_transactions in that group are kept: they have no foreign key to
 * group_students, are hidden while the student is not a member (every points query joins
 * group_students) and come back if the student is added to the group again.
 * Returns false when the student was not in the group.
 */
export async function removeStudentFromGroup(
  groupId: string,
  studentId: string,
  database: AppDatabase = db,
): Promise<boolean> {
  const rows = await database
    .delete(groupStudents)
    .where(and(eq(groupStudents.groupId, groupId), eq(groupStudents.studentId, studentId)))
    .returning({ studentId: groupStudents.studentId });
  return rows.length > 0;
}

/**
 * Inserts one point_transactions row and returns the student's points total in the group
 * (manual + activity awards) in the same DB transaction (never updates an earlier award).
 */
export async function insertPointTransaction(
  data: InsertPointTransactionData,
  database: AppDatabase = db,
): Promise<AwardPointsInsertResult> {
  return database.transaction(async (tx) => {
    const [created] = await tx
      .insert(pointTransactions)
      .values({
        groupId: data.groupId,
        studentId: data.studentId,
        awardedBy: data.awardedBy,
        amount: data.amount,
        comment: data.comment,
      })
      .returning();

    // Tx shares select/$with with AppDatabase; $client is only on the pool-backed client.
    const pointsTotal = await findStudentPointsTotal(
      data.groupId,
      data.studentId,
      tx as unknown as AppDatabase,
    );

    return { transaction: created, pointsTotal };
  });
}

/**
 * Point history of a group: manual transactions and activity awards (badges with amount 0),
 * oldest first, then by id. awardedByLogin is null when the awarding account was deleted
 * (ON DELETE SET NULL).
 */
export async function findGroupPointTransactions(
  groupId: string,
  database: AppDatabase = db,
): Promise<GroupPointTransactionRecord[]> {
  const awardedByUsers = alias(users, 'awarded_by_users');
  const manualRows = await database
    .select({
      id: pointTransactions.id,
      studentId: pointTransactions.studentId,
      amount: pointTransactions.amount,
      comment: pointTransactions.comment,
      awardedBy: pointTransactions.awardedBy,
      awardedByLogin: awardedByUsers.login,
      createdAt: pointTransactions.createdAt,
    })
    .from(pointTransactions)
    .leftJoin(awardedByUsers, eq(pointTransactions.awardedBy, awardedByUsers.id))
    .where(eq(pointTransactions.groupId, groupId))
    .orderBy(asc(pointTransactions.createdAt), asc(pointTransactions.id));

  const awardRows = await database
    .select({
      id: activityAwards.id,
      studentId: activityAwards.studentId,
      amount: awardPointsSql().mapWith(Number),
      awardedBy: activityAwards.awardedBy,
      awardedByLogin: awardedByUsers.login,
      createdAt: activityAwards.createdAt,
      activityId: groupActivities.id,
      activityName: groupActivities.name,
      badgeName: groupActivities.badgeName,
    })
    .from(activityAwards)
    .innerJoin(groupActivities, eq(activityAwards.activityId, groupActivities.id))
    .leftJoin(awardedByUsers, eq(activityAwards.awardedBy, awardedByUsers.id))
    .where(eq(groupActivities.groupId, groupId))
    .orderBy(asc(activityAwards.createdAt), asc(activityAwards.id));

  return [
    ...manualRows.map((row): GroupPointTransactionRecord => ({
      ...row,
      source: 'manual',
      amount: Number(row.amount),
      activityId: null,
      activityName: null,
      badgeName: null,
    })),
    ...awardRows.map((row): GroupPointTransactionRecord => ({
      ...row,
      source: 'activity',
      comment: null,
    })),
  ].sort(compareHistoryEntries);
}

/**
 * Totals and history under one REPEATABLE READ snapshot so a concurrent award cannot
 * make pointsTotal disagree with transactions (READ COMMITTED would take a new snapshot
 * per statement).
 */
export async function findGroupPointsSnapshot(
  groupId: string,
  database: AppDatabase = db,
): Promise<GroupPointsSnapshot> {
  return database.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`);
    // Tx shares select/execute with AppDatabase; $client is only on the pool-backed client.
    const snapshotDb = tx as unknown as AppDatabase;
    const students = await findGroupStudents(groupId, snapshotDb);
    const transactions = await findGroupPointTransactions(groupId, snapshotDb);
    return { students, transactions };
  });
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Groups the student is currently enrolled in (group_students), with course metadata,
 * lecturer login and pointsTotal from pointsTotalsCte in each group (0 when none).
 */
export async function findStudentGroupBalances(
  studentId: string,
  database: AppDatabase = db,
): Promise<StudentGroupBalanceRecord[]> {
  const totals = pointsTotalsCte(database, { studentId });
  return database
    .with(totals)
    .select({
      groupId: groups.id,
      groupName: groups.name,
      courseId: courses.id,
      courseName: courses.name,
      courseCode: courses.code,
      semester: groups.semester,
      lecturerLogin: users.login,
      assignedAt: groupStudents.assignedAt,
      pointsTotal: sql<number>`coalesce(${totals.pointsTotal}, 0)`.mapWith(Number),
    })
    .from(groupStudents)
    .innerJoin(groups, eq(groupStudents.groupId, groups.id))
    .innerJoin(courses, eq(groups.courseId, courses.id))
    .innerJoin(users, eq(groups.lecturerId, users.id))
    .leftJoin(
      totals,
      and(eq(totals.groupId, groupStudents.groupId), eq(totals.studentId, groupStudents.studentId)),
    )
    .where(eq(groupStudents.studentId, studentId))
    .orderBy(asc(courses.name), asc(groups.name));
}

/**
 * Chronological point history (manual transactions and activity awards, badges with amount 0)
 * for one student strictly across groups they are still enrolled in (INNER JOIN group_students
 * prevents leaking unenrolled group history).
 */
export async function findStudentPointTransactions(
  studentId: string,
  database: AppDatabase = db,
): Promise<StudentPointTransactionRecord[]> {
  const awardedByUsers = alias(users, 'awarded_by_users');
  const manualRows = await database
    .select({
      id: pointTransactions.id,
      groupId: pointTransactions.groupId,
      amount: pointTransactions.amount,
      comment: pointTransactions.comment,
      awardedBy: pointTransactions.awardedBy,
      awardedByLogin: awardedByUsers.login,
      createdAt: pointTransactions.createdAt,
    })
    .from(pointTransactions)
    .innerJoin(
      groupStudents,
      and(
        eq(groupStudents.groupId, pointTransactions.groupId),
        eq(groupStudents.studentId, pointTransactions.studentId),
      ),
    )
    .leftJoin(awardedByUsers, eq(pointTransactions.awardedBy, awardedByUsers.id))
    .where(eq(pointTransactions.studentId, studentId))
    .orderBy(asc(pointTransactions.createdAt), asc(pointTransactions.id));

  const awardRows = await database
    .select({
      id: activityAwards.id,
      groupId: groupActivities.groupId,
      amount: awardPointsSql().mapWith(Number),
      awardedBy: activityAwards.awardedBy,
      awardedByLogin: awardedByUsers.login,
      createdAt: activityAwards.createdAt,
      activityId: groupActivities.id,
      activityName: groupActivities.name,
      badgeName: groupActivities.badgeName,
    })
    .from(activityAwards)
    .innerJoin(groupActivities, eq(activityAwards.activityId, groupActivities.id))
    .innerJoin(
      groupStudents,
      and(
        eq(groupStudents.groupId, groupActivities.groupId),
        eq(groupStudents.studentId, activityAwards.studentId),
      ),
    )
    .leftJoin(awardedByUsers, eq(activityAwards.awardedBy, awardedByUsers.id))
    .where(eq(activityAwards.studentId, studentId))
    .orderBy(asc(activityAwards.createdAt), asc(activityAwards.id));

  return [
    ...manualRows.map((row): StudentPointTransactionRecord => ({
      ...row,
      source: 'manual',
      amount: Number(row.amount),
      activityId: null,
      activityName: null,
      badgeName: null,
    })),
    ...awardRows.map((row): StudentPointTransactionRecord => ({
      ...row,
      source: 'activity',
      comment: null,
    })),
  ].sort(compareHistoryEntries);
}

/**
 * Student group balances and transaction history under one REPEATABLE READ snapshot.
 */
export async function findStudentPointsSnapshot(
  studentId: string,
  database: AppDatabase = db,
): Promise<StudentPointsSnapshot> {
  if (!UUID_PATTERN.test(studentId)) {
    return { groups: [], transactions: [] };
  }
  return database.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`);
    const snapshotDb = tx as unknown as AppDatabase;
    const studentGroups = await findStudentGroupBalances(studentId, snapshotDb);
    if (studentGroups.length === 0) {
      return { groups: [], transactions: [] };
    }
    const transactions = await findStudentPointTransactions(studentId, snapshotDb);
    return { groups: studentGroups, transactions };
  });
}

export abstract class GroupsRepository {
  abstract findUserById(id: string): Promise<UserSummary | null>;
  abstract findCourses(): Promise<CourseRecord[]>;
  abstract findCourseById(id: string): Promise<CourseRecord | null>;
  abstract createCourse(data: CreateCourseData): Promise<CourseRecord>;
  abstract updateCourse(id: string, data: UpdateCourseData): Promise<CourseRecord | null>;
  abstract deleteCourse(id: string, options?: DeleteCourseOptions): Promise<boolean>;
  abstract findGroups(filter?: FindGroupsFilter): Promise<GroupRecord[]>;
  abstract findGroupById(id: string): Promise<GroupRecord | null>;
  abstract findStudentPointsSnapshot(studentId: string): Promise<StudentPointsSnapshot>;
  abstract createGroup(data: CreateGroupData): Promise<GroupRecord>;
  abstract updateGroup(id: string, data: UpdateGroupData): Promise<GroupRecord | null>;
  abstract deleteGroup(id: string): Promise<boolean>;
  abstract findGroupStudents(groupId: string): Promise<GroupStudentRecord[]>;
  abstract findGroupCatalog(filter?: FindGroupCatalogFilter): Promise<GroupCatalogRecord[]>;
  abstract isStudentInGroup(groupId: string, studentId: string): Promise<boolean>;
  abstract removeStudentFromGroup(groupId: string, studentId: string): Promise<boolean>;
  abstract insertPointTransaction(
    data: InsertPointTransactionData,
  ): Promise<AwardPointsInsertResult>;
  abstract findGroupPointTransactions(groupId: string): Promise<GroupPointTransactionRecord[]>;
  abstract findGroupPointsSnapshot(groupId: string): Promise<GroupPointsSnapshot>;
  abstract importStudents(
    groupId: string,
    logins: readonly string[],
  ): Promise<ImportGroupStudentsResult>;
  abstract findGroupActivities(groupId: string): Promise<GroupActivityRecord[]>;
  abstract createGroupActivity(data: CreateGroupActivityData): Promise<GroupActivityRecord>;
  abstract updateGroupActivity(
    groupId: string,
    activityId: string,
    data: UpdateGroupActivityData,
  ): Promise<GroupActivityRecord | null>;
  abstract deleteGroupActivity(groupId: string, activityId: string): Promise<boolean>;
  abstract bulkAwardActivity(data: BulkAwardActivityData): Promise<BulkAwardActivityResult>;
  abstract updateActivityAward(data: UpdateActivityAwardData): Promise<ActivityAwardRecord>;
  abstract deleteActivityAward(
    groupId: string,
    activityId: string,
    studentId: string,
  ): Promise<void>;
  /**
   * Awards imported CSV results (SCRUM-147). Not abstract: the in-memory repositories of
   * unrelated e2e suites do not need it.
   */
  importActivityAwards(data: ImportActivityAwardsData): Promise<ImportActivityAwardsResult> {
    void data;
    return Promise.reject(new Error('importActivityAwards is not implemented'));
  }
  abstract findActivityAwards(groupId: string, activityId: string): Promise<ActivityAwardRecord[]>;
  abstract findActivityTemplates(createdBy?: string): Promise<ActivityTemplateRecord[]>;
  abstract findActivityTemplateById(id: string): Promise<ActivityTemplateRecord | null>;
  abstract createActivityTemplate(
    data: CreateActivityTemplateData,
  ): Promise<ActivityTemplateRecord>;
  abstract updateActivityTemplate(
    id: string,
    data: UpdateActivityTemplateData,
  ): Promise<ActivityTemplateRecord | null>;
  abstract deleteActivityTemplate(id: string): Promise<boolean>;
}

@Injectable()
export class DrizzleGroupsRepository extends GroupsRepository {
  async findUserById(id: string): Promise<UserSummary | null> {
    const [row] = await db
      .select({ id: users.id, login: users.login, role: users.role })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);

    return row ?? null;
  }

  async findCourses(): Promise<CourseRecord[]> {
    return db
      .select({
        id: courses.id,
        name: courses.name,
        code: courses.code,
        academicYear: courses.academicYear,
        semester: courses.semester,
        degreeLevel: courses.degreeLevel,
        studyForm: courses.studyForm,
        description: courses.description,
        createdBy: courses.createdBy,
        groupCount: sql<number>`count(${groups.id})::int`,
        createdAt: courses.createdAt,
        updatedAt: courses.updatedAt,
      })
      .from(courses)
      .leftJoin(groups, eq(courses.id, groups.courseId))
      .groupBy(courses.id)
      .orderBy(asc(courses.name), asc(courses.academicYear));
  }

  async findCourseById(id: string): Promise<CourseRecord | null> {
    const [row] = await db
      .select({
        id: courses.id,
        name: courses.name,
        code: courses.code,
        academicYear: courses.academicYear,
        semester: courses.semester,
        degreeLevel: courses.degreeLevel,
        studyForm: courses.studyForm,
        description: courses.description,
        createdBy: courses.createdBy,
        groupCount: sql<number>`count(${groups.id})::int`,
        createdAt: courses.createdAt,
        updatedAt: courses.updatedAt,
      })
      .from(courses)
      .leftJoin(groups, eq(courses.id, groups.courseId))
      .where(eq(courses.id, id))
      .groupBy(courses.id)
      .limit(1);

    return row ?? null;
  }

  async createCourse(data: CreateCourseData): Promise<CourseRecord> {
    try {
      const [created] = await db
        .insert(courses)
        .values({
          name: data.name,
          code: data.code,
          academicYear: data.academicYear,
          semester: data.semester,
          degreeLevel: data.degreeLevel,
          studyForm: data.studyForm,
          description: data.description,
          createdBy: data.createdBy,
        })
        .returning();

      return { ...created, groupCount: 0 };
    } catch (error) {
      const pgError = extractPgError(error);
      if (pgError.code === '23505' && pgError.constraint === 'courses_code_unique') {
        throw new DuplicateCourseCodeError();
      }
      throw error;
    }
  }

  async updateCourse(id: string, data: UpdateCourseData): Promise<CourseRecord | null> {
    const patch: Partial<typeof courses.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (data.name !== undefined) {
      patch.name = data.name;
    }
    if (data.code !== undefined) {
      patch.code = data.code;
    }
    if (data.academicYear !== undefined) {
      patch.academicYear = data.academicYear;
    }
    if (data.semester !== undefined) {
      patch.semester = data.semester;
    }
    if (data.degreeLevel !== undefined) {
      patch.degreeLevel = data.degreeLevel;
    }
    if (data.studyForm !== undefined) {
      patch.studyForm = data.studyForm;
    }
    if (data.description !== undefined) {
      patch.description = data.description;
    }

    let updatedId: string | undefined;
    try {
      const [updated] = await db
        .update(courses)
        .set(patch)
        .where(eq(courses.id, id))
        .returning({ id: courses.id });
      updatedId = updated?.id;
    } catch (error) {
      const pgError = extractPgError(error);
      if (pgError.code === '23505' && pgError.constraint === 'courses_code_unique') {
        throw new DuplicateCourseCodeError();
      }
      throw error;
    }

    if (!updatedId) {
      return null;
    }
    return this.findCourseById(updatedId);
  }

  async deleteCourse(id: string, options: DeleteCourseOptions = {}): Promise<boolean> {
    if (!options.onlyIfEmpty) {
      const rows = await db.delete(courses).where(eq(courses.id, id)).returning({ id: courses.id });
      return rows.length > 0;
    }

    return db.transaction(async (tx) => {
      // Lock the course row so a concurrent group creation cannot slip in between check and delete.
      const [locked] = await tx
        .select({ id: courses.id })
        .from(courses)
        .where(eq(courses.id, id))
        .for('update');
      if (!locked) {
        return false;
      }

      const [existingGroup] = await tx
        .select({ id: groups.id })
        .from(groups)
        .where(eq(groups.courseId, id))
        .limit(1);
      if (existingGroup) {
        throw new CourseHasGroupsError();
      }

      const rows = await tx.delete(courses).where(eq(courses.id, id)).returning({ id: courses.id });
      return rows.length > 0;
    });
  }

  async findGroups(filter: FindGroupsFilter = {}): Promise<GroupRecord[]> {
    const conditions = [];
    if (filter.lecturerId !== undefined) {
      conditions.push(eq(groups.lecturerId, filter.lecturerId));
    }
    if (filter.courseId !== undefined) {
      conditions.push(eq(groups.courseId, filter.courseId));
    }

    return db
      .select({
        id: groups.id,
        courseId: groups.courseId,
        courseName: courses.name,
        courseCode: courses.code,
        lecturerId: groups.lecturerId,
        lecturerLogin: users.login,
        name: groups.name,
        semester: groups.semester,
        description: groups.description,
        studentCount: sql<number>`count(${groupStudents.studentId})::int`,
        createdAt: groups.createdAt,
        updatedAt: groups.updatedAt,
      })
      .from(groups)
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .innerJoin(users, eq(groups.lecturerId, users.id))
      .leftJoin(groupStudents, eq(groups.id, groupStudents.groupId))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .groupBy(groups.id, courses.id, users.id)
      .orderBy(asc(courses.name), asc(groups.name));
  }

  async findGroupCatalog(filter: FindGroupCatalogFilter = {}): Promise<GroupCatalogRecord[]> {
    return findGroupCatalog(filter);
  }

  async findGroupById(id: string): Promise<GroupRecord | null> {
    const [row] = await db
      .select({
        id: groups.id,
        courseId: groups.courseId,
        courseName: courses.name,
        courseCode: courses.code,
        lecturerId: groups.lecturerId,
        lecturerLogin: users.login,
        name: groups.name,
        semester: groups.semester,
        description: groups.description,
        studentCount: sql<number>`count(${groupStudents.studentId})::int`,
        createdAt: groups.createdAt,
        updatedAt: groups.updatedAt,
      })
      .from(groups)
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .innerJoin(users, eq(groups.lecturerId, users.id))
      .leftJoin(groupStudents, eq(groups.id, groupStudents.groupId))
      .where(eq(groups.id, id))
      .groupBy(groups.id, courses.id, users.id)
      .limit(1);

    return row ?? null;
  }

  async createGroup(data: CreateGroupData): Promise<GroupRecord> {
    let insertedId: string;
    try {
      const [inserted] = await db
        .insert(groups)
        .values({
          courseId: data.courseId,
          lecturerId: data.lecturerId,
          name: data.name,
          semester: data.semester,
          description: data.description,
        })
        .returning({ id: groups.id });
      insertedId = inserted.id;
    } catch (error) {
      const pgError = extractPgError(error);
      if (pgError.code === '23505' && pgError.constraint === 'groups_course_name_unique') {
        throw new DuplicateGroupNameError();
      }
      throw error;
    }

    const record = await this.findGroupById(insertedId);
    if (!record) {
      throw new Error(`Created group "${insertedId}" could not be reloaded`);
    }
    return record;
  }

  async updateGroup(id: string, data: UpdateGroupData): Promise<GroupRecord | null> {
    const patch: Partial<typeof groups.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (data.name !== undefined) {
      patch.name = data.name;
    }
    if (data.semester !== undefined) {
      patch.semester = data.semester;
    }
    if (data.description !== undefined) {
      patch.description = data.description;
    }

    let updatedId: string | undefined;
    try {
      const [updated] = await db
        .update(groups)
        .set(patch)
        .where(eq(groups.id, id))
        .returning({ id: groups.id });
      updatedId = updated?.id;
    } catch (error) {
      const pgError = extractPgError(error);
      if (pgError.code === '23505' && pgError.constraint === 'groups_course_name_unique') {
        throw new DuplicateGroupNameError();
      }
      throw error;
    }

    if (!updatedId) {
      return null;
    }
    return this.findGroupById(updatedId);
  }

  async deleteGroup(id: string): Promise<boolean> {
    const rows = await db.delete(groups).where(eq(groups.id, id)).returning({ id: groups.id });
    return rows.length > 0;
  }

  async findGroupStudents(groupId: string): Promise<GroupStudentRecord[]> {
    return findGroupStudents(groupId);
  }

  async isStudentInGroup(groupId: string, studentId: string): Promise<boolean> {
    return isStudentInGroup(groupId, studentId);
  }

  async removeStudentFromGroup(groupId: string, studentId: string): Promise<boolean> {
    return removeStudentFromGroup(groupId, studentId);
  }

  async insertPointTransaction(data: InsertPointTransactionData): Promise<AwardPointsInsertResult> {
    return insertPointTransaction(data);
  }

  async findGroupPointTransactions(groupId: string): Promise<GroupPointTransactionRecord[]> {
    return findGroupPointTransactions(groupId);
  }

  async findGroupPointsSnapshot(groupId: string): Promise<GroupPointsSnapshot> {
    return findGroupPointsSnapshot(groupId);
  }

  async importStudents(
    groupId: string,
    logins: readonly string[],
  ): Promise<ImportGroupStudentsResult> {
    return importGroupStudents(groupId, logins);
  }
  async findStudentPointsSnapshot(studentId: string): Promise<StudentPointsSnapshot> {
    return findStudentPointsSnapshot(studentId);
  }

  async findGroupActivities(groupId: string): Promise<GroupActivityRecord[]> {
    return findGroupActivities(groupId);
  }

  async createGroupActivity(data: CreateGroupActivityData): Promise<GroupActivityRecord> {
    return createGroupActivity(data);
  }

  async updateGroupActivity(
    groupId: string,
    activityId: string,
    data: UpdateGroupActivityData,
  ): Promise<GroupActivityRecord | null> {
    return updateGroupActivity(groupId, activityId, data);
  }

  async deleteGroupActivity(groupId: string, activityId: string): Promise<boolean> {
    return deleteGroupActivity(groupId, activityId);
  }

  async bulkAwardActivity(data: BulkAwardActivityData): Promise<BulkAwardActivityResult> {
    return bulkAwardActivity(data);
  }

  async updateActivityAward(data: UpdateActivityAwardData): Promise<ActivityAwardRecord> {
    return updateActivityAward(data);
  }

  async deleteActivityAward(groupId: string, activityId: string, studentId: string): Promise<void> {
    return deleteActivityAward(groupId, activityId, studentId);
  }

  override async importActivityAwards(
    data: ImportActivityAwardsData,
  ): Promise<ImportActivityAwardsResult> {
    return importActivityAwards(data);
  }

  async findActivityAwards(groupId: string, activityId: string): Promise<ActivityAwardRecord[]> {
    return findActivityAwards(groupId, activityId);
  }

  async findActivityTemplates(createdBy?: string): Promise<ActivityTemplateRecord[]> {
    return findActivityTemplates(createdBy);
  }

  async findActivityTemplateById(id: string): Promise<ActivityTemplateRecord | null> {
    return findActivityTemplateById(id);
  }

  async createActivityTemplate(data: CreateActivityTemplateData): Promise<ActivityTemplateRecord> {
    return createActivityTemplate(data);
  }

  async updateActivityTemplate(
    id: string,
    data: UpdateActivityTemplateData,
  ): Promise<ActivityTemplateRecord | null> {
    return updateActivityTemplate(id, data);
  }

  async deleteActivityTemplate(id: string): Promise<boolean> {
    return deleteActivityTemplate(id);
  }
}
