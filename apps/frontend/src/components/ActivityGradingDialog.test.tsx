// @vitest-environment jsdom
import type { ActivityAwardDto, GroupActivityDto, GroupStudentDto } from '@gamification/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ActivityGradingDialog } from './ActivityGradingDialog';
import { jsonResponse, mockApi, type ApiHandler } from '../test/api';
import { polyfillDialog } from '../test/dialog';

const GROUP_ID = 'g1';
const STUDENTS_URL = '/api/groups/g1/students';
const AWARDS_URL = '/api/groups/g1/activities/a1/awards';

const activity: GroupActivityDto = {
  id: 'a1',
  groupId: GROUP_ID,
  name: 'Kolokwium',
  description: null,
  rewardType: 'points',
  points: 10,
  badgeName: null,
  awardCount: 0,
  createdAt: '2026-12-14T10:00:00.000Z',
  updatedAt: '2026-12-14T10:00:00.000Z',
};

const badge: GroupActivityDto = {
  ...activity,
  rewardType: 'badge',
  points: null,
  badgeName: 'Pionier',
};

function student(n: number, login: string): GroupStudentDto {
  return { id: 's' + n, login, assignedAt: '2026-11-18T10:00:00.000Z', pointsTotal: 0 };
}

const students = [student(1, 'anna'), student(2, 'bartek'), student(3, 'celina')];

function award(n: number, login: string, overridePoints: number | null): ActivityAwardDto {
  return {
    id: 'aw' + n,
    activityId: 'a1',
    studentId: 's' + n,
    studentLogin: login,
    overridePoints,
    effectivePoints: overridePoints ?? 10,
    awardedBy: 'u1',
    awardedByLogin: 'lecturer1',
    createdAt: '2026-12-14T10:00:00.000Z',
    updatedAt: '2026-12-14T10:00:00.000Z',
  };
}

function routes(
  awards: ApiHandler[],
  extra: Record<string, ApiHandler[]> = {},
  studentList: GroupStudentDto[] = students,
): Record<string, ApiHandler[]> {
  return {
    ['GET ' + STUDENTS_URL]: [() => jsonResponse(200, studentList)],
    ['GET ' + AWARDS_URL]: awards,
    ...extra,
  };
}

async function renderDialog(
  r: Record<string, ApiHandler[]>,
  act: GroupActivityDto = activity,
  onAwardsChanged = vi.fn(),
) {
  const fetchMock = mockApi(r);
  render(
    <ActivityGradingDialog
      groupId={GROUP_ID}
      activity={act}
      onClose={vi.fn()}
      onAwardsChanged={onAwardsChanged}
    />,
  );
  return { fetchMock, onAwardsChanged };
}

function calls(fetchMock: ReturnType<typeof mockApi>, method: string, url: string) {
  return fetchMock.mock.calls.filter(
    ([u, init]) => u === url && (init?.method ?? 'GET') === method,
  );
}

function bodyOf(call: readonly unknown[]): unknown {
  return JSON.parse(String((call[1] as RequestInit | undefined)?.body));
}

function dialog() {
  return screen.getByRole('dialog', { name: 'Ocenianie: Kolokwium' });
}

async function loaded() {
  await screen.findByRole('checkbox', { name: 'anna' });
}

function check(login: string) {
  fireEvent.click(screen.getByRole('checkbox', { name: login }));
}

function submit() {
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Przyznaj' }));
}

