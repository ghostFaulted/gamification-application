// @vitest-environment jsdom
import type { GroupStudentPointsDto, PointTransactionHistoryItem } from '@gamification/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { jsonResponse, mockApi } from '../test/api';
import { polyfillDialog } from '../test/dialog';
import {
  MyPointsHistoryDialog,
  StudentPointsHistoryDialog,
  type StudentPointsHistoryView,
} from './StudentPointsHistoryDialog';

const GROUP_ID = '6f1c2b8e-3d4a-4c5b-9e6f-7a8b9c0d1e2f';
const POINTS_URL = `/api/groups/${GROUP_ID}/points`;
const STUDENT = { id: 'id-1', login: 's500001' };

const entry: GroupStudentPointsDto = {
  studentId: STUDENT.id,
  login: STUDENT.login,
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
      amount: -1.5,
      comment: null,
      awardedBy: null,
      awardedByLogin: null,
      createdAt: '2026-12-01T12:00:00.000Z',
    },
    {
      id: 'tx-3',
      amount: 0.5,
      comment: 'Korekta',
      awardedBy: 'lecturer-id',
      awardedByLogin: 'lecturer1',
      createdAt: '2026-11-25T12:00:00.000Z',
    },
  ],
};

const other: GroupStudentPointsDto = {
  studentId: 'id-2',
  login: 's500002',
  pointsTotal: 99,
  transactions: [
    {
      id: 'tx-other',
      amount: 99,
      comment: 'Cudzy wpis',
      awardedBy: 'lecturer-id',
      awardedByLogin: 'lecturer1',
      createdAt: '2026-11-21T12:00:00.000Z',
    },
  ],
};

