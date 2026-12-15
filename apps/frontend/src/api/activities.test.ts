// @vitest-environment jsdom
import type { ActivityTemplateDto, GroupActivityDto } from '@gamification/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, mockApi } from '../test/api';
import {
  activitiesLoadErrorMessage,
  activitySaveError,
  activityTypeLocked,
  createActivityTemplate,
  createGroupActivity,
  createGroupActivityFromTemplate,
  deleteActivityErrorMessage,
  deleteActivityTemplate,
  deleteGroupActivity,
  fetchActivityTemplates,
  activityImportErrorMessage,
  fetchGroupActivities,
  importActivityResults,
  translateActivityImportReason,
  REWARD_TYPE_LOCKED_MESSAGE,
  saveActivityAsTemplate,
  updateActivityTemplate,
  updateGroupActivity,
  activityAwardErrorMessage,
  awardActivity,
  deleteActivityAward,
  fetchActivityAwards,
  updateActivityAward,
} from './activities';
import { ApiError } from './client';

const pointsActivity: GroupActivityDto = {
  id: 'a1',
  groupId: 'g1',
  name: 'Kolokwium 1',
  description: null,
  rewardType: 'points',
  points: 10,
  badgeName: null,
  awardCount: 0,
  createdAt: '2026-12-14T10:00:00.000Z',
  updatedAt: '2026-12-14T10:00:00.000Z',
};

const badgeActivity: GroupActivityDto = {
  ...pointsActivity,
  id: 'a2',
  name: 'Aktywność na zajęciach',
  description: 'Za aktywny udział',
  rewardType: 'badge',
  points: null,
  badgeName: 'Aktywny student',
  awardCount: 3,
};

const template: ActivityTemplateDto = {
  id: 't1',
  name: 'Kolokwium 1',
  description: null,
  rewardType: 'points',
  points: 10,
  badgeName: null,
  createdBy: 'u1',
  createdAt: '2026-12-14T10:00:00.000Z',
  updatedAt: '2026-12-14T10:00:00.000Z',
};

const noContent = () => new Response(null, { status: 204 });

function sentBody(fetchMock: ReturnType<typeof mockApi>, call = 0): unknown {
  return JSON.parse(String(fetchMock.mock.calls[call][1]?.body));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('group activities API', () => {
  it('lists activities of a group', async () => {
    const fetchMock = mockApi({
      'GET /api/groups/g1/activities': [() => jsonResponse(200, [pointsActivity, badgeActivity])],
    });
    await expect(fetchGroupActivities('g1')).resolves.toEqual([pointsActivity, badgeActivity]);
    expect(fetchMock.mock.calls[0][1]?.credentials).toBe('include');
  });

  it('creates a points activity and a badge activity', async () => {
    const fetchMock = mockApi({
      'POST /api/groups/g1/activities': [
        () => jsonResponse(201, pointsActivity),
        () => jsonResponse(201, badgeActivity),
      ],
    });
    const pointsBody = { name: 'Kolokwium 1', rewardType: 'points', points: 10 } as const;
    const badgeBody = {
      name: 'Aktywność na zajęciach',
      description: 'Za aktywny udział',
      rewardType: 'badge',
      badgeName: 'Aktywny student',
    } as const;

    await expect(createGroupActivity('g1', pointsBody)).resolves.toEqual(pointsActivity);
    await expect(createGroupActivity('g1', badgeBody)).resolves.toEqual(badgeActivity);

    expect(sentBody(fetchMock, 0)).toEqual(pointsBody);
    expect(sentBody(fetchMock, 1)).toEqual(badgeBody);
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('Content-Type')).toBe(
      'application/json',
    );
  });

  it('creates an activity from a template', async () => {
    const fetchMock = mockApi({
      'POST /api/groups/g1/activities/from-template': [() => jsonResponse(201, pointsActivity)],
    });
    const body = { templateId: 't1', name: 'Kolokwium 1' };
    await expect(createGroupActivityFromTemplate('g1', body)).resolves.toEqual(pointsActivity);
    expect(sentBody(fetchMock)).toEqual(body);
  });

  it('updates an activity', async () => {
    const fetchMock = mockApi({
      'PATCH /api/groups/g1/activities/a1': [
        () => jsonResponse(200, { ...pointsActivity, points: 15 }),
      ],
    });
    await expect(updateGroupActivity('g1', 'a1', { points: 15 })).resolves.toMatchObject({
      points: 15,
    });
    expect(sentBody(fetchMock)).toEqual({ points: 15 });
  });

  it('deletes an activity (204)', async () => {
    const fetchMock = mockApi({ 'DELETE /api/groups/g1/activities/a1': [noContent] });
    await expect(deleteGroupActivity('g1', 'a1')).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[0][1]?.body).toBeUndefined();
  });

  it('encodes ids in the URL', async () => {
    const fetchMock = mockApi({
      'GET /api/groups/g%201/activities': [() => jsonResponse(200, [])],
      'DELETE /api/groups/g1/activities/a%2F1': [noContent],
    });
    await fetchGroupActivities('g 1');
    await deleteGroupActivity('g1', 'a/1');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws ApiError with status 409 when rewardType is locked', async () => {
    mockApi({
      'PATCH /api/groups/g1/activities/a2': [
        () =>
          jsonResponse(409, {
            statusCode: 409,
            message: 'Cannot change rewardType of an activity that already has awards',
          }),
      ],
    });
    await expect(
      updateGroupActivity('g1', 'a2', { rewardType: 'points', points: 5 }),
    ).rejects.toMatchObject({ status: 409 });
  });
});

