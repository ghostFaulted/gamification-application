import { BadRequestException } from '@nestjs/common';
import {
  ACTIVITY_REWARD_TYPES,
  MAX_ACTIVITY_AWARD_OVERRIDE_POINTS,
  MAX_BULK_ACTIVITY_AWARDS,
  type ActivityRewardType,
  type BulkActivityAwardRequest,
  type CreateActivityTemplateRequest,
  type CreateGroupActivityFromTemplateRequest,
  type CreateGroupActivityRequest,
  type UpdateActivityAwardRequest,
  type UpdateActivityTemplateRequest,
  type UpdateGroupActivityRequest,
} from '@gamification/shared';
import { MAX_DESCRIPTION_LENGTH, MAX_POINTS_AMOUNT_ABS, parseUuid } from './groups.validation';

export const MAX_ACTIVITY_NAME_LENGTH = 160;
export const MAX_BADGE_NAME_LENGTH = 120;

export interface ValidatedCreateActivityInput {
  name: string;
  description: string | null;
  rewardType: ActivityRewardType;
  points: number | null;
  badgeName: string | null;
}

export interface ValidatedUpdateActivityInput {
  name?: string;
  description?: string | null;
  rewardType?: ActivityRewardType;
  points?: number | null;
  badgeName?: string | null;
}

export interface ValidatedCreateFromTemplateInput {
  templateId: string;
  name?: string;
  description?: string | null;
}

export interface ValidatedBulkActivityAwardInput {
  /** Deduplicated, lowercased ids in request order. */
  studentIds: string[];
  overridePoints: number | null;
  overwriteExisting: boolean;
}

export interface ValidatedUpdateActivityAwardInput {
  overridePoints: number | null;
}

function assertPlainObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new BadRequestException('Request body must be a JSON object');
  }
  return body as Record<string, unknown>;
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

function parseRewardType(value: unknown): ActivityRewardType {
  if (typeof value !== 'string' || !(ACTIVITY_REWARD_TYPES as readonly string[]).includes(value)) {
    throw new BadRequestException(`rewardType must be one of: ${ACTIVITY_REWARD_TYPES.join(', ')}`);
  }
  return value as ActivityRewardType;
}

function parsePositivePoints(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new BadRequestException('points must be a finite number');
  }
  if (value <= 0) {
    throw new BadRequestException('points must be greater than zero');
  }
  if (value >= MAX_POINTS_AMOUNT_ABS) {
    throw new BadRequestException(`points must be below ${MAX_POINTS_AMOUNT_ABS}`);
  }
  const roundedCents = Math.round(value * 100);
  if (roundedCents <= 0) {
    throw new BadRequestException('points must be greater than zero');
  }
  if (roundedCents / 100 !== value) {
    throw new BadRequestException('points must have at most 2 decimal places');
  }
  return roundedCents / 100;
}

export function parseCreateActivityBody(rawBody: unknown): ValidatedCreateActivityInput {
  const body = assertPlainObject(rawBody) as Partial<
    Record<keyof CreateGroupActivityRequest, unknown>
  >;
  const name = parseRequiredText(body.name, 'name', MAX_ACTIVITY_NAME_LENGTH);
  const description =
    parseOptionalNullableText(body.description, 'description', MAX_DESCRIPTION_LENGTH) ?? null;
  const rewardType = parseRewardType(body.rewardType);

  if (rewardType === 'points') {
    if (body.badgeName !== undefined && body.badgeName !== null) {
      throw new BadRequestException('badgeName must be null when rewardType is points');
    }
    return {
      name,
      description,
      rewardType,
      points: parsePositivePoints(body.points),
      badgeName: null,
    };
  }

  if (body.points !== undefined && body.points !== null) {
    throw new BadRequestException('points must be null when rewardType is badge');
  }
  return {
    name,
    description,
    rewardType,
    points: null,
    badgeName: parseRequiredText(body.badgeName, 'badgeName', MAX_BADGE_NAME_LENGTH),
  };
}

