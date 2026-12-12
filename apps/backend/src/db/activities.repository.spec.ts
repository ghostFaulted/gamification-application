import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  ActivityHasAwardsError,
  InvalidActivityRewardPatchError,
  deleteGroupActivity,
  findActivityTemplates,
  findGroupActivities,
  resolveActivityRewardUpdate,
  updateGroupActivity,
} from './activities.repository';
import { activityAwards, activityTemplates, groupActivities } from './schema/index.js';
import type { AppDatabase } from './users.repository';

const GROUP_ID = '55555555-5555-4555-8555-555555555555';
const ACTIVITY_ID = '88888888-8888-4888-8888-888888888888';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const dialect = new PgDialect({ casing: 'snake_case' });

function render(fragment: SQL | undefined) {
  if (!fragment) throw new Error('Expected an SQL fragment');
  const { sql, params } = dialect.sqlToQuery(fragment);
  return { sql, params };
}

describe('resolveActivityRewardUpdate', () => {
  const pointsBase = { rewardType: 'points' as const, points: 5, badgeName: null };
  const badgeBase = { rewardType: 'badge' as const, points: null, badgeName: 'Mistrz' };

  it('keeps existing reward fields when only metadata changes', () => {
    expect(resolveActivityRewardUpdate(pointsBase, {})).toEqual(pointsBase);
    expect(resolveActivityRewardUpdate(badgeBase, {})).toEqual(badgeBase);
  });

  it('updates points or badgeName within the same rewardType', () => {
    expect(resolveActivityRewardUpdate(pointsBase, { points: 7.5 })).toEqual({
      rewardType: 'points',
      points: 7.5,
      badgeName: null,
    });
    expect(resolveActivityRewardUpdate(badgeBase, { badgeName: 'Ekspert' })).toEqual({
      rewardType: 'badge',
      points: null,
      badgeName: 'Ekspert',
    });
  });

  it('switches rewardType cleanly and clears the opposite field', () => {
    expect(
      resolveActivityRewardUpdate(pointsBase, { rewardType: 'badge', badgeName: 'Hero' }),
    ).toEqual({
      rewardType: 'badge',
      points: null,
      badgeName: 'Hero',
    });
    expect(resolveActivityRewardUpdate(badgeBase, { rewardType: 'points', points: 3 })).toEqual({
      rewardType: 'points',
      points: 3,
      badgeName: null,
    });
  });

  it('rejects contradictory or incomplete reward updates', () => {
    expect(() => resolveActivityRewardUpdate(pointsBase, { badgeName: 'X' })).toThrow(
      InvalidActivityRewardPatchError,
    );
    expect(() => resolveActivityRewardUpdate(pointsBase, { points: null })).toThrow(
      InvalidActivityRewardPatchError,
    );
    expect(() => resolveActivityRewardUpdate(pointsBase, { rewardType: 'badge' })).toThrow(
      InvalidActivityRewardPatchError,
    );
    expect(() => resolveActivityRewardUpdate(badgeBase, { points: 2 })).toThrow(
      InvalidActivityRewardPatchError,
    );
    expect(() => resolveActivityRewardUpdate(badgeBase, { badgeName: null })).toThrow(
      InvalidActivityRewardPatchError,
    );
    expect(() => resolveActivityRewardUpdate(badgeBase, { rewardType: 'points' })).toThrow(
      InvalidActivityRewardPatchError,
    );
  });
});

