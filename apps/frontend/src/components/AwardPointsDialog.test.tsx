// @vitest-environment jsdom
import type { AwardPointsResponse } from '@gamification/shared';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  vi.useRealTimers();
});

function renderDialog(
  handlers: {
    onCancel?: () => void;
    onAwarded?: (result: AwardPointsResponse) => void;
    initialAmount?: number;
    initialAmountText?: string;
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
      initialAmountText={handlers.initialAmountText}
    />,
  );
  return { onCancel, onAwarded };
}

function amountInput(): HTMLInputElement {
  return screen.getByLabelText('Liczba punktów') as HTMLInputElement;
}

function amountValue(): string {
  return amountInput().value.replace(/\s+/g, ' ').trim();
}

function fieldMessage(): HTMLElement {
  const el = document.getElementById('award-points-amount-message');
  if (!el) throw new Error('missing field message');
  return el;
}

function expectFieldMessage(text: string | null) {
  const el = fieldMessage();
  if (text) {
    expect(el.textContent).toBe(text);
    expect(el.classList.contains('award-points__field-error--hidden')).toBe(false);
  } else {
    expect(el.textContent?.replace(/\u00A0/g, '').trim()).toBe('');
    expect(el.classList.contains('award-points__field-error--hidden')).toBe(true);
  }
}

