// @vitest-environment jsdom
import type { ActivityTemplateDto, GroupActivityDto } from '@gamification/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ActivityForm } from './ActivityForm';
import { jsonResponse, mockApi, type ApiHandler } from '../test/api';
import { polyfillDialog } from '../test/dialog';

const ACTIVITIES_URL = '/api/groups/g1/activities';
const TEMPLATES_URL = '/api/activity-templates';

const template: ActivityTemplateDto = {
  id: 't1',
  name: 'Projekt',
  description: null,
  rewardType: 'points',
  points: 20,
  badgeName: null,
  createdBy: 'u1',
  createdAt: '2026-12-14T10:00:00.000Z',
  updatedAt: '2026-12-14T10:00:00.000Z',
};

const created: GroupActivityDto = {
  id: 'a1',
  groupId: 'g1',
  name: 'Kartkówka',
  description: null,
  rewardType: 'points',
  points: 5,
  badgeName: null,
  awardCount: 0,
  createdAt: '2026-12-14T10:00:00.000Z',
  updatedAt: '2026-12-14T10:00:00.000Z',
};

function renderForm(routes: Record<string, ApiHandler[]>) {
  const fetchMock = mockApi(routes);
  const onSaved = vi.fn();
  const onCancel = vi.fn();
  render(<ActivityForm groupId="g1" onCancel={onCancel} onSaved={onSaved} />);
  const dialog = screen.getByRole('dialog', { name: 'Nowa aktywność' });
  return { fetchMock, onSaved, onCancel, dialog };
}

function posts(fetchMock: ReturnType<typeof mockApi>, url: string) {
  return fetchMock.mock.calls.filter(([u, init]) => u === url && init?.method === 'POST');
}

function templateRadio(dialog: HTMLElement) {
  return within(dialog).getByRole('radio', { name: 'Z szablonu' }) as HTMLInputElement;
}

/** Text of the field error linked to the control through aria-describedby, or null. */
function fieldError(control: HTMLElement): string | null {
  const ids = control.getAttribute('aria-describedby')?.split(/\s+/) ?? [];
  const errorId = ids.find((id) => id.endsWith('-error'));
  return errorId ? (document.getElementById(errorId)?.textContent ?? null) : null;
}

function confirm(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj aktywność' }));
}

beforeAll(() => {
  polyfillDialog();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ActivityForm templates', () => {
  it('disables "Z szablonu" after a failed templates load and enables it after a retry', async () => {
    const { dialog } = renderForm({
      ['GET ' + TEMPLATES_URL]: [
        () => jsonResponse(500, { statusCode: 500, message: 'Internal server error' }),
        () => jsonResponse(200, [template]),
      ],
    });
    expect(await within(dialog).findByText(/Nie udało się pobrać szablonów/)).toBeTruthy();
    expect(templateRadio(dialog).disabled).toBe(true);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Spróbuj ponownie' }));
    await waitFor(() => expect(templateRadio(dialog).disabled).toBe(false));
    expect(within(dialog).queryByText(/Nie udało się pobrać szablonów/)).toBeNull();

    fireEvent.click(templateRadio(dialog));
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Szablon' }));
    expect(within(dialog).getByRole('option', { name: 'Projekt (20 pkt)' })).toBeTruthy();
  });

  it('clears validation errors when switching the source and hides the reward fields for a template', async () => {
    const { dialog, fetchMock } = renderForm({
      ['GET ' + TEMPLATES_URL]: [() => jsonResponse(200, [template])],
    });
    await waitFor(() => expect(templateRadio(dialog).disabled).toBe(false));
    confirm(dialog);
    expect(within(dialog).getByText('Podaj nazwę aktywności.')).toBeTruthy();
    expect(within(dialog).getByText('Podaj liczbę punktów.')).toBeTruthy();

    fireEvent.click(templateRadio(dialog));
    expect(within(dialog).queryByText('Podaj nazwę aktywności.')).toBeNull();
    expect(within(dialog).queryByText('Podaj liczbę punktów.')).toBeNull();
    expect(within(dialog).getByLabelText('Nazwa (opcjonalnie)')).toBeTruthy();
    expect(within(dialog).queryByLabelText('Typ nagrody')).toBeNull();
    expect(within(dialog).queryByLabelText('Liczba punktów')).toBeNull();

    confirm(dialog);
    expect(within(dialog).getByText('Wybierz szablon z listy.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Od zera' }));
    expect(within(dialog).queryByText('Wybierz szablon z listy.')).toBeNull();
    expect(posts(fetchMock, ACTIVITIES_URL)).toHaveLength(0);
  });

  it('shows a deleted template error at the template field', async () => {
    const { dialog, onSaved } = renderForm({
      ['GET ' + TEMPLATES_URL]: [() => jsonResponse(200, [template])],
      ['POST ' + ACTIVITIES_URL + '/from-template']: [
        () => jsonResponse(404, { statusCode: 404, message: 'Activity template not found' }),
      ],
    });
    await waitFor(() => expect(templateRadio(dialog).disabled).toBe(false));
    fireEvent.click(templateRadio(dialog));
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Szablon' }));
    fireEvent.click(within(dialog).getByRole('option', { name: 'Projekt (20 pkt)' }));
    confirm(dialog);

    const message = 'Szablon nie istnieje lub został usunięty. Odśwież listę.';
    await within(dialog).findByText(message);
    const combobox = within(dialog).getByRole('combobox', { name: 'Szablon' });
    expect(combobox.getAttribute('aria-invalid')).toBe('true');
    expect(fieldError(combobox)).toBe(message);
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
  });
});

