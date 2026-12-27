import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { groupRanks } from './group-ranks.js';

const dialect = new PgDialect({ casing: 'snake_case' });

describe('group_ranks Drizzle schema', () => {
  it('defines columns with numeric minPoints and optional didactic description', () => {
    const config = getTableConfig(groupRanks);

    expect(config.name).toBe('group_ranks');
    expect(config.columns.map((c) => c.name)).toEqual([
      'id',
      'groupId',
      'name',
      'minPoints',
      'didacticDescription',
      'createdAt',
      'updatedAt',
    ]);

    const byName = new Map(config.columns.map((c) => [c.name, c]));
    expect(byName.get('id')?.primary).toBe(true);
    expect(byName.get('groupId')?.notNull).toBe(true);
    expect(byName.get('name')?.notNull).toBe(true);
    expect(byName.get('name')?.getSQLType()).toBe('varchar(120)');
    expect(byName.get('minPoints')?.notNull).toBe(true);
    expect(byName.get('minPoints')?.dataType).toBe('number');
    expect(byName.get('minPoints')?.getSQLType()).toMatch(/^numeric\(10,\s*2\)$/);
    expect(byName.get('didacticDescription')?.notNull).toBe(false);
    expect(byName.get('didacticDescription')?.getSQLType()).toBe('varchar(1000)');
    expect(byName.get('createdAt')?.notNull).toBe(true);
    expect(byName.get('createdAt')?.hasDefault).toBe(true);
    expect(byName.get('updatedAt')?.notNull).toBe(true);
    expect(byName.get('updatedAt')?.hasDefault).toBe(true);
  });

  it('cascades with the group and keeps minPoints unique per group', () => {
    const config = getTableConfig(groupRanks);

    const fks = config.foreignKeys.map((fk) => ({
      columns: fk.reference().columns.map((c) => c.name),
      table: getTableConfig(fk.reference().foreignTable).name,
      onDelete: fk.onDelete,
    }));
    expect(fks).toEqual([{ columns: ['groupId'], table: 'groups', onDelete: 'cascade' }]);

    expect(
      config.uniqueConstraints.map((u) => ({
        name: u.name,
        columns: u.columns.map((c) => c.name),
      })),
    ).toEqual([
      {
        name: 'group_ranks_group_min_points_unique',
        columns: ['groupId', 'minPoints'],
      },
    ]);
  });

  it('rejects negative minPoints', () => {
    const config = getTableConfig(groupRanks);

    expect(config.checks.map((c) => c.name)).toEqual(['group_ranks_min_points_non_negative']);
    const rendered = dialect.sqlToQuery(config.checks[0].value);
    expect(rendered.params).toEqual([]);
    expect(rendered.sql).toBe('"group_ranks"."min_points" >= 0');
  });
});
