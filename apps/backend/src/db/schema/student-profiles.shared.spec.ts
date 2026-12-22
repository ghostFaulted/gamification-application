import {
  AVATAR_ID_MAX_LENGTH,
  AVATAR_IDS,
  isAvatarId,
  NICKNAME_MAX_LENGTH,
  NICKNAME_MIN_LENGTH,
  NICKNAME_PATTERN,
} from '@gamification/shared';
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { studentProfiles } from './student-profiles.js';

const dialect = new PgDialect({ casing: 'snake_case' });

describe('student profile limits from @gamification/shared', () => {
  it('fit the student_profiles columns and the nickname check constraint', () => {
    const columns = new Map(getTableConfig(studentProfiles).columns.map((c) => [c.name, c]));

    expect(columns.get('nickname')?.getSQLType()).toBe(`varchar(${NICKNAME_MAX_LENGTH})`);
    expect(columns.get('avatarId')?.getSQLType()).toBe(`varchar(${AVATAR_ID_MAX_LENGTH})`);
    const [nicknameCheck] = getTableConfig(studentProfiles).checks;
    const checkSql = dialect.sqlToQuery(nicknameCheck.value).sql;
    const minLength = /char_length\(.*?\) >= (\d+)/.exec(checkSql)?.[1];
    expect(minLength).toBeDefined();
    expect(Number(minLength)).toBe(NICKNAME_MIN_LENGTH);
    for (const id of AVATAR_IDS) {
      expect(id.length).toBeLessThanOrEqual(AVATAR_ID_MAX_LENGTH);
    }
  });

  it('keeps avatar ids unique, lowercase and recognised by isAvatarId', () => {
    expect(new Set(AVATAR_IDS).size).toBe(AVATAR_IDS.length);
    for (const id of AVATAR_IDS) {
      expect(id).toMatch(/^[a-z0-9-]+$/);
      expect(isAvatarId(id)).toBe(true);
    }
    expect(isAvatarId('Fox')).toBe(false);
    expect(isAvatarId('not-an-avatar')).toBe(false);
    expect(isAvatarId('')).toBe(false);
    expect(isAvatarId(null)).toBe(false);
    expect(isAvatarId(1)).toBe(false);
    expect(isAvatarId(undefined)).toBe(false);
  });

  it('accepts nicknames made of letters, digits and _ - . separated by single spaces', () => {
    for (const nickname of ['abc', 'Kot_123', 'zażółć.gęślą-jaźń', 'Jan Kowalski', 'a b-c.d_e']) {
      expect(NICKNAME_PATTERN.test(nickname)).toBe(true);
    }
  });

  it('rejects edge or repeated whitespace, empty values and other characters', () => {
    for (const nickname of [
      '',
      ' ',
      ' abc',
      'abc ',
      'ab  cd',
      'ab\tcd',
      'ab\ncd',
      'ab\u00a0cd',
      'abc!',
      'a@b',
      '<b>x</b>',
      'emoji😀',
      '#1',
    ]) {
      expect(NICKNAME_PATTERN.test(nickname)).toBe(false);
    }
  });
});
