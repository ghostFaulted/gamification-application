import { DEFAULT_DEV_SEED_COURSES, resolveSeedCourses, seedCourses } from './seed-courses.js';
import type { AppDatabase } from './users.repository.js';

type Row = { code: string; name: string };

function createFakeDb(existingCodes: Set<string>) {
  const insertedCalls: Row[][] = [];

  const fakeTx = {
    insert: () => ({
      values: (rows: Row[]) => {
        insertedCalls.push(rows);
        return {
          onConflictDoNothing: () => ({
            returning: async () => {
              const created: Array<{ code: string }> = [];
              for (const row of rows) {
                const key = row.code.toLowerCase();
                if (!existingCodes.has(key)) {
                  existingCodes.add(key);
                  created.push({ code: row.code });
                }
              }
              return created;
            },
          }),
        };
      },
    }),
  };

  const fakeDb = {
    transaction: async <T>(cb: (tx: typeof fakeTx) => Promise<T>): Promise<T> => cb(fakeTx),
  } as unknown as AppDatabase;

  return { fakeDb, insertedCalls };
}

describe('resolveSeedCourses', () => {
  it('returns the default sample courses when NODE_ENV=development', () => {
    expect(resolveSeedCourses({ NODE_ENV: 'development' })).toEqual(DEFAULT_DEV_SEED_COURSES);
  });

  it.each([undefined, '', 'production', 'staging', 'test'])(
    'returns no courses when NODE_ENV=%j',
    (nodeEnv) => {
      expect(resolveSeedCourses({ NODE_ENV: nodeEnv })).toEqual([]);
    },
  );
});

describe('seedCourses', () => {
  it('returns zeroes without touching database when input list is empty', async () => {
    const { fakeDb, insertedCalls } = createFakeDb(new Set());

    const result = await seedCourses([], fakeDb);

    expect(result).toEqual({
      createdCount: 0,
      skippedCount: 0,
      createdCodes: [],
      skippedCodes: [],
    });
    expect(insertedCalls).toHaveLength(0);
  });

  it('inserts new courses idempotently and skips existing codes case-insensitively', async () => {
    const { fakeDb, insertedCalls } = createFakeDb(new Set(['po']));

    const first = await seedCourses(DEFAULT_DEV_SEED_COURSES, fakeDb);
    expect(first.createdCount).toBe(DEFAULT_DEV_SEED_COURSES.length - 1);
    expect(first.skippedCodes).toEqual(['PO']);
    expect(insertedCalls).toHaveLength(1);

    const second = await seedCourses(DEFAULT_DEV_SEED_COURSES, fakeDb);
    expect(second.createdCount).toBe(0);
    expect(second.skippedCount).toBe(DEFAULT_DEV_SEED_COURSES.length);
  });

  it('trims input and deduplicates codes case-insensitively', async () => {
    const { fakeDb, insertedCalls } = createFakeDb(new Set());

    const result = await seedCourses(
      [
        { code: ' AB ', name: ' Kurs A ' },
        { code: 'ab', name: 'Kurs A duplikat' },
      ],
      fakeDb,
    );

    expect(result.createdCodes).toEqual(['AB']);
    expect(insertedCalls).toEqual([[{ code: 'AB', name: 'Kurs A', description: undefined }]]);
  });

  it('throws on an empty code or name', async () => {
    const { fakeDb } = createFakeDb(new Set());

    await expect(seedCourses([{ code: ' ', name: 'X' }], fakeDb)).rejects.toThrow(/code/);
    await expect(seedCourses([{ code: 'X', name: '' }], fakeDb)).rejects.toThrow(/name/);
  });
});