describe('ActivityForm reward type', () => {
  it('swaps the points field for the badge name and clears the reward errors', async () => {
    const { dialog, fetchMock, onSaved } = renderForm({
      ['GET ' + TEMPLATES_URL]: [() => jsonResponse(200, [])],
      ['POST ' + ACTIVITIES_URL]: [
        () =>
          jsonResponse(201, {
            ...created,
            rewardType: 'badge',
            points: null,
            badgeName: 'Pionier',
          }),
      ],
    });
    await within(dialog).findByText(/Nie masz jeszcze szablonów/);
    fireEvent.change(within(dialog).getByLabelText('Nazwa aktywności'), {
      target: { value: 'Aktywność' },
    });
    confirm(dialog);
    expect(within(dialog).getByText('Podaj liczbę punktów.')).toBeTruthy();

    fireEvent.change(within(dialog).getByLabelText('Typ nagrody'), { target: { value: 'badge' } });
    expect(within(dialog).queryByText('Podaj liczbę punktów.')).toBeNull();
    expect(within(dialog).queryByLabelText('Liczba punktów')).toBeNull();

    confirm(dialog);
    expect(within(dialog).getByText('Podaj nazwę odznaki.')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Nazwa odznaki'), {
      target: { value: 'Pionier' },
    });
    expect(within(dialog).queryByText('Podaj nazwę odznaki.')).toBeNull();
    confirm(dialog);

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(onSaved.mock.calls[0][1]).toBe('create');
    expect(JSON.parse(String(posts(fetchMock, ACTIVITIES_URL)[0][1]?.body))).toEqual({
      name: 'Aktywność',
      description: null,
      rewardType: 'badge',
      badgeName: 'Pionier',
    });
  });
});

describe('ActivityForm submit', () => {
  it('sends one request on a double click or Enter while saving', async () => {
    let resolve!: (response: Response) => void;
    const { dialog, fetchMock, onSaved } = renderForm({
      ['GET ' + TEMPLATES_URL]: [() => jsonResponse(200, [])],
      ['POST ' + ACTIVITIES_URL]: [() => new Promise<Response>((r) => (resolve = r))],
    });
    await within(dialog).findByText(/Nie masz jeszcze szablonów/);
    const name = within(dialog).getByLabelText('Nazwa aktywności');
    fireEvent.change(name, { target: { value: 'Kartkówka' } });
    fireEvent.change(within(dialog).getByLabelText('Liczba punktów'), { target: { value: '5' } });

    confirm(dialog);
    confirm(dialog);
    fireEvent.keyDown(name, { key: 'Enter' });
    expect(posts(fetchMock, ACTIVITIES_URL)).toHaveLength(1);
    expect((name as HTMLInputElement).disabled).toBe(true);

    resolve(jsonResponse(201, created));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(posts(fetchMock, ACTIVITIES_URL)).toHaveLength(1);
  });

  it('shows a form-level error, keeps the values and allows retrying', async () => {
    const { dialog, onSaved } = renderForm({
      ['GET ' + TEMPLATES_URL]: [() => jsonResponse(200, [])],
      ['POST ' + ACTIVITIES_URL]: [
        () => jsonResponse(500, { statusCode: 500, message: 'Internal server error' }),
        () => jsonResponse(201, created),
      ],
    });
    await within(dialog).findByText(/Nie masz jeszcze szablonów/);
    fireEvent.change(within(dialog).getByLabelText('Nazwa aktywności'), {
      target: { value: 'Kartkówka' },
    });
    fireEvent.change(within(dialog).getByLabelText('Liczba punktów'), { target: { value: '5' } });
    confirm(dialog);

    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'Nie udało się zapisać aktywności. Spróbuj ponownie.',
    );
    expect((within(dialog).getByLabelText('Nazwa aktywności') as HTMLInputElement).value).toBe(
      'Kartkówka',
    );
    expect(onSaved).not.toHaveBeenCalled();

    confirm(dialog);
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(created, 'create'));
  });

  it('maps backend validation messages to the matching fields', async () => {
    const { dialog } = renderForm({
      ['GET ' + TEMPLATES_URL]: [() => jsonResponse(200, [])],
      ['POST ' + ACTIVITIES_URL]: [
        () =>
          jsonResponse(400, {
            statusCode: 400,
            message: 'points must have at most 2 decimal places',
          }),
        () => jsonResponse(403, { statusCode: 403, message: 'Forbidden resource' }),
      ],
    });
    await within(dialog).findByText(/Nie masz jeszcze szablonów/);
    fireEvent.change(within(dialog).getByLabelText('Nazwa aktywności'), {
      target: { value: 'Kartkówka' },
    });
    fireEvent.change(within(dialog).getByLabelText('Liczba punktów'), { target: { value: '5' } });
    confirm(dialog);
    const message = 'Liczba punktów może mieć maksymalnie 2 miejsca po przecinku.';
    await within(dialog).findByText(message);
    const pointsInput = within(dialog).getByLabelText('Liczba punktów');
    expect(pointsInput.getAttribute('aria-invalid')).toBe('true');
    expect(fieldError(pointsInput)).toBe(message);
    expect(within(dialog).queryByRole('alert')).toBeNull();

    confirm(dialog);
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'Nie masz uprawnień do zarządzania aktywnościami w tej grupie.',
    );
    expect(within(dialog).queryByText(message)).toBeNull();
    expect(pointsInput.getAttribute('aria-invalid')).toBe('false');
    expect(fieldError(pointsInput)).toBeNull();
  });
});
