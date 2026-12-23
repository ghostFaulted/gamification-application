import { BadRequestException } from '@nestjs/common';
import {
  isAvatarId,
  NICKNAME_MAX_LENGTH,
  NICKNAME_MIN_LENGTH,
  NICKNAME_PATTERN,
  type AvatarId,
  type UpdateStudentProfileRequest,
} from '@gamification/shared';

export interface ValidatedUpdateStudentProfileInput {
  nickname?: string;
  avatarId?: AvatarId;
}

function assertPlainObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new BadRequestException('Request body must be a JSON object');
  }
  return body as Record<string, unknown>;
}

function nicknameLength(value: string): number {
  return [...value].length;
}

function parseNickname(value: unknown): string {
  if (typeof value !== 'string') {
    throw new BadRequestException('nickname must be a string');
  }
  const nickname = value.normalize('NFC');
  if (nickname !== nickname.trim() || nickname.length === 0) {
    throw new BadRequestException(
      'nickname must not be empty or contain leading or trailing spaces',
    );
  }
  const length = nicknameLength(nickname);
  if (length < NICKNAME_MIN_LENGTH || length > NICKNAME_MAX_LENGTH) {
    throw new BadRequestException(
      `nickname must be between ${NICKNAME_MIN_LENGTH} and ${NICKNAME_MAX_LENGTH} characters`,
    );
  }
  if (!NICKNAME_PATTERN.test(nickname)) {
    throw new BadRequestException('nickname contains invalid characters');
  }
  return nickname;
}

function parseAvatarId(value: unknown): AvatarId {
  if (!isAvatarId(value)) {
    throw new BadRequestException('avatarId must be one of the predefined avatar ids');
  }
  return value;
}

export function parseUpdateStudentProfileBody(
  rawBody: unknown,
): ValidatedUpdateStudentProfileInput {
  const body = assertPlainObject(rawBody) as Partial<
    Record<keyof UpdateStudentProfileRequest, unknown>
  >;
  const result: ValidatedUpdateStudentProfileInput = {};

  if (body.nickname !== undefined) {
    result.nickname = parseNickname(body.nickname);
  }
  if (body.avatarId !== undefined) {
    result.avatarId = parseAvatarId(body.avatarId);
  }
  if (result.nickname === undefined && result.avatarId === undefined) {
    throw new BadRequestException('At least one updatable field (nickname, avatarId) is required');
  }

  return result;
}
