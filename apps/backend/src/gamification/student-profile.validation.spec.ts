import { BadRequestException } from '@nestjs/common';
import { NICKNAME_MAX_LENGTH, NICKNAME_MIN_LENGTH } from '@gamification/shared';
import { parseUpdateStudentProfileBody } from './student-profile.validation';

describe('student-profile.validation', () => {
  it('accepts a nickname, an avatar, or both', () => {
    expect(parseUpdateStudentProfileBody({ nickname: 'AlaKot' })).toEqual({ nickname: 'AlaKot' });
    expect(parseUpdateStudentProfileBody({ avatarId: 'fox' })).toEqual({ avatarId: 'fox' });
    expect(parseUpdateStudentProfileBody({ nickname: 'Jan Kowalski', avatarId: 'owl' })).toEqual({
      nickname: 'Jan Kowalski',
      avatarId: 'owl',
    });
  });

  it('normalizes a decomposed nickname to NFC', () => {
    expect(parseUpdateStudentProfileBody({ nickname: 'zażółc\u0301' })).toEqual({
      nickname: 'zażółć',
    });
  });

  it('rejects a missing body, empty patch and invalid fields', () => {
    expect(() => parseUpdateStudentProfileBody(null)).toThrow(BadRequestException);
    expect(() => parseUpdateStudentProfileBody({})).toThrow(BadRequestException);
    expect(() => parseUpdateStudentProfileBody({ nickname: '' })).toThrow(BadRequestException);
    expect(() => parseUpdateStudentProfileBody({ nickname: ' ab' })).toThrow(BadRequestException);
    expect(() => parseUpdateStudentProfileBody({ nickname: 'ab' })).toThrow(BadRequestException);
    expect(() =>
      parseUpdateStudentProfileBody({ nickname: 'a'.repeat(NICKNAME_MAX_LENGTH + 1) }),
    ).toThrow(BadRequestException);
    expect(() => parseUpdateStudentProfileBody({ nickname: 'abc!' })).toThrow(BadRequestException);
    expect(() => parseUpdateStudentProfileBody({ nickname: null })).toThrow(BadRequestException);
    expect(() => parseUpdateStudentProfileBody({ avatarId: 'Fox' })).toThrow(BadRequestException);
    expect(() => parseUpdateStudentProfileBody({ avatarId: null })).toThrow(BadRequestException);
  });

  it('accepts nicknames at the shared length limits', () => {
    expect(parseUpdateStudentProfileBody({ nickname: 'a'.repeat(NICKNAME_MIN_LENGTH) })).toEqual({
      nickname: 'a'.repeat(NICKNAME_MIN_LENGTH),
    });
    expect(parseUpdateStudentProfileBody({ nickname: 'a'.repeat(NICKNAME_MAX_LENGTH) })).toEqual({
      nickname: 'a'.repeat(NICKNAME_MAX_LENGTH),
    });
  });
});
