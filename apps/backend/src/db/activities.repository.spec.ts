import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  ActivityAwardNotFoundError,
  ActivityHasAwardsError,
  ActivityNotFoundError,
  ActivityRewardTypeChangedError,
  BadgeActivityOverridePointsError,
  InvalidActivityRewardPatchError,
  UnknownStudentIdsError,
  bulkAwardActivity,
  deleteActivityAward,
  deleteGroupActivity,
  findActivityTemplates,
  findGroupActivities,
  importActivityAwards,
  resolveActivityRewardUpdate,
  updateActivityAward,
  updateGroupActivity,
  type BulkAwardActivityData,
} from './activities.repository';
import {
  activityAwards,
  activityTemplates,
  groupActivities,
  groupStudents,
  users,
} from './schema/index.js';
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

describe('activity awards repository', () => {
  const S1 = '44444444-4444-4444-8444-444444444441';
  const S2 = '44444444-4444-4444-8444-444444444442';
  const OUTSIDER = '44444444-4444-4444-8444-444444444443';

  interface FakeOptions {
    activity?: { rewardType: 'points' | 'badge' };
    users?: Array<{ id: string; login: string }>;
    memberIds?: string[];
    /** Rows returned by INSERT ... RETURNING or DELETE ... RETURNING. */
    returned?: Array<{ studentId: string; isNew?: boolean }>;
    /** Rows returned by UPDATE ... RETURNING. */
    updatedRows?: Array<{ id: string }>;
    /** Row returned by findActivityAward SELECT ... LIMIT 1. */
    awardRow?: {
      id: string;
      activityId: string;
      studentId: string;
      studentLogin: string;
      overridePoints: number | null;
      activityPoints: number | null;
      awardedBy: string | null;
      awardedByLogin: string | null;
      createdAt: Date;
      updatedAt: Date;
    };
  }

  function fakeDatabase(options: FakeOptions) {
    const calls = {
      locks: [] as Array<{ table: unknown; mode: string }>,
      values: [] as unknown[],
      updates: [] as unknown[],
      onConflictDoNothing: [] as unknown[],
      onConflictDoUpdate: [] as unknown[],
    };
    const rowsFor = (table: unknown): unknown[] => {
      if (table === groupActivities) return options.activity ? [options.activity] : [];
      if (table === users) return options.users ?? [];
      if (table === groupStudents) {
        return (options.memberIds ?? []).map((studentId) => ({ studentId }));
      }
      if (table === activityAwards) {
        return options.awardRow ? [options.awardRow] : [];
      }
      throw new Error('Unexpected table');
    };
    const tx = {
      select: () => ({
        from: (table: unknown) => {
          const rows = rowsFor(table);
          const terminal = Object.assign(Promise.resolve(rows), {
            for: async (mode: string) => {
              calls.locks.push({ table, mode });
              return rows;
            },
            limit: async () => rows,
          });
          const builder = {
            innerJoin: () => builder,
            leftJoin: () => builder,
            where: () => terminal,
          };
          return builder;
        },
      }),
      insert: (table: unknown) => {
        expect(table).toBe(activityAwards);
        const returning = async () => options.returned ?? [];
        return {
          values: (values: unknown) => {
            calls.values.push(values);
            return {
              onConflictDoNothing: (config: unknown) => {
                calls.onConflictDoNothing.push(config);
                return { returning };
              },
              onConflictDoUpdate: (config: unknown) => {
                calls.onConflictDoUpdate.push(config);
                return { returning };
              },
            };
          },
        };
      },
      update: (table: unknown) => {
        expect(table).toBe(activityAwards);
        return {
          set: (patch: unknown) => {
            calls.updates.push(patch);
            return {
              where: () => ({ returning: async () => options.updatedRows ?? [] }),
            };
          },
        };
      },
      delete: () => ({
        where: () => ({ returning: async () => options.returned ?? [] }),
      }),
    };
    const database = {
      transaction: async <T>(cb: (t: typeof tx) => Promise<T>): Promise<T> => cb(tx),
    } as unknown as AppDatabase;
    return { database, calls };
  }

  const baseData: BulkAwardActivityData = {
    groupId: GROUP_ID,
    activityId: ACTIVITY_ID,
    studentIds: [S1, OUTSIDER, S2],
    overridePoints: null,
    overwriteExisting: false,
    awardedBy: USER_ID,
  };
  const knownUsers = [
    { id: S1, login: 's1' },
    { id: S2, login: 's2' },
    { id: OUTSIDER, login: 'outsider' },
  ];

  it('inserts only group members sorted by id, skips existing awards and reports in request order', async () => {
    const { database, calls } = fakeDatabase({
      activity: { rewardType: 'points' },
      users: knownUsers,
      memberIds: [S2, S1],
      returned: [{ studentId: S2 }],
    });

    await expect(
      bulkAwardActivity({ ...baseData, studentIds: [S2, OUTSIDER, S1] }, database),
    ).resolves.toEqual({
      awardedLogins: ['s2'],
      updatedLogins: [],
      alreadyAwardedLogins: ['s1'],
      notInGroupLogins: ['outsider'],
    });
    expect(calls.locks).toEqual([
      { table: groupActivities, mode: 'share' },
      { table: groupStudents, mode: 'share' },
    ]);
    expect(calls.values).toEqual([
      [
        { activityId: ACTIVITY_ID, studentId: S1, awardedBy: USER_ID, overridePoints: null },
        { activityId: ACTIVITY_ID, studentId: S2, awardedBy: USER_ID, overridePoints: null },
      ],
    ]);
    expect(calls.onConflictDoNothing).toEqual([
      { target: [activityAwards.activityId, activityAwards.studentId] },
    ]);
    expect(calls.onConflictDoUpdate).toEqual([]);
  });

  it('overwrites existing awards with the new override, awarder and timestamp', async () => {
    const { database, calls } = fakeDatabase({
      activity: { rewardType: 'points' },
      users: knownUsers,
      memberIds: [S1, S2],
      returned: [
        { studentId: S1, isNew: false },
        { studentId: S2, isNew: true },
      ],
    });

    await expect(
      bulkAwardActivity({ ...baseData, overridePoints: 4.5, overwriteExisting: true }, database),
    ).resolves.toEqual({
      awardedLogins: ['s2'],
      updatedLogins: ['s1'],
      alreadyAwardedLogins: [],
      notInGroupLogins: ['outsider'],
    });
    expect(calls.onConflictDoUpdate).toEqual([
      {
        target: [activityAwards.activityId, activityAwards.studentId],
        set: { overridePoints: 4.5, awardedBy: USER_ID, updatedAt: expect.any(Date) },
      },
    ]);
  });

  it('skips the insert when no requested user is a group member', async () => {
    const { database, calls } = fakeDatabase({
      activity: { rewardType: 'points' },
      users: knownUsers,
      memberIds: [],
    });

    await expect(bulkAwardActivity(baseData, database)).resolves.toEqual({
      awardedLogins: [],
      updatedLogins: [],
      alreadyAwardedLogins: [],
      notInGroupLogins: ['s1', 'outsider', 's2'],
    });
    expect(calls.values).toEqual([]);
  });

  it('rejects a missing activity, overridePoints on a badge and unknown student ids', async () => {
    await expect(bulkAwardActivity(baseData, fakeDatabase({}).database)).rejects.toThrow(
      ActivityNotFoundError,
    );

    const badge = fakeDatabase({ activity: { rewardType: 'badge' }, users: knownUsers });
    await expect(
      bulkAwardActivity({ ...baseData, overridePoints: 1 }, badge.database),
    ).rejects.toThrow(BadgeActivityOverridePointsError);
    expect(badge.calls.values).toEqual([]);

    const unknown = fakeDatabase({ activity: { rewardType: 'points' }, users: [knownUsers[0]] });
    const error = await bulkAwardActivity(baseData, unknown.database).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UnknownStudentIdsError);
    expect((error as UnknownStudentIdsError).studentIds).toEqual([OUTSIDER, S2]);
    expect(unknown.calls.values).toEqual([]);
  });

  it('throws ActivityAwardNotFoundError when deleting an award that does not exist', async () => {
    const { database } = fakeDatabase({ activity: { rewardType: 'points' }, returned: [] });
    await expect(deleteActivityAward(GROUP_ID, ACTIVITY_ID, S1, database)).rejects.toThrow(
      ActivityAwardNotFoundError,
    );
  });

  it('updates overridePoints under FOR SHARE lock and computes effectivePoints', async () => {
    const now = new Date('2026-12-14T10:00:00.000Z');
    const { database, calls } = fakeDatabase({
      activity: { rewardType: 'points' },
      updatedRows: [{ id: 'award-1' }],
      awardRow: {
        id: 'award-1',
        activityId: ACTIVITY_ID,
        studentId: S1,
        studentLogin: 's1',
        overridePoints: 0,
        activityPoints: 5,
        awardedBy: USER_ID,
        awardedByLogin: 'lecturer1',
        createdAt: now,
        updatedAt: now,
      },
    });

    await expect(
      updateActivityAward(
        {
          groupId: GROUP_ID,
          activityId: ACTIVITY_ID,
          studentId: S1,
          overridePoints: 0,
          awardedBy: USER_ID,
        },
        database,
      ),
    ).resolves.toEqual({
      id: 'award-1',
      activityId: ACTIVITY_ID,
      studentId: S1,
      studentLogin: 's1',
      overridePoints: 0,
      effectivePoints: 0,
      awardedBy: USER_ID,
      awardedByLogin: 'lecturer1',
      createdAt: now,
      updatedAt: now,
    });

    expect(calls.locks).toEqual([{ table: groupActivities, mode: 'share' }]);
    expect(calls.updates).toEqual([
      { overridePoints: 0, awardedBy: USER_ID, updatedAt: expect.any(Date) },
    ]);
  });

  it('rejects updateActivityAward when activity is missing, badge has override, or award is missing', async () => {
    await expect(
      updateActivityAward(
        {
          groupId: GROUP_ID,
          activityId: ACTIVITY_ID,
          studentId: S1,
          overridePoints: 2,
          awardedBy: USER_ID,
        },
        fakeDatabase({}).database,
      ),
    ).rejects.toThrow(ActivityNotFoundError);

    const badge = fakeDatabase({ activity: { rewardType: 'badge' } });
    await expect(
      updateActivityAward(
        {
          groupId: GROUP_ID,
          activityId: ACTIVITY_ID,
          studentId: S1,
          overridePoints: 2,
          awardedBy: USER_ID,
        },
        badge.database,
      ),
    ).rejects.toThrow(BadgeActivityOverridePointsError);
    expect(badge.calls.updates).toEqual([]);

    await expect(
      updateActivityAward(
        {
          groupId: GROUP_ID,
          activityId: ACTIVITY_ID,
          studentId: S1,
          overridePoints: 2,
          awardedBy: USER_ID,
        },
        fakeDatabase({ activity: { rewardType: 'points' }, updatedRows: [] }).database,
      ),
    ).rejects.toThrow(ActivityAwardNotFoundError);
  });
});

