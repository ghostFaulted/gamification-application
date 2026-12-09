// @vitest-environment jsdom
import type { GroupCatalogItemDto, StudentGroupPointsDto } from '@gamification/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { jsonResponse, mockApi, type ApiHandler } from '../test/api';
import { polyfillDialog } from '../test/dialog';
import { StudentGroupsPage } from './StudentGroupsPage';

const po1: GroupCatalogItemDto = {
  id: '6f1c2b8e-3d4a-4c5b-9e6f-7a8b9c0d1e2f',
  courseId: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
  courseName: 'Programowanie obiektowe',
  courseCode: 'PO',
  name: 'Programowanie obiektowe – gr. 1',
  semester: 'zimowy 2026/2027',
  lecturerLogin: 'lecturer1',
};

const po2: GroupCatalogItemDto = {
  ...po1,
  id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
  name: 'Programowanie obiektowe – gr. 2',
  lecturerLogin: 'lecturer2',
};

const bd: GroupCatalogItemDto = {
  id: 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff',
  courseId: '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e',
  courseName: 'Bazy danych',
  courseCode: null,
  name: 'Bazy danych – gr. 1',
  semester: null,
  lecturerLogin: 'lecturer3',
};

const myPo1: StudentGroupPointsDto = {
  groupId: po1.id,
  groupName: po1.name,
  courseId: po1.courseId,
  courseName: po1.courseName,
  courseCode: po1.courseCode,
  semester: po1.semester,
  lecturerLogin: po1.lecturerLogin,
  assignedAt: '2026-10-01T10:00:00.000Z',
  pointsTotal: 4,
  transactions: [
    {
      id: 'tx-1',
      amount: 5,
      comment: 'Aktywność na zajęciach',
      awardedBy: 'lecturer-id',
      awardedByLogin: 'lecturer1',
      createdAt: '2026-11-20T12:00:00.000Z',
    },
    {
      id: 'tx-2',
      amount: -1,
      comment: null,
      awardedBy: 'lecturer-id',
      awardedByLogin: 'lecturer1',
      createdAt: '2026-12-01T12:00:00.000Z',
    },
  ],
};

const myBd: StudentGroupPointsDto = {
  ...myPo1,
  groupId: bd.id,
  groupName: bd.name,
  courseId: bd.courseId,
  courseName: bd.courseName,
  courseCode: null,
  semester: null,
  lecturerLogin: bd.lecturerLogin,
  pointsTotal: 0,
  transactions: [],
};

/** Catalog and points responses; points default to "not in any group". */
function stubStudentPage(
  points: ApiHandler[] = [() => jsonResponse(200, [])],
  catalog = [po1, po2, bd],
) {
  return mockApi({
    'GET /api/groups/catalog': [() => jsonResponse(200, catalog)],
    'GET /api/student/points': points,
  });
}

function groupCard(name: string): HTMLElement {
  const card = screen.getByText(name).closest('li');
  if (!card) throw new Error(`Missing card for ${name}`);
  return card;
}

beforeAll(() => {
  polyfillDialog();
});

