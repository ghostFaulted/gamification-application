import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { removeStudentFromGroup } from './groups.repository';
import { groupStudents } from './schema/index.js';
import type { AppDatabase } from './users.repository';

const GROUP_ID = '11111111-1111-4111-8111-111111111111';
const STUDENT_ID = '44444444-4444-4444-8444-444444444444';
const dialect = new PgDialect({ casing: 'snake_case' });

function fakeDatabase(rows: Array<{ studentId: string }>) {
  const calls = { table: undefined as unknown, where: undefined as SQL | undefined };
  const database = {
    delete: (table: unknown) => {
      calls.table = table;
      return {
        where: (condition: SQL | undefined) => {
          calls.where = condition;
          return { returning: async () => rows };
        },
      };
    },
  } as unknown as AppDatabase;
  return { database, calls };
}

describe('removeStudentFromGroup', () => {
  it('deletes only the group_students row of this group and student', async () => {
    const { database, calls } = fakeDatabase([{ studentId: STUDENT_ID }]);

    await expect(removeStudentFromGroup(GROUP_ID, STUDENT_ID, database)).resolves.toBe(true);

    expect(calls.table).toBe(groupStudents);
    expect(dialect.sqlToQuery(calls.where as SQL)).toMatchObject({
      sql: '("group_students"."group_id" = $1 and "group_students"."student_id" = $2)',
      params: [GROUP_ID, STUDENT_ID],
    });
  });

  it('returns false when the student was not in the group', async () => {
    const { database } = fakeDatabase([]);

    await expect(removeStudentFromGroup(GROUP_ID, STUDENT_ID, database)).resolves.toBe(false);
  });
});