beforeAll(() => {
  polyfillDialog();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ActivityGradingDialog grading (SCRUM-145)', () => {
  it('shows the base reward, the prefilled score and which students already have an award', async () => {
    await renderDialog(routes([() => jsonResponse(200, [award(2, 'bartek', 7)])]));
    await loaded();
    expect(dialog().textContent).toContain('Nagroda bazowa: 10 pkt');
    expect((screen.getByLabelText('Ocena (punkty)') as HTMLInputElement).value).toBe('10');
    expect(screen.getByRole('checkbox', { name: 'Nadpisz istniejące oceny' })).toBeTruthy();
    const items = within(dialog())
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(items[0]).toContain('Brak nagrody');
    expect(items[1]).toContain('Nagroda: 7 pkt (nadpisana)');
  });

  it('sends overridePoints null when the score stays at the base value', async () => {
    const { fetchMock, onAwardsChanged } = await renderDialog(
      routes([() => jsonResponse(200, [])], {
        ['POST ' + AWARDS_URL]: [
          () =>
            jsonResponse(200, {
              awardedLogins: ['anna', 'celina'],
              updatedLogins: [],
              alreadyAwardedLogins: [],
              notInGroupLogins: [],
            }),
        ],
      }),
    );
    await loaded();
    check('anna');
    check('celina');
    submit();
    expect(await screen.findByText('Przyznano nagrodę: 2.')).toBeTruthy();
    expect(bodyOf(calls(fetchMock, 'POST', AWARDS_URL)[0])).toEqual({
      studentIds: ['s1', 's3'],
      overridePoints: null,
      overwriteExisting: false,
    });
    expect(onAwardsChanged).toHaveBeenCalledTimes(1);
  });

  it('sends the typed number with a comma decimal when it differs from the base value', async () => {
    const { fetchMock } = await renderDialog(
      routes([() => jsonResponse(200, [])], {
        ['POST ' + AWARDS_URL]: [
          () =>
            jsonResponse(200, {
              awardedLogins: ['anna'],
              updatedLogins: [],
              alreadyAwardedLogins: [],
              notInGroupLogins: [],
            }),
        ],
      }),
    );
    await loaded();
    fireEvent.change(screen.getByLabelText('Ocena (punkty)'), { target: { value: '2,5' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Zaznacz wszystkich' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Nadpisz istniejące oceny' }));
    submit();
    await waitFor(() => expect(calls(fetchMock, 'POST', AWARDS_URL)).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, 'POST', AWARDS_URL)[0])).toEqual({
      studentIds: ['s1', 's2', 's3'],
      overridePoints: 2.5,
      overwriteExisting: true,
    });
  });

  it('always sends overridePoints null for a badge activity and has no points field', async () => {
    const { fetchMock } = await renderDialog(
      routes([() => jsonResponse(200, [])], {
        ['POST ' + AWARDS_URL]: [
          () =>
            jsonResponse(200, {
              awardedLogins: ['anna'],
              updatedLogins: [],
              alreadyAwardedLogins: [],
              notInGroupLogins: [],
            }),
        ],
      }),
      badge,
    );
    await loaded();
    expect(screen.queryByLabelText('Ocena (punkty)')).toBeNull();
    expect(dialog().textContent).toContain('Odznaka: Pionier');
    check('anna');
    submit();
    await waitFor(() => expect(calls(fetchMock, 'POST', AWARDS_URL)).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, 'POST', AWARDS_URL)[0])).toEqual({
      studentIds: ['s1'],
      overridePoints: null,
      overwriteExisting: false,
    });
  });

  it('reports students who already had the award or are not in the group', async () => {
    await renderDialog(
      routes([() => jsonResponse(200, [award(2, 'bartek', null)])], {
        ['POST ' + AWARDS_URL]: [
          () =>
            jsonResponse(200, {
              awardedLogins: ['anna'],
              updatedLogins: [],
              alreadyAwardedLogins: ['bartek'],
              notInGroupLogins: ['celina'],
            }),
        ],
      }),
    );
    await loaded();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Zaznacz wszystkich' }));
    submit();
    expect(await screen.findByText(/Już mieli nagrodę, bez zmian \(1\): bartek/)).toBeTruthy();
    expect(screen.getByText('Nie należą już do grupy (1): celina.')).toBeTruthy();
  });

  it('requires at least one student and a valid score', async () => {
    const { fetchMock } = await renderDialog(routes([() => jsonResponse(200, [])]));
    await loaded();
    submit();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Zaznacz co najmniej jednego studenta.',
    );
    check('anna');
    fireEvent.change(screen.getByLabelText('Ocena (punkty)'), { target: { value: '1,234' } });
    submit();
    expect(
      await screen.findByText('Liczba punktów może mieć maksymalnie 2 miejsca po przecinku.'),
    ).toBeTruthy();
    expect(calls(fetchMock, 'POST', AWARDS_URL)).toHaveLength(0);
  });

  it('shows an error with retry when awards cannot be loaded', async () => {
    await renderDialog(
      routes([
        () => jsonResponse(500, { statusCode: 500, message: 'Internal server error' }),
        () => jsonResponse(200, []),
      ]),
    );
    expect(
      await screen.findByText('Nie udało się pobrać nagród aktywności. Spróbuj ponownie.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
    await loaded();
  });
});

