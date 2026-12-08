// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { jsonResponse, mockApi } from '../test/api';
import { polyfillDialog } from '../test/dialog';
import { DeleteStudentDialog } from './DeleteStudentDialog';

const GROUP_ID = '6f1c2b8e-3d4a-4c5b-9e6f-7a8b9c0d1e2f';
const STUDENT = { id: 'id-1', login: 's500001' };
const REMOVE_URL = `/api/groups/${GROUP_ID}/students/${STUDENT.id}`;

beforeAll(() => {
  polyfillDialog();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderDialog() {
  const onCancel = vi.fn();
  const onRemoved = vi.fn();
  render(
    <DeleteStudentDialog
      groupId={GROUP_ID}
      student={STUDENT}
      onCancel={onCancel}
      onRemoved={onRemoved}
    />,
  );
  return { onCancel, onRemoved };
}

describe('DeleteStudentDialog', () => {
  it('asks for confirmation and explains that the account and points stay', async () => {
    const fetchMock = mockApi({});
    renderDialog();

    expect(screen.getByRole('dialog', { name: 'Wypisz studenta' })).toBeTruthy();
    expect(screen.getByText('Wypisać studenta s500001 z grupy?')).toBeTruthy();
    expect(screen.getByText('Konto studenta i historia punktów pozostaną zachowane.')).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Wypisz' })),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('cancels without calling the API', () => {
    const fetchMock = mockApi({});
    const { onCancel, onRemoved } = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onRemoved).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends DELETE and reports the removed student on 204', async () => {
    const fetchMock = mockApi({
      [`DELETE ${REMOVE_URL}`]: [() => new Response(null, { status: 204 })],
    });
    const { onRemoved } = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Wypisz' }));

    await waitFor(() => expect(onRemoved).toHaveBeenCalledWith(STUDENT));
    expect(onRemoved.mock.calls[0]?.[1]).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(REMOVE_URL);
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('DELETE');
  });

  it('shows a busy confirm button and sends one request while the removal is pending', async () => {
    let resolve: ((value: Response) => void) | undefined;
    const fetchMock = mockApi({
      [`DELETE ${REMOVE_URL}`]: [
        () =>
          new Promise<Response>((res) => {
            resolve = res;
          }),
      ],
    });
    const { onCancel, onRemoved } = renderDialog();

    const confirm = screen.getByRole('button', { name: 'Wypisz' });
    fireEvent.click(confirm);
    await waitFor(() => expect(confirm.getAttribute('aria-busy')).toBe('true'));
    expect(confirm).toHaveProperty('disabled', true);

    fireEvent.click(confirm);
    fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();

    resolve?.(new Response(null, { status: 204 }));
    await waitFor(() => expect(onRemoved).toHaveBeenCalledTimes(1));
  });

  it('reports the removal as done when the backend says the student is no longer in the group', async () => {
    mockApi({
      [`DELETE ${REMOVE_URL}`]: [
        () =>
          jsonResponse(404, { statusCode: 404, message: 'Student is not a member of this group' }),
      ],
    });
    const { onRemoved } = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Wypisz' }));

    await waitFor(() => expect(onRemoved).toHaveBeenCalledWith(STUDENT, true));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the dialog open and shows a Polish error when the group is missing (404)', async () => {
    mockApi({
      [`DELETE ${REMOVE_URL}`]: [
        () => jsonResponse(404, { statusCode: 404, message: 'Group not found' }),
      ],
    });
    const { onRemoved } = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Wypisz' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Grupa nie istnieje lub została usunięta.',
    );
    expect(screen.getByRole('dialog', { name: 'Wypisz studenta' })).toBeTruthy();
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it('lets the user retry after an error', async () => {
    mockApi({
      [`DELETE ${REMOVE_URL}`]: [
        () => jsonResponse(500, { statusCode: 500, message: 'Internal server error' }),
        () => new Response(null, { status: 204 }),
      ],
    });
    const { onRemoved } = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Wypisz' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Nie udało się wypisać studenta. Spróbuj ponownie.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Wypisz' }));
    await waitFor(() => expect(onRemoved).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
