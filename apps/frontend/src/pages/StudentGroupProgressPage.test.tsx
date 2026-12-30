// @vitest-environment jsdom
import type { StudentGroupPointsDto, StudentGroupProgressDto } from '@gamification/shared';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { jsonResponse, mockApi, type ApiHandler } from '../test/api';
import { polyfillDialog } from '../test/dialog';
import { StudentGroupProgressPage } from './StudentGroupProgressPage';

const novice = { name: 'Nowicjusz', minPoints: 0, didacticDescription: null };
const adept = { name: 'Adept', minPoints: 50, didacticDescription: 'Zna podstawy' };
const master = { name: 'Mistrz', minPoints: 100, didacticDescription: 'Zna cały materiał' };

const progress: StudentGroupProgressDto = {
  pointsTotal: 62.5,
  currentRank: adept,
  nextRank: master,
  pointsToNextRank: 37.5,
  ranks: [novice, adept, master],
  leaderboard: [
    {
      position: 1,
      displayName: 'Sowa',
      avatarId: 'owl',
      pointsTotal: 120,
      rankName: 'Mistrz',
      isMe: false,
    },
    {
      position: 2,
      displayName: 'Student #2',
      avatarId: null,
      pointsTotal: 62.5,
      rankName: 'Adept',
      isMe: true,
    },
    {
      position: 3,
      displayName: 'Student #1',
      avatarId: null,
      pointsTotal: -1,
      rankName: null,
      isMe: false,
    },
  ],
};

const points: StudentGroupPointsDto[] = [
  {
    groupId: 'g1',
    groupName: 'Bazy danych – gr. 1',
    courseId: 'c1',
    courseName: 'Bazy danych',
    courseCode: null,
    semester: null,
    lecturerLogin: 'lecturer1',
    assignedAt: '2026-10-01T10:00:00.000Z',
    pointsTotal: 62.5,
    transactions: [
      {
        id: 'tx-1',
        amount: 60,
        comment: 'Kolokwium',
        awardedBy: 'l1',
        awardedByLogin: 'lecturer1',
        createdAt: '2026-11-20T12:00:00.000Z',
      },
      {
        id: 'tx-2',
        amount: 2.5,
        comment: null,
        awardedBy: 'l1',
        awardedByLogin: 'lecturer1',
        createdAt: '2026-12-01T12:00:00.000Z',
      },
    ],
  },
];

function error(status: number): ApiHandler {
  return () => jsonResponse(status, { statusCode: status, message: 'English text' });
}

function renderPage(
  handlers: ApiHandler[],
  pointsHandlers: ApiHandler[] = [() => jsonResponse(200, points)],
  groupId = 'g1',
) {
  mockApi({
    [`GET /api/student/groups/${groupId}/progress`]: handlers,
    'GET /api/student/points': pointsHandlers,
  });
  render(
    <MemoryRouter>
      <StudentGroupProgressPage groupId={groupId} />
    </MemoryRouter>,
  );
}

function ok(changes: Partial<StudentGroupProgressDto> = {}): ApiHandler[] {
  return [() => jsonResponse(200, { ...progress, ...changes })];
}

