// @vitest-environment jsdom
import type { GroupStudentPointsDto } from '@gamification/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { jsonResponse, mockApi } from '../test/api';
import { polyfillDialog } from '../test/dialog';
import { StudentPointsHistoryDialog } from './StudentPointsHistoryDialog';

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

function renderDialog(onClose = vi.fn()) {
  render(<StudentPointsHistoryDialog groupId={GROUP_ID} student={STUDENT} onClose={onClose} />);
  return onClose;
}

describe('StudentPointsHistoryDialog', () => {
  it('shows a loading state, then only this student’s transactions, newest first', async () => {
    const fetchMock = mockApi({ [`GET ${POINTS_URL}`]: [() => jsonResponse(200, [other, entry])] });
    renderDialog();

    expect(screen.getByRole('dialog', { name: 'Historia punktów' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Ładowanie historii');

    const list = await screen.findByRole('list', { name: 'Historia punktów studenta s500001' });
    expect(fetchMock).toHaveBeenCalledWith(POINTS_URL, expect.anything());
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('Student: s500001 · Suma: 4 pkt')).toBeTruthy();

    const items = within(list).getAllByRole('listitem');
    expect(items.map((item) => item.querySelector('.points-history__amount')?.textContent)).toEqual(
      ['-1,5', '+0,5', '+5'],
    );
    expect(screen.queryByText('Cudzy wpis')).toBeNull();
  });

  it('shows date, author and comment of each transaction', async () => {
    mockApi({ [`GET ${POINTS_URL}`]: [() => jsonResponse(200, [entry])] });
    renderDialog();

    const items = within(await screen.findByRole('list')).getAllByRole('listitem');
    expect(items[0].textContent).toMatch(/^-1,5\d{2}\.12\.2026.*Konto prowadzącego usunięte$/);
    expect(items[1].textContent).toMatch(/^\+0,525\.11\.2026.*Przyznał\(a\): lecturer1Korekta$/);
    expect(items[2].textContent).toContain('Aktywność na zajęciach');
    expect(items[2].querySelector('time')?.getAttribute('datetime')).toBe(
      '2026-11-20T12:00:00.000Z',
    );
    expect(items[0].querySelector('.points-history__amount--negative')).toBeTruthy();
    expect(items[1].querySelector('.points-history__amount--negative')).toBeNull();
  });

  it('keeps the API order for transactions with the same timestamp, newest last-awarded first', async () => {
    const createdAt = '2026-12-01T12:00:00.000Z';
    const tied: GroupStudentPointsDto = {
      ...entry,
      transactions: [
        { ...entry.transactions[0], id: 'a', amount: 1, createdAt },
        { ...entry.transactions[0], id: 'b', amount: 2, createdAt },
      ],
    };
    mockApi({ [`GET ${POINTS_URL}`]: [() => jsonResponse(200, [tied])] });
    renderDialog();

    const items = within(await screen.findByRole('list')).getAllByRole('listitem');
    expect(items.map((item) => item.querySelector('.points-history__amount')?.textContent)).toEqual(
      ['+2', '+1'],
    );
  });

  it('shows an empty state when the student has no transactions', async () => {
    mockApi({
      [`GET ${POINTS_URL}`]: [
        () => jsonResponse(200, [{ ...entry, pointsTotal: 0, transactions: [] }]),
      ],
    });
    renderDialog();

    expect(await screen.findByText('Brak przyznanych punktów.')).toBeTruthy();
    expect(screen.getByText('Student: s500001 · Suma: 0 pkt')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('shows an empty state when the student is missing from the response', async () => {
    mockApi({ [`GET ${POINTS_URL}`]: [() => jsonResponse(200, [other])] });
    renderDialog();

    expect(await screen.findByText('Brak przyznanych punktów.')).toBeTruthy();
  });

  it('shows an error and retries on demand', async () => {
    const fetchMock = mockApi({
      [`GET ${POINTS_URL}`]: [
        () => jsonResponse(500, { message: 'Internal server error' }),
        () => jsonResponse(200, [entry]),
      ],
    });
    renderDialog();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Nie udało się wczytać historii punktów. Spróbuj ponownie.');
    expect(screen.queryByRole('list')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
    expect(screen.getByRole('status')).toBeTruthy();
    expect(await screen.findByRole('list')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('maps 403 to a permission message', async () => {
    mockApi({ [`GET ${POINTS_URL}`]: [() => jsonResponse(403, { message: 'Forbidden' })] });
    renderDialog();

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Nie masz uprawnień do historii punktów w tej grupie.',
    );
  });

  it('closes with the close button, Escape and the backdrop, with no cancel button', async () => {
    mockApi({ [`GET ${POINTS_URL}`]: [() => jsonResponse(200, [entry])] });
    const onClose = renderDialog();
    await screen.findByRole('list');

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
    mockApi({ [`GET ${POINTS_URL}`]: [() => jsonResponse(200, [entry])] });
    renderDialog();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Zamknij' })),
    );
  });
});
