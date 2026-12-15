import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AwardPointsResponse,
  ActivityAwardDto,
  ActivityImportReport,
  ActivityTemplateDto,
  BulkActivityAwardReport,
  CourseDto,
  GroupActivityDto,
  GroupCatalogItemDto,
  GroupDto,
  GroupStudentDto,
  GroupStudentPointsDto,
  GroupStudentsImportReport,
  PointTransactionHistoryItem,
  StudentGroupPointsDto,
} from '@gamification/shared';
import type { AuthUserPayload } from '../auth/token.service';
import {
  ActivityAwardNotFoundError,
  ActivityHasAwardsError,
  ActivityNotFoundError,
  ActivityRewardTypeChangedError,
  BadgeActivityOverridePointsError,
  CourseHasGroupsError,
  UnknownStudentIdsError,
  DuplicateCourseCodeError,
  DuplicateGroupNameError,
  InvalidActivityRewardPatchError,
  GroupNotFoundError,
  GroupsRepository,
  type ActivityAwardRecord,
  type ActivityTemplateRecord,
  type CourseRecord,
  type GroupActivityRecord,
  type GroupCatalogRecord,
  type GroupRecord,
  type PointHistoryEntryRecord,
} from '../db';
import { CsvParserService, type UploadedCsvFile } from '../users/csv-parser.service';
import {
  ActivityCsvParserService,
  type ActivityImportMapping,
} from './activity-csv-parser.service';
import { interpretActivityResults } from './activity-import-results';
import type {
  ValidatedAwardPointsInput,
  ValidatedCreateCourseInput,
  ValidatedCreateGroupInput,
  ValidatedUpdateCourseInput,
  ValidatedUpdateGroupInput,
} from './groups.validation';

import type {
  ValidatedBulkActivityAwardInput,
  ValidatedCreateActivityInput,
  ValidatedCreateFromTemplateInput,
  ValidatedUpdateActivityAwardInput,
  ValidatedUpdateActivityInput,
} from './activities.validation';

