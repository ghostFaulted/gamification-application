import {
  DuplicateStudentNicknameError,
  findStudentProfileByUserId,
  STUDENT_PROFILE_NICKNAME_UNIQUE,
  upsertStudentProfile,
  type UpsertStudentProfileData,
} from './gamification.repository';
import { studentProfiles } from './schema/index.js';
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
