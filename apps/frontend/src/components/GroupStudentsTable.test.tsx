// @vitest-environment jsdom
import type { AwardPointsResponse, GroupStudentDto } from '@gamification/shared';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, mockApi } from '../test/api';
import { GroupStudentsTable } from './GroupStudentsTable';

const GROUP_ID = '6f1c2b8e-3d4a-4c5b-9e6f-7a8b9c0d1e2f';

const student1: GroupStudentDto = {
  id: 'id-1',
  login: 's500001',
  assignedAt: '2026-11-18T10:00:00.000Z',
  pointsTotal: 0,
};

const student2: GroupStudentDto = {
  ...student1,
  id: 'id-2',
  login: 's500002',
  pointsTotal: 2,
};

const awarded: AwardPointsResponse = {
  id: 'tx-1',
  studentId: student1.id,
  amount: 1.5,
  comment: null,
  awardedBy: 'lecturer-id',
  createdAt: '2026-12-01T01:00:00.000Z',
  pointsTotal: 1.5,
};

const awardedLast: AwardPointsResponse = {
  ...awarded,
  id: 'tx-2',
  studentId: student2.id,
  amount: 3,
  pointsTotal: 5,
};

const POINTS_URL = `/api/groups/${GROUP_ID}/students/${student1.id}/points`;
const POINTS_URL_2 = `/api/groups/${GROUP_ID}/students/${student2.id}/points`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function Harness({
  onAward = vi.fn(),
  onShowHistory = vi.fn(),
  historyLoadingId = null,
  onAwardError = vi.fn(),
  externalAward = null,
  onRemove = vi.fn(),
}: {
  onAward?: (student: GroupStudentDto, amountText: string) => void;
  onShowHistory?: (student: GroupStudentDto) => void;
  historyLoadingId?: string | null;
  onAwardError?: (message: string) => void;
  externalAward?: AwardPointsResponse | null;
  onRemove?: (student: GroupStudentDto) => void;
}) {
  const [students, setStudents] = useState([student1, student2]);
  return (
    <GroupStudentsTable
      groupId={GROUP_ID}
      students={students}
      onAward={onAward}
      onShowHistory={onShowHistory}
      historyLoadingId={historyLoadingId}
      onAwarded={(result) =>
        setStudents((current) =>
          current.map((student) =>
            student.id === result.studentId
              ? { ...student, pointsTotal: result.pointsTotal }
              : student,
          ),
        )
      }
      onAwardError={onAwardError}
      externalAward={externalAward}
      onRemove={onRemove}
    />
  );
}

function confirmButton(login = 's500001'): HTMLButtonElement {
  return screen.getByRole('button', {
    name: `Zatwierdź punkty dla ${login}`,
  }) as HTMLButtonElement;
}

function awardButton(login = 's500001'): HTMLButtonElement {
  return screen.getByRole('button', {
    name: `Przyznaj punkty studentowi ${login}`,
  }) as HTMLButtonElement;
}

function inlineInput(login = 's500001'): HTMLInputElement {
  return screen.getByRole('textbox', { name: `Punkty dla ${login}` }) as HTMLInputElement;
}

function messageFor(login = 's500001'): HTMLElement {
  const input = inlineInput(login);
  const describedBy = input.getAttribute('aria-describedby');
  const el = describedBy
    ? document.getElementById(describedBy)
    : input.parentElement?.parentElement?.querySelector('.students-table__award-message');
  if (!el) throw new Error('missing inline award message');
  return el as HTMLElement;
}

function historyButtonName(login: string, total: string) {
  return `Historia punktów studenta ${login}: ${total} pkt`;
}