describe('ActivityGradingDialog single award (SCRUM-157)', () => {
  it('edits overridePoints of one student', async () => {
    const { fetchMock, onAwardsChanged } = await renderDialog(
      routes(
        [
          () => jsonResponse(200, [award(2, 'bartek', null)]),
          () => jsonResponse(200, [award(2, 'bartek', 7.5)]),
        ],
        {
          ['PATCH ' + AWARDS_URL + '/s2']: [() => jsonResponse(200, award(2, 'bartek', 7.5))],
        },
      ),
    );
    await loaded();
    fireEvent.change(screen.getByLabelText('Punkty studenta bartek'), {
      target: { value: '7,5' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz ocenę studenta bartek' }));
    expect(await screen.findByText('Zapisano ocenę studenta bartek: 7,5 pkt.')).toBeTruthy();
    expect(bodyOf(calls(fetchMock, 'PATCH', AWARDS_URL + '/s2')[0])).toEqual({
      overridePoints: 7.5,
    });
    await screen.findByText('Nagroda: 7,5 pkt (nadpisana)');
    expect(onAwardsChanged).toHaveBeenCalledTimes(1);
  });

  it('sends null when the edited value equals the base points', async () => {
    const { fetchMock } = await renderDialog(
      routes([() => jsonResponse(200, [award(2, 'bartek', 7)])], {
        ['PATCH ' + AWARDS_URL + '/s2']: [() => jsonResponse(200, award(2, 'bartek', null))],
      }),
    );
    await loaded();
    fireEvent.change(screen.getByLabelText('Punkty studenta bartek'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz ocenę studenta bartek' }));
    await waitFor(() => expect(calls(fetchMock, 'PATCH', AWARDS_URL + '/s2')).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, 'PATCH', AWARDS_URL + '/s2')[0])).toEqual({
      overridePoints: null,
    });
  });

  it('resets an overridden award to the base value', async () => {
    const { fetchMock, onAwardsChanged } = await renderDialog(
      routes(
        [
          () => jsonResponse(200, [award(2, 'bartek', 7)]),
          () => jsonResponse(200, [award(2, 'bartek', null)]),
        ],
        {
          ['PATCH ' + AWARDS_URL + '/s2']: [() => jsonResponse(200, award(2, 'bartek', null))],
        },
      ),
    );
    await loaded();
    fireEvent.click(
      screen.getByRole('button', { name: 'Przywróć wartość bazową dla studenta bartek' }),
    );
    expect(await screen.findByText('Przywrócono wartość bazową dla bartek: 10 pkt.')).toBeTruthy();
    expect(bodyOf(calls(fetchMock, 'PATCH', AWARDS_URL + '/s2')[0])).toEqual({
      overridePoints: null,
    });
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Przywróć wartość bazową dla studenta bartek' }),
      ).toBeNull(),
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: 'bartek' })),
    );
    expect(onAwardsChanged).toHaveBeenCalledTimes(1);
  });

  it('revokes an award after confirmation', async () => {
    const { fetchMock, onAwardsChanged } = await renderDialog(
      routes([() => jsonResponse(200, [award(1, 'anna', null)]), () => jsonResponse(200, [])], {
        ['DELETE ' + AWARDS_URL + '/s1']: [() => new Response(null, { status: 204 })],
      }),
    );
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: 'Cofnij nagrodę studenta anna' }));
    expect(calls(fetchMock, 'DELETE', AWARDS_URL + '/s1')).toHaveLength(0);
    fireEvent.click(
      screen.getByRole('button', { name: 'Potwierdź cofnięcie nagrody studenta anna' }),
    );
    expect(await screen.findByText('Cofnięto nagrodę studenta anna.')).toBeTruthy();
    expect(calls(fetchMock, 'DELETE', AWARDS_URL + '/s1')).toHaveLength(1);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Cofnij nagrodę studenta anna' })).toBeNull(),
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: 'anna' })),
    );
    expect(onAwardsChanged).toHaveBeenCalledTimes(1);
  });

  it('does not offer point editing for a badge award, only revoking', async () => {
    await renderDialog(
      routes([() => jsonResponse(200, [{ ...award(1, 'anna', null), effectivePoints: null }])]),
      badge,
    );
    await loaded();
    expect(screen.queryByRole('button', { name: 'Zapisz ocenę studenta anna' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Cofnij nagrodę studenta anna' })).toBeTruthy();
  });

  it('keeps the award when revoking is cancelled', async () => {
    const { fetchMock, onAwardsChanged } = await renderDialog(
      routes([() => jsonResponse(200, [award(1, 'anna', null)])]),
    );
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: 'Cofnij nagrodę studenta anna' }));
    expect(screen.getByText('Cofnąć nagrodę studenta anna?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Anuluj cofnięcie nagrody studenta anna' }));

    expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: 'anna' }));
    expect(screen.getByRole('button', { name: 'Cofnij nagrodę studenta anna' })).toBeTruthy();
    expect(screen.getByLabelText('Punkty studenta anna')).toBeTruthy();
    expect(calls(fetchMock, 'DELETE', AWARDS_URL + '/s1')).toHaveLength(0);
    expect(onAwardsChanged).not.toHaveBeenCalled();
  });

  it('shows an inline error for an invalid edited value and sends nothing', async () => {
    const { fetchMock } = await renderDialog(
      routes([() => jsonResponse(200, [award(2, 'bartek', null)])]),
    );
    await loaded();
    const input = screen.getByLabelText('Punkty studenta bartek');
    fireEvent.change(input, { target: { value: '-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz ocenę studenta bartek' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Podaj liczbę punktów, np. 5 lub 2,5.',
    );
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(calls(fetchMock, 'PATCH', AWARDS_URL + '/s2')).toHaveLength(0);

    fireEvent.change(input, { target: { value: '5' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(input.getAttribute('aria-invalid')).toBe('false');
  });

  it('does not submit the bulk award when Enter is pressed in a per-student field', async () => {
    const { fetchMock } = await renderDialog(
      routes([() => jsonResponse(200, [award(2, 'bartek', null)])]),
    );
    await loaded();
    check('anna');
    fireEvent.keyDown(screen.getByLabelText('Punkty studenta bartek'), { key: 'Enter' });
    expect(calls(fetchMock, 'POST', AWARDS_URL)).toHaveLength(0);
    expect(calls(fetchMock, 'PATCH', AWARDS_URL + '/s2')).toHaveLength(0);
  });

  it('shows an error when saving one award fails', async () => {
    await renderDialog(
      routes([() => jsonResponse(200, [award(2, 'bartek', null)])], {
        ['PATCH ' + AWARDS_URL + '/s2']: [
          () => jsonResponse(404, { statusCode: 404, message: 'Activity award not found' }),
        ],
      }),
    );
    await loaded();
    fireEvent.change(screen.getByLabelText('Punkty studenta bartek'), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz ocenę studenta bartek' }));
    expect(
      await screen.findByText(
        'Nagroda lub aktywność nie istnieje. Odśwież okno i spróbuj ponownie.',
      ),
    ).toBeTruthy();
  });
});

describe('ActivityGradingDialog edge cases (SCRUM-146)', () => {
  const report = {
    awardedLogins: ['anna'],
    updatedLogins: [],
    alreadyAwardedLogins: [],
    notInGroupLogins: [],
  };

  it('retries the result fetch after a successful award without submitting it again', async () => {
    const { fetchMock, onAwardsChanged } = await renderDialog(
      routes(
        [
          () => jsonResponse(200, []),
          () => jsonResponse(500, { message: 'Temporary error' }),
          () => jsonResponse(200, [award(1, 'anna', null)]),
        ],
        { ['POST ' + AWARDS_URL]: [() => jsonResponse(200, report)] },
      ),
    );
    await loaded();
    check('anna');
    submit();

    expect(await screen.findByText('Przyznano nagrodę: 1.')).toBeTruthy();
    expect(await screen.findByText(/Nie udało się odświeżyć listy po ocenieniu/)).toBeTruthy();
    expect(screen.queryByText('Brak nagrody')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));

    expect(await screen.findByText('Nagroda: 10 pkt')).toBeTruthy();
    expect(calls(fetchMock, 'GET', AWARDS_URL)).toHaveLength(3);
    expect(calls(fetchMock, 'GET', STUDENTS_URL)).toHaveLength(3);
    expect(calls(fetchMock, 'POST', AWARDS_URL)).toHaveLength(1);
    expect(onAwardsChanged).toHaveBeenCalledTimes(1);
  });

  const largeGroup = Array.from({ length: 501 }, (_, i) => student(i + 1, 'student' + (i + 1)));

  it('submits exactly 500 students selected with Zaznacz wszystkich', async () => {
    const group = largeGroup.slice(0, 500);
    const { fetchMock } = await renderDialog(
      routes(
        [() => jsonResponse(200, [])],
        { ['POST ' + AWARDS_URL]: [() => jsonResponse(200, report)] },
        group,
      ),
    );
    await screen.findByRole('checkbox', { name: 'student500' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Zaznacz wszystkich' }));
    submit();

    expect(await screen.findByText('Przyznano nagrodę: 1.')).toBeTruthy();
    expect(calls(fetchMock, 'POST', AWARDS_URL)).toHaveLength(1);
    expect(bodyOf(calls(fetchMock, 'POST', AWARDS_URL)[0])).toMatchObject({
      studentIds: group.map(({ id }) => id),
    });
  });

  it('blocks Zaznacz wszystkich when the group has 501 students', async () => {
    const { fetchMock } = await renderDialog(routes([() => jsonResponse(200, [])], {}, largeGroup));
    await screen.findByRole('checkbox', { name: 'student501' });
    const all = screen.getByRole('checkbox', { name: 'Zaznacz wszystkich' }) as HTMLInputElement;
    const elements = within(dialog()).getAllByRole<HTMLInputElement>('checkbox', {
      name: /^student\d+$/,
    });
    const limitMessage = 'Możesz zaznaczyć maksymalnie 500 studentów naraz.';

    fireEvent.click(all);
    expect(screen.getByRole('alert').textContent).toBe(limitMessage);
    expect(all.checked).toBe(false);
    expect(elements.some((element) => element.checked)).toBe(false);

    expect(calls(fetchMock, 'POST', AWARDS_URL)).toHaveLength(0);
  });

  it.each([
    { change: 'adds a student', refreshedGroup: largeGroup, canSelect: false },
    { change: 'replaces a selected student', refreshedGroup: largeGroup.slice(1), canSelect: true },
  ])(
    'updates the selection limit when a refresh $change',
    async ({ refreshedGroup, canSelect }) => {
      const { fetchMock } = await renderDialog(
        routes(
          [() => jsonResponse(200, [award(1, 'student1', null)]), () => jsonResponse(200, [])],
          {
            ['GET ' + STUDENTS_URL]: [
              () => jsonResponse(200, largeGroup.slice(0, 500)),
              () => jsonResponse(200, refreshedGroup),
            ],
            ['DELETE ' + AWARDS_URL + '/s1']: [() => new Response(null, { status: 204 })],
          },
        ),
      );
      await screen.findByRole('checkbox', { name: 'student500' });
      fireEvent.click(screen.getByRole('checkbox', { name: 'Zaznacz wszystkich' }));
      fireEvent.click(screen.getByRole('button', { name: 'Cofnij nagrodę studenta student1' }));
      fireEvent.click(
        screen.getByRole('button', { name: 'Potwierdź cofnięcie nagrody studenta student1' }),
      );
      const last = (await screen.findByRole('checkbox', {
        name: 'student501',
      })) as HTMLInputElement;
      await waitFor(() => expect(last.matches(':disabled')).toBe(false));

      fireEvent.click(last);
      expect(last.checked).toBe(canSelect);
      if (canSelect) {
        expect(screen.queryByRole('alert')).toBeNull();
        expect(
          (screen.getByRole('checkbox', { name: 'Zaznacz wszystkich' }) as HTMLInputElement)
            .checked,
        ).toBe(true);
      } else {
        expect(screen.getByRole('alert').textContent).toBe(
          'Możesz zaznaczyć maksymalnie 500 studentów naraz.',
        );
      }
      expect(calls(fetchMock, 'POST', AWARDS_URL)).toHaveLength(0);
    },
  );

  it('clears the limit warning when a selected student leaves during a refresh', async () => {
    const first = award(1, 'student1', 7);
    const reset = award(1, 'student1', null);
    await renderDialog(
      routes(
        [
          () => jsonResponse(200, [first]),
          () => jsonResponse(200, [reset]),
          () => jsonResponse(200, []),
        ],
        {
          ['GET ' + STUDENTS_URL]: [
            () => jsonResponse(200, largeGroup.slice(0, 500)),
            () => jsonResponse(200, largeGroup),
            () =>
              jsonResponse(
                200,
                largeGroup.filter((s) => s.id !== 's2'),
              ),
          ],
          ['PATCH ' + AWARDS_URL + '/s1']: [() => jsonResponse(200, reset)],
          ['DELETE ' + AWARDS_URL + '/s1']: [() => new Response(null, { status: 204 })],
        },
      ),
    );
    fireEvent.click(await screen.findByLabelText('Zaznacz wszystkich'));
    fireEvent.click(screen.getByLabelText('Przywróć wartość bazową dla studenta student1'));
    const last = (await screen.findByLabelText('student501')) as HTMLInputElement;
    await waitFor(() => expect(last.matches(':disabled')).toBe(false));
    fireEvent.click(last);
    expect(screen.getByRole('alert').textContent).toContain('maksymalnie 500');

    fireEvent.click(screen.getByLabelText('Cofnij nagrodę studenta student1'));
    fireEvent.click(screen.getByLabelText('Potwierdź cofnięcie nagrody studenta student1'));
    await waitFor(() => expect(screen.queryByLabelText('student2')).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(last);
    expect(last.checked).toBe(true);
  });

  it('"Zaznacz wszystkich" selects everyone, a second click clears the selection', async () => {
    const { fetchMock } = await renderDialog(routes([() => jsonResponse(200, [])]));
    await loaded();
    const all = screen.getByRole('checkbox', { name: 'Zaznacz wszystkich' }) as HTMLInputElement;
    const boxes = () =>
      students.map(
        (s) => (screen.getByRole('checkbox', { name: s.login }) as HTMLInputElement).checked,
      );

    fireEvent.click(all);
    expect(boxes()).toEqual([true, true, true]);
    expect(all.checked).toBe(true);

    check('bartek');
    expect(all.checked).toBe(false);
    check('bartek');
    expect(all.checked).toBe(true);

    fireEvent.click(all);
    expect(boxes()).toEqual([false, false, false]);
    submit();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Zaznacz co najmniej jednego studenta.',
    );
    check('anna');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(calls(fetchMock, 'POST', AWARDS_URL)).toHaveLength(0);
  });

  it.each([
    [
      'a 400',
      () => jsonResponse(400, { statusCode: 400, message: 'studentIds must contain at most 500' }),
      'Nie udało się przyznać nagrody. Sprawdź wybranych studentów i liczbę punktów.',
    ],
    [
      'a 409',
      () => jsonResponse(409, { statusCode: 409, message: 'Badge awards cannot have points' }),
      'Dla odznaki nie można ustawić punktów.',
    ],
    [
      'a 403',
      () => jsonResponse(403, { statusCode: 403, message: 'Forbidden resource' }),
      'Nie masz uprawnień do oceniania w tej grupie.',
    ],
    [
      'a network error',
      () => Promise.reject(new TypeError('Failed to fetch')),
      'Brak połączenia z serwerem. Spróbuj ponownie później.',
    ],
  ])('keeps the selection and does not notify the page on %s', async (_, handler, message) => {
    const { fetchMock, onAwardsChanged } = await renderDialog(
      routes([() => jsonResponse(200, [])], { ['POST ' + AWARDS_URL]: [handler] }),
    );
    await loaded();
    check('anna');
    submit();

    expect(await screen.findByText(message)).toBeTruthy();
    expect(onAwardsChanged).not.toHaveBeenCalled();
    expect((screen.getByRole('checkbox', { name: 'anna' }) as HTMLInputElement).checked).toBe(true);
    expect(calls(fetchMock, 'GET', AWARDS_URL)).toHaveLength(1);
    expect(
      (within(dialog()).getByRole('button', { name: 'Przyznaj' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('sends one POST on a double click or Enter while the award is being saved', async () => {
    let resolve!: (response: Response) => void;
    const { fetchMock, onAwardsChanged } = await renderDialog(
      routes([() => jsonResponse(200, [])], {
        ['POST ' + AWARDS_URL]: [() => new Promise<Response>((r) => (resolve = r))],
      }),
    );
    await loaded();
    check('anna');
    submit();
    submit();
    fireEvent.keyDown(screen.getByLabelText('Ocena (punkty)'), { key: 'Enter' });
    expect(calls(fetchMock, 'POST', AWARDS_URL)).toHaveLength(1);
    expect(screen.getByRole('checkbox', { name: 'anna' }).closest('fieldset')?.disabled).toBe(true);

    resolve(jsonResponse(200, report));
    expect(await screen.findByText('Przyznano nagrodę: 1.')).toBeTruthy();
    expect(calls(fetchMock, 'POST', AWARDS_URL)).toHaveLength(1);
    expect(onAwardsChanged).toHaveBeenCalledTimes(1);
    expect((screen.getByRole('checkbox', { name: 'anna' }) as HTMLInputElement).checked).toBe(
      false,
    );
  });

  it('submits the bulk award with Enter in the score field', async () => {
    const { fetchMock } = await renderDialog(
      routes([() => jsonResponse(200, [])], {
        ['POST ' + AWARDS_URL]: [() => jsonResponse(200, report)],
      }),
    );
    await loaded();
    check('anna');
    fireEvent.change(screen.getByLabelText('Ocena (punkty)'), { target: { value: '4' } });
    fireEvent.keyDown(screen.getByLabelText('Ocena (punkty)'), { key: 'Enter' });
    await waitFor(() => expect(calls(fetchMock, 'POST', AWARDS_URL)).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, 'POST', AWARDS_URL)[0])).toEqual({
      studentIds: ['s1'],
      overridePoints: 4,
      overwriteExisting: false,
    });
  });

  it('shows a message and blocks "Przyznaj" when the group has no students', async () => {
    await renderDialog(routes([() => jsonResponse(200, [])], {}, []));
    expect(await screen.findByText('W grupie nie ma studentów do ocenienia.')).toBeTruthy();
    expect(
      (within(dialog()).getByRole('button', { name: 'Przyznaj' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('explains that awards of students who left the group are hidden', async () => {
    await renderDialog(
      routes([() => jsonResponse(200, [award(1, 'anna', null), award(9, 'zenon', null)])]),
    );
    await loaded();
    expect(
      screen.getByText(/Część nagród należy do studentów, którzy nie są już w grupie/),
    ).toBeTruthy();
    expect(screen.queryByText('zenon')).toBeNull();
  });
});

describe('ActivityGradingDialog consistency (SCRUM-165)', () => {
  const report = {
    awardedLogins: ['anna'],
    updatedLogins: [],
    alreadyAwardedLogins: [],
    notInGroupLogins: [],
  };
  const invalidMessage = 'Podaj liczbę punktów, np. 5 lub 2,5.';
  const input = (login: string) =>
    screen.getByLabelText('Punkty studenta ' + login) as HTMLInputElement;
  const row = (login: string) =>
    screen.getByRole('checkbox', { name: login }).closest('li') as HTMLElement;

  function revoke(login: string) {
    fireEvent.click(screen.getByRole('button', { name: 'Cofnij nagrodę studenta ' + login }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Potwierdź cofnięcie nagrody studenta ' + login }),
    );
  }

  it.each([
    { kind: 'a valid', draft: '4', invalid: false },
    { kind: 'an invalid', draft: '-1', invalid: true },
  ])(
    'clears $kind draft and its error only for the student whose award is revoked',
    async ({ draft, invalid }) => {
      let annaCurrent: ActivityAwardDto[] = [];
      const bartek = award(2, 'bartek', 8);
      const anna = award(1, 'anna', 7);
      let gets = 0;
      const { fetchMock } = await renderDialog(
        routes(
          [
            () => {
              gets += 1;
              return jsonResponse(200, gets === 1 ? [anna, bartek] : [...annaCurrent, bartek]);
            },
          ],
          {
            ['DELETE ' + AWARDS_URL + '/s1']: [() => new Response(null, { status: 204 })],
            ['POST ' + AWARDS_URL]: [
              () => {
                annaCurrent = [award(1, 'anna', null)];
                return jsonResponse(200, report);
              },
            ],
          },
        ),
      );
      await loaded();

      fireEvent.change(input('anna'), { target: { value: draft } });
      if (invalid) {
        fireEvent.click(screen.getByRole('button', { name: 'Zapisz ocenę studenta anna' }));
      }
      fireEvent.change(input('bartek'), { target: { value: 'abc' } });
      fireEvent.click(screen.getByRole('button', { name: 'Zapisz ocenę studenta bartek' }));
      expect(within(row('anna')).queryAllByRole('alert')).toHaveLength(invalid ? 1 : 0);

      revoke('anna');
      expect(await screen.findByText('Cofnięto nagrodę studenta anna.')).toBeTruthy();
      await waitFor(() => expect(within(row('anna')).getByText('Brak nagrody')).toBeTruthy());
      expect(within(row('anna')).queryByRole('alert')).toBeNull();

      // The other student's draft and error remain.
      expect(input('bartek').value).toBe('abc');
      expect(input('bartek').getAttribute('aria-invalid')).toBe('true');
      expect(within(row('bartek')).getByRole('alert').textContent).toBe(invalidMessage);

      // Awarding anna again shows the new award, without the old draft or error.
      await waitFor(() =>
        expect(
          (screen.getByRole('checkbox', { name: 'anna' }) as HTMLInputElement).matches(':disabled'),
        ).toBe(false),
      );
      check('anna');
      submit();
      expect(await screen.findByText('Nagroda: 10 pkt')).toBeTruthy();
      expect(input('anna').value).toBe('10');
      expect(input('anna').getAttribute('aria-invalid')).toBe('false');
      expect(within(row('anna')).queryByRole('alert')).toBeNull();
      expect(input('bartek').value).toBe('abc');
      expect(calls(fetchMock, 'POST', AWARDS_URL)).toHaveLength(1);
    },
  );

  it('keeps the draft and validation error when revoking fails and returns focus to the row', async () => {
    await renderDialog(
      routes([() => jsonResponse(200, [award(1, 'anna', 7)])], {
        ['DELETE ' + AWARDS_URL + '/s1']: [
          () => jsonResponse(500, { statusCode: 500, message: 'Internal server error' }),
        ],
      }),
    );
    await loaded();
    fireEvent.change(input('anna'), { target: { value: '-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz ocenę studenta anna' }));

    revoke('anna');
    await waitFor(() => expect(screen.queryByText('Cofnąć nagrodę studenta anna?')).toBeNull());
    await waitFor(() => expect(input('anna').matches(':disabled')).toBe(false));

    expect(input('anna').value).toBe('-1');
    expect(input('anna').getAttribute('aria-invalid')).toBe('true');
    expect(within(row('anna')).getByRole('alert').textContent).toBe(invalidMessage);
    expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: 'anna' }));
  });

  it('keeps the reload error visible without misleading rows when retrying fails, and loads on another retry', async () => {
    const failure = () => jsonResponse(500, { statusCode: 500, message: 'Internal server error' });
    const { fetchMock } = await renderDialog(
      routes([() => jsonResponse(200, []), () => jsonResponse(200, [])], {
        ['GET ' + STUDENTS_URL]: [
          () => jsonResponse(200, students),
          failure,
          failure,
          () => jsonResponse(200, students),
        ],
        ['POST ' + AWARDS_URL]: [() => jsonResponse(200, report)],
        ['GET ' + AWARDS_URL]: [
          () => jsonResponse(200, []),
          () => jsonResponse(200, []),
          () => jsonResponse(200, []),
          () => jsonResponse(200, [award(1, 'anna', null)]),
        ],
      }),
    );
    await loaded();
    check('anna');
    submit();

    expect(await screen.findByText(/Nie udało się odświeżyć listy po ocenieniu/)).toBeTruthy();
    expect(screen.getByText('Przyznano nagrodę: 1.')).toBeTruthy();
    expect(screen.queryByText('Brak nagrody')).toBeNull();
    expect(
      (within(dialog()).getByRole('button', { name: 'Przyznaj' }) as HTMLButtonElement).disabled,
    ).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
    await waitFor(() => expect(calls(fetchMock, 'GET', STUDENTS_URL)).toHaveLength(3));
    expect(
      await screen.findByText('Nie udało się pobrać nagród aktywności. Spróbuj ponownie.'),
    ).toBeTruthy();
    expect(screen.getByText('Przyznano nagrodę: 1.')).toBeTruthy();
    expect(screen.queryByText('Brak nagrody')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
    expect(await screen.findByText('Nagroda: 10 pkt')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Spróbuj ponownie' })).toBeNull();
    expect(calls(fetchMock, 'POST', AWARDS_URL)).toHaveLength(1);
  });

  it('moves focus to the visible student row after revoking a badge', async () => {
    await renderDialog(
      routes(
        [
          () => jsonResponse(200, [{ ...award(1, 'anna', null), effectivePoints: null }]),
          () => jsonResponse(200, []),
        ],
        { ['DELETE ' + AWARDS_URL + '/s1']: [() => new Response(null, { status: 204 })] },
      ),
      badge,
    );
    await loaded();
    revoke('anna');
    expect(await screen.findByText('Cofnięto nagrodę studenta anna.')).toBeTruthy();
    await waitFor(() => {
      const checkbox = screen.getByRole('checkbox', { name: 'anna' });
      expect(document.activeElement).toBe(checkbox);
      expect(checkbox.matches(':disabled')).toBe(false);
    });
  });

  it('links the points field to the hint about the current base value', async () => {
    await renderDialog(routes([() => jsonResponse(200, [])]), { ...activity, points: 12.5 });
    await loaded();
    const field = screen.getByLabelText('Ocena (punkty)');
    const describedBy = field.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy as string)?.textContent).toBe(
      'Domyślnie wartość bazowa aktywności (12,5 pkt). Jeśli wpiszesz tę wartość, ocena będzie się zmieniać wraz z wartością bazową.',
    );
  });
});
