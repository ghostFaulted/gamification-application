// @vitest-environment jsdom
import type { AwardPointsResponse } from '@gamification/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { jsonResponse, mockApi } from '../test/api';
import { polyfillDialog } from '../test/dialog';
import { AwardPointsDialog } from './AwardPointsDialog';

const GROUP_ID = '6f1c2b8e-3d4a-4c5b-9e6f-7a8b9c0d1e2f';
const STUDENT = { id: 'id-1', login: 's512345' };
const POINTS_URL = `/api/groups/${GROUP_ID}/students/${STUDENT.id}/points`;

const awarded: AwardPointsResponse = {
  id: 'tx-1',
  studentId: STUDENT.id,
  amount: 1.5,
  comment: 'Aktywność',
  awardedBy: 'lecturer-id',
  createdAt: '2026-12-01T01:00:00.000Z',
  pointsTotal: 1.5,
};

beforeAll(() => {
  polyfillDialog();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderDialog(
  handlers: {
    onCancel?: () => void;
    onAwarded?: (result: AwardPointsResponse) => void;
    initialAmount?: number;
  } = {},
) {
  const onCancel = handlers.onCancel ?? vi.fn();
  const onAwarded = handlers.onAwarded ?? vi.fn();
  render(
    <AwardPointsDialog
      groupId={GROUP_ID}
      student={STUDENT}
      onCancel={onCancel}
      onAwarded={onAwarded}
      initialAmount={handlers.initialAmount}
    />,
  );
  return { onCancel, onAwarded };
}

function valueText(): string {
  const el = document.querySelector('.award-points__value');
  const text = el?.textContent?.replace(/\s+/g, ' ').trim();
  if (!text) throw new Error('missing amount');
  return text;
}

describe('AwardPointsDialog', () => {
  it('steps the amount by 0,25 from 0, including below zero', async () => {
    renderDialog();
    expect(await screen.findByRole('dialog', { name: 'Przyznaj punkty' })).toBeTruthy();
    expect(screen.getByText('Student: s512345')).toBeTruthy();
    expect(valueText()).toBe('0 pkt');
    expect(screen.getByRole('button', { name: 'Przyznaj' })).toHaveProperty('disabled', true);

    fireEvent.click(screen.getByRole('button', { name: 'Zwiększ o 0,25 pkt' }));
    expect(valueText()).toBe('0,25 pkt');
    fireEvent.click(screen.getByRole('button', { name: 'Zwiększ o 0,25 pkt' }));
    expect(valueText()).toBe('0,5 pkt');

    fireEvent.click(screen.getByRole('button', { name: 'Zmniejsz o 0,25 pkt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zmniejsz o 0,25 pkt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zmniejsz o 0,25 pkt' }));
    expect(valueText()).toBe('-0,25 pkt');
    expect(screen.getByRole('button', { name: 'Przyznaj' })).toHaveProperty('disabled', false);
  });

  it('sets the amount from a preset and highlights the selected one', async () => {
    renderDialog();
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });

    fireEvent.click(screen.getByRole('button', { name: '1,5' }));
    expect(valueText()).toBe('1,5 pkt');
    expect(screen.getByRole('button', { name: '1,5' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: '2' }).getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: 'Zwiększ o 0,25 pkt' }));
    expect(valueText()).toBe('1,75 pkt');
    expect(screen.getByRole('button', { name: '1,5' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('submits the amount and comment, then reports the response', async () => {
    const fetchMock = mockApi({
      [`POST ${POINTS_URL}`]: [() => jsonResponse(201, awarded)],
    });
    const { onAwarded } = renderDialog();
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });

    fireEvent.click(screen.getByRole('button', { name: '1,5' }));
    fireEvent.change(screen.getByLabelText('Komentarz (opcjonalnie)'), {
      target: { value: 'Aktywność' },
    });
    expect(screen.getByText('9/500')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Przyznaj' }));

    await waitFor(() => expect(onAwarded).toHaveBeenCalledWith(awarded));
    const call = fetchMock.mock.calls.find(([url]) => url === POINTS_URL);
    expect(call?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ amount: 1.5, comment: 'Aktywność' });
  });

  it('keeps the modal open and shows a Polish error when the request fails', async () => {
    mockApi({
      [`POST ${POINTS_URL}`]: [() => jsonResponse(404, { statusCode: 404, message: 'Not found' })],
    });
    const { onAwarded } = renderDialog();
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });

    fireEvent.click(screen.getByRole('button', { name: '1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Przyznaj' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Nie znaleziono grupy lub studenta.',
    );
    expect(screen.getByRole('dialog', { name: 'Przyznaj punkty' })).toBeTruthy();
    expect(onAwarded).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Przyznaj' })).toHaveProperty('disabled', false);
  });

  it('closes without awarding when Anuluj is clicked', async () => {
    const { onCancel, onAwarded } = renderDialog();
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });

    fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onAwarded).not.toHaveBeenCalled();
  });

  it('disables + at the backend limit and − at the negative limit', async () => {
    renderDialog({ initialAmount: 99_999_999.75 });
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });
    expect(valueText()).toBe('99 999 999,75 pkt');
    expect(screen.getByRole('button', { name: 'Zwiększ o 0,25 pkt' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(screen.getByRole('button', { name: 'Zmniejsz o 0,25 pkt' })).toHaveProperty(
      'disabled',
      false,
    );
    cleanup();

    renderDialog({ initialAmount: -99_999_999.75 });
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });
    expect(screen.getByRole('button', { name: 'Zmniejsz o 0,25 pkt' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(screen.getByRole('button', { name: 'Zwiększ o 0,25 pkt' })).toHaveProperty(
      'disabled',
      false,
    );
  });

  it('clamps a starting amount above the limit', async () => {
    renderDialog({ initialAmount: 500_000_000 });
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });
    expect(valueText()).toBe('99 999 999,75 pkt');
  });
});
