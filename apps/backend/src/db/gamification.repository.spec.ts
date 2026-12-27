import {
  createGroupRank,
  deleteGroupRank,
  DuplicateGroupRankMinPointsError,
  DuplicateStudentNicknameError,
  findStudentProfileByUserId,
  GROUP_RANKS_MIN_POINTS_UNIQUE,
  listGroupRanks,
  STUDENT_PROFILE_NICKNAME_UNIQUE,
  updateGroupRank,
  upsertStudentProfile,
  type UpsertStudentProfileData,
} from './gamification.repository';
import { groupRanks, studentProfiles } from './schema/index.js';
import type { AppDatabase } from './users.repository';

const USER_ID = '44444444-4444-4444-8444-444444444444';

function fakeDatabase(options: {
  row?: {
    userId: string;
    nickname: string | null;
    avatarId: string | null;
    updatedAt: Date;
  } | null;
  upsertError?: unknown;
  onInsert?: (values: unknown) => void;
  onConflictSet?: (patch: unknown) => void;
}) {
  return {
    select: () => ({
      from: (table: unknown) => {
        expect(table).toBe(studentProfiles);
        return {
          where: () => ({
            limit: async () => (options.row ? [options.row] : []),
          }),
        };
      },
    }),
    insert: (table: unknown) => {
      expect(table).toBe(studentProfiles);
      return {
        values: (values: unknown) => {
          options.onInsert?.(values);
          return {
            onConflictDoUpdate: (config: { set: unknown }) => {
              options.onConflictSet?.(config.set);
              return {
                returning: async () => {
                  if (options.upsertError) {
                    throw options.upsertError;
                  }
                  return options.row ? [options.row] : [];
                },
              };
            },
          };
        },
      };
    },
  } as unknown as AppDatabase;
}

describe('gamification.repository', () => {
  it('returns null when the student has no profile row yet', async () => {
    await expect(
      findStudentProfileByUserId(USER_ID, fakeDatabase({ row: null })),
    ).resolves.toBeNull();
  });

  it('returns the stored profile row', async () => {
    const row = {
      userId: USER_ID,
      nickname: 'AlaKot',
      avatarId: 'fox',
      updatedAt: new Date('2026-12-22T00:00:00.000Z'),
    };

    await expect(findStudentProfileByUserId(USER_ID, fakeDatabase({ row }))).resolves.toEqual(row);
  });

  it('creates omitted profile fields as null and updates only fields present in the patch', async () => {
    const row = {
      userId: USER_ID,
      nickname: 'AlaKot',
      avatarId: null,
      updatedAt: new Date('2026-12-22T00:00:00.000Z'),
    };
    let inserted: unknown;
    let conflictSet: unknown;
    const data: UpsertStudentProfileData = { nickname: 'AlaKot' };

    await upsertStudentProfile(
      USER_ID,
      data,
      fakeDatabase({
        row,
        onInsert: (values) => {
          inserted = values;
        },
        onConflictSet: (patch) => {
          conflictSet = patch;
        },
      }),
    );

    expect(inserted).toEqual(
      expect.objectContaining({
        userId: USER_ID,
        nickname: 'AlaKot',
        avatarId: null,
      }),
    );
    expect(conflictSet).toEqual(
      expect.objectContaining({
        nickname: 'AlaKot',
      }),
    );
    expect(conflictSet).not.toHaveProperty('avatarId');
  });

  it('maps a case-insensitive nickname unique violation to DuplicateStudentNicknameError', async () => {
    const database = fakeDatabase({
      upsertError: { code: '23505', constraint: STUDENT_PROFILE_NICKNAME_UNIQUE },
    });

    await expect(
      upsertStudentProfile(USER_ID, { nickname: 'AlaKot' }, database),
    ).rejects.toBeInstanceOf(DuplicateStudentNicknameError);
  });
});

const GROUP_ID = '55555555-5555-4555-8555-555555555555';
const RANK_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const RANK_ROW = {
  id: RANK_ID,
  groupId: GROUP_ID,
  name: 'Adept',
  minPoints: 10,
  didacticDescription: null,
  createdAt: new Date('2026-12-23T00:00:00.000Z'),
  updatedAt: new Date('2026-12-23T00:00:00.000Z'),
};

describe('gamification.repository group ranks', () => {
  it('lists ranks of a group', async () => {
    const database = {
      select: () => ({
        from: (table: unknown) => {
          expect(table).toBe(groupRanks);
          return {
            where: () => ({
              orderBy: async () => [RANK_ROW],
            }),
          };
        },
      }),
    } as unknown as AppDatabase;

    await expect(listGroupRanks(GROUP_ID, database)).resolves.toEqual([RANK_ROW]);
  });

  it('maps a duplicate minPoints unique violation to DuplicateGroupRankMinPointsError', async () => {
    const database = {
      insert: (table: unknown) => {
        expect(table).toBe(groupRanks);
        return {
          values: () => ({
            returning: async () => {
              throw { code: '23505', constraint: GROUP_RANKS_MIN_POINTS_UNIQUE };
            },
          }),
        };
      },
    } as unknown as AppDatabase;

    await expect(
      createGroupRank(
        { groupId: GROUP_ID, name: 'Adept', minPoints: 10, didacticDescription: null },
        database,
      ),
    ).rejects.toBeInstanceOf(DuplicateGroupRankMinPointsError);
  });

  it('updates only provided rank fields and returns null when the rank is missing', async () => {
    let patch: unknown;
    const database = {
      update: (table: unknown) => {
        expect(table).toBe(groupRanks);
        return {
          set: (values: unknown) => {
            patch = values;
            return {
              where: () => ({
                returning: async () => [{ ...RANK_ROW, name: 'Mistrz' }],
              }),
            };
          },
        };
      },
    } as unknown as AppDatabase;

    await expect(updateGroupRank(GROUP_ID, RANK_ID, { name: 'Mistrz' }, database)).resolves.toEqual(
      expect.objectContaining({ name: 'Mistrz' }),
    );
    expect(patch).toEqual(expect.objectContaining({ name: 'Mistrz' }));
    expect(patch).not.toHaveProperty('minPoints');

    const missing = {
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => [],
          }),
        }),
      }),
    } as unknown as AppDatabase;
    await expect(
      updateGroupRank(GROUP_ID, RANK_ID, { name: 'Mistrz' }, missing),
    ).resolves.toBeNull();
  });

  it('returns whether a rank in the group was deleted', async () => {
    const database = {
      delete: (table: unknown) => {
        expect(table).toBe(groupRanks);
        return {
          where: () => ({
            returning: async () => [{ id: RANK_ID }],
          }),
        };
      },
    } as unknown as AppDatabase;

    await expect(deleteGroupRank(GROUP_ID, RANK_ID, database)).resolves.toBe(true);
  });
});