describe('activity templates API', () => {
  it('lists, creates, updates and deletes templates', async () => {
    const fetchMock = mockApi({
      'GET /api/activity-templates': [() => jsonResponse(200, [template])],
      'POST /api/activity-templates': [() => jsonResponse(201, template)],
      'PATCH /api/activity-templates/t1': [() => jsonResponse(200, { ...template, name: 'K2' })],
      'DELETE /api/activity-templates/t1': [noContent],
    });
    const body = { name: 'Kolokwium 1', rewardType: 'points', points: 10 } as const;

    await expect(fetchActivityTemplates()).resolves.toEqual([template]);
    await expect(createActivityTemplate(body)).resolves.toEqual(template);
    await expect(updateActivityTemplate('t1', { name: 'K2' })).resolves.toMatchObject({
      name: 'K2',
    });
    await expect(deleteActivityTemplate('t1')).resolves.toBeUndefined();

    expect(sentBody(fetchMock, 1)).toEqual(body);
    expect(sentBody(fetchMock, 2)).toEqual({ name: 'K2' });
  });

  it('saves a points activity as a template with its fields', async () => {
    const fetchMock = mockApi({
      'POST /api/activity-templates': [() => jsonResponse(201, template)],
    });
    await expect(
      saveActivityAsTemplate({ ...pointsActivity, description: 'Zakres: wykłady 1-3' }),
    ).resolves.toEqual(template);
    expect(sentBody(fetchMock)).toEqual({
      name: 'Kolokwium 1',
      description: 'Zakres: wykłady 1-3',
      rewardType: 'points',
      points: 10,
    });
  });

  it('saves a badge activity as a template with its badge name', async () => {
    const fetchMock = mockApi({
      'POST /api/activity-templates': [
        () => jsonResponse(201, { ...template, rewardType: 'badge', points: null }),
      ],
    });
    await saveActivityAsTemplate(badgeActivity);
    expect(sentBody(fetchMock)).toEqual({
      name: 'Aktywność na zajęciach',
      description: 'Za aktywny udział',
      rewardType: 'badge',
      badgeName: 'Aktywny student',
    });
  });
});

describe('activityTypeLocked', () => {
  it('is true only when the activity has awards', () => {
    expect(activityTypeLocked(pointsActivity)).toBe(false);
    expect(activityTypeLocked(badgeActivity)).toBe(true);
  });
});

