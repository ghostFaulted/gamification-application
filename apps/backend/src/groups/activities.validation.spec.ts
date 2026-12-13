import { BadRequestException } from '@nestjs/common';
import {
  MAX_ACTIVITY_NAME_LENGTH,
  MAX_BADGE_NAME_LENGTH,
  parseCreateActivityBody,
  parseCreateFromTemplateBody,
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
});
