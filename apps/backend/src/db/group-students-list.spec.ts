import { drizzle } from 'drizzle-orm/node-postgres';
import { findGroupStudents, insertPointTransaction } from './groups.repository';
import * as schema from './schema/index.js';
import type { AppDatabase } from './users.repository';

const GROUP_ID = '55555555-5555-4555-8555-555555555555';
const STUDENT_ID = '44444444-4444-4444-8444-444444444444';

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

describe('findGroupStudents', () => {
  it('reads members with pointsTotal from the shared points_totals CTE', async () => {
    const { database, queries } = createRecordingDb([
      [
        ['u1', 's500001', '2026-11-18T10:00:00.000Z', '10.50'],
        ['u2', 's500002', '2026-11-18T10:00:00.000Z', '0'],
      ],
    ]);

    await expect(findGroupStudents(GROUP_ID, database)).resolves.toEqual([
      {
        id: 'u1',
        login: 's500001',
        assignedAt: new Date('2026-11-18T10:00:00.000Z'),
        pointsTotal: 10.5,
      },
      {
        id: 'u2',
        login: 's500002',
        assignedAt: new Date('2026-11-18T10:00:00.000Z'),
        pointsTotal: 0,
      },
    ]);

    expect(queries).toHaveLength(1);
    const { text, params } = queries[0];
    expect(text).toMatch(/^with "points_totals" as \(/);
    expect(text).toContain(' union all ');
    expect(text).toContain(
      'coalesce("activity_awards"."override_points", "group_activities"."points", 0)',
    );
    expect(text).toContain('coalesce("points_total", 0)');
    expect(text).toContain('left join "points_totals"');
    expect(text).toContain('order by "group_students"."assigned_at" asc, "users"."login" asc');
    // Both CTE branches and the outer query are limited to the group.
    expect(params).toEqual([GROUP_ID, GROUP_ID, GROUP_ID]);
  });

  it('returns an empty list for a group without students', async () => {
    const { database } = createRecordingDb([[]]);

    await expect(findGroupStudents(GROUP_ID, database)).resolves.toEqual([]);
  });
});

describe('insertPointTransaction', () => {
  it('returns the points total (manual + activity awards) read in the same transaction', async () => {
    const createdAt = '2026-12-01T10:00:00.000Z';
    const { database, queries } = createRecordingDb([
      [], // BEGIN
      [['t1', GROUP_ID, STUDENT_ID, 'l1', '2.00', 'Lab', createdAt]],
      [['7.50']],
      [], // COMMIT
    ]);

    const result = await insertPointTransaction(
      { groupId: GROUP_ID, studentId: STUDENT_ID, awardedBy: 'l1', amount: 2, comment: 'Lab' },
      database,
    );

    expect(result.pointsTotal).toBe(7.5);
    expect(result.transaction.id).toBe('t1');
    const totalQuery = queries[2];
    expect(totalQuery.text).toMatch(/^with "points_totals" as \(/);
    expect(totalQuery.text).toContain(' union all ');
    expect(totalQuery.params).toEqual([GROUP_ID, STUDENT_ID, GROUP_ID, STUDENT_ID]);
  });

  it('returns 0 when the CTE has no row for the student', async () => {
    const { database } = createRecordingDb([
      [],
      [['t1', GROUP_ID, STUDENT_ID, 'l1', '-1.00', null, '2026-12-01T10:00:00.000Z']],
      [],
      [],
    ]);

    const result = await insertPointTransaction(
      { groupId: GROUP_ID, studentId: STUDENT_ID, awardedBy: 'l1', amount: -1, comment: null },
      database,
    );

    expect(result.pointsTotal).toBe(0);
  });
});
