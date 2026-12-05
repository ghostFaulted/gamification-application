import { BadRequestException } from '@nestjs/common';
import {
  COURSE_SEMESTERS,
  DEGREE_LEVELS,
  STUDY_FORMS,
  type AwardPointsRequest,
  type CourseSemester,
  type CreateCourseRequest,
  type CreateGroupRequest,
  type DegreeLevel,
  type StudyForm,
  type UpdateCourseRequest,
  type UpdateGroupRequest,
} from '@gamification/shared';

export const MAX_COURSE_NAME_LENGTH = 160;
export const MAX_COURSE_CODE_LENGTH = 64;
export const MAX_GROUP_NAME_LENGTH = 120;
export const MAX_GROUP_SEMESTER_LENGTH = 32;
export const MAX_DESCRIPTION_LENGTH = 2000;
export const MAX_POINTS_COMMENT_LENGTH = 500;
/** Matches Postgres numeric(10, 2): up to 8 digits before the decimal point. */
export const MAX_POINTS_AMOUNT_ABS = 100_000_000;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACADEMIC_YEAR_PATTERN = /^(\d{4})\/(\d{2})$/;

function assertPlainObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new BadRequestException('Request body must be a JSON object');
  }
  return body as Record<string, unknown>;
}

export function parseUuid(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value.trim())) {
    throw new BadRequestException(`${fieldName} must be a valid UUID`);
  }
  return value.trim().toLowerCase();
}

function parseRequiredText(value: unknown, fieldName: string, maxLength: number): string {
  if (typeof value !== 'string') {
    throw new BadRequestException(`${fieldName} must be a string`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new BadRequestException(`${fieldName} must not be empty`);
  }
  if (trimmed.length > maxLength) {
    throw new BadRequestException(`${fieldName} must not exceed ${maxLength} characters`);
  }
  return trimmed;
}

function parseOptionalNullableText(
  value: unknown,
  fieldName: string,
  maxLength: number,
): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new BadRequestException(`${fieldName} must be a string or null`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.length > maxLength) {
    throw new BadRequestException(`${fieldName} must not exceed ${maxLength} characters`);
  }
  return trimmed;
}

function parseAcademicYear(value: unknown): string {
  if (typeof value !== 'string') {
    throw new BadRequestException('academicYear must be a string');
  }
  const trimmed = value.trim();
  const match = ACADEMIC_YEAR_PATTERN.exec(trimmed);
  if (!match) {
    throw new BadRequestException('academicYear must match format YYYY/YY (e.g. 2026/27)');
  }
  const startYear = Number(match[1]);
  const endShort = Number(match[2]);
  if (endShort !== (startYear + 1) % 100) {
    throw new BadRequestException('academicYear must span two consecutive years (e.g. 2026/27)');
  }
  return trimmed;
}

