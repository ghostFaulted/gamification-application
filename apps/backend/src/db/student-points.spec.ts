import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  findStudentGroupBalances,
  findStudentPointsSnapshot,
  findStudentPointTransactions,
  type StudentGroupBalanceRecord,
  type StudentPointTransactionRecord,
} from './groups.repository';
import { courses, groups, groupStudents, pointTransactions, users } from './schema/index.js';
import type { AppDatabase } from './users.repository';

const STUDENT_ID = '44444444-4444-4444-8444-444444444444';
const dialect = new PgDialect({ casing: 'snake_case' });

function render(fragment: SQL | undefined) {
  if (!fragment) throw new Error('Expected an SQL fragment');
  const { sql, params } = dialect.sqlToQuery(fragment);
  return { sql, params };
}

describe('student points repository queries', () => {
  it('queries enrolled groups and totals filtered by studentId', async () => {
    const rows: StudentGroupBalanceRecord[] = [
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
    ];
    const calls = {
      from: [] as unknown[],
      innerJoins: [] as unknown[],
      leftJoins: [] as unknown[],
      where: [] as Array<SQL | undefined>,
      orderBy: [] as SQL[][],
    };

    const database = {
      select: () => ({
        from: (table: unknown) => {
          calls.from.push(table);
          return {
            innerJoin: (j1: unknown) => {
              calls.innerJoins.push(j1);
              return {
                innerJoin: (j2: unknown) => {
                  calls.innerJoins.push(j2);
                  return {
                    innerJoin: (j3: unknown) => {
                      calls.innerJoins.push(j3);
                      return {
                        leftJoin: (l1: unknown) => {
                          calls.leftJoins.push(l1);
                          return {
                            where: (cond: SQL | undefined) => {
                              calls.where.push(cond);
                              return {
                                groupBy: () => ({
                                  orderBy: async (...cols: SQL[]) => {
                                    calls.orderBy.push(cols);
                                    return rows;
                                  },
                                }),
                              };
                            },
                          };
                        },
                      };
                    },
                  };
                },
              };
            },
          };
        },
      }),
    } as unknown as AppDatabase;

    await expect(findStudentGroupBalances(STUDENT_ID, database)).resolves.toEqual(rows);
    expect(calls.from).toEqual([groupStudents]);
    expect(calls.innerJoins).toEqual([groups, courses, users]);
    expect(calls.leftJoins).toEqual([pointTransactions]);
    expect(render(calls.where[0])).toEqual({
      sql: '"group_students"."student_id" = $1',
      params: [STUDENT_ID],
    });
    expect(calls.orderBy[0].map((col) => render(col).sql)).toEqual([
      '"courses"."name" asc',
      '"groups"."name" asc',
    ]);
  });

  it('queries transactions joined with groupStudents and ordered chronologically', async () => {
    const rawRows: StudentPointTransactionRecord[] = [
      {
        id: 't1',
        groupId: 'g1',
        amount: 2.5,
        comment: 'Lab 1',
        awardedBy: 'l1',
        awardedByLogin: 'lecturer1',
        createdAt: new Date('2026-11-20T10:00:00.000Z'),
      },
    ];
    const calls = {
      from: [] as unknown[],
      innerJoins: [] as unknown[],
      where: [] as Array<SQL | undefined>,
      orderBy: [] as SQL[][],
    };

    const database = {
      select: () => ({
        from: (table: unknown) => {
          calls.from.push(table);
          return {
            innerJoin: (j1: unknown) => {
              calls.innerJoins.push(j1);
              return {
                leftJoin: () => ({
                  where: (cond: SQL | undefined) => {
                    calls.where.push(cond);
                    return {
                      orderBy: async (...cols: SQL[]) => {
                        calls.orderBy.push(cols);
                        return rawRows;
                      },
                    };
                  },
                }),
              };
            },
          };
        },
      }),
    } as unknown as AppDatabase;

    await expect(findStudentPointTransactions(STUDENT_ID, database)).resolves.toEqual(rawRows);
    expect(calls.from).toEqual([pointTransactions]);
    expect(calls.innerJoins).toEqual([groupStudents]);
    expect(render(calls.where[0])).toEqual({
      sql: '"point_transactions"."student_id" = $1',
      params: [STUDENT_ID],
    });
    expect(calls.orderBy[0].map((col) => render(col).sql)).toEqual([
      '"point_transactions"."created_at" asc',
      '"point_transactions"."id" asc',
    ]);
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
