import { ACTIVITY_REWARD_TYPES } from '@gamification/shared';
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { activityAwards } from './activity-awards.js';
import { activityTemplates } from './activity-templates.js';
import { activityRewardType, groupActivities } from './group-activities.js';

const dialect = new PgDialect({ casing: 'snake_case' });

describe('activities Drizzle schemas', () => {
  it('defines group_activities with rewardType enum, cascade group FK, index and CHECK constraints', () => {
    const config = getTableConfig(groupActivities);

    expect(config.name).toBe('group_activities');
    expect(config.columns.map((c) => c.name)).toEqual([
      'id',
      'groupId',
      'name',
      'description',
      'rewardType',
      'points',
      'badgeName',
      'createdAt',
      'updatedAt',
    ]);

    const byName = new Map(config.columns.map((c) => [c.name, c]));
    expect(byName.get('groupId')?.notNull).toBe(true);
    expect(byName.get('name')?.notNull).toBe(true);
    expect(byName.get('description')?.notNull).toBe(false);
    expect(byName.get('rewardType')?.notNull).toBe(true);
    expect(byName.get('rewardType')?.getSQLType()).toBe('activity_reward_type');
    expect(byName.get('points')?.notNull).toBe(false);
    expect(byName.get('points')?.dataType).toBe('number');
    expect(byName.get('points')?.getSQLType()).toMatch(/^numeric\(10,\s*2\)$/);
    expect(byName.get('badgeName')?.notNull).toBe(false);
    expect(activityRewardType.enumValues).toEqual([...ACTIVITY_REWARD_TYPES]);

    const fks = config.foreignKeys.map((fk) => ({
      columns: fk.reference().columns.map((c) => c.name),
      table: getTableConfig(fk.reference().foreignTable).name,
      onDelete: fk.onDelete,
    }));
    expect(fks).toEqual([{ columns: ['groupId'], table: 'groups', onDelete: 'cascade' }]);

    expect(config.indexes.map((i) => ({ name: i.config.name, unique: i.config.unique }))).toEqual([
      { name: 'group_activities_group_id_idx', unique: false },
    ]);

    expect(config.checks.map((c) => c.name)).toEqual([
      'group_activities_name_not_blank',
      'group_activities_reward_check',
    ]);
    for (const checkConstraint of config.checks) {
      const rendered = dialect.sqlToQuery(checkConstraint.value);
      expect(rendered.params).toEqual([]);
      expect(rendered.sql).not.toContain('$1');
    }
    const rewardSql = dialect.sqlToQuery(config.checks[1].value).sql;
    expect(rewardSql).toContain('"reward_type"');
    expect(rewardSql).toContain('"badge_name"');
  });

  it('defines activity_awards with UNIQUE(activity_id, student_id), FKs and non-negative overridePoints check', () => {
    const config = getTableConfig(activityAwards);

    expect(config.name).toBe('activity_awards');
    expect(config.columns.map((c) => c.name)).toEqual([
      'id',
      'activityId',
      'studentId',
      'awardedBy',
      'overridePoints',
      'createdAt',
      'updatedAt',
    ]);

    const byName = new Map(config.columns.map((c) => [c.name, c]));
    expect(byName.get('activityId')?.notNull).toBe(true);
    expect(byName.get('studentId')?.notNull).toBe(true);
    expect(byName.get('awardedBy')?.notNull).toBe(false);
    expect(byName.get('overridePoints')?.notNull).toBe(false);
    expect(byName.get('overridePoints')?.dataType).toBe('number');
    expect(byName.get('overridePoints')?.getSQLType()).toMatch(/^numeric\(10,\s*2\)$/);

    const fks = config.foreignKeys.map((fk) => ({
      columns: fk.reference().columns.map((c) => c.name),
      table: getTableConfig(fk.reference().foreignTable).name,
      onDelete: fk.onDelete,
    }));
    expect(fks).toEqual([
      { columns: ['activityId'], table: 'group_activities', onDelete: 'cascade' },
      { columns: ['studentId'], table: 'users', onDelete: 'cascade' },
      { columns: ['awardedBy'], table: 'users', onDelete: 'set null' },
    ]);

    expect(
      config.uniqueConstraints.map((u) => ({
        name: u.name,
        columns: u.columns.map((c) => c.name),
      })),
    ).toEqual([
      {
        name: 'activity_awards_activity_student_unique',
        columns: ['activityId', 'studentId'],
      },
    ]);

    expect(config.indexes.map((i) => ({ name: i.config.name, unique: i.config.unique }))).toEqual([
      { name: 'activity_awards_student_id_idx', unique: false },
    ]);

    expect(config.checks.map((c) => c.name)).toEqual([
      'activity_awards_override_points_non_negative',
    ]);
    const checkQuery = dialect.sqlToQuery(config.checks[0].value);
    expect(checkQuery.params).toEqual([]);
    expect(checkQuery.sql).toContain('"override_points"');
  });

  it('defines activity_templates with creator FK and reward CHECK constraints', () => {
    const config = getTableConfig(activityTemplates);

    expect(config.name).toBe('activity_templates');
    expect(config.columns.map((c) => c.name)).toEqual([
      'id',
      'name',
      'description',
      'rewardType',
      'points',
      'badgeName',
      'createdBy',
      'createdAt',
      'updatedAt',
    ]);

    const fks = config.foreignKeys.map((fk) => ({
      columns: fk.reference().columns.map((c) => c.name),
      table: getTableConfig(fk.reference().foreignTable).name,
      onDelete: fk.onDelete,
    }));
    expect(fks).toEqual([{ columns: ['createdBy'], table: 'users', onDelete: 'set null' }]);

    expect(config.indexes.map((i) => ({ name: i.config.name, unique: i.config.unique }))).toEqual([
      { name: 'activity_templates_created_by_idx', unique: false },
    ]);

    expect(config.checks.map((c) => c.name)).toEqual([
      'activity_templates_name_not_blank',
      'activity_templates_reward_check',
    ]);
    for (const checkConstraint of config.checks) {
      const rendered = dialect.sqlToQuery(checkConstraint.value);
      expect(rendered.params).toEqual([]);
    }
  });
});