function renderPage() {
  return render(
    <MemoryRouter>
      <StudentGroupsPage />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('StudentGroupsPage', () => {
  it('shows the empty state when there are no groups', async () => {
    stubStudentPage(undefined, []);
    renderPage();

    expect(screen.getByRole('status').textContent).toBe('Ładowanie grup…');
    expect(await screen.findByRole('heading', { name: 'Brak grup' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Brak grup');
    expect(screen.getByRole('heading', { level: 1, name: 'Grupy zajęciowe' })).toBeTruthy();
    expect(screen.getByText('Nie utworzono jeszcze żadnych grup zajęciowych.')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByText(/dołącz/i)).toBeNull();
  });

  it('lists groups grouped by course, with the lecturer and without the roster', async () => {
    stubStudentPage();
    renderPage();

    expect((await screen.findByRole('status')).textContent).toBe('3 grupy zajęciowe');
    expect(screen.getByRole('heading', { level: 1, name: 'Grupy zajęciowe' })).toBeTruthy();

    const poSection = screen
      .getByRole('heading', { name: 'Programowanie obiektowe (PO)' })
      .closest('section');
    if (!poSection) throw new Error('Missing PO section');
    const po = within(poSection);
    expect(po.getByText(po1.name)).toBeTruthy();
    expect(po.getByText(po2.name)).toBeTruthy();
    expect(po.getByText('zimowy 2026/2027 · Prowadzący: lecturer1')).toBeTruthy();
    expect(po.getByText('zimowy 2026/2027 · Prowadzący: lecturer2')).toBeTruthy();

    const bdSection = screen.getByRole('heading', { name: 'Bazy danych' }).closest('section');
    if (!bdSection) throw new Error('Missing BD section');
    expect(within(bdSection).getByText(bd.name)).toBeTruthy();
    expect(within(bdSection).getByText('Prowadzący: lecturer3')).toBeTruthy();

    expect(screen.queryByText(/studentów/i)).toBeNull();
    expect(screen.queryByText(/skład/i)).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button', { name: /dołącz/i })).toBeNull();
  });

  it('lets the user retry after a failed load', async () => {
    mockApi({
      'GET /api/groups/catalog': [
        () => jsonResponse(500, { statusCode: 500, message: 'Internal server error' }),
        () => jsonResponse(200, [bd]),
      ],
      'GET /api/student/points': [() => jsonResponse(200, [])],
    });
    renderPage();

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Nie udało się pobrać listy grup. Spróbuj ponownie.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));

    expect(await screen.findByText(bd.name)).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('1 grupa zajęciowa');
  });

  it.each([
    [2, '2 grupy zajęciowe'],
    [5, '5 grup zajęciowych'],
    [12, '12 grup zajęciowych'],
    [22, '22 grupy zajęciowe'],
  ])('announces %i groups as "%s"', async (count, label) => {
    const groups = Array.from({ length: count }, (_, i) => ({
      ...bd,
      id: `group-${i}`,
      name: `Bazy danych – gr. ${i + 1}`,
    }));
    stubStudentPage(undefined, groups);
    renderPage();

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(label));
    expect(screen.getAllByRole('listitem')).toHaveLength(count);
  });

  it('shows the session message when the catalog answers 401', async () => {
    mockApi({
      'GET /api/groups/catalog': [
        () => jsonResponse(401, { statusCode: 401, message: 'Unauthorized' }),
      ],
      'GET /api/student/points': [() => jsonResponse(200, [])],
    });
    renderPage();

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Sesja wygasła. Zaloguj się ponownie.',
    );
    expect(screen.queryByRole('heading', { name: 'Brak grup' })).toBeNull();
  });

  it('shows the connection error when the network request fails', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      throw new TypeError('Failed to fetch');
    });
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Brak połączenia z serwerem. Spróbuj ponownie później.',
    );
    expect(screen.getByRole('button', { name: 'Spróbuj ponownie' })).toBeTruthy();
  });

  it('reads the catalog and the student points once each and sends no other requests', async () => {
    const fetchMock = stubStudentPage(undefined, [po1, bd]);
    renderPage();

    expect(await screen.findByText(bd.name)).toBeTruthy();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const calls = fetchMock.mock.calls
      .map((call) => `${call[1]?.method ?? 'GET'} ${String(call[0])}`)
      .sort();
    expect(calls).toEqual(['GET /api/groups/catalog', 'GET /api/student/points']);
  });

  describe('own points on group cards (SCRUM-126)', () => {
    it('shows a light placeholder on the cards while the points load', async () => {
      let resolvePoints: (response: Response) => void = () => undefined;
      stubStudentPage([() => new Promise<Response>((resolve) => (resolvePoints = resolve))]);
      renderPage();

      expect(await screen.findByText(po1.name)).toBeTruthy();
      expect(document.querySelectorAll('.student-groups__points-placeholder')).toHaveLength(3);
      expect(screen.queryByText(/^Suma:/)).toBeNull();

      resolvePoints(jsonResponse(200, [myPo1]));
      expect(await screen.findByText('Suma: 4 pkt')).toBeTruthy();
      expect(document.querySelectorAll('.student-groups__points-placeholder')).toHaveLength(0);
    });

    it('shows the total and a "Historia" button only on groups the student belongs to', async () => {
      stubStudentPage([() => jsonResponse(200, [myPo1, myBd])]);
      renderPage();

      await screen.findByText('Suma: 4 pkt');
      const po1Card = within(groupCard(po1.name));
      expect(po1Card.getByText('Suma: 4 pkt')).toBeTruthy();
      expect(
        po1Card.getByRole('button', { name: `Historia punktów w grupie ${po1.name}` }).textContent,
      ).toBe('Historia');

      // Enrolled, but no history entries yet: the total only, no "Historia" button.
      const bdCard = within(groupCard(bd.name));
      expect(bdCard.getByText('Suma: 0 pkt')).toBeTruthy();
      expect(bdCard.queryByRole('button')).toBeNull();

      const po2Card = within(groupCard(po2.name));
      expect(po2Card.queryByText(/^Suma:/)).toBeNull();
      expect(po2Card.queryByRole('button')).toBeNull();
      expect(po2Card.queryByText(/pkt/)).toBeNull();
    });

    it('opens the history dialog of the chosen group, newest first', async () => {
      stubStudentPage([() => jsonResponse(200, [myPo1, myBd])]);
      renderPage();

      fireEvent.click(
        await screen.findByRole('button', { name: `Historia punktów w grupie ${po1.name}` }),
      );

      const dialog = within(screen.getByRole('dialog', { name: 'Historia punktów' }));
      expect(dialog.getByText(`${po1.name} · Suma: 4 pkt`)).toBeTruthy();
      const items = within(
        dialog.getByRole('list', { name: `Historia punktów w grupie ${po1.name}` }),
      ).getAllByRole('listitem');
      expect(
        items.map((item) => item.querySelector('.points-history__amount')?.textContent),
      ).toEqual(['-1', '+5']);
      expect(within(items[1]).getByText('Komentarz:')).toBeTruthy();
      expect(within(items[1]).getByText('Aktywność na zajęciach')).toBeTruthy();
      expect(within(items[0]).queryByText('Komentarz:')).toBeNull();
      expect(items[0].textContent).toContain('Przyznał(a): lecturer1');

      fireEvent.click(dialog.getByRole('button', { name: 'Zamknij' }));
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('shows "Historia" when the entries of a group net to 0', async () => {
      const netZero: StudentGroupPointsDto = {
        ...myBd,
        pointsTotal: 0,
        transactions: [
          { ...myPo1.transactions[0], id: 'tx-plus', amount: 5 },
          { ...myPo1.transactions[1], id: 'tx-minus', amount: -5 },
        ],
      };
      stubStudentPage([() => jsonResponse(200, [netZero])]);
      renderPage();

      await screen.findByText('Suma: 0 pkt');
      const bdCard = within(groupCard(bd.name));
      expect(bdCard.getByText('Suma: 0 pkt')).toBeTruthy();
      fireEvent.click(bdCard.getByRole('button', { name: `Historia punktów w grupie ${bd.name}` }));

      const dialog = within(screen.getByRole('dialog', { name: 'Historia punktów' }));
      expect(dialog.getByText(`${bd.name} · Suma: 0 pkt`)).toBeTruthy();
      const items = within(dialog.getByRole('list')).getAllByRole('listitem');
      expect(
        items.map((item) => item.querySelector('.points-history__amount')?.textContent),
      ).toEqual(['-5', '+5']);
    });

    it('keeps the catalog when the points fail and retries only the points', async () => {
      const fetchMock = stubStudentPage([
        () => jsonResponse(500, { statusCode: 500, message: 'Internal server error' }),
        () => jsonResponse(200, [myPo1]),
      ]);
      renderPage();

      expect(await screen.findByText(po1.name)).toBeTruthy();
      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toBe('Nie udało się wczytać Twoich punktów. Spróbuj ponownie.');
      expect(screen.getByText(po2.name)).toBeTruthy();
      expect(screen.getByText(bd.name)).toBeTruthy();
      expect(screen.queryByText(/^Suma:/)).toBeNull();
      expect(screen.queryByRole('button', { name: /Historia/ })).toBeNull();
      expect(document.querySelectorAll('.student-groups__points-placeholder')).toHaveLength(0);

      fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
      expect(await screen.findByText('Suma: 4 pkt')).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
      const pointsCalls = fetchMock.mock.calls.filter(
        (call) => String(call[0]) === '/api/student/points',
      );
      const catalogCalls = fetchMock.mock.calls.filter(
        (call) => String(call[0]) === '/api/groups/catalog',
      );
      expect(pointsCalls).toHaveLength(2);
      expect(catalogCalls).toHaveLength(1);
    });

    it('cancels the points request when the page closes', async () => {
      let pointsSignal: AbortSignal | undefined;
      const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
        if (String(input) === '/api/student/points') {
          pointsSignal = init?.signal ?? undefined;
          return new Promise<Response>(() => undefined);
        }
        return jsonResponse(200, [po1]);
      });
      vi.stubGlobal('fetch', fetchMock);
      const { unmount } = renderPage();

      await waitFor(() => expect(pointsSignal).toBeDefined());
      expect(pointsSignal?.aborted).toBe(false);
      unmount();
      expect(pointsSignal?.aborted).toBe(true);
    });
  });
});
