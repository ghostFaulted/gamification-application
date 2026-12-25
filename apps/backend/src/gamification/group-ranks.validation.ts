import { BadRequestException } from '@nestjs/common';
import {
  GROUP_RANK_DESCRIPTION_MAX_LENGTH,
  GROUP_RANK_NAME_MAX_LENGTH,
  type CreateGroupRankRequest,
  type UpdateGroupRankRequest,
} from '@gamification/shared';
import { MAX_POINTS_AMOUNT_ABS } from '../groups/groups.validation';

export interface ValidatedCreateGroupRankInput {
  name: string;
  minPoints: number;
  didacticDescription: string | null;
}

export interface ValidatedUpdateGroupRankInput {
  name?: string;
  minPoints?: number;
  didacticDescription?: string | null;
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

function parseMinPoints(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new BadRequestException('minPoints must be a finite number');
  }
  if (value < 0) {
    throw new BadRequestException('minPoints must be greater than or equal to 0');
  }
  if (value >= MAX_POINTS_AMOUNT_ABS) {
    throw new BadRequestException(`minPoints must be below ${MAX_POINTS_AMOUNT_ABS}`);
  }
  const roundedCents = Math.round(value * 100);
  if (roundedCents / 100 !== value) {
    throw new BadRequestException('minPoints must have at most 2 decimal places');
  }
  return roundedCents / 100;
}

export function parseCreateGroupRankBody(rawBody: unknown): ValidatedCreateGroupRankInput {
  const body = assertPlainObject(rawBody) as Partial<Record<keyof CreateGroupRankRequest, unknown>>;
  return {
    name: parseRequiredText(body.name, 'name', GROUP_RANK_NAME_MAX_LENGTH),
    minPoints: parseMinPoints(body.minPoints),
    didacticDescription:
      parseOptionalNullableText(
        body.didacticDescription,
        'didacticDescription',
        GROUP_RANK_DESCRIPTION_MAX_LENGTH,
      ) ?? null,
  };
}

export function parseUpdateGroupRankBody(rawBody: unknown): ValidatedUpdateGroupRankInput {
  const body = assertPlainObject(rawBody) as Partial<Record<keyof UpdateGroupRankRequest, unknown>>;
  const result: ValidatedUpdateGroupRankInput = {};

  if (body.name !== undefined) {
    result.name = parseRequiredText(body.name, 'name', GROUP_RANK_NAME_MAX_LENGTH);
  }
  if (body.minPoints !== undefined) {
    result.minPoints = parseMinPoints(body.minPoints);
  }
  if (body.didacticDescription !== undefined) {
    result.didacticDescription =
      parseOptionalNullableText(
        body.didacticDescription,
        'didacticDescription',
        GROUP_RANK_DESCRIPTION_MAX_LENGTH,
      ) ?? null;
  }
  if (
    result.name === undefined &&
    result.minPoints === undefined &&
    result.didacticDescription === undefined
  ) {
    throw new BadRequestException(
      'At least one updatable field (name, minPoints, didacticDescription) is required',
    );
  }

  return result;
}