function toCourseDto(record: CourseRecord): CourseDto {
  return {
    id: record.id,
    name: record.name,
    code: record.code,
    academicYear: record.academicYear,
    semester: record.semester,
    degreeLevel: record.degreeLevel,
    studyForm: record.studyForm,
    description: record.description,
    createdBy: record.createdBy,
    groupCount: record.groupCount,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function toGroupDto(record: GroupRecord): GroupDto {
  return {
    id: record.id,
    courseId: record.courseId,
    courseName: record.courseName,
    courseCode: record.courseCode,
    lecturerId: record.lecturerId,
    lecturerLogin: record.lecturerLogin,
    name: record.name,
    semester: record.semester,
    description: record.description,
    studentCount: record.studentCount,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function toGroupActivityDto(record: GroupActivityRecord): GroupActivityDto {
  return {
    id: record.id,
    groupId: record.groupId,
    name: record.name,
    description: record.description,
    rewardType: record.rewardType,
    points: record.points,
    badgeName: record.badgeName,
    awardCount: record.awardCount,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function toActivityAwardDto(record: ActivityAwardRecord): ActivityAwardDto {
  return {
    id: record.id,
    activityId: record.activityId,
    studentId: record.studentId,
    studentLogin: record.studentLogin,
    overridePoints: record.overridePoints,
    effectivePoints: record.effectivePoints,
    awardedBy: record.awardedBy,
    awardedByLogin: record.awardedByLogin,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

/** Maps activity-award repository errors to HTTP errors; rethrows anything else. */
function rethrowActivityAwardError(error: unknown): never {
  if (error instanceof ActivityNotFoundError || error instanceof ActivityAwardNotFoundError) {
    throw new NotFoundException(error.message);
  }
  if (
    error instanceof BadgeActivityOverridePointsError ||
    error instanceof ActivityRewardTypeChangedError
  ) {
    throw new ConflictException(error.message);
  }
  if (error instanceof UnknownStudentIdsError) {
    throw new BadRequestException(error.message);
  }
  throw error;
}

function toActivityTemplateDto(record: ActivityTemplateRecord): ActivityTemplateDto {
  return {
    id: record.id,
    name: record.name,
    description: record.description,
    rewardType: record.rewardType,
    points: record.points,
    badgeName: record.badgeName,
    createdBy: record.createdBy,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function toPointHistoryItem(record: PointHistoryEntryRecord): PointTransactionHistoryItem {
  return {
    id: record.id,
    amount: record.amount,
    comment: record.comment,
    awardedBy: record.awardedBy,
    awardedByLogin: record.awardedByLogin,
    createdAt: record.createdAt.toISOString(),
    source: record.source,
    activityId: record.activityId,
    activityName: record.activityName,
    badgeName: record.badgeName,
  };
}

function toGroupCatalogItemDto(record: GroupCatalogRecord): GroupCatalogItemDto {
  return {
    id: record.id,
    courseId: record.courseId,
    courseName: record.courseName,
    courseCode: record.courseCode,
    name: record.name,
    semester: record.semester,
    lecturerLogin: record.lecturerLogin,
  };
}

@Injectable()
export class GroupsService {
  constructor(
    private readonly repository: GroupsRepository,
    private readonly csvParser: CsvParserService,
    private readonly activityCsvParser: ActivityCsvParserService,
  ) {}

  async listCourses(): Promise<CourseDto[]> {
    const records = await this.repository.findCourses();
    return records.map(toCourseDto);
  }

  async getCourse(courseId: string): Promise<CourseDto> {
    const course = await this.repository.findCourseById(courseId);
    if (!course) {
      throw new NotFoundException('Course not found');
    }
    return toCourseDto(course);
  }

  async createCourse(
    actor: AuthUserPayload,
    input: ValidatedCreateCourseInput,
  ): Promise<CourseDto> {
    try {
      const created = await this.repository.createCourse({
        name: input.name,
        code: input.code,
        academicYear: input.academicYear,
        semester: input.semester,
        degreeLevel: input.degreeLevel,
        studyForm: input.studyForm,
        description: input.description,
        createdBy: actor.sub,
      });
      return toCourseDto(created);
    } catch (error) {
      if (error instanceof DuplicateCourseCodeError) {
        throw new ConflictException(error.message);
      }
      throw error;
    }
  }

  async updateCourse(courseId: string, input: ValidatedUpdateCourseInput): Promise<CourseDto> {
    try {
      const updated = await this.repository.updateCourse(courseId, input);
      if (!updated) {
        throw new NotFoundException('Course not found');
      }
      return toCourseDto(updated);
    } catch (error) {
      if (error instanceof DuplicateCourseCodeError) {
        throw new ConflictException(error.message);
      }
      throw error;
    }
  }

  async deleteCourse(actor: AuthUserPayload, courseId: string): Promise<void> {
    const course = await this.repository.findCourseById(courseId);
    if (!course) {
      throw new NotFoundException('Course not found');
    }

    const isAdmin = actor.role === 'admin';
    if (!isAdmin) {
      if (course.createdBy !== actor.sub) {
        throw new ForbiddenException('You can only delete courses you created');
      }
      if (course.groupCount > 0) {
        throw new ConflictException('Cannot delete a course that still has groups');
      }
    }

    try {
      const deleted = await this.repository.deleteCourse(courseId, {
        onlyIfEmpty: !isAdmin,
      });
      if (!deleted) {
        throw new NotFoundException('Course not found');
      }
    } catch (error) {
      if (error instanceof CourseHasGroupsError) {
        throw new ConflictException(error.message);
      }
      throw error;
    }
  }

  async listGroupCatalog(courseId?: string): Promise<GroupCatalogItemDto[]> {
    const records = await this.repository.findGroupCatalog({ courseId });
    return records.map(toGroupCatalogItemDto);
  }

  async listGroups(actor: AuthUserPayload, courseId?: string): Promise<GroupDto[]> {
    const records = await this.repository.findGroups({
      lecturerId: actor.role === 'admin' ? undefined : actor.sub,
      courseId,
    });
    return records.map(toGroupDto);
  }

  async getGroup(actor: AuthUserPayload, groupId: string): Promise<GroupDto> {
    const group = await this.findOwnedOrAdminGroup(actor, groupId);
    return toGroupDto(group);
  }

  async listGroupStudents(actor: AuthUserPayload, groupId: string): Promise<GroupStudentDto[]> {
    await this.findOwnedOrAdminGroup(actor, groupId);
    const records = await this.repository.findGroupStudents(groupId);
    return records.map((record) => ({
      id: record.id,
      login: record.login,
      assignedAt: record.assignedAt.toISOString(),
      pointsTotal: record.pointsTotal,
    }));
  }

  /**
   * Students of the group with pointsTotal and chronological history (manual and activity awards).
   * GroupAccessGuard already checked ownership when used from the controller.
   */
  async listGroupPoints(actor: AuthUserPayload, groupId: string): Promise<GroupStudentPointsDto[]> {
    await this.findOwnedOrAdminGroup(actor, groupId);

    // One REPEATABLE READ snapshot: totals and history stay consistent under concurrent awards.
    const { students, transactions } = await this.repository.findGroupPointsSnapshot(groupId);

    const historyByStudent = new Map<string, GroupStudentPointsDto['transactions']>();
    for (const tx of transactions) {
      const list = historyByStudent.get(tx.studentId) ?? [];
      list.push(toPointHistoryItem(tx));
      historyByStudent.set(tx.studentId, list);
    }

    return students.map((student) => ({
      studentId: student.id,
      login: student.login,
      pointsTotal: student.pointsTotal,
      transactions: historyByStudent.get(student.id) ?? [],
    }));
  }

  async listStudentPoints(actor: AuthUserPayload): Promise<StudentGroupPointsDto[]> {
    const { groups: studentGroups, transactions } = await this.repository.findStudentPointsSnapshot(
      actor.sub,
    );

    const historyByGroup = new Map<string, PointTransactionHistoryItem[]>();
    for (const tx of transactions) {
      const list = historyByGroup.get(tx.groupId) ?? [];
      list.push(toPointHistoryItem(tx));
      historyByGroup.set(tx.groupId, list);
    }

    return studentGroups.map((group) => ({
      groupId: group.groupId,
      groupName: group.groupName,
      courseId: group.courseId,
      courseName: group.courseName,
      courseCode: group.courseCode,
      semester: group.semester,
      lecturerLogin: group.lecturerLogin,
      assignedAt: group.assignedAt.toISOString(),
      pointsTotal: group.pointsTotal,
      transactions: historyByGroup.get(group.groupId) ?? [],
    }));
  }

  /**
   * Awards points to a student in the group. Each call inserts a new transaction
   * (never overwrites) and returns the new pointsTotal (manual + activity awards).
   * GroupAccessGuard already checked ownership when used from the controller.
   */
  async awardPoints(
    actor: AuthUserPayload,
    groupId: string,
    studentId: string,
    input: ValidatedAwardPointsInput,
  ): Promise<AwardPointsResponse> {
    await this.findOwnedOrAdminGroup(actor, groupId);

    const inGroup = await this.repository.isStudentInGroup(groupId, studentId);
    if (!inGroup) {
      throw new NotFoundException('Student is not a member of this group');
    }

    const { transaction, pointsTotal } = await this.repository.insertPointTransaction({
      groupId,
      studentId,
      awardedBy: actor.sub,
      amount: input.amount,
      comment: input.comment,
    });

    return {
      id: transaction.id,
      studentId: transaction.studentId,
      amount: Number(transaction.amount),
      comment: transaction.comment,
      awardedBy: transaction.awardedBy ?? actor.sub,
      createdAt: transaction.createdAt.toISOString(),
      pointsTotal,
    };
  }

  /**
   * Removes a student from the group (the account and the awarded points stay in the
   * database; see removeStudentFromGroup). 404 when the student is not a member, so a
   * second identical call answers 404.
   * GroupAccessGuard already checked ownership when used from the controller.
   */
  async removeStudent(actor: AuthUserPayload, groupId: string, studentId: string): Promise<void> {
    await this.findOwnedOrAdminGroup(actor, groupId);

    const removed = await this.repository.removeStudentFromGroup(groupId, studentId);
    if (!removed) {
      throw new NotFoundException('Student is not a member of this group');
    }
  }

  async createGroup(actor: AuthUserPayload, input: ValidatedCreateGroupInput): Promise<GroupDto> {
    const lecturerId = await this.resolveGroupOwner(actor, input.lecturerId);

    const course = await this.repository.findCourseById(input.courseId);
    if (!course) {
      throw new NotFoundException('Course not found');
    }

    try {
      const created = await this.repository.createGroup({
        courseId: input.courseId,
        lecturerId,
        name: input.name,
        semester: input.semester,
        description: input.description,
      });
      return toGroupDto(created);
    } catch (error) {
      if (error instanceof DuplicateGroupNameError) {
        throw new ConflictException(error.message);
      }
      throw error;
    }
  }

  async updateGroup(
    actor: AuthUserPayload,
    groupId: string,
    input: ValidatedUpdateGroupInput,
  ): Promise<GroupDto> {
    await this.findOwnedOrAdminGroup(actor, groupId);

    try {
      const updated = await this.repository.updateGroup(groupId, input);
      if (!updated) {
        throw new NotFoundException('Group not found');
      }
      return toGroupDto(updated);
    } catch (error) {
      if (error instanceof DuplicateGroupNameError) {
        throw new ConflictException(error.message);
      }
      throw error;
    }
  }

  async deleteGroup(actor: AuthUserPayload, groupId: string): Promise<void> {
    await this.findOwnedOrAdminGroup(actor, groupId);

    const deleted = await this.repository.deleteGroup(groupId);
    if (!deleted) {
      throw new NotFoundException('Group not found');
    }
  }

  async importStudents(
    actor: AuthUserPayload,
    groupId: string,
    file: UploadedCsvFile | undefined,
  ): Promise<GroupStudentsImportReport> {
    // GroupAccessGuard already checked this before the upload was read; kept for other callers.
    await this.findOwnedOrAdminGroup(actor, groupId);
    // Throws 400 for a missing, non-CSV, empty or malformed file.
    const parsed = this.csvParser.parseUsersCsv(file);

    try {
      const result = await this.repository.importStudents(groupId, parsed.validLogins);
      return {
        added: result.addedLogins.length,
        addedLogins: result.addedLogins,
        createdAccounts: result.createdLogins.length,
        createdLogins: result.createdLogins,
        alreadyInGroup: result.alreadyInGroupLogins.length,
        alreadyInGroupLogins: result.alreadyInGroupLogins,
        notStudentLogins: result.notStudentLogins,
        duplicatesInFile: result.duplicatesCount,
        invalid: parsed.invalidRowsCount,
        errors: parsed.errors,
      };
    } catch (error) {
      if (error instanceof GroupNotFoundError) {
        throw new NotFoundException(error.message);
      }
      throw error;
    }
  }

  async listGroupActivities(actor: AuthUserPayload, groupId: string): Promise<GroupActivityDto[]> {
    await this.findOwnedOrAdminGroup(actor, groupId);
    const records = await this.repository.findGroupActivities(groupId);
    return records.map(toGroupActivityDto);
  }

  async createGroupActivity(
    actor: AuthUserPayload,
    groupId: string,
    input: ValidatedCreateActivityInput,
  ): Promise<GroupActivityDto> {
    await this.findOwnedOrAdminGroup(actor, groupId);
    const created = await this.repository.createGroupActivity({
      groupId,
      name: input.name,
      description: input.description,
      rewardType: input.rewardType,
      points: input.points,
      badgeName: input.badgeName,
    });
    return toGroupActivityDto(created);
  }

  async createGroupActivityFromTemplate(
    actor: AuthUserPayload,
    groupId: string,
    input: ValidatedCreateFromTemplateInput,
  ): Promise<GroupActivityDto> {
    await this.findOwnedOrAdminGroup(actor, groupId);
    const template = await this.findOwnedOrAdminTemplate(actor, input.templateId);
    const created = await this.repository.createGroupActivity({
      groupId,
      name: input.name ?? template.name,
      description: input.description !== undefined ? input.description : template.description,
      rewardType: template.rewardType,
      points: template.points,
      badgeName: template.badgeName,
    });
    return toGroupActivityDto(created);
  }

  async updateGroupActivity(
    actor: AuthUserPayload,
    groupId: string,
    activityId: string,
    input: ValidatedUpdateActivityInput,
  ): Promise<GroupActivityDto> {
    await this.findOwnedOrAdminGroup(actor, groupId);
    try {
      const updated = await this.repository.updateGroupActivity(groupId, activityId, input);
      if (!updated) {
        throw new NotFoundException('Activity not found');
      }
      return toGroupActivityDto(updated);
    } catch (error) {
      if (error instanceof ActivityHasAwardsError) {
        throw new ConflictException(error.message);
      }
      if (error instanceof InvalidActivityRewardPatchError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  async deleteGroupActivity(
    actor: AuthUserPayload,
    groupId: string,
    activityId: string,
  ): Promise<void> {
    await this.findOwnedOrAdminGroup(actor, groupId);
    const deleted = await this.repository.deleteGroupActivity(groupId, activityId);
    if (!deleted) {
      throw new NotFoundException('Activity not found');
    }
  }

  async bulkAwardActivity(
    actor: AuthUserPayload,
    groupId: string,
    activityId: string,
    input: ValidatedBulkActivityAwardInput,
  ): Promise<BulkActivityAwardReport> {
    await this.findOwnedOrAdminGroup(actor, groupId);
    try {
      return await this.repository.bulkAwardActivity({
        groupId,
        activityId,
        studentIds: input.studentIds,
        overridePoints: input.overridePoints,
        overwriteExisting: input.overwriteExisting,
        awardedBy: actor.sub,
      });
    } catch (error) {
      rethrowActivityAwardError(error);
    }
  }

  /**
   * Imports activity results from a CSV (SCRUM-147). Existing awards are never changed.
   * Rows that get no award are reported: skipped (no result), invalid (bad student or result,
   * duplicate student) and notInGroupLogins.
   */
  async importActivityResults(
    actor: AuthUserPayload,
    groupId: string,
    activityId: string,
    file: UploadedCsvFile | undefined,
    mapping: ActivityImportMapping,
  ): Promise<ActivityImportReport> {
    // GroupAccessGuard already checked this before the upload was read; kept for other callers.
    await this.findOwnedOrAdminGroup(actor, groupId);
    // Throws 400 for a missing, non-CSV, empty or malformed file.
    const table = this.activityCsvParser.readTable(file);
    const activity = (await this.repository.findGroupActivities(groupId)).find(
      (item) => item.id === activityId,
    );
    if (!activity) {
      throw new NotFoundException('Activity not found');
    }

    // Throws 400 when a mapped column is not a header (or is ambiguous).
    const parsed = this.activityCsvParser.parseRows(table, mapping);
    const interpreted = interpretActivityResults(parsed.rows, activity.rewardType);

    let stored;
    try {
      stored = await this.repository.importActivityAwards({
        groupId,
        activityId,
        entries: interpreted.awards.map(({ login, points }) => ({ login, points })),
        awardedBy: actor.sub,
        rewardType: activity.rewardType,
      });
    } catch (error) {
      rethrowActivityAwardError(error);
    }

    const errors = [
      ...parsed.errors,
      ...interpreted.errors.map((error) => ({
        row: error.row,
        value: error.login,
        reason: error.reason,
      })),
    ].sort((a, b) => a.row - b.row);

    return {
      activityId,
      awarded: stored.awardedLogins.length,
      awardedLogins: stored.awardedLogins,
      alreadyAwarded: stored.alreadyAwardedLogins.length,
      alreadyAwardedLogins: stored.alreadyAwardedLogins,
      notInGroupLogins: stored.notInGroupLogins,
      skipped: interpreted.skipped,
      invalid: errors.length,
      errors,
    };
  }

  /** Awards of one activity (SCRUM-145/157); 404 when the activity is not in the group. */
  async listActivityAwards(
    actor: AuthUserPayload,
    groupId: string,
    activityId: string,
  ): Promise<ActivityAwardDto[]> {
    await this.findOwnedOrAdminGroup(actor, groupId);
    try {
      const records = await this.repository.findActivityAwards(groupId, activityId);
      return records.map(toActivityAwardDto);
    } catch (error) {
      rethrowActivityAwardError(error);
    }
  }

  async updateActivityAward(
    actor: AuthUserPayload,
    groupId: string,
    activityId: string,
    studentId: string,
    input: ValidatedUpdateActivityAwardInput,
  ): Promise<ActivityAwardDto> {
    await this.findOwnedOrAdminGroup(actor, groupId);
    try {
      const updated = await this.repository.updateActivityAward({
        groupId,
        activityId,
        studentId,
        overridePoints: input.overridePoints,
        awardedBy: actor.sub,
      });
      return toActivityAwardDto(updated);
    } catch (error) {
      rethrowActivityAwardError(error);
    }
  }

  async deleteActivityAward(
    actor: AuthUserPayload,
    groupId: string,
    activityId: string,
    studentId: string,
  ): Promise<void> {
    await this.findOwnedOrAdminGroup(actor, groupId);
    try {
      await this.repository.deleteActivityAward(groupId, activityId, studentId);
    } catch (error) {
      rethrowActivityAwardError(error);
    }
  }

  async listActivityTemplates(actor: AuthUserPayload): Promise<ActivityTemplateDto[]> {
    const records = await this.repository.findActivityTemplates(
      actor.role === 'admin' ? undefined : actor.sub,
    );
    return records.map(toActivityTemplateDto);
  }

  async createActivityTemplate(
    actor: AuthUserPayload,
    input: ValidatedCreateActivityInput,
  ): Promise<ActivityTemplateDto> {
    const created = await this.repository.createActivityTemplate({
      name: input.name,
      description: input.description,
      rewardType: input.rewardType,
      points: input.points,
      badgeName: input.badgeName,
      createdBy: actor.sub,
    });
    return toActivityTemplateDto(created);
  }

  async updateActivityTemplate(
    actor: AuthUserPayload,
    templateId: string,
    input: ValidatedUpdateActivityInput,
  ): Promise<ActivityTemplateDto> {
    await this.findOwnedOrAdminTemplate(actor, templateId);
    try {
      const updated = await this.repository.updateActivityTemplate(templateId, input);
      if (!updated) {
        throw new NotFoundException('Activity template not found');
      }
      return toActivityTemplateDto(updated);
    } catch (error) {
      if (error instanceof InvalidActivityRewardPatchError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  async deleteActivityTemplate(actor: AuthUserPayload, templateId: string): Promise<void> {
    await this.findOwnedOrAdminTemplate(actor, templateId);
    const deleted = await this.repository.deleteActivityTemplate(templateId);
    if (!deleted) {
      throw new NotFoundException('Activity template not found');
    }
  }

  private async findOwnedOrAdminTemplate(
    actor: AuthUserPayload,
    templateId: string,
  ): Promise<ActivityTemplateRecord> {
    const template = await this.repository.findActivityTemplateById(templateId);
    if (!template) {
      throw new NotFoundException('Activity template not found');
    }
    if (actor.role !== 'admin' && template.createdBy !== actor.sub) {
      throw new ForbiddenException('You do not have permission to access this activity template');
    }
    return template;
  }

  /** Throws 404 for a missing group and 403 when the actor is neither its owner nor an admin. */
  async assertGroupAccess(actor: AuthUserPayload, groupId: string): Promise<void> {
    await this.findOwnedOrAdminGroup(actor, groupId);
  }

  private async findOwnedOrAdminGroup(
    actor: AuthUserPayload,
    groupId: string,
  ): Promise<GroupRecord> {
    const group = await this.repository.findGroupById(groupId);
    if (!group) {
      throw new NotFoundException('Group not found');
    }
    if (actor.role !== 'admin' && group.lecturerId !== actor.sub) {
      throw new ForbiddenException('You do not have permission to access this group');
    }
    return group;
  }

  private async resolveGroupOwner(
    actor: AuthUserPayload,
    requestedLecturerId: string | undefined,
  ): Promise<string> {
    if (requestedLecturerId === undefined || requestedLecturerId === actor.sub) {
      return actor.sub;
    }

    if (actor.role !== 'admin') {
      throw new ForbiddenException('Lecturers can only create groups assigned to themselves');
    }

    const owner = await this.repository.findUserById(requestedLecturerId);
    if (!owner) {
      throw new NotFoundException('Assigned lecturer not found');
    }
    if (owner.role === 'student') {
      throw new BadRequestException('Group owner must have lecturer or admin role');
    }

    return owner.id;
  }
}