describe('activitySaveError', () => {
  it('puts the 409 rewardType lock next to the reward type field', () => {
    expect(
      activitySaveError(
        new ApiError(409, 'Cannot change rewardType of an activity that already has awards'),
      ),
    ).toEqual({ field: 'rewardType', message: REWARD_TYPE_LOCKED_MESSAGE });
  });

  it('maps backend validation messages to fields', () => {
    expect(activitySaveError(new ApiError(400, 'name must not be empty'))).toEqual({
      field: 'name',
      message: 'Podaj nazwę aktywności (maksymalnie 160 znaków).',
    });
    expect(
      activitySaveError(new ApiError(400, 'description must not exceed 2000 characters')),
    ).toMatchObject({ field: 'description' });
    expect(activitySaveError(new ApiError(400, 'points must be greater than zero'))).toEqual({
      field: 'points',
      message: 'Podaj dodatnią liczbę punktów.',
    });
    expect(
      activitySaveError(new ApiError(400, 'points must have at most 2 decimal places')),
    ).toMatchObject({ message: 'Liczba punktów może mieć maksymalnie 2 miejsca po przecinku.' });
    expect(activitySaveError(new ApiError(400, 'points must be below 100000000'))).toMatchObject({
      field: 'points',
      message: expect.stringContaining('mniejsza'),
    });
    expect(
      activitySaveError(
        new ApiError(400, 'badgeName is required when switching rewardType to badge'),
      ),
    ).toEqual({ field: 'badgeName', message: 'Podaj nazwę odznaki.' });
    expect(
      activitySaveError(new ApiError(400, 'badgeName must not exceed 120 characters')),
    ).toEqual({ field: 'badgeName', message: 'Nazwa odznaki może mieć maksymalnie 120 znaków.' });
    expect(
      activitySaveError(new ApiError(400, 'rewardType must be one of: points, badge')),
    ).toMatchObject({ field: 'rewardType' });
    expect(activitySaveError(new ApiError(400, 'templateId must be a valid UUID'))).toEqual({
      field: 'templateId',
      message: 'Wybierz szablon z listy.',
    });
    expect(activitySaveError(new ApiError(400, 'Request body must be a JSON object'))).toEqual({
      field: null,
      message: 'Sprawdź poprawność danych w formularzu.',
    });
  });

  it('maps 403, 404, a network error, an expired session and a server error', () => {
    expect(activitySaveError(new ApiError(403, 'Forbidden resource')).message).toBe(
      'Nie masz uprawnień do zarządzania aktywnościami w tej grupie.',
    );
    expect(activitySaveError(new ApiError(404, 'Activity not found')).message).toBe(
      'Aktywność lub grupa nie istnieje albo została usunięta. Odśwież listę.',
    );
    expect(activitySaveError(new ApiError(404, 'Activity template not found'))).toEqual({
      field: 'templateId',
      message: 'Szablon nie istnieje lub został usunięty. Odśwież listę.',
    });
    expect(activitySaveError(new ApiError(0, 'Brak połączenia z serwerem.')).message).toBe(
      'Brak połączenia z serwerem.',
    );
    expect(
      activitySaveError(new ApiError(401, 'Sesja wygasła. Zaloguj się ponownie.')).message,
    ).toBe('Sesja wygasła. Zaloguj się ponownie.');
    expect(activitySaveError(new ApiError(500, 'Internal server error')).message).toBe(
      'Nie udało się zapisać aktywności. Spróbuj ponownie.',
    );
  });
});