beforeAll(() => {
  polyfillDialog();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderDialog(initialView: StudentPointsHistoryView, onClose = vi.fn()) {
  render(
    <StudentPointsHistoryDialog
      groupId={GROUP_ID}
      student={STUDENT}
      initialView={initialView}
      onClose={onClose}
    />,
  );
  return onClose;
}

const amountOf = (item: HTMLElement) => within(item).getByText(/^[+-]\d+(?:,\d+)?$/).textContent;

const readyView = (studentEntry: GroupStudentPointsDto | null): StudentPointsHistoryView => ({
  status: 'ready',
  entry: studentEntry,
});

describe('StudentPointsHistoryDialog', () => {
  it('shows only this student’s transactions, newest first, without a loading state', () => {
    const fetchMock = mockApi({ [`GET ${POINTS_URL}`]: [() => jsonResponse(200, [other, entry])] });
    renderDialog(readyView(entry));

    expect(screen.getByRole('dialog', { name: 'Historia punktów' })).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('Student: s500001 · Suma: 4 pkt')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();

    const list = screen.getByRole('list', { name: 'Historia punktów studenta s500001' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map(amountOf)).toEqual(['-1,5', '+0,5', '+5']);
    expect(screen.queryByText('Cudzy wpis')).toBeNull();
  });

  it('shows date and author of each transaction, with a "Komentarz:" label and inline comment only for entries with a comment', () => {
    renderDialog(readyView(entry));

    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    // Newest first: tx-2 (no comment), tx-3 ("Korekta"), tx-1 ("Aktywność na zajęciach").
    expect(items[0].textContent).toMatch(/^-1,501\.12\.2026.*Konto prowadzącego usunięte$/);
    expect(items[1].textContent).toMatch(
      /^\+0,525\.11\.2026.*Przyznał\(a\): lecturer1Komentarz:Korekta$/,
    );
    expect(within(items[0]).queryByText('Komentarz:')).toBeNull();
    expect(within(items[1]).getByText('Komentarz:')).toBeTruthy();
    expect(within(items[1]).getByText('Korekta')).toBeTruthy();
    expect(within(items[2]).getByText('Komentarz:')).toBeTruthy();
    expect(within(items[2]).getByText('Aktywność na zajęciach')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Komentarz/ })).toBeNull();
    expect(items[2].querySelector('time')?.getAttribute('datetime')).toBe(
      '2026-11-20T12:00:00.000Z',
    );
    expect(items[0].querySelector('.points-history__amount--negative')).toBeTruthy();
    expect(items[1].querySelector('.points-history__amount--negative')).toBeNull();
  });

  it('keeps the API order for transactions with the same timestamp, newest last-awarded first', () => {
    const createdAt = '2026-12-01T12:00:00.000Z';
    const tied: GroupStudentPointsDto = {
      ...entry,
      transactions: [
        { ...entry.transactions[0], id: 'a', amount: 1, createdAt },
        { ...entry.transactions[0], id: 'b', amount: 2, createdAt },
      ],
    };
    renderDialog(readyView(tied));

    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items.map(amountOf)).toEqual(['+2', '+1']);
  });

  it('shows an empty state when the student has no transactions', () => {
    renderDialog(readyView({ ...entry, pointsTotal: 0, transactions: [] }));

    expect(screen.getByText('Brak przyznanych punktów.')).toBeTruthy();
    expect(screen.getByText('Student: s500001 · Suma: 0 pkt')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('shows an empty state when the student is missing from the response', () => {
    renderDialog(readyView(null));

    expect(screen.getByText('Brak przyznanych punktów.')).toBeTruthy();
  });

  it('opens on an error and retries on demand', async () => {
    const fetchMock = mockApi({
      [`GET ${POINTS_URL}`]: [() => jsonResponse(200, [entry])],
    });
    renderDialog({
      status: 'error',
      message: 'Nie udało się wczytać historii punktów. Spróbuj ponownie.',
    });

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('Nie udało się wczytać historii punktów. Spróbuj ponownie.');
    expect(screen.queryByRole('list')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
    expect(screen.getByRole('status').textContent).toContain('Ładowanie historii');
    expect(await screen.findByRole('list')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('maps a retried 403 to a permission message', async () => {
    mockApi({ [`GET ${POINTS_URL}`]: [() => jsonResponse(403, { message: 'Forbidden' })] });
    renderDialog({
      status: 'error',
      message: 'Nie udało się wczytać historii punktów. Spróbuj ponownie.',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Nie masz uprawnień do historii punktów w tej grupie.',
    );
  });

  it('closes with the close button, Escape and the backdrop, with no cancel button', () => {
    const onClose = renderDialog(readyView(entry));

    expect(screen.queryByRole('button', { name: 'Anuluj' })).toBeNull();
    const dialog = screen.getByRole('dialog', { name: 'Historia punktów' });

    fireEvent.click(screen.getByRole('button', { name: 'Zamknij' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('focuses the close button when it opens', async () => {
    renderDialog(readyView(entry));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Zamknij' })),
    );
  });

  describe('MyPointsHistoryDialog (student, SCRUM-126)', () => {
    const group = {
      groupName: 'Programowanie obiektowe – gr. 1',
      pointsTotal: 0,
      transactions: [],
    };

    it('shows the group name, the total and "Brak przyznanych punktów." without entries', () => {
      const fetchMock = mockApi({});
      render(<MyPointsHistoryDialog group={group} onClose={vi.fn()} />);

      expect(screen.getByRole('dialog', { name: 'Historia punktów' })).toBeTruthy();
      expect(screen.getByText(`${group.groupName} · Suma: 0 pkt`)).toBeTruthy();
      expect(screen.getByText('Brak przyznanych punktów.')).toBeTruthy();
      expect(screen.queryByRole('list')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Spróbuj ponownie' })).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('renders the transactions it is given, newest first, without any request', () => {
      const fetchMock = mockApi({});
      render(
        <MyPointsHistoryDialog
          group={{ ...group, pointsTotal: 4, transactions: entry.transactions }}
          onClose={vi.fn()}
        />,
      );

      expect(screen.getByText(`${group.groupName} · Suma: 4 pkt`)).toBeTruthy();
      const items = within(
        screen.getByRole('list', { name: `Historia punktów w grupie ${group.groupName}` }),
      ).getAllByRole('listitem');
      expect(items.map(amountOf)).toEqual(['-1,5', '+0,5', '+5']);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('activity awards and badges (SCRUM-172)', () => {
    const base = {
      comment: null,
      awardedBy: 'lecturer-id',
      awardedByLogin: 'lecturer1',
    };
    const transactions: PointTransactionHistoryItem[] = [
      {
        ...base,
        id: 'manual',
        source: 'manual',
        amount: 3,
        comment: 'Aktywny udział',
        activityId: null,
        activityName: null,
        badgeName: null,
        createdAt: '2026-12-04T12:00:00.000Z',
      },
      {
        ...base,
        id: 'activity',
        source: 'activity',
        amount: 7.5,
        activityId: 'a1',
        activityName: 'Kolokwium',
        badgeName: null,
        createdAt: '2026-12-03T12:00:00.000Z',
      },
      {
        ...base,
        id: 'badge',
        source: 'activity',
        amount: 0,
        activityId: 'a2',
        activityName: 'Pierwsze zajęcia',
        badgeName: 'Pionier',
        createdAt: '2026-12-02T12:00:00.000Z',
      },
      {
        ...base,
        id: 'zero',
        source: 'activity',
        amount: 0,
        activityId: 'a3',
        activityName: 'Wejściówka',
        badgeName: null,
        createdAt: '2026-12-01T12:00:00.000Z',
      },
    ];

    function show(viewer: 'lecturer' | 'student', rows: PointTransactionHistoryItem[]) {
      if (viewer === 'lecturer') {
        renderDialog(readyView({ ...entry, pointsTotal: 10.5, transactions: rows }));
      } else {
        render(
          <MyPointsHistoryDialog
            group={{ groupName: 'Grupa 1', pointsTotal: 10.5, transactions: rows }}
            onClose={vi.fn()}
          />,
        );
      }
      return within(screen.getByRole('list')).getAllByRole('listitem');
    }

    it.each(['lecturer', 'student'] as const)(
      'shows activity names and badges without a zero amount to the %s',
      (viewer) => {
        const items = show(viewer, transactions);
        expect(items).toHaveLength(4);

        expect(within(items[0]).getByText('Aktywny udział')).toBeTruthy();
        expect(amountOf(items[0])).toBe('+3');

        expect(items[1].textContent).toMatch(
          /^\+7,503\.12\.2026.*Przyznał\(a\): lecturer1Komentarz:Kolokwium$/,
        );

        expect(items[2].textContent).toMatch(
          /^02\.12\.2026.*Przyznał\(a\): lecturer1Komentarz:Odznaka: Pionier$/,
        );
        expect(items[2].querySelector('.points-history__amount')).toBeNull();

        // A points activity worth zero is not a badge and keeps its amount.
        expect(within(items[3]).getByText('0')).toBeTruthy();
        expect(within(items[3]).getByText('Wejściówka')).toBeTruthy();
      },
    );

    it.each(['lecturer', 'student'] as const)(
      'falls back to the activity name when a badge name is missing for the %s',
      (viewer) => {
        const items = show(viewer, [
          { ...transactions[2], badgeName: null },
          {
            ...transactions[1],
            id: 'unnamed',
            activityName: null,
            createdAt: '2026-11-30T12:00:00.000Z',
          },
        ]);
        expect(within(items[0]).getByText('Pierwsze zajęcia')).toBeTruthy();
        expect(within(items[1]).queryByText('Komentarz:')).toBeNull();
        expect(amountOf(items[1])).toBe('+7,5');
      },
    );
  });
});
