import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { studentProfiles } from './student-profiles.js';

const dialect = new PgDialect({ casing: 'snake_case' });

describe('student_profiles Drizzle schema', () => {
  it('defines user_id as PK and optional nickname and avatar', () => {
    const config = getTableConfig(studentProfiles);

    expect(config.name).toBe('student_profiles');
    expect(config.columns.map((c) => c.name)).toEqual([
      'userId',
      'nickname',
      'avatarId',
      'updatedAt',
    ]);

    const byName = new Map(config.columns.map((c) => [c.name, c]));
    expect(byName.get('userId')?.primary).toBe(true);
    expect(byName.get('userId')?.notNull).toBe(true);
    expect(byName.get('nickname')?.notNull).toBe(false);
    expect(byName.get('nickname')?.getSQLType()).toBe('varchar(32)');
    expect(byName.get('avatarId')?.notNull).toBe(false);
    expect(byName.get('avatarId')?.getSQLType()).toBe('varchar(32)');
    expect(byName.get('updatedAt')?.notNull).toBe(true);
    expect(byName.get('updatedAt')?.hasDefault).toBe(true);
  });

  it('cascades with the user and keeps nicknames unique case-insensitively', () => {
    const config = getTableConfig(studentProfiles);

    const fks = config.foreignKeys.map((fk) => ({
      columns: fk.reference().columns.map((c) => c.name),
      table: getTableConfig(fk.reference().foreignTable).name,
      onDelete: fk.onDelete,
    }));
    expect(fks).toEqual([{ columns: ['userId'], table: 'users', onDelete: 'cascade' }]);

    expect(config.indexes.map((i) => ({ name: i.config.name, unique: i.config.unique }))).toEqual([
      { name: 'student_profiles_nickname_unique', unique: true },
    ]);
    const [indexColumn] = config.indexes[0].config.columns;
    expect(dialect.sqlToQuery(indexColumn as never).sql).toBe(
      'lower("student_profiles"."nickname")',
    );
  });

  it('rejects nicknames shorter than 3 characters or with spaces at the edges', () => {
    const config = getTableConfig(studentProfiles);

    expect(config.checks.map((c) => c.name)).toEqual(['student_profiles_nickname_check']);
    const rendered = dialect.sqlToQuery(config.checks[0].value);
    expect(rendered.params).toEqual([]);
    const nickname = '"student_profiles"."nickname"';
    expect(rendered.sql).toBe(
      `${nickname} IS NULL OR (char_length(${nickname}) >= 3 AND ${nickname} = btrim(${nickname}))`,
    );
  });
});
