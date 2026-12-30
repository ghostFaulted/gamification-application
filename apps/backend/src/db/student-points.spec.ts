import { drizzle } from 'drizzle-orm/node-postgres';
import {
  findGroupPointTransactions,
  findStudentGroupBalances,
  findStudentPointsSnapshot,
  findStudentPointTransactions,
} from './groups.repository';
import * as schema from './schema/index.js';
import type { AppDatabase } from './users.repository';

const STUDENT_ID = '44444444-4444-4444-8444-444444444444';
const GROUP_ID = '55555555-5555-4555-8555-555555555555';

/**
 * Real Drizzle query builder over a fake pg client: records SQL text and params and answers
 * each query with the next queued result (rows in selected-field order, as rowMode 'array').
 */
function createRecordingDb(results: unknown[][][]) {
  const queries: Array<{ text: string; params: unknown[] }> = [];
  const client = {
    query: async (config: { text: string } | string, params: unknown[] = []) => {
      const text = typeof config === 'string' ? config : config.text;
      queries.push({ text, params });
      return { rows: results.shift() ?? [], rowCount: 0, command: '', fields: [] };
    },
  };
  const database = drizzle({ client: client as never, schema, casing: 'snake_case' });
  return { database: database as unknown as AppDatabase, queries };
}

describe('student points repository queries', () => {
  it('reads enrolled groups with pointsTotal from the points_totals CTE', async () => {
    const { database, queries } = createRecordingDb([
      [
        [
          'g1',
          'Grupa 1',
          'c1',
          'Algorytmy',
          'ALG',
          null,
          'lecturer1',
          '2026-11-18T10:00:00.000Z',
          '3.50',
        ],
      ],
    ]);

    await expect(findStudentGroupBalances(STUDENT_ID, database)).resolves.toEqual([
      {
        groupId: 'g1',
        groupName: 'Grupa 1',
        courseId: 'c1',
        courseName: 'Algorytmy',
        courseCode: 'ALG',
        semester: null,
        lecturerLogin: 'lecturer1',
        assignedAt: new Date('2026-11-18T10:00:00.000Z'),
        pointsTotal: 3.5,
      },
    ]);

    const { text, params } = queries[0];
    expect(text).toMatch(/^with "points_totals" as \(/);
    expect(text).toContain(' union all ');
    expect(text).toContain(
      'coalesce("activity_awards"."override_points", "group_activities"."points", 0)',
    );
    expect(text).toContain('left join "points_totals"');
    expect(text).toContain('where "group_students"."student_id" = $3');
    expect(text).toContain('order by "courses"."name" asc, "groups"."name" asc');
    expect(params).toEqual([STUDENT_ID, STUDENT_ID, STUDENT_ID]);
  });

  it('reads student history with one UNION ALL query sorted in PostgreSQL', async () => {
    // Rows in UNION column order: id, group_id, student_id, source, amount, comment,
    // awarded_by, awarded_by_login, created_at, activity_id, activity_name, badge_name.
    const { database, queries } = createRecordingDb([
      [
        [
          't1',
          'g1',
          STUDENT_ID,
          'manual',
          '2.50',
          'Lab 1',
          'l1',
          'lecturer1',
          '2026-11-20T10:00:00.000Z',
          null,
          null,
          null,
        ],
        [
          'a1',
          'g1',
          STUDENT_ID,
          'activity',
          '4.00',
          null,
          'l1',
          'lecturer1',
          '2026-11-20T11:00:00.000Z',
          'act1',
          'Kartkówka',
          null,
        ],
        [
          'a2',
          'g1',
          STUDENT_ID,
          'activity',
          '0',
          null,
          'l1',
          'lecturer1',
          '2026-11-20T12:00:00.000Z',
          'act2',
          'Odznaka',
          'Pionier',
        ],
        [
          't2',
          'g1',
          STUDENT_ID,
          'manual',
          '-0.50',
          null,
          null,
          null,
          '2026-11-20T12:00:00.000Z',
          null,
          null,
          null,
        ],
      ],
    ]);

    const history = await findStudentPointTransactions(STUDENT_ID, database);

    expect(history).toEqual([
      {
        id: 't1',
        groupId: 'g1',
        source: 'manual',
        amount: 2.5,
        comment: 'Lab 1',
        awardedBy: 'l1',
        awardedByLogin: 'lecturer1',
        createdAt: new Date('2026-11-20T10:00:00.000Z'),
        activityId: null,
        activityName: null,
        badgeName: null,
      },
      {
        id: 'a1',
        groupId: 'g1',
        source: 'activity',
        amount: 4,
        comment: null,
        awardedBy: 'l1',
        awardedByLogin: 'lecturer1',
        createdAt: new Date('2026-11-20T11:00:00.000Z'),
        activityId: 'act1',
        activityName: 'Kartkówka',
        badgeName: null,
      },
      expect.objectContaining({ id: 'a2', source: 'activity', amount: 0, badgeName: 'Pionier' }),
      expect.objectContaining({ id: 't2', source: 'manual', amount: -0.5, awardedByLogin: null }),
    ]);

    expect(queries).toHaveLength(1);
    const { text, params } = queries[0];
    expect(text).toContain(') union all (');
    expect(text).toMatch(/\) order by "created_at" asc, "id" asc\s*$/);
    expect(text).toContain(
      'coalesce("activity_awards"."override_points", "group_activities"."points", 0)',
    );
    // Both branches are limited to groups the student is still enrolled in.
    expect(text).toContain(
      'inner join "group_students" on ("group_students"."group_id" = "point_transactions"."group_id" and "group_students"."student_id" = "point_transactions"."student_id")',
    );
    expect(text).toContain(
      'inner join "group_students" on ("group_students"."group_id" = "group_activities"."group_id" and "group_students"."student_id" = "activity_awards"."student_id")',
    );
    expect(text).toContain('where "point_transactions"."student_id" = $1');
    expect(text).toContain('where "activity_awards"."student_id" = $2');
    expect(params).toEqual([STUDENT_ID, STUDENT_ID]);
  });

  it('keeps the database order of entries from the same millisecond', async () => {
    // PostgreSQL ordered these by microseconds; a JS re-sort by (ms, id) would swap them.
    const row = (id: string, source: string) => [
      id,
      GROUP_ID,
      STUDENT_ID,
      source,
      '1.00',
      null,
      null,
      null,
      '2026-11-20T10:00:00.000Z',
      null,
      null,
      null,
    ];
    const { database } = createRecordingDb([
      [
        row('ffffffff-ffff-4fff-8fff-ffffffffffff', 'manual'),
        row('00000000-0000-4000-8000-000000000001', 'activity'),
      ],
    ]);

    const history = await findGroupPointTransactions(GROUP_ID, database);

    expect(history.map((entry) => entry.id)).toEqual([
      'ffffffff-ffff-4fff-8fff-ffffffffffff',
      '00000000-0000-4000-8000-000000000001',
    ]);
  });

  it('keeps the database order of student history entries from the same millisecond', async () => {
    // PostgreSQL ordered these by microseconds; a JS re-sort by (ms, id) would swap them.
    const row = (id: string, source: string) => [
      id,
      GROUP_ID,
      STUDENT_ID,
      source,
      '1.00',
      null,
      null,
      null,
      '2026-11-20T10:00:00.000Z',
      null,
      null,
      null,
    ];
    const { database, queries } = createRecordingDb([
      [
        row('ffffffff-ffff-4fff-8fff-ffffffffffff', 'activity'),
        row('00000000-0000-4000-8000-000000000001', 'manual'),
      ],
    ]);

    const history = await findStudentPointTransactions(STUDENT_ID, database);

    expect(history.map((entry) => entry.id)).toEqual([
      'ffffffff-ffff-4fff-8fff-ffffffffffff',
      '00000000-0000-4000-8000-000000000001',
    ]);
    expect(queries[0].text).toMatch(/\) order by "created_at" asc, "id" asc\s*$/);
  });

  it('reads group history with one UNION ALL query filtered by group in both branches', async () => {
    const { database, queries } = createRecordingDb([
      [
        [
          'a1',
          GROUP_ID,
          STUDENT_ID,
          'activity',
          '5.00',
          null,
          null,
          null,
          '2026-11-20T09:00:00.000Z',
          'act1',
          'Lab',
          null,
        ],
        [
          't1',
          GROUP_ID,
          STUDENT_ID,
          'manual',
          '1.00',
          null,
          'l1',
          'lecturer1',
          '2026-11-20T10:00:00.000Z',
          null,
          null,
          null,
        ],
      ],
    ]);

    const history = await findGroupPointTransactions(GROUP_ID, database);

    expect(history.map((entry) => [entry.id, entry.studentId, entry.source, entry.amount])).toEqual(
      [
        ['a1', STUDENT_ID, 'activity', 5],
        ['t1', STUDENT_ID, 'manual', 1],
      ],
    );
    expect(history[0]).not.toHaveProperty('groupId');
    expect(queries).toHaveLength(1);
    const { text, params } = queries[0];
    expect(text).toContain(') union all (');
    expect(text).not.toContain('group_students');
    expect(text).toContain('where "point_transactions"."group_id" = $1');
    expect(text).toContain('where "group_activities"."group_id" = $2');
    expect(text).toMatch(/\) order by "created_at" asc, "id" asc\s*$/);
    expect(params).toEqual([GROUP_ID, GROUP_ID]);
  });

  it('returns empty snapshot without hitting DB when studentId is not a valid UUID', async () => {
    const transaction = jest.fn();
    const database = { transaction } as unknown as AppDatabase;

    await expect(findStudentPointsSnapshot('not-a-uuid', database)).resolves.toEqual({
      groups: [],
      transactions: [],
    });
    expect(transaction).not.toHaveBeenCalled();
  });
});