describe('deleteActivityErrorMessage / activitiesLoadErrorMessage', () => {
  it('explains failed deletions of activities and templates', () => {
    expect(deleteActivityErrorMessage(new ApiError(404, 'Activity not found'))).toBe(
      'Aktywność nie istnieje lub została już usunięta.',
    );
    expect(deleteActivityErrorMessage(new ApiError(404, 'Activity template not found'))).toBe(
      'Szablon nie istnieje lub został już usunięty.',
    );
    expect(
      deleteActivityErrorMessage(
        new ApiError(403, 'You do not have permission to access this activity template'),
      ),
    ).toBe('Możesz usuwać tylko szablony utworzone przez siebie.');
    expect(
      deleteActivityErrorMessage(
        new ApiError(403, 'You do not have permission to access this group'),
      ),
    ).toBe('Nie masz uprawnień do usuwania aktywności w tej grupie.');
    expect(deleteActivityErrorMessage(new ApiError(400, 'activityId must be a valid UUID'))).toBe(
      'Nieprawidłowy identyfikator aktywności lub szablonu.',
    );
    expect(deleteActivityErrorMessage(new Error('boom'))).toBe(
      'Nie udało się usunąć. Spróbuj ponownie.',
    );
  });

  it('maps load errors and hides English server text', () => {
    expect(activitiesLoadErrorMessage(new ApiError(403, 'Forbidden resource'))).toBe(
      'Nie masz dostępu do aktywności tej grupy.',
    );
    expect(activitiesLoadErrorMessage(new ApiError(404, 'Group not found'))).toBe(
      'Grupa nie istnieje lub została usunięta.',
    );
    expect(activitiesLoadErrorMessage(new ApiError(0, 'Brak połączenia z serwerem.'))).toBe(
      'Brak połączenia z serwerem.',
    );
    expect(activitiesLoadErrorMessage(new ApiError(503, 'Service Unavailable'))).toBe(
      'Nie udało się pobrać listy aktywności. Spróbuj ponownie.',
    );
  });
});

describe('importActivityResults (SCRUM-148)', () => {
  it('posts multipart form data with the file and the column mapping', async () => {
    const report = {
      activityId: 'a1',
      awarded: 0,
      awardedLogins: [],
      alreadyAwarded: 0,
      alreadyAwardedLogins: [],
      notInGroupLogins: [],
      skipped: 0,
      invalid: 0,
      errors: [],
    };
    const fetchMock = mockApi({
      'POST /api/groups/g1/activities/a%2F1/import': [() => jsonResponse(200, report)],
    });
    const file = new File(['login,wynik\n'], 'wyniki.csv', { type: 'text/csv' });

    await expect(
      importActivityResults('g1', 'a/1', file, {
        studentColumn: 'login',
        studentIdentifier: 'login',
        resultColumn: 'wynik',
      }),
    ).resolves.toEqual(report);

    const init = fetchMock.mock.calls[0][1] as RequestInit;
    const body = init.body as FormData;
    expect(body).toBeInstanceOf(FormData);
    expect((body.get('file') as File).name).toBe('wyniki.csv');
    expect(body.get('studentColumn')).toBe('login');
    expect(body.get('studentIdentifier')).toBe('login');
    expect(body.get('resultColumn')).toBe('wynik');
    expect(new Headers(init.headers).has('Content-Type')).toBe(false);
  });

  it('translates import errors and row reasons to Polish', () => {
    expect(activityImportErrorMessage(new ApiError(413, 'File too large'))).toBe(
      'Plik CSV jest za duży (maksymalnie 5 MB).',
    );
    expect(
      activityImportErrorMessage(
        new ApiError(400, 'resultColumn "ocena" is not a header of the CSV file'),
      ),
    ).toBe('Wybrana kolumna nie występuje w pliku. Wybierz plik ponownie.');
    expect(activityImportErrorMessage(new ApiError(403, 'Forbidden'))).toBe(
      'Nie masz uprawnień do importowania wyników w tej grupie.',
    );
    expect(translateActivityImportReason('E-mail is not a valid address')).toBe(
      'Nieprawidłowy adres e-mail',
    );
    expect(translateActivityImportReason('Unknown badge result "może"')).toBe(
      'Nierozpoznany wynik odznaki „może”',
    );
    expect(translateActivityImportReason('Duplicate student in file (first in row 3)')).toBe(
      'Student występuje w pliku ponownie (pierwszy raz w wierszu 3)',
    );
  });
});