describe('GroupStudentsTable inline award', () => {
  it('renders a compact field and the dialog button in the actions cell', () => {
    const onAward = vi.fn();
    render(<Harness onAward={onAward} />);
    const field = inlineInput();
    expect(field.getAttribute('placeholder')).toBe('+0');
    expect(inlineInput('s500002')).toBeTruthy();
    expect(awardButton()).toBeTruthy();
    expect(awardButton().getAttribute('title')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Dodaj punkty dla s500001' })).toBeNull();
    expect(field.closest('td')?.classList.contains('students-table__actions')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Zatwierdź punkty dla s500001' })).toBeNull();
    fireEvent.click(awardButton());
    expect(onAward).toHaveBeenCalledTimes(1);
    expect(onAward.mock.calls[0][0]).toMatchObject({ login: 's500001' });
    expect(onAward.mock.calls[0][1]).toBe('');
  });

  it('submits on Enter, clears the field, updates the total and focuses the next field', async () => {
    mockApi({
      [`POST ${POINTS_URL}`]: [() => jsonResponse(201, awarded)],
    });
    const onAward = vi.fn();
    render(<Harness onAward={onAward} />);

    fireEvent.change(inlineInput(), { target: { value: '1,5' } });
    fireEvent.keyDown(inlineInput(), { key: 'Enter' });

    await waitFor(() => expect(inlineInput().value).toBe(''));
    expect(onAward).not.toHaveBeenCalled();
    const row = screen.getAllByRole('row')[1];
    expect(row.textContent).toContain('1,5');
    expect(row.classList.contains('students-table__row--awarded')).toBe(true);
    expect(document.activeElement).toBe(inlineInput('s500002'));
    expect(inlineInput().getAttribute('placeholder')).toBe('+1,5');
    expect(inlineInput().getAttribute('aria-label')).toBe('Punkty dla s500001');
    expect(inlineInput('s500002').getAttribute('placeholder')).toBe('+0');
  });

  it('wraps focus to the first row field after awarding in the last row', async () => {
    mockApi({
      [`POST ${POINTS_URL_2}`]: [() => jsonResponse(201, awardedLast)],
    });
    render(<Harness />);

    fireEvent.change(inlineInput('s500002'), { target: { value: '3' } });
    fireEvent.keyDown(inlineInput('s500002'), { key: 'Enter' });

    await waitFor(() => expect(inlineInput('s500002').value).toBe(''));
    expect(screen.getAllByRole('row')[2].textContent).toContain('5');
    expect(document.activeElement).toBe(inlineInput('s500001'));
  });

  it('does nothing on Enter when the field is empty, and Esc clears a draft', () => {
    const fetchMock = mockApi({});
    render(<Harness />);
    fireEvent.keyDown(inlineInput(), { key: 'Enter' });
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(inlineInput(), { target: { value: '2' } });
    fireEvent.keyDown(inlineInput(), { key: 'Escape' });
    expect(inlineInput().value).toBe('');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows a zero error only on submit or blur, not while typing 0,5', () => {
    const fetchMock = mockApi({});
    render(<Harness />);
    fireEvent.change(inlineInput(), { target: { value: '0' } });
    expect(inlineInput().getAttribute('aria-invalid')).toBe('false');
    expect(document.querySelector('.students-table__award-error-icon')).toBeNull();

    fireEvent.change(inlineInput(), { target: { value: '0,' } });
    fireEvent.change(inlineInput(), { target: { value: '0,5' } });
    expect(inlineInput().getAttribute('aria-invalid')).toBe('false');
    expect(fetchMock).not.toHaveBeenCalled();

    inlineInput().focus();
    fireEvent.change(inlineInput(), { target: { value: '0' } });
    fireEvent.keyDown(inlineInput(), { key: 'Enter' });
    expect(messageFor().textContent).toBe('Wartość nie może być zerowa.');
    expect(messageFor().classList.contains('students-table__award-message--open')).toBe(true);
    expect(inlineInput().getAttribute('aria-invalid')).toBe('true');
    expect(inlineInput().getAttribute('aria-describedby')).toBe(messageFor().id);
    expect(document.querySelector('.students-table__award-error-icon')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(inlineInput(), { target: { value: '0,5' } });
    expect(inlineInput().getAttribute('aria-invalid')).toBe('false');
    expect(document.querySelector('.students-table__award-error-icon')).toBeNull();
  });

  it('shows the zero error on blur and keeps the message in the DOM after the field blurs', () => {
    mockApi({});
    render(<Harness />);
    fireEvent.change(inlineInput(), { target: { value: '0' } });
    fireEvent.blur(inlineInput());
    expect(messageFor().textContent).toBe('Wartość nie może być zerowa.');
    expect(document.querySelector('.students-table__award-error-icon')).toBeTruthy();
    expect(messageFor().classList.contains('students-table__award-message--open')).toBe(false);
  });

  it('blocks over-limit input and shows a reserved hint', () => {
    const fetchMock = mockApi({});
    render(<Harness />);
    inlineInput().focus();
    fireEvent.change(inlineInput(), { target: { value: '1,5' } });
    fireEvent.change(inlineInput(), { target: { value: '10000' } });
    expect(inlineInput().value).toBe('1,5');
    expect(messageFor().textContent).toBe('Maksymalnie 9999,99 pkt.');
    expect(messageFor().classList.contains('students-table__award-message--open')).toBe(true);
    expect(document.querySelector('.students-table__award-error-icon')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('disables the field while saving and keeps the value after an API error', async () => {
    let resolve: ((value: Response) => void) | undefined;
    mockApi({
      [`POST ${POINTS_URL}`]: [
        () =>
          new Promise<Response>((res) => {
            resolve = res;
          }),
      ],
    });
    const onAwardError = vi.fn();
    render(<Harness onAwardError={onAwardError} />);
    fireEvent.change(inlineInput(), { target: { value: '1' } });
    fireEvent.keyDown(inlineInput(), { key: 'Enter' });
    await waitFor(() => expect(inlineInput()).toHaveProperty('disabled', true));
    expect(inlineInput().getAttribute('aria-busy')).toBe('true');

    resolve?.(jsonResponse(404, { statusCode: 404, message: 'Not found' }));
    await waitFor(() => expect(onAwardError).toHaveBeenCalledTimes(1));
    expect(onAwardError.mock.calls[0][0]).toBe('Nie znaleziono grupy lub studenta.');
    expect(inlineInput()).toHaveProperty('disabled', false);
    expect(inlineInput().value).toBe('1');
    expect(confirmButton()).toBeTruthy();
    expect(document.activeElement).toBe(inlineInput());
  });

  it('does not move focus back to the field after an API error if another control is focused', async () => {
    let resolve: ((value: Response) => void) | undefined;
    mockApi({
      [`POST ${POINTS_URL}`]: [
        () =>
          new Promise<Response>((res) => {
            resolve = res;
          }),
      ],
    });
    const onAwardError = vi.fn();
    render(<Harness onAwardError={onAwardError} />);
    fireEvent.change(inlineInput(), { target: { value: '1' } });
    fireEvent.keyDown(inlineInput(), { key: 'Enter' });
    await waitFor(() => expect(inlineInput()).toHaveProperty('disabled', true));

    inlineInput('s500002').focus();
    resolve?.(jsonResponse(404, { statusCode: 404, message: 'Not found' }));
    await waitFor(() => expect(onAwardError).toHaveBeenCalledTimes(1));
    expect(inlineInput()).toHaveProperty('disabled', false);
    expect(document.activeElement).toBe(inlineInput('s500002'));
  });

  it('shows a confirm tick only when the field has a value, and the tick awards like Enter', async () => {
    mockApi({
      [`POST ${POINTS_URL}`]: [() => jsonResponse(201, awarded)],
    });
    const onAward = vi.fn();
    render(<Harness onAward={onAward} />);

    expect(screen.queryByRole('button', { name: 'Zatwierdź punkty dla s500001' })).toBeNull();
    fireEvent.change(inlineInput(), { target: { value: '1,5' } });
    fireEvent.click(confirmButton());

    await waitFor(() => expect(inlineInput().value).toBe(''));
    expect(onAward).not.toHaveBeenCalled();
    expect(inlineInput().getAttribute('placeholder')).toBe('+1,5');
    expect(document.activeElement).toBe(inlineInput('s500002'));
    expect(screen.queryByRole('button', { name: 'Zatwierdź punkty dla s500001' })).toBeNull();
  });

  it('hides the confirm tick while saving and shows the spinner in the same slot', async () => {
    let resolve: ((value: Response) => void) | undefined;
    mockApi({
      [`POST ${POINTS_URL}`]: [
        () =>
          new Promise<Response>((res) => {
            resolve = res;
          }),
      ],
    });
    render(<Harness />);
    fireEvent.change(inlineInput(), { target: { value: '1' } });
    expect(confirmButton()).toBeTruthy();
    fireEvent.click(confirmButton());
    await waitFor(() => expect(inlineInput()).toHaveProperty('disabled', true));
    expect(screen.queryByRole('button', { name: 'Zatwierdź punkty dla s500001' })).toBeNull();
    expect(document.querySelector('.students-table__award-spinner')).toBeTruthy();
    resolve?.(jsonResponse(201, awarded));
    await waitFor(() => expect(inlineInput().value).toBe(''));
  });

  it('passes the typed draft to the dialog button and keeps it if the dialog is not used', () => {
    const onAward = vi.fn();
    render(<Harness onAward={onAward} />);
    fireEvent.change(inlineInput(), { target: { value: '1,' } });
    fireEvent.click(awardButton());
    expect(onAward.mock.calls[0][1]).toBe('1,');
    expect(inlineInput().value).toBe('1,');
  });

  it('updates the placeholder and clears the draft after a dialog award', () => {
    const { rerender } = render(<Harness />);
    fireEvent.change(inlineInput(), { target: { value: '2' } });
    rerender(<Harness externalAward={awarded} />);
    expect(inlineInput().value).toBe('');
    expect(inlineInput().getAttribute('placeholder')).toBe('+1,5');
    expect(inlineInput('s500002').getAttribute('placeholder')).toBe('+0');
    expect(inlineInput().getAttribute('aria-label')).toBe('Punkty dla s500001');
  });

  it('resets the zero error after a dialog award so a later zero waits for blur', () => {
    const { rerender } = render(<Harness />);
    fireEvent.change(inlineInput(), { target: { value: '0' } });
    fireEvent.blur(inlineInput());
    expect(messageFor().textContent).toBe('Wartość nie może być zerowa.');

    rerender(<Harness externalAward={awarded} />);
    expect(inlineInput().value).toBe('');
    expect(document.querySelector('.students-table__award-error-icon')).toBeNull();

    fireEvent.change(inlineInput(), { target: { value: '0' } });
    expect(inlineInput().getAttribute('aria-invalid')).toBe('false');
    expect(document.querySelector('.students-table__award-error-icon')).toBeNull();

    fireEvent.blur(inlineInput());
    expect(messageFor().textContent).toBe('Wartość nie może być zerowa.');
  });

  it('uses a signed Polish placeholder after a negative inline award', async () => {
    mockApi({
      [`POST ${POINTS_URL}`]: [
        () => jsonResponse(201, { ...awarded, amount: -0.5, pointsTotal: -0.5 }),
      ],
    });
    render(<Harness />);
    fireEvent.change(inlineInput(), { target: { value: '-0,5' } });
    fireEvent.keyDown(inlineInput(), { key: 'Enter' });
    await waitFor(() => expect(inlineInput().getAttribute('placeholder')).toBe('-0,5'));
    expect(inlineInput().value).toBe('');
  });

  it('accepts a typed leading plus', () => {
    render(<Harness />);
    fireEvent.change(inlineInput(), { target: { value: '+' } });
    expect(inlineInput().value).toBe('+');
    fireEvent.change(inlineInput(), { target: { value: '+5' } });
    expect(inlineInput().value).toBe('+5');
    fireEvent.change(inlineInput(), { target: { value: '+1,5' } });
    expect(inlineInput().value).toBe('+1,5');
  });

  it('sends only one request when Enter, the tick or + Przyznaj is used again while saving', async () => {
    let resolve: ((value: Response) => void) | undefined;
    const fetchMock = mockApi({
      [`POST ${POINTS_URL}`]: [
        () =>
          new Promise<Response>((res) => {
            resolve = res;
          }),
      ],
    });
    const onAward = vi.fn();
    render(<Harness onAward={onAward} />);

    fireEvent.change(inlineInput(), { target: { value: '1' } });
    const enter = { key: 'Enter', bubbles: true, cancelable: true };
    act(() => {
      const field = inlineInput();
      field.dispatchEvent(new KeyboardEvent('keydown', enter));
      field.dispatchEvent(new KeyboardEvent('keydown', enter));
      confirmButton().click();
      awardButton().click();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onAward).not.toHaveBeenCalled();

    await waitFor(() => expect(inlineInput()).toHaveProperty('disabled', true));
    expect(awardButton()).toHaveProperty('disabled', true);
    fireEvent.keyDown(inlineInput(), { key: 'Enter' });
    fireEvent.click(awardButton());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onAward).not.toHaveBeenCalled();

    resolve?.(jsonResponse(201, awarded));
    await waitFor(() => expect(inlineInput().value).toBe(''));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('GroupStudentsTable history entry point', () => {
  it('renders a history button with the total in each Punkty cell', () => {
    mockApi({});
    render(<Harness />);

    const button = screen.getByRole('button', { name: historyButtonName('s500002', '2') });
    expect(button.textContent).toBe('2');
    expect(button.getAttribute('aria-label')).toBe('Historia punktów studenta s500002: 2 pkt');
    expect(
      screen.getByRole('button', { name: historyButtonName('s500001', '0') }).textContent,
    ).toBe('0');
    expect(button.closest('td')?.className).toContain('students-table__points');
  });

  it('calls onShowHistory with the student of the clicked row', () => {
    mockApi({});
    const onShowHistory = vi.fn();
    render(<Harness onShowHistory={onShowHistory} />);

    fireEvent.click(screen.getByRole('button', { name: historyButtonName('s500002', '2') }));
    expect(onShowHistory).toHaveBeenCalledTimes(1);
    expect(onShowHistory).toHaveBeenCalledWith(student2);
  });

  it('marks only the loading history button as busy and leaves the other row usable', () => {
    mockApi({});
    const onShowHistory = vi.fn();
    render(<Harness onShowHistory={onShowHistory} historyLoadingId={student2.id} />);

    const busy = screen.getByRole('button', { name: historyButtonName('s500002', '2') });
    const idle = screen.getByRole('button', { name: historyButtonName('s500001', '0') });
    expect(busy.getAttribute('aria-busy')).toBe('true');
    // Not natively disabled: that would drop focus before the history opens.
    expect(busy.getAttribute('aria-disabled')).toBe('true');
    expect(busy).toHaveProperty('disabled', false);
    expect(busy.querySelector('.students-table__history-spinner')).toBeTruthy();
    expect(idle.getAttribute('aria-busy')).toBeNull();
    expect(idle.getAttribute('aria-disabled')).toBeNull();

    fireEvent.click(busy);
    fireEvent.click(idle);
    expect(onShowHistory).toHaveBeenCalledTimes(1);
    expect(onShowHistory).toHaveBeenCalledWith(student1);
  });
});

describe('GroupStudentsTable award input size', () => {
  it('sizes all award inputs to the longest typed amount or placeholder', () => {
    mockApi({});
    render(<Harness />);
    const table = inlineInput().closest<HTMLElement>('.students-table');
    expect(table?.style.getPropertyValue('--chars')).toBe('2');

    fireEvent.change(inlineInput(), { target: { value: '12,5' } });
    expect(table?.style.getPropertyValue('--chars')).toBe('4');

    fireEvent.change(inlineInput(), { target: { value: '' } });
    expect(table?.style.getPropertyValue('--chars')).toBe('2');
  });
});

function mockRect(el: Element, rect: { top: number; left: number; width: number; height: number }) {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    x: rect.left,
    y: rect.top,
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    toJSON() {
      return this;
    },
  });
}

describe('GroupStudentsTable error popover placement', () => {
  function openZeroPopover() {
    mockApi({});
    render(<Harness />);
    inlineInput().focus();
    fireEvent.change(inlineInput(), { target: { value: '0' } });
    fireEvent.keyDown(inlineInput(), { key: 'Enter' });
    expect(messageFor().classList.contains('students-table__award-message--open')).toBe(true);
    return {
      wrap: inlineInput().closest('.students-table__award-input-wrap') as HTMLElement,
      message: messageFor(),
    };
  }

  it('places the popover below the field when there is room, otherwise above, and clamps it horizontally', () => {
    const { wrap, message } = openZeroPopover();
    vi.stubGlobal('innerHeight', 768);
    vi.stubGlobal('innerWidth', 1024);

    mockRect(wrap, { top: 100, left: 80, width: 120, height: 40 });
    mockRect(message, { top: 0, left: 0, width: 160, height: 40 });
    fireEvent.resize(window);
    expect(message.style.top).toBe('144px');
    expect(message.style.left).toBe('80px');

    mockRect(wrap, { top: 700, left: 80, width: 120, height: 40 });
    mockRect(message, { top: 0, left: 0, width: 160, height: 40 });
    fireEvent.resize(window);
    expect(message.style.top).toBe('656px');
    expect(message.style.left).toBe('80px');

    mockRect(wrap, { top: 100, left: 980, width: 120, height: 40 });
    mockRect(message, { top: 0, left: 0, width: 160, height: 40 });
    fireEvent.resize(window);
    expect(message.style.top).toBe('144px');
    expect(message.style.left).toBe('848px');
  });
});

describe('GroupStudentsTable remove action', () => {
  it('renders a "Wypisz" button with the student login in each actions cell', () => {
    mockApi({});
    render(<Harness />);

    for (const login of ['s500001', 's500002']) {
      const button = screen.getByRole('button', { name: `Wypisz studenta ${login}` });
      expect(button.textContent).toBe('Wypisz');
      expect(button.closest('td')?.className).toContain('students-table__actions');
    }
  });

  it('calls onRemove with the student of the clicked row', () => {
    mockApi({});
    const onRemove = vi.fn();
    render(<Harness onRemove={onRemove} />);

    fireEvent.click(screen.getByRole('button', { name: 'Wypisz studenta s500002' }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith(student2);
  });
});
