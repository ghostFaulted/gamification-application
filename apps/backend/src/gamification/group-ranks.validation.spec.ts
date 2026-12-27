import { BadRequestException } from '@nestjs/common';
import {
  GROUP_RANK_DESCRIPTION_MAX_LENGTH,
  GROUP_RANK_NAME_MAX_LENGTH,
} from '@gamification/shared';
import { parseCreateGroupRankBody, parseUpdateGroupRankBody } from './group-ranks.validation';

describe('group-ranks.validation', () => {
  it('accepts a create body and normalizes an omitted description to null', () => {
    expect(parseCreateGroupRankBody({ name: '  Adept  ', minPoints: 10.5 })).toEqual({
      name: 'Adept',
      minPoints: 10.5,
      didacticDescription: null,
    });
  });

  it('accepts minPoints of 0 and an optional description', () => {
    expect(
      parseCreateGroupRankBody({
        name: 'Start',
        minPoints: 0,
        didacticDescription: '  Pierwszy próg  ',
      }),
    ).toEqual({
      name: 'Start',
      minPoints: 0,
      didacticDescription: 'Pierwszy próg',
    });
  });

  it('rejects invalid create fields', () => {
    expect(() => parseCreateGroupRankBody(null)).toThrow(BadRequestException);
    expect(() => parseCreateGroupRankBody({ minPoints: 1 })).toThrow(BadRequestException);
    expect(() => parseCreateGroupRankBody({ name: '   ', minPoints: 1 })).toThrow(
      BadRequestException,
    );
    expect(() =>
      parseCreateGroupRankBody({ name: 'a'.repeat(GROUP_RANK_NAME_MAX_LENGTH + 1), minPoints: 1 }),
    ).toThrow(BadRequestException);
    expect(() => parseCreateGroupRankBody({ name: 'Adept', minPoints: -0.01 })).toThrow(
      BadRequestException,
    );
    expect(() => parseCreateGroupRankBody({ name: 'Adept', minPoints: 1.234 })).toThrow(
      BadRequestException,
    );
    expect(() =>
      parseCreateGroupRankBody({
        name: 'Adept',
        minPoints: 1,
        didacticDescription: 'a'.repeat(GROUP_RANK_DESCRIPTION_MAX_LENGTH + 1),
      }),
    ).toThrow(BadRequestException);
  });

  it('accepts a partial patch and rejects an empty one', () => {
    expect(parseUpdateGroupRankBody({ name: 'Mistrz' })).toEqual({ name: 'Mistrz' });
    expect(parseUpdateGroupRankBody({ minPoints: 20 })).toEqual({ minPoints: 20 });
    expect(parseUpdateGroupRankBody({ didacticDescription: null })).toEqual({
      didacticDescription: null,
    });
    expect(() => parseUpdateGroupRankBody({})).toThrow(BadRequestException);
  });
});