describe('importActivityAwards (SCRUM-147)', () => {
  const S1 = '44444444-4444-4444-8444-444444444441';
  const S2 = '44444444-4444-4444-8444-444444444442';

  interface FakeOptions {
    activity?: { rewardType: 'points' | 'badge'; points: number | null };
    users?: Array<{ id: string; login: string; role: string }>;
    memberIds?: string[];
    inserted?: Array<{ studentId: string }>;
  }

  function fakeDatabase(options: FakeOptions) {
    const calls = { userLookups: 0, memberLookups: 0, inserts: [] as unknown[][] };
    const rowsFor = (table: unknown): unknown[] => {
      if (table === groupActivities) return options.activity ? [options.activity] : [];
      if (table === users) {
        calls.userLookups += 1;
        return options.users ?? [];
      }
      if (table === groupStudents) {
        calls.memberLookups += 1;
        return (options.memberIds ?? []).map((studentId) => ({ studentId }));
      }
      throw new Error('Unexpected table');
    };
    const tx = {
      select: () => ({
        from: (table: unknown) => ({
          where: () => {
            const rows = rowsFor(table);
            return Object.assign(Promise.resolve(rows), { for: async () => rows });
          },
        }),
      }),
      insert: () => ({
        values: (values: unknown[]) => {
          calls.inserts.push(values);
          return {
            onConflictDoNothing: () => ({ returning: async () => options.inserted ?? [] }),
          };
        },
      }),
    };
    const database = {
      transaction: async <T>(cb: (t: typeof tx) => Promise<T>): Promise<T> => cb(tx),
    } as unknown as AppDatabase;
    return { database, calls };
  }

  const data = {
    groupId: GROUP_ID,
    activityId: ACTIVITY_ID,
    awardedBy: USER_ID,
    rewardType: 'points' as const,
  };

  it('rejects the import when the reward type changed after the results were interpreted', async () => {
    const { database, calls } = fakeDatabase({ activity: { rewardType: 'points', points: 5 } });
    await expect(
      importActivityAwards(
        { ...data, rewardType: 'badge', entries: [{ login: 's1', points: null }] },
        database,
      ),
    ).rejects.toBeInstanceOf(ActivityRewardTypeChangedError);
    expect(calls.inserts).toHaveLength(0);
  });

  it('stores base results as NULL and other results as overrides, reporting in file order', async () => {
    const { database, calls } = fakeDatabase({
      activity: { rewardType: 'points', points: 5 },
      users: [
        { id: S1, login: 's1', role: 'student' },
        { id: S2, login: 's2', role: 'student' },
      ],
      memberIds: [S1, S2],
      inserted: [{ studentId: S1 }, { studentId: S2 }],
    });
    await expect(
      importActivityAwards(
        {
          ...data,
          entries: [
            { login: 's2', points: 3 },
            { login: 's1', points: 5 },
            { login: 'ghost', points: 1 },
          ],
        },
        database,
      ),
    ).resolves.toEqual({
      awardedLogins: ['s2', 's1'],
      alreadyAwardedLogins: [],
      notInGroupLogins: ['ghost'],
    });
    const overrides = new Map(
      (calls.inserts[0] as Array<{ studentId: string; overridePoints: number | null }>).map((v) => [
        v.studentId,
        v.overridePoints,
      ]),
    );
    expect(overrides.get(S1)).toBeNull();
    expect(overrides.get(S2)).toBe(3);
  });

  it('splits lookups and inserts into batches of at most 5000 and keeps the global id order', async () => {
    const count = 12000;
    const ids = Array.from(
      { length: count },
      (_, i) => `44444444-4444-4444-8444-${String(count - i).padStart(12, '0')}`,
    );
    const { database, calls } = fakeDatabase({
      activity: { rewardType: 'points', points: 5 },
      users: ids.map((id, i) => ({ id, login: `s${i}`, role: 'student' })),
      memberIds: ids,
      inserted: ids.map((studentId) => ({ studentId })),
    });
    const report = await importActivityAwards(
      { ...data, entries: ids.map((_, i) => ({ login: `s${i}`, points: 3 })) },
      database,
    );

    expect(calls.userLookups).toBe(3);
    expect(calls.memberLookups).toBe(3);
    expect(calls.inserts.map((batch) => batch.length)).toEqual([5000, 5000, 2000]);
    const insertedIds = calls.inserts.flatMap((batch) =>
      (batch as Array<{ studentId: string }>).map((v) => v.studentId),
    );
    expect(insertedIds).toEqual([...ids].sort());
    expect(report.awardedLogins).toHaveLength(count);
    expect(report.awardedLogins.slice(0, 3)).toEqual(['s0', 's1', 's2']);
  });
});
