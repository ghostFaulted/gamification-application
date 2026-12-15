import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { AuthUserPayload } from '../auth/token.service';
import {
  ActivityNotFoundError,
  ActivityRewardTypeChangedError,
  GroupsRepository,
  type GroupActivityRecord,
} from '../db';
import { CsvParserService, type UploadedCsvFile } from '../users/csv-parser.service';
import { ActivityCsvParserService } from './activity-csv-parser.service';
import { parseActivityImportMapping } from './activity-import.validation';
import { GroupsService } from './groups.service';

const LECTURER: AuthUserPayload = {
  sub: 'lecturer-id',
  login: 'lecturer1',
  role: 'lecturer',
  jti: 'j1',
  iat: 0,
  exp: 0,
};
const OTHER: AuthUserPayload = {
  sub: 'other-id',
  login: 'lecturer2',
  role: 'lecturer',
  jti: 'j2',
  iat: 0,
  exp: 0,
};
const GROUP_ID = 'group-id';
const ACTIVITY_ID = 'activity-id';

function activity(overrides: Partial<GroupActivityRecord> = {}): GroupActivityRecord {
  const now = new Date();
  return {
    id: ACTIVITY_ID,
    groupId: GROUP_ID,
    name: 'Lab 1',
    description: null,
    rewardType: 'points',
    points: 5,
    badgeName: null,
    awardCount: 0,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function file(content: string): UploadedCsvFile {
  return { originalname: 'wyniki.csv', mimetype: 'text/csv', buffer: Buffer.from(content) };
}

const MAPPING = {
  studentColumn: 'login',
  studentIdentifier: 'login' as const,
  resultColumn: 'wynik',
};

describe('GroupsService.importActivityResults (SCRUM-147)', () => {
  let repository: {
    findGroupById: jest.Mock;
    findGroupActivities: jest.Mock;
    importActivityAwards: jest.Mock;
  };
  let service: GroupsService;

  beforeEach(() => {
    repository = {
      findGroupById: jest.fn().mockResolvedValue({ id: GROUP_ID, lecturerId: LECTURER.sub }),
      findGroupActivities: jest.fn().mockResolvedValue([activity()]),
      importActivityAwards: jest.fn().mockResolvedValue({
        awardedLogins: ['s1'],
        alreadyAwardedLogins: ['s2'],
        notInGroupLogins: ['s3'],
      }),
    };
    service = new GroupsService(
      repository as unknown as GroupsRepository,
      new CsvParserService(),
      new ActivityCsvParserService(),
    );
  });

  it('passes only rows with a result to the repository and builds the report', async () => {
    const report = await service.importActivityResults(
      LECTURER,
      GROUP_ID,
      ACTIVITY_ID,
      file('login,wynik\ns1,5\ns2,-\n'),
      MAPPING,
    );
    expect(repository.importActivityAwards).toHaveBeenCalledWith({
      groupId: GROUP_ID,
      activityId: ACTIVITY_ID,
      entries: [{ login: 's1', points: 5 }],
      awardedBy: LECTURER.sub,
      rewardType: 'points',
    });
    expect(report).toMatchObject({ activityId: ACTIVITY_ID, skipped: 1 });
  });

  it('sends parsed points with "," decimals and merges row errors in file order', async () => {
    const report = await service.importActivityResults(
      LECTURER,
      GROUP_ID,
      ACTIVITY_ID,
      file('login;wynik\n;1\ns1;2,5\ns2;-\ns3;abc\ns1;3\n'),
      MAPPING,
    );
    expect(repository.importActivityAwards).toHaveBeenCalledWith(
      expect.objectContaining({ entries: [{ login: 's1', points: 2.5 }] }),
    );
    expect(report).toEqual({
      activityId: ACTIVITY_ID,
      awarded: 1,
      awardedLogins: ['s1'],
      alreadyAwarded: 1,
      alreadyAwardedLogins: ['s2'],
      notInGroupLogins: ['s3'],
      skipped: 1,
      invalid: 3,
      errors: [
        { row: 2, value: '', reason: 'Login is empty' },
        { row: 5, value: 's3', reason: 'Result is not a number of points' },
        { row: 6, value: 's1', reason: 'Duplicate student in file (first in row 3)' },
      ],
    });
  });

  it('uses badge rules for a badge activity', async () => {
    repository.findGroupActivities.mockResolvedValue([
      activity({ rewardType: 'badge', points: null, badgeName: 'Aktywny' }),
    ]);
    await service.importActivityResults(
      LECTURER,
      GROUP_ID,
      ACTIVITY_ID,
      file('login,wynik\ns1,tak\ns2,nie\n'),
      MAPPING,
    );
    expect(repository.findGroupActivities).toHaveBeenCalledWith(GROUP_ID);
    expect(repository.importActivityAwards).toHaveBeenCalledWith(
      expect.objectContaining({ entries: [{ login: 's1', points: null }] }),
    );
  });

  it('returns 404 when the activity is not in the group, before and during the write', async () => {
    repository.findGroupActivities.mockResolvedValueOnce([]);
    await expect(
      service.importActivityResults(
        LECTURER,
        GROUP_ID,
        ACTIVITY_ID,
        file('login,wynik\n'),
        MAPPING,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);

    repository.importActivityAwards.mockRejectedValueOnce(new ActivityNotFoundError());
    await expect(
      service.importActivityResults(
        LECTURER,
        GROUP_ID,
        ACTIVITY_ID,
        file('login,wynik\n'),
        MAPPING,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects another lecturer with 403 before reading the file', async () => {
    await expect(
      service.importActivityResults(OTHER, GROUP_ID, ACTIVITY_ID, undefined, MAPPING),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.findGroupActivities).not.toHaveBeenCalled();
  });

  it('passes the reward type used for interpretation and maps a type change to 409', async () => {
    repository.findGroupActivities.mockResolvedValue([
      activity({ rewardType: 'badge', points: null, badgeName: 'Aktywny' }),
    ]);
    repository.importActivityAwards.mockRejectedValueOnce(new ActivityRewardTypeChangedError());
    await expect(
      service.importActivityResults(
        LECTURER,
        GROUP_ID,
        ACTIVITY_ID,
        file('login,wynik\ns1,tak\n'),
        MAPPING,
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(repository.importActivityAwards).toHaveBeenCalledWith(
      expect.objectContaining({ rewardType: 'badge' }),
    );
  });

  it('reports rows whose field count differs from the header instead of awarding them', async () => {
    repository.importActivityAwards.mockResolvedValueOnce({
      awardedLogins: [],
      alreadyAwardedLogins: [],
      notInGroupLogins: [],
    });
    const report = await service.importActivityResults(
      LECTURER,
      GROUP_ID,
      ACTIVITY_ID,
      file('login,wynik\ns1,2,5\ns2,4\n'),
      MAPPING,
    );
    expect(repository.importActivityAwards).toHaveBeenCalledWith(
      expect.objectContaining({ entries: [{ login: 's2', points: 4 }] }),
    );
    expect(report.errors).toEqual([
      { row: 2, value: 's1', reason: 'Row has 3 fields, expected 2' },
    ]);
  });
});
describe('parseActivityImportMapping', () => {
  it('trims values and lowercases the identifier', () => {
    expect(
      parseActivityImportMapping({
        studentColumn: ' E-mail ',
        studentIdentifier: 'EMAIL',
        resultColumn: 'Ocena',
      }),
    ).toEqual({ studentColumn: 'E-mail', studentIdentifier: 'email', resultColumn: 'Ocena' });
  });

  it.each([
    undefined,
    {},
    { studentColumn: 'login', studentIdentifier: 'login' },
    { studentColumn: ' ', studentIdentifier: 'login', resultColumn: 'wynik' },
    { studentColumn: 'login', studentIdentifier: 'pesel', resultColumn: 'wynik' },
  ])('rejects %j', (body) => {
    expect(() => parseActivityImportMapping(body)).toThrow();
  });
});