function parseEnum<T extends string>(value: unknown, allowed: readonly T[], fieldName: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new BadRequestException(`${fieldName} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

export interface ValidatedCreateCourseInput {
  name: string;
  code: string | null;
  academicYear: string;
  semester: CourseSemester;
  degreeLevel: DegreeLevel;
  studyForm: StudyForm;
  description: string | null;
}

export function parseCreateCourseBody(rawBody: unknown): ValidatedCreateCourseInput {
  const body = assertPlainObject(rawBody) as Partial<Record<keyof CreateCourseRequest, unknown>>;

  return {
    name: parseRequiredText(body.name, 'name', MAX_COURSE_NAME_LENGTH),
    code: parseOptionalNullableText(body.code, 'code', MAX_COURSE_CODE_LENGTH) ?? null,
    academicYear: parseAcademicYear(body.academicYear),
    semester: parseEnum(body.semester, COURSE_SEMESTERS, 'semester'),
    degreeLevel: parseEnum(body.degreeLevel, DEGREE_LEVELS, 'degreeLevel'),
    studyForm: parseEnum(body.studyForm, STUDY_FORMS, 'studyForm'),
    description:
      parseOptionalNullableText(body.description, 'description', MAX_DESCRIPTION_LENGTH) ?? null,
  };
}

export interface ValidatedUpdateCourseInput {
  name?: string;
  code?: string | null;
  academicYear?: string;
  semester?: CourseSemester;
  degreeLevel?: DegreeLevel;
  studyForm?: StudyForm;
  description?: string | null;
}

export function parseUpdateCourseBody(rawBody: unknown): ValidatedUpdateCourseInput {
  const body = assertPlainObject(rawBody) as Partial<Record<keyof UpdateCourseRequest, unknown>>;
  const result: ValidatedUpdateCourseInput = {};

  if (body.name !== undefined) {
    result.name = parseRequiredText(body.name, 'name', MAX_COURSE_NAME_LENGTH);
  }
  if (body.code !== undefined) {
    result.code = parseOptionalNullableText(body.code, 'code', MAX_COURSE_CODE_LENGTH) ?? null;
  }
  if (body.academicYear !== undefined) {
    result.academicYear = parseAcademicYear(body.academicYear);
  }
  if (body.semester !== undefined) {
    result.semester = parseEnum(body.semester, COURSE_SEMESTERS, 'semester');
  }
  if (body.degreeLevel !== undefined) {
    result.degreeLevel = parseEnum(body.degreeLevel, DEGREE_LEVELS, 'degreeLevel');
  }
  if (body.studyForm !== undefined) {
    result.studyForm = parseEnum(body.studyForm, STUDY_FORMS, 'studyForm');
  }
  if (body.description !== undefined) {
    result.description =
      parseOptionalNullableText(body.description, 'description', MAX_DESCRIPTION_LENGTH) ?? null;
  }

  if (Object.keys(result).length === 0) {
    throw new BadRequestException(
      'At least one updatable field (name, code, academicYear, semester, degreeLevel, studyForm, description) is required',
    );
  }

  return result;
}

export interface ValidatedCreateGroupInput {
  courseId: string;
  name: string;
  semester: string | null;
  description: string | null;
  lecturerId?: string;
}

export function parseCreateGroupBody(rawBody: unknown): ValidatedCreateGroupInput {
  const body = assertPlainObject(rawBody) as Partial<Record<keyof CreateGroupRequest, unknown>>;

  const input: ValidatedCreateGroupInput = {
    courseId: parseUuid(body.courseId, 'courseId'),
    name: parseRequiredText(body.name, 'name', MAX_GROUP_NAME_LENGTH),
    semester:
      parseOptionalNullableText(body.semester, 'semester', MAX_GROUP_SEMESTER_LENGTH) ?? null,
    description:
      parseOptionalNullableText(body.description, 'description', MAX_DESCRIPTION_LENGTH) ?? null,
  };

  if (body.lecturerId !== undefined) {
    input.lecturerId = parseUuid(body.lecturerId, 'lecturerId');
  }

  return input;
}

export interface ValidatedUpdateGroupInput {
  name?: string;
  semester?: string | null;
  description?: string | null;
}

export function parseUpdateGroupBody(rawBody: unknown): ValidatedUpdateGroupInput {
  const body = assertPlainObject(rawBody) as Partial<Record<keyof UpdateGroupRequest, unknown>>;
  const result: ValidatedUpdateGroupInput = {};

  if (body.name !== undefined) {
    result.name = parseRequiredText(body.name, 'name', MAX_GROUP_NAME_LENGTH);
  }
  if (body.semester !== undefined) {
    result.semester =
      parseOptionalNullableText(body.semester, 'semester', MAX_GROUP_SEMESTER_LENGTH) ?? null;
  }
  if (body.description !== undefined) {
    result.description =
      parseOptionalNullableText(body.description, 'description', MAX_DESCRIPTION_LENGTH) ?? null;
  }

  if (Object.keys(result).length === 0) {
    throw new BadRequestException(
      'At least one updatable field (name, semester, description) is required',
    );
  }

  return result;
}

export interface ValidatedAwardPointsInput {
  amount: number;
  comment: string | null;
}

/**
 * amount: finite, non-zero, ≤ 2 decimal places, within numeric(10,2).
 * Negative amounts are allowed (corrections). comment is optional.
 */
export function parseAwardPointsBody(rawBody: unknown): ValidatedAwardPointsInput {
  const body = assertPlainObject(rawBody) as Partial<Record<keyof AwardPointsRequest, unknown>>;
  return {
    amount: parsePointsAmount(body.amount),
    comment: parseOptionalNullableText(body.comment, 'comment', MAX_POINTS_COMMENT_LENGTH) ?? null,
  };
}

function parsePointsAmount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new BadRequestException('amount must be a finite number');
  }
  if (value === 0) {
    throw new BadRequestException('amount must not be zero');
  }
  if (Math.abs(value) >= MAX_POINTS_AMOUNT_ABS) {
    throw new BadRequestException(`amount must have absolute value below ${MAX_POINTS_AMOUNT_ABS}`);
  }
  // Compare the rounded cent value with the input (not |cents - round|): float error of
  // value*100 grows with |value|, so a fixed 1e-8 tolerance wrongly rejects large 2-dp amounts.
  const roundedCents = Math.round(value * 100);
  if (roundedCents === 0) {
    throw new BadRequestException('amount must not be zero');
  }
  if (roundedCents / 100 !== value) {
    throw new BadRequestException('amount must have at most 2 decimal places');
  }
  return roundedCents / 100;
}