export function parseUpdateActivityBody(rawBody: unknown): ValidatedUpdateActivityInput {
  const body = assertPlainObject(rawBody) as Partial<
    Record<keyof UpdateGroupActivityRequest, unknown>
  >;
  const result: ValidatedUpdateActivityInput = {};

  if (body.name !== undefined) {
    result.name = parseRequiredText(body.name, 'name', MAX_ACTIVITY_NAME_LENGTH);
  }
  if (body.description !== undefined) {
    result.description =
      parseOptionalNullableText(body.description, 'description', MAX_DESCRIPTION_LENGTH) ?? null;
  }
  if (body.rewardType !== undefined) {
    result.rewardType = parseRewardType(body.rewardType);
  }
  if (body.points !== undefined) {
    result.points = body.points === null ? null : parsePositivePoints(body.points);
  }
  if (body.badgeName !== undefined) {
    if (body.badgeName === null) {
      result.badgeName = null;
    } else {
      result.badgeName = parseRequiredText(body.badgeName, 'badgeName', MAX_BADGE_NAME_LENGTH);
    }
  }

  if (Object.keys(result).length === 0) {
    throw new BadRequestException(
      'At least one updatable field (name, description, rewardType, points, badgeName) is required',
    );
  }

  if (result.rewardType === 'points') {
    if (result.badgeName !== undefined && result.badgeName !== null) {
      throw new BadRequestException('badgeName must be null when rewardType is points');
    }
    if (result.points === null) {
      throw new BadRequestException('points must be a positive number when rewardType is points');
    }
  }
  if (result.rewardType === 'badge') {
    if (result.points !== undefined && result.points !== null) {
      throw new BadRequestException('points must be null when rewardType is badge');
    }
    if (result.badgeName === null) {
      throw new BadRequestException('badgeName must not be empty when rewardType is badge');
    }
  }

  return result;
}

export function parseCreateFromTemplateBody(rawBody: unknown): ValidatedCreateFromTemplateInput {
  const body = assertPlainObject(rawBody) as Partial<
    Record<keyof CreateGroupActivityFromTemplateRequest, unknown>
  >;
  const result: ValidatedCreateFromTemplateInput = {
    templateId: parseUuid(body.templateId, 'templateId'),
  };

  if (body.name !== undefined) {
    result.name = parseRequiredText(body.name, 'name', MAX_ACTIVITY_NAME_LENGTH);
  }
  if (body.description !== undefined) {
    result.description =
      parseOptionalNullableText(body.description, 'description', MAX_DESCRIPTION_LENGTH) ?? null;
  }

  return result;
}

function parseOverridePoints(value: unknown): number | null {
  if (value === null) {
    return null;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new BadRequestException('overridePoints must be a finite number or null');
  }
  if (value < 0 || value > MAX_ACTIVITY_AWARD_OVERRIDE_POINTS) {
    throw new BadRequestException(
      `overridePoints must be between 0 and ${MAX_ACTIVITY_AWARD_OVERRIDE_POINTS}`,
    );
  }
  const roundedCents = Math.round(value * 100);
  if (roundedCents / 100 !== value) {
    throw new BadRequestException('overridePoints must have at most 2 decimal places');
  }
  return roundedCents / 100;
}

export function parseBulkActivityAwardBody(rawBody: unknown): ValidatedBulkActivityAwardInput {
  const body = assertPlainObject(rawBody) as Partial<
    Record<keyof BulkActivityAwardRequest, unknown>
  >;

  if (!Array.isArray(body.studentIds) || body.studentIds.length === 0) {
    throw new BadRequestException('studentIds must be a non-empty array');
  }
  if (body.studentIds.length > MAX_BULK_ACTIVITY_AWARDS) {
    throw new BadRequestException(
      `studentIds must not contain more than ${MAX_BULK_ACTIVITY_AWARDS} entries`,
    );
  }
  const studentIds = Array.from(
    new Set(body.studentIds.map((id: unknown) => parseUuid(id, 'studentIds[]'))),
  );

  if (body.overwriteExisting !== undefined && typeof body.overwriteExisting !== 'boolean') {
    throw new BadRequestException('overwriteExisting must be a boolean');
  }

  return {
    studentIds,
    overridePoints:
      body.overridePoints === undefined ? null : parseOverridePoints(body.overridePoints),
    overwriteExisting: body.overwriteExisting === true,
  };
}

export function parseUpdateActivityAwardBody(rawBody: unknown): ValidatedUpdateActivityAwardInput {
  const body = assertPlainObject(rawBody) as Partial<
    Record<keyof UpdateActivityAwardRequest, unknown>
  >;
  if (body.overridePoints === undefined) {
    throw new BadRequestException('overridePoints is required (number or null)');
  }
  return { overridePoints: parseOverridePoints(body.overridePoints) };
}

export function parseCreateTemplateBody(rawBody: unknown): ValidatedCreateActivityInput {
  return parseCreateActivityBody(rawBody as CreateActivityTemplateRequest);
}

export function parseUpdateTemplateBody(rawBody: unknown): ValidatedUpdateActivityInput {
  return parseUpdateActivityBody(rawBody as UpdateActivityTemplateRequest);
}
