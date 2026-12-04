import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { findGroupCatalog, type GroupCatalogRecord } from './groups.repository';
import { courses, groups, users } from './schema/index.js';
import type { AppDatabase } from './users.repository';

const dialect = new PgDialect({ casing: 'snake_case' });
const COURSE_ID = '11111111-1111-4111-8111-111111111111';

function render(fragment: SQL | undefined) {
  if (!fragment) throw new Error('Expected an SQL fragment');
  const { sql, params } = dialect.sqlToQuery(fragment);
  return { sql, params };
}

function createFakeDb(rows: GroupCatalogRecord[]) {
  const calls = {
    from: [] as unknown[],
    joined: [] as unknown[],
    where: [] as Array<SQL | undefined>,
    orderBy: [] as SQL[][],
  };

  const database = {
    select: () => ({
      from: (table: unknown) => {
        calls.from.push(table);
        return {
          innerJoin: (firstJoin: unknown) => {
            calls.joined.push(firstJoin);
            return {
              innerJoin: (secondJoin: unknown) => {
                calls.joined.push(secondJoin);
                return {
                  where: (condition: SQL | undefined) => {
                    calls.where.push(condition);
                    return {
                      orderBy: async (...columns: SQL[]) => {
                        calls.orderBy.push(columns);
                        return rows;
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
  };

  return { database: database as unknown as AppDatabase, calls };
}

describe('findGroupCatalog', () => {
  it('reads all groups with course and lecturer login ordered by course and group name', async () => {
    const rows: GroupCatalogRecord[] = [
      {
        id: 'g1',
        courseId: COURSE_ID,
        courseName: 'Algorytmy',
        courseCode: 'ALG',
        name: 'Grupa 1',
        semester: '2026/27-Z',
        lecturerLogin: 'lecturer1',
      },
    ];
    const { database, calls } = createFakeDb(rows);

    await expect(findGroupCatalog({}, database)).resolves.toEqual(rows);

    expect(calls.from).toEqual([groups]);
    expect(calls.joined).toEqual([courses, users]);
    expect(calls.where).toEqual([undefined]);
    expect(calls.orderBy).toHaveLength(1);
    expect(calls.orderBy[0].map((col) => render(col).sql)).toEqual([
      '"courses"."name" asc',
      '"groups"."name" asc',
    ]);
  });

  it('filters catalog by courseId when provided', async () => {
    const { database, calls } = createFakeDb([]);

    await expect(findGroupCatalog({ courseId: COURSE_ID }, database)).resolves.toEqual([]);

    expect(calls.where).toHaveLength(1);
    expect(render(calls.where[0])).toEqual({
      sql: '"groups"."course_id" = $1',
      params: [COURSE_ID],
    });
  });
});