describe('activity import error messages for field count and reward type conflict', () => {
  it('translates the field count reason and the reward type conflict', () => {
    expect(translateActivityImportReason('Row has 3 fields, expected 2')).toBe(
      'Liczba pól w wierszu: 3, w nagłówku: 2 – sprawdź separator i cudzysłowy',
    );
    expect(activityImportErrorMessage(new ApiError(409, 'Activity reward type changed'))).toBe(
      'Typ nagrody aktywności zmienił się w trakcie importu. Wgraj plik ponownie.',
    );
  });
});

describe('activity awards API client (SCRUM-145, SCRUM-157)', () => {
  const awardsUrl = '/api/groups/g1/activities/a1/awards';
  const awardDto = {
    id: 'aw1',
    activityId: 'a1',
    studentId: 's1',
    studentLogin: 'anna',
    overridePoints: null,
    effectivePoints: 10,
    awardedBy: 'u1',
    awardedByLogin: 'lecturer1',
    createdAt: '2026-12-14T10:00:00.000Z',
    updatedAt: '2026-12-14T10:00:00.000Z',
  };

  it('loads awards of an activity', async () => {
    const fetchMock = mockApi({ ['GET ' + awardsUrl]: [() => jsonResponse(200, [awardDto])] });
    await expect(fetchActivityAwards('g1', 'a1')).resolves.toEqual([awardDto]);
    expect(fetchMock.mock.calls[0][0]).toBe(awardsUrl);
  });

  it('posts a bulk award and returns the report', async () => {
    const report = {
      awardedLogins: ['anna'],
      updatedLogins: [],
      alreadyAwardedLogins: ['bartek'],
      notInGroupLogins: [],
    };
    const fetchMock = mockApi({ ['POST ' + awardsUrl]: [() => jsonResponse(200, report)] });
    await expect(
      awardActivity('g1', 'a1', { studentIds: ['s1', 's2'], overridePoints: null }),
    ).resolves.toEqual(report);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual({
      studentIds: ['s1', 's2'],
      overridePoints: null,
    });
  });

  it('patches overridePoints, including null to reset, and deletes an award', async () => {
    const fetchMock = mockApi({
      ['PATCH ' + awardsUrl + '/s1']: [() => jsonResponse(200, { ...awardDto, overridePoints: 7 })],
      ['DELETE ' + awardsUrl + '/s1']: [() => new Response(null, { status: 204 })],
    });
    await expect(updateActivityAward('g1', 'a1', 's1', { overridePoints: 7 })).resolves.toEqual({
      ...awardDto,
      overridePoints: 7,
    });
    await expect(
      updateActivityAward('g1', 'a1', 's1', { overridePoints: null }),
    ).resolves.toBeTruthy();
    expect(JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body))).toEqual({
      overridePoints: null,
    });
    await expect(deleteActivityAward('g1', 'a1', 's1')).resolves.toBeUndefined();
  });

  it('encodes ids in award URLs', async () => {
    const fetchMock = mockApi({
      ['GET /api/groups/g%2F1/activities/a%201/awards']: [() => jsonResponse(200, [])],
    });
    await fetchActivityAwards('g/1', 'a 1');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/groups/g%2F1/activities/a%201/awards');
  });

  it('maps award errors to Polish messages', () => {
    expect(activityAwardErrorMessage(new ApiError(403, 'Forbidden'), 'award')).toBe(
      'Nie masz uprawnień do oceniania w tej grupie.',
    );
    expect(activityAwardErrorMessage(new ApiError(404, 'Activity not found'), 'load')).toBe(
      'Aktywność nie istnieje lub została usunięta.',
    );
    expect(activityAwardErrorMessage(new ApiError(404, 'Activity award not found'), 'delete')).toBe(
      'Nagroda lub aktywność nie istnieje. Odśwież okno i spróbuj ponownie.',
    );
    expect(activityAwardErrorMessage(new ApiError(409, 'Badge'), 'update')).toBe(
      'Dla odznaki nie można ustawić punktów.',
    );
    expect(activityAwardErrorMessage(new ApiError(500, 'Internal server error'), 'award')).toBe(
      'Nie udało się przyznać nagrody. Spróbuj ponownie.',
    );
  });
});
