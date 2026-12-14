import { BadRequestException } from '@nestjs/common';
import { MAX_ACTIVITY_AWARD_OVERRIDE_POINTS, MAX_BULK_ACTIVITY_AWARDS } from '@gamification/shared';
import {
  MAX_ACTIVITY_NAME_LENGTH,
  MAX_BADGE_NAME_LENGTH,
  parseBulkActivityAwardBody,
  parseCreateActivityBody,
  parseCreateFromTemplateBody,
  parseUpdateActivityAwardBody,
  parseUpdateActivityBody,
} from './activities.validation';

const VALID_UUID = '11111111-1111-4111-8111-111111111111';

describe('activities.validation', () => {
  it('parses points and badge create payloads and normalizes whitespace', () => {
    expect(
      parseCreateActivityBody({
        name: '  Lab 1  ',
        description: '   ',
        rewardType: 'points',
        points: 2.5,
      }),
    ).toEqual({
      name: 'Lab 1',
      description: null,
      rewardType: 'points',
      points: 2.5,
      badgeName: null,
    });

    expect(
      parseCreateActivityBody({
        name: '  Aktywność  ',
        description: ' Opis ',
        rewardType: 'badge',
        badgeName: '  Mistrz kodu ',
      }),
    ).toEqual({
      name: 'Aktywność',
      description: 'Opis',
      rewardType: 'badge',
      points: null,
      badgeName: 'Mistrz kodu',
    });
  });

  it('rejects invalid rewardType combinations and out-of-range values', () => {
    expect(() => parseCreateActivityBody(null)).toThrow(BadRequestException);
    expect(() => parseCreateActivityBody({ name: ' ', rewardType: 'points', points: 1 })).toThrow(
      BadRequestException,
    );
    expect(() =>
      parseCreateActivityBody({
        name: 'a'.repeat(MAX_ACTIVITY_NAME_LENGTH + 1),
        rewardType: 'points',
        points: 1,
      }),
    ).toThrow(BadRequestException);
    expect(() => parseCreateActivityBody({ name: 'A', rewardType: 'points', points: 0 })).toThrow(
      BadRequestException,
    );
    expect(() => parseCreateActivityBody({ name: 'A', rewardType: 'points', points: -1 })).toThrow(
      BadRequestException,
    );
    expect(() =>
      parseCreateActivityBody({ name: 'A', rewardType: 'points', points: 1.234 }),
    ).toThrow(BadRequestException);
    expect(() =>
      parseCreateActivityBody({
        name: 'A',
        rewardType: 'points',
        points: 2,
        badgeName: 'X',
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      parseCreateActivityBody({
        name: 'A',
        rewardType: 'badge',
        badgeName: '   ',
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      parseCreateActivityBody({
        name: 'A',
        rewardType: 'badge',
        badgeName: 'b'.repeat(MAX_BADGE_NAME_LENGTH + 1),
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      parseCreateActivityBody({
        name: 'A',
        rewardType: 'badge',
        badgeName: 'X',
        points: 1,
      }),
    ).toThrow(BadRequestException);
  });

  it('parses partial update payloads and rejects empty or contradictory patches', () => {
    expect(parseUpdateActivityBody({ name: ' Lab 2 ', points: 3.5 })).toEqual({
      name: 'Lab 2',
      points: 3.5,
    });
    expect(() => parseUpdateActivityBody({})).toThrow(BadRequestException);
    expect(() => parseUpdateActivityBody({ rewardType: 'points', points: null })).toThrow(
      BadRequestException,
    );
    expect(() =>
      parseUpdateActivityBody({ rewardType: 'badge', points: 2, badgeName: 'X' }),
    ).toThrow(BadRequestException);
  });

  it('parses create-from-template payload with optional overrides', () => {
    expect(parseCreateFromTemplateBody({ templateId: VALID_UUID })).toEqual({
      templateId: VALID_UUID,
    });
    expect(
      parseCreateFromTemplateBody({
        templateId: VALID_UUID,
        name: '  Kopia  ',
        description: '  ',
      }),
    ).toEqual({
      templateId: VALID_UUID,
      name: 'Kopia',
      description: null,
    });
    expect(() => parseCreateFromTemplateBody({ templateId: 'bad' })).toThrow(BadRequestException);
  });

  it('parses bulk award payloads, deduplicating ids in request order', () => {
    const OTHER_UUID = '22222222-2222-4222-8222-222222222222';
    expect(
      parseBulkActivityAwardBody({
        studentIds: [OTHER_UUID, ` ${VALID_UUID.toUpperCase()} `, VALID_UUID],
      }),
    ).toEqual({
      studentIds: [OTHER_UUID, VALID_UUID],
      overridePoints: null,
      overwriteExisting: false,
    });
    expect(
      parseBulkActivityAwardBody({
        studentIds: [VALID_UUID],
        overridePoints: MAX_ACTIVITY_AWARD_OVERRIDE_POINTS,
        overwriteExisting: true,
      }),
    ).toEqual({
      studentIds: [VALID_UUID],
      overridePoints: MAX_ACTIVITY_AWARD_OVERRIDE_POINTS,
      overwriteExisting: true,
    });
    expect(
      parseBulkActivityAwardBody({ studentIds: [VALID_UUID], overridePoints: 0 }).overridePoints,
    ).toBe(0);
  });

  it.each([
    ['a non-object body', []],
    ['missing studentIds', {}],
    ['empty studentIds', { studentIds: [] }],
    ['too many studentIds', { studentIds: Array(MAX_BULK_ACTIVITY_AWARDS + 1).fill(VALID_UUID) }],
    ['an invalid uuid', { studentIds: ['bad'] }],
    ['negative overridePoints', { studentIds: [VALID_UUID], overridePoints: -0.01 }],
    ['overridePoints above the limit', { studentIds: [VALID_UUID], overridePoints: 1e8 }],
    ['three decimal places', { studentIds: [VALID_UUID], overridePoints: 1.005 }],
    ['non-numeric overridePoints', { studentIds: [VALID_UUID], overridePoints: '2' }],
    ['non-boolean overwriteExisting', { studentIds: [VALID_UUID], overwriteExisting: 1 }],
  ])('rejects a bulk award with %s', (_label, body) => {
    expect(() => parseBulkActivityAwardBody(body)).toThrow(BadRequestException);
  });

  it('parses award update payloads and requires overridePoints', () => {
    expect(parseUpdateActivityAwardBody({ overridePoints: 2.5 })).toEqual({ overridePoints: 2.5 });
    expect(parseUpdateActivityAwardBody({ overridePoints: null })).toEqual({
      overridePoints: null,
    });
    expect(() => parseUpdateActivityAwardBody({})).toThrow(BadRequestException);
    expect(() => parseUpdateActivityAwardBody({ overridePoints: -1 })).toThrow(BadRequestException);
  });
});