describe('activities repository Drizzle queries', () => {
  it('lists group activities with award counts ordered by createdAt and id', async () => {
    const rows = [
      {
        id: ACTIVITY_ID,
        groupId: GROUP_ID,
        name: 'Lab 1',
        description: null,
        rewardType: 'points' as const,
        points: 2.5,
        badgeName: null,
        createdAt: new Date('2026-12-01T10:00:00.000Z'),
        updatedAt: new Date('2026-12-01T10:00:00.000Z'),
        awardCount: 3,
      },
    ];
    const calls = {
      from: [] as unknown[],
      leftJoins: [] as unknown[],
      where: undefined as SQL | undefined,
      orderBy: [] as SQL[],
    };
    const database = {
      select: () => ({
        from: (table: unknown) => {
          calls.from.push(table);
          return {
            leftJoin: (joined: unknown) => {
              calls.leftJoins.push(joined);
              return {
                where: (cond: SQL | undefined) => {
                  calls.where = cond;
                  return {
                    groupBy: () => ({
                      orderBy: async (...cols: SQL[]) => {
                        calls.orderBy.push(...cols);
                        return rows;
                      },
                    }),
                  };
                },
              };
            },
          };
        },
      }),
    } as unknown as AppDatabase;

    await expect(findGroupActivities(GROUP_ID, database)).resolves.toEqual(rows);
    expect(calls.from).toEqual([groupActivities]);
    expect(calls.leftJoins).toEqual([activityAwards]);
    expect(render(calls.where)).toEqual({
      sql: '"group_activities"."group_id" = $1',
      params: [GROUP_ID],
    });
    expect(calls.orderBy.map((c) => render(c).sql)).toEqual([
      '"group_activities"."created_at" asc',
      '"group_activities"."id" asc',
    ]);
  });

  it('locks group_activities FOR UPDATE and rejects rewardType change when awards exist', async () => {
    const lockFor = jest.fn(async () => [
      {
        id: ACTIVITY_ID,
        groupId: GROUP_ID,
        name: 'Lab 1',
        description: null,
        rewardType: 'points' as const,
        points: 5,
        badgeName: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    const updateFn = jest.fn();

    let selectCount = 0;
    const tx = {
      select: () => ({
        from: () => ({
          where: () => {
            selectCount += 1;
            if (selectCount === 1) {
              return { for: lockFor };
            }
            return Promise.resolve([{ awardCount: 2 }]);
          },
        }),
      }),
      update: updateFn,
    };
    const database = {
      transaction: async <T>(cb: (t: typeof tx) => Promise<T>): Promise<T> => cb(tx),
    } as unknown as AppDatabase;

    await expect(
      updateGroupActivity(
        GROUP_ID,
        ACTIVITY_ID,
        { rewardType: 'badge', badgeName: 'Mistrz' },
        database,
      ),
    ).rejects.toThrow(ActivityHasAwardsError);
    expect(lockFor).toHaveBeenCalledWith('update');
    expect(updateFn).not.toHaveBeenCalled();
  });

  it('allows updating points on an awarded activity when rewardType stays points', async () => {
    const existing = {
      id: ACTIVITY_ID,
      groupId: GROUP_ID,
      name: 'Lab 1',
      description: null,
      rewardType: 'points' as const,
      points: 5,
      badgeName: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const updatedRow = { ...existing, points: 10 };
    let selectCount = 0;
    const tx = {
      select: () => ({
        from: () => ({
          where: () => {
            selectCount += 1;
            if (selectCount === 1) {
              return { for: async () => [existing] };
            }
            return Promise.resolve([{ awardCount: 2 }]);
          },
        }),
      }),
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => [updatedRow],
          }),
        }),
      }),
    };
    const database = {
      transaction: async <T>(cb: (t: typeof tx) => Promise<T>): Promise<T> => cb(tx),
    } as unknown as AppDatabase;

    const result = await updateGroupActivity(
      GROUP_ID,
      ACTIVITY_ID,
      { rewardType: 'points', points: 10 },
      database,
    );
    expect(result).toEqual({ ...updatedRow, awardCount: 2 });
  });

  it('scopes activity deletion by both groupId and activityId', async () => {
    let capturedWhere: SQL | undefined;
    const database = {
      delete: () => ({
        where: (cond: SQL | undefined) => {
          capturedWhere = cond;
          return { returning: async () => [{ id: ACTIVITY_ID }] };
        },
      }),
    } as unknown as AppDatabase;

    await expect(deleteGroupActivity(GROUP_ID, ACTIVITY_ID, database)).resolves.toBe(true);
    expect(render(capturedWhere)).toEqual({
      sql: '("group_activities"."id" = $1 and "group_activities"."group_id" = $2)',
      params: [ACTIVITY_ID, GROUP_ID],
    });
  });

  it('filters templates by createdBy when provided and returns all when omitted', async () => {
    const whereCalls: Array<SQL | undefined> = [];
    const database = {
      select: () => ({
        from: (table: unknown) => {
          expect(table).toBe(activityTemplates);
          return {
            where: (cond: SQL | undefined) => {
              whereCalls.push(cond);
              return { orderBy: async () => [] };
            },
          };
        },
      }),
    } as unknown as AppDatabase;

    await findActivityTemplates(USER_ID, database);
    await findActivityTemplates(undefined, database);

    expect(render(whereCalls[0])).toEqual({
      sql: '"activity_templates"."created_by" = $1',
      params: [USER_ID],
    });
    expect(whereCalls[1]).toBeUndefined();
  });
});