describe('AwardPointsDialog', () => {
  it('starts empty with submit disabled, then steps by 0,5 including below zero', async () => {
    renderDialog();
    expect(await screen.findByRole('dialog', { name: 'Przyznaj punkty' })).toBeTruthy();
    expect(screen.getByText('Student: s512345')).toBeTruthy();
    expect(amountValue()).toBe('');
    expect(screen.getByRole('button', { name: 'Przyznaj' })).toHaveProperty('disabled', true);
    expect(screen.queryByRole('button', { name: '1,5' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Zwiększ o 0,5 pkt' }));
    expect(amountValue()).toBe('0,5');
    fireEvent.click(screen.getByRole('button', { name: 'Zwiększ o 0,5 pkt' }));
    expect(amountValue()).toBe('1');

    fireEvent.click(screen.getByRole('button', { name: 'Zmniejsz o 0,5 pkt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zmniejsz o 0,5 pkt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zmniejsz o 0,5 pkt' }));
    expect(amountValue()).toBe('-0,5');
    expect(screen.getByRole('button', { name: 'Przyznaj' })).toHaveProperty('disabled', false);
  });

  it('shows the zero error when the stepper reaches 0 and hides it on a valid step', async () => {
    renderDialog();
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });

    fireEvent.click(screen.getByRole('button', { name: 'Zwiększ o 0,5 pkt' }));
    expect(amountValue()).toBe('0,5');
    expect(screen.queryByRole('alert')).toBeNull();
    expectFieldMessage(null);

    fireEvent.click(screen.getByRole('button', { name: 'Zmniejsz o 0,5 pkt' }));
    expect(amountValue()).toBe('0');
    expect(screen.getByRole('alert').textContent).toBe('Wartość nie może być zerowa.');
    expectFieldMessage('Wartość nie może być zerowa.');
    expect(screen.getByRole('button', { name: 'Przyznaj' })).toHaveProperty('disabled', true);

    fireEvent.click(screen.getByRole('button', { name: 'Zwiększ o 0,5 pkt' }));
    expect(amountValue()).toBe('0,5');
    expect(screen.queryByRole('alert')).toBeNull();
    expectFieldMessage(null);
    expect(screen.getByRole('button', { name: 'Przyznaj' })).toHaveProperty('disabled', false);

    fireEvent.click(screen.getByRole('button', { name: 'Zmniejsz o 0,5 pkt' }));
    expect(amountValue()).toBe('0');
    expect(screen.getByRole('alert').textContent).toBe('Wartość nie może być zerowa.');
  });

  it('resets the delayed zero error after a valid step, so typing 0 waits for blur', async () => {
    renderDialog();
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });

    fireEvent.change(amountInput(), { target: { value: '0' } });
    fireEvent.blur(amountInput());
    expect(screen.getByRole('alert').textContent).toBe('Wartość nie może być zerowa.');

    fireEvent.click(screen.getByRole('button', { name: 'Zwiększ o 0,5 pkt' }));
    expect(amountValue()).toBe('0,5');
    expect(screen.queryByRole('alert')).toBeNull();
    expectFieldMessage(null);

    fireEvent.change(amountInput(), { target: { value: '0' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expectFieldMessage(null);

    fireEvent.blur(amountInput());
    expect(screen.getByRole('alert').textContent).toBe('Wartość nie może być zerowa.');
  });

  it('accepts a typed amount with a comma or a dot and keeps a zero error', async () => {
    renderDialog();
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });

    fireEvent.change(amountInput(), { target: { value: '1,5' } });
    expect(screen.getByRole('button', { name: 'Przyznaj' })).toHaveProperty('disabled', false);
    expect(screen.queryByRole('alert')).toBeNull();
    expectFieldMessage(null);

    fireEvent.change(amountInput(), { target: { value: '1.25' } });
    expect(screen.getByRole('button', { name: 'Przyznaj' })).toHaveProperty('disabled', false);

    fireEvent.change(amountInput(), { target: { value: '1,' } });
    expect(amountValue()).toBe('1,');
    expect(screen.getByRole('button', { name: 'Przyznaj' })).toHaveProperty('disabled', true);
    expect(screen.queryByRole('alert')).toBeNull();
    expectFieldMessage(null);

    fireEvent.change(amountInput(), { target: { value: '0' } });
    expect(screen.getByRole('button', { name: 'Przyznaj' })).toHaveProperty('disabled', true);
    expect(screen.queryByRole('alert')).toBeNull();
    expectFieldMessage(null);

    fireEvent.change(amountInput(), { target: { value: '0,' } });
    fireEvent.change(amountInput(), { target: { value: '0,5' } });
    expect(screen.getByRole('button', { name: 'Przyznaj' })).toHaveProperty('disabled', false);
    expectFieldMessage(null);

    fireEvent.change(amountInput(), { target: { value: '0' } });
    fireEvent.blur(amountInput());
    expect(screen.getByRole('alert').textContent).toBe('Wartość nie może być zerowa.');
    expectFieldMessage('Wartość nie może być zerowa.');
  });

  it('ignores keystrokes and pastes that exceed the limits and shows a brief hint', async () => {
    renderDialog();
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });
    vi.useFakeTimers();

    fireEvent.change(amountInput(), { target: { value: '1,5' } });
    fireEvent.change(amountInput(), { target: { value: '1,234' } });
    expect(amountValue()).toBe('1,5');
    expectFieldMessage('Maksymalnie dwa miejsca po przecinku.');
    expect(document.querySelector('.award-points__value-row--error')).toBeTruthy();

    fireEvent.change(amountInput(), { target: { value: '2' } });
    expect(amountValue()).toBe('2');
    expectFieldMessage(null);

    fireEvent.change(amountInput(), { target: { value: '10000' } });
    expect(amountValue()).toBe('2');
    expectFieldMessage('Maksymalnie 9999,99 pkt.');

    fireEvent.change(amountInput(), { target: { value: 'abc' } });
    expect(amountValue()).toBe('2');
    expectFieldMessage('Podaj prawidłową liczbę punktów.');

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expectFieldMessage(null);
    expect(document.querySelector('.award-points__value-row--error')).toBeNull();

    fireEvent.change(amountInput(), { target: { value: '9999,99' } });
    expect(amountValue()).toBe('9999,99');
    fireEvent.change(amountInput(), { target: { value: '9999,5' } });
    expect(amountValue()).toBe('9999,5');
    vi.useRealTimers();
  });

  it('shows the limit hint when + reaches the maximum', async () => {
    renderDialog({ initialAmount: 9999.5 });
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });
    expect(amountValue()).toBe('9999,5');
    fireEvent.click(screen.getByRole('button', { name: 'Zwiększ o 0,5 pkt' }));
    expect(amountValue()).toBe('9999,99');
    expectFieldMessage('Maksymalnie 9999,99 pkt.');
    expect(screen.getByRole('button', { name: 'Zwiększ o 0,5 pkt' })).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('submits the typed amount and comment, then reports the response', async () => {
    const fetchMock = mockApi({
      [`POST ${POINTS_URL}`]: [() => jsonResponse(201, awarded)],
    });
    const { onAwarded } = renderDialog();
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });

    fireEvent.change(amountInput(), { target: { value: '1,5' } });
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

    fireEvent.change(amountInput(), { target: { value: '1' } });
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

  it('disables + at the limit and − at the negative limit', async () => {
    renderDialog({ initialAmount: 9999.99 });
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });
    expect(amountValue()).toBe('9999,99');
    expect(screen.getByRole('button', { name: 'Zwiększ o 0,5 pkt' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(screen.getByRole('button', { name: 'Zmniejsz o 0,5 pkt' })).toHaveProperty(
      'disabled',
      false,
    );
    cleanup();

    renderDialog({ initialAmount: -9999.99 });
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });
    expect(screen.getByRole('button', { name: 'Zmniejsz o 0,5 pkt' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(screen.getByRole('button', { name: 'Zwiększ o 0,5 pkt' })).toHaveProperty(
      'disabled',
      false,
    );
  });

  it('clamps a starting amount above the limit', async () => {
    renderDialog({ initialAmount: 500_000_000 });
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });
    expect(amountValue()).toBe('9999,99');
  });

  it('submits from the amount field when Enter is pressed and the value is valid', async () => {
    const fetchMock = mockApi({
      [`POST ${POINTS_URL}`]: [() => jsonResponse(201, awarded)],
    });
    const { onAwarded } = renderDialog();
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });

    fireEvent.change(amountInput(), { target: { value: '1,5' } });
    fireEvent.keyDown(amountInput(), { key: 'Enter' });

    await waitFor(() => expect(onAwarded).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ amount: 1.5 });
  });

  it('does not submit on Enter when the amount is empty or invalid', async () => {
    const fetchMock = mockApi({});
    renderDialog();
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });

    fireEvent.keyDown(amountInput(), { key: 'Enter' });
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(amountInput(), { target: { value: '0' } });
    fireEvent.keyDown(amountInput(), { key: 'Enter' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps Enter in the comment textarea as a newline and does not submit', async () => {
    const fetchMock = mockApi({
      [`POST ${POINTS_URL}`]: [() => jsonResponse(201, awarded)],
    });
    const { onAwarded } = renderDialog();
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });
    const comment = screen.getByLabelText('Komentarz (opcjonalnie)');

    fireEvent.change(amountInput(), { target: { value: '1,5' } });
    expect(fireEvent.keyDown(comment, { key: 'Enter' })).toBe(true);
    expect(fireEvent.keyDown(comment, { key: 'Enter', shiftKey: true })).toBe(true);
    expect(fireEvent.keyDown(comment, { key: 'Enter', metaKey: true })).toBe(true);
    expect(fireEvent.keyDown(comment, { key: 'Enter', ctrlKey: true })).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onAwarded).not.toHaveBeenCalled();
  });

  it('prefills a valid draft as a normalized amount, and keeps partial or invalid text', async () => {
    renderDialog({ initialAmountText: '1.5' });
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });
    expect(amountValue()).toBe('1,5');
    expect(screen.getByRole('button', { name: 'Przyznaj' })).toHaveProperty('disabled', false);
    cleanup();

    renderDialog({ initialAmountText: '1,' });
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });
    expect(amountValue()).toBe('1,');
    expect(screen.getByRole('button', { name: 'Przyznaj' })).toHaveProperty('disabled', true);
    cleanup();

    renderDialog({ initialAmountText: '-' });
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });
    expect(amountValue()).toBe('-');
    expect(screen.getByRole('button', { name: 'Przyznaj' })).toHaveProperty('disabled', true);
    cleanup();

    renderDialog({ initialAmountText: '' });
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });
    expect(amountValue()).toBe('');
    expect(screen.getByRole('button', { name: 'Przyznaj' })).toHaveProperty('disabled', true);
  });

  it('accepts a typed leading plus', async () => {
    renderDialog();
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });
    fireEvent.change(amountInput(), { target: { value: '+' } });
    expect(amountValue()).toBe('+');
    expect(screen.getByRole('button', { name: 'Przyznaj' })).toHaveProperty('disabled', true);
    fireEvent.change(amountInput(), { target: { value: '+5' } });
    expect(amountValue()).toBe('+5');
    fireEvent.change(amountInput(), { target: { value: '+1,5' } });
    expect(amountValue()).toBe('+1,5');
    expect(screen.getByRole('button', { name: 'Przyznaj' })).toHaveProperty('disabled', false);
  });

  it('sends only one request when Enter or confirm is repeated while saving', async () => {
    let resolve: ((value: Response) => void) | undefined;
    const fetchMock = mockApi({
      [`POST ${POINTS_URL}`]: [
        () =>
          new Promise<Response>((res) => {
            resolve = res;
          }),
      ],
    });
    const { onAwarded } = renderDialog();
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });
    fireEvent.change(amountInput(), { target: { value: '1' } });
    const enter = { key: 'Enter', bubbles: true, cancelable: true };
    act(() => {
      const field = amountInput();
      field.dispatchEvent(new KeyboardEvent('keydown', enter));
      field.dispatchEvent(new KeyboardEvent('keydown', enter));
      screen.getByRole('button', { name: 'Przyznaj' }).click();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Zapisywanie…' })).toHaveProperty('disabled', true),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Zapisywanie…' }));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolve?.(jsonResponse(201, awarded));
    await waitFor(() => expect(onAwarded).toHaveBeenCalledTimes(1));
  });
});

describe('AwardPointsDialog auto-size wrap', () => {
  it('sizes the wrap to the typed amount or the placeholder', async () => {
    renderDialog();
    await screen.findByRole('dialog', { name: 'Przyznaj punkty' });
    const wrap = amountInput().closest<HTMLElement>('.award-points__value-wrap');
    expect(wrap?.style.getPropertyValue('--chars')).toBe('1');

    fireEvent.change(amountInput(), { target: { value: '12,5' } });
    expect(wrap?.style.getPropertyValue('--chars')).toBe('4');
  });
});