beforeAll(() => {
  polyfillDialog();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('StudentGroupProgressPage', () => {
  it('shows the group, points, position and progress to the next rank', async () => {
    renderPage(ok());
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Bazy danych – gr. 1' }),
    ).toBeTruthy();
    const summary = within(await screen.findByRole('region', { name: 'Twój postęp' }));
    expect(summary.getByText('62,5 pkt')).toBeTruthy();
    expect(summary.getByText('Adept')).toBeTruthy();
    expect(summary.getByText('2 z 3')).toBeTruthy();
    const bar = summary.getByRole('progressbar', { name: 'Postęp do kolejnej rangi' });
    expect(bar.getAttribute('aria-valuenow')).toBe('25');
    expect(bar.getAttribute('aria-valuetext')).toBe('Brakuje 37,5 pkt do rangi „Mistrz”.');
  });

  it('lists all ranks with their status and description', async () => {
    renderPage(ok());
    const ranks = within(await screen.findByRole('region', { name: 'Rangi (3)' }));
    expect(ranks.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Nowicjuszod 0 pkt · Zdobyta',
      'Adeptod 50 pkt · AktualnaZna podstawy',
      'Mistrzod 100 pkt · NastępnaZna cały materiał',
    ]);
  });

  it('shows the leaderboard in API order and highlights only the own row', async () => {
    renderPage(ok());
    const table = within(await screen.findByRole('table', { name: 'Ranking grupy' }));
    const rows = table.getAllByRole('row').slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      '1SowaMistrz120',
      '2Student #2TyAdept62,5',
      '3Student #1-1',
    ]);
    expect(rows.map((row) => row.getAttribute('aria-current'))).toEqual([null, 'true', null]);
    expect(rows.map((row) => row.classList.contains('leaderboard__row--me'))).toEqual([
      false,
      true,
      false,
    ]);
    expect(rows[0].querySelector('svg[viewBox="0 0 48 48"]')).toBeTruthy();
    expect(screen.getByText(/Inni widzą Cię jako „Student #2”/)).toBeTruthy();
  });

  it('shows an empty bar without a scale below a first rank at 0', async () => {
    renderPage(ok({ pointsTotal: -5, currentRank: null, nextRank: novice, pointsToNextRank: 5 }));
    const bar = await screen.findByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('0');
    expect(bar.getAttribute('aria-valuetext')).toBe('Brakuje 5 pkt do rangi „Nowicjusz”.');
    expect(document.querySelector('.progress-summary__scale')).toBeNull();
  });

  it('hides the bar once the highest rank is reached', async () => {
    renderPage(
      ok({ pointsTotal: 120, currentRank: master, nextRank: null, pointsToNextRank: null }),
    );
    expect(await screen.findByText('Masz najwyższą rangę w tej grupie.')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('keeps the leaderboard when the group has no ranks', async () => {
    renderPage(
      ok({
        currentRank: null,
        nextRank: null,
        pointsToNextRank: null,
        ranks: [],
        leaderboard: progress.leaderboard.map((entry) => ({ ...entry, rankName: null })),
      }),
    );
    expect(await screen.findByText('Brak rang w grupie')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText('Masz najwyższą rangę w tej grupie.')).toBeNull();
    const table = within(screen.getByRole('table', { name: 'Ranking grupy' }));
    expect(table.getAllByRole('row').map((row) => row.textContent)).toEqual([
      'MiejsceStudentPunkty',
      '1Sowa120',
      '2Student #2Ty62,5',
      '3Student #1-1',
    ]);
  });

  it.each([400, 403, 404])('explains a %i without a retry and links back', async (status) => {
    renderPage([error(status)]);
    expect(await screen.findByRole('heading', { name: 'Brak dostępu do rankingu' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Wróć do listy grup' }).getAttribute('href')).toBe(
      '/student',
    );
    expect(screen.queryByRole('button', { name: 'Spróbuj ponownie' })).toBeNull();
  });

  it('retries after a server error', async () => {
    renderPage([error(500), ...ok()]);
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Nie udało się wczytać rankingu. Spróbuj ponownie.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
    expect(await screen.findByRole('table', { name: 'Ranking grupy' })).toBeTruthy();
  });

  it('opens the points history, newest first', async () => {
    renderPage(ok());
    fireEvent.click(await screen.findByRole('button', { name: 'Historia punktów' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Historia punktów' }));
    expect(dialog.getByText('Bazy danych – gr. 1 · Suma: 62,5 pkt')).toBeTruthy();
    const items = within(
      dialog.getByRole('list', { name: 'Historia punktów w grupie Bazy danych – gr. 1' }),
    ).getAllByRole('listitem');
    expect(items.map((item) => item.querySelector('.points-history__amount')?.textContent)).toEqual(
      ['+2,5', '+60'],
    );
    expect(within(items[1]).getByText('Kolokwium')).toBeTruthy();

    fireEvent.click(dialog.getByRole('button', { name: 'Zamknij' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  // By entry count, not by the total: +5 and -5 still has history.
  it.each([
    ['hides', 0],
    ['shows', 2],
  ])('%s the history button with a zero total and %i entries', async (_verb, count) => {
    const [group] = points;
    const transactions = [5, -5]
      .slice(0, count)
      .map((amount, i) => ({ ...group.transactions[0], id: `tx-${i}`, amount }));
    renderPage(ok({ pointsTotal: 0 }), [
      () => jsonResponse(200, [{ ...group, pointsTotal: 0, transactions }]),
    ]);
    await screen.findByRole('heading', { level: 1, name: group.groupName });
    await screen.findByRole('table', { name: 'Ranking grupy' });
    expect(screen.queryAllByRole('button', { name: 'Historia punktów' })).toHaveLength(
      count ? 1 : 0,
    );
  });

  it('finds the group when the address has its id in capital letters', async () => {
    renderPage(ok(), undefined, 'G1');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Bazy danych – gr. 1' }),
    ).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Historia punktów' })).toBeTruthy();
  });

  it('keeps the history available when the ranking fails', async () => {
    renderPage([error(500)]);
    expect((await screen.findByRole('alert')).textContent).toContain('rankingu');
    fireEvent.click(await screen.findByRole('button', { name: 'Historia punktów' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Historia punktów' }));
    expect(dialog.getByText('Bazy danych – gr. 1 · Suma: 62,5 pkt')).toBeTruthy();
  });

  it('reloads the history together with the ranking, so both show the same total', async () => {
    renderPage(
      [error(500), ...ok()],
      [
        () => jsonResponse(200, [{ ...points[0], pointsTotal: 60 }]),
        () => jsonResponse(200, points),
      ],
    );
    await screen.findByRole('button', { name: 'Historia punktów' });
    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));

    const summary = within(await screen.findByRole('region', { name: 'Twój postęp' }));
    expect(summary.getByText('62,5 pkt')).toBeTruthy();
    fireEvent.click(await summary.findByRole('button', { name: 'Historia punktów' }));
    expect(screen.getByText('Bazy danych – gr. 1 · Suma: 62,5 pkt')).toBeTruthy();
  });

  it('shows one retry for everything when both requests fail', async () => {
    renderPage([error(500), ...ok()], [error(500), () => jsonResponse(200, points)]);
    await screen.findByRole('alert');
    expect(screen.queryByRole('button', { name: 'Historia punktów' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));

    expect(await screen.findByRole('table', { name: 'Ranking grupy' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Historia punktów' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('works without the group name and history when they fail, and can retry them', async () => {
    renderPage(ok(), [error(500), () => jsonResponse(200, points)]);
    expect(await screen.findByRole('table', { name: 'Ranking grupy' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Ranking i rangi' })).toBeTruthy();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Nie udało się wczytać historii punktów.');

    fireEvent.click(within(alert).getByRole('button', { name: 'Spróbuj ponownie' }));
    expect(await screen.findByRole('button', { name: 'Historia punktów' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Bazy danych – gr. 1' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
