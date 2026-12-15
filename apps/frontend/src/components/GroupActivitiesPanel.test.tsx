// @vitest-environment jsdom
import type { ActivityTemplateDto, GroupActivityDto } from '@gamification/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GroupActivitiesPanel } from './GroupActivitiesPanel';
import { jsonResponse, mockApi, type ApiHandler } from '../test/api';
import { polyfillDialog } from '../test/dialog';

const GROUP_ID = 'g1';
const ACTIVITIES_URL = '/api/groups/g1/activities';
const TEMPLATES_URL = '/api/activity-templates';

const points: GroupActivityDto = {
  id: 'a1',
  groupId: GROUP_ID,
  name: 'Kolokwium 1',
  description: 'Zakres: wykłady 1-3',
  rewardType: 'points',
  points: 10,
  badgeName: null,
  awardCount: 0,
  createdAt: '2026-12-14T10:00:00.000Z',
  updatedAt: '2026-12-14T10:00:00.000Z',
};

const badge: GroupActivityDto = {
  ...points,
  id: 'a2',
  name: 'Aktywność na zajęciach',
  description: null,
  rewardType: 'badge',
  points: null,
  badgeName: 'Aktywny student',
  awardCount: 3,
};

const template: ActivityTemplateDto = {
  id: 't1',
  name: 'Projekt',
  description: 'Projekt zespołowy',
  rewardType: 'points',
  points: 20,
  badgeName: null,
  createdBy: 'u1',
  createdAt: '2026-12-14T10:00:00.000Z',
  updatedAt: '2026-12-14T10:00:00.000Z',
};

function routes(
  activities: GroupActivityDto[],
  templates: ActivityTemplateDto[] = [template],
  extra: Record<string, ApiHandler[]> = {},
): Record<string, ApiHandler[]> {
  return {
    ['GET ' + ACTIVITIES_URL]: [() => jsonResponse(200, activities)],
    ['GET ' + TEMPLATES_URL]: [() => jsonResponse(200, templates)],
    ...extra,
  };
}

async function renderPanel(r: Record<string, ApiHandler[]>) {
  const fetchMock = mockApi(r);
  render(<GroupActivitiesPanel groupId={GROUP_ID} />);
  await screen.findByRole('heading', { level: 2, name: /^Aktywności/ });
  return fetchMock;
}

function calls(fetchMock: ReturnType<typeof mockApi>, method: string, url: string) {
  return fetchMock.mock.calls.filter(
    ([u, init]) => u === url && (init?.method ?? 'GET') === method,
  );
}

function bodyOf(call: readonly unknown[]): unknown {
  return JSON.parse(String((call[1] as RequestInit | undefined)?.body));
}

beforeAll(() => {
  polyfillDialog();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('GroupActivitiesPanel list', () => {
  it('shows the activities with reward, description and award count', async () => {
    await renderPanel(routes([points, badge]));
    expect(await screen.findByRole('heading', { name: 'Aktywności (2)' })).toBeTruthy();
    const rows = screen.getAllByRole('row').map((row) => row.textContent);
    expect(rows[1]).toContain('Kolokwium 1');
    expect(rows[1]).toContain('Zakres: wykłady 1-3');
    expect(rows[1]).toContain('10 pkt');
    expect(rows[2]).toContain('Odznaka: Aktywny student');
    expect(rows[2]).toContain('typ zablokowany');
    expect(within(screen.getAllByRole('row')[2]).getAllByRole('cell')[2].textContent).toBe('3');
  });

  it('shows the empty state', async () => {
    await renderPanel(routes([]));
    expect(await screen.findByText('Brak aktywności w grupie')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Aktywności (0)' })).toBeTruthy();
  });

  it('shows an error with a retry that loads the list', async () => {
    await renderPanel({
      ...routes([]),
      ['GET ' + ACTIVITIES_URL]: [
        () => jsonResponse(500, { statusCode: 500, message: 'Internal server error' }),
        () => jsonResponse(200, [points]),
      ],
    });
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Nie udało się pobrać listy aktywności. Spróbuj ponownie.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
    expect(await screen.findByText('Kolokwium 1')).toBeTruthy();
  });
});

describe('GroupActivitiesPanel create', () => {
  it('validates the form before sending anything', async () => {
    const fetchMock = await renderPanel(routes([]));
    await screen.findByText('Brak aktywności w grupie');
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktywność' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nowa aktywność' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj aktywność' }));

    expect(within(dialog).getByText('Podaj nazwę aktywności.')).toBeTruthy();
    expect(within(dialog).getByText('Podaj liczbę punktów.')).toBeTruthy();
    expect(calls(fetchMock, 'POST', ACTIVITIES_URL)).toHaveLength(0);
  });

  it('creates a points activity from scratch and adds it to the list', async () => {
    const created = { ...points, id: 'a3', name: 'Kartkówka', description: null, points: 2.5 };
    const fetchMock = await renderPanel(
      routes([], [template], { ['POST ' + ACTIVITIES_URL]: [() => jsonResponse(201, created)] }),
    );
    await screen.findByText('Brak aktywności w grupie');
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktywność' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nowa aktywność' });

    fireEvent.change(within(dialog).getByLabelText('Nazwa aktywności'), {
      target: { value: '  Kartkówka ' },
    });
    fireEvent.change(within(dialog).getByLabelText('Liczba punktów'), {
      target: { value: '2,5' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj aktywność' }));

    expect(await screen.findByText('Kartkówka')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Dodano aktywność „Kartkówka”.');
    expect(bodyOf(calls(fetchMock, 'POST', ACTIVITIES_URL)[0])).toEqual({
      name: 'Kartkówka',
      description: null,
      rewardType: 'points',
      points: 2.5,
    });
  });

  it('creates a badge activity', async () => {
    const fetchMock = await renderPanel(
      routes([], [template], { ['POST ' + ACTIVITIES_URL]: [() => jsonResponse(201, badge)] }),
    );
    await screen.findByText('Brak aktywności w grupie');
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktywność' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nowa aktywność' });
    fireEvent.change(within(dialog).getByLabelText('Nazwa aktywności'), {
      target: { value: 'Aktywność na zajęciach' },
    });
    fireEvent.change(within(dialog).getByLabelText('Typ nagrody'), { target: { value: 'badge' } });
    fireEvent.change(within(dialog).getByLabelText('Nazwa odznaki'), {
      target: { value: 'Aktywny student' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj aktywność' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodyOf(calls(fetchMock, 'POST', ACTIVITIES_URL)[0])).toEqual({
      name: 'Aktywność na zajęciach',
      description: null,
      rewardType: 'badge',
      badgeName: 'Aktywny student',
    });
  });

  it('shows a server validation error next to the field', async () => {
    await renderPanel(
      routes([], [template], {
        ['POST ' + ACTIVITIES_URL]: [
          () => jsonResponse(400, { statusCode: 400, message: 'points must be greater than zero' }),
        ],
      }),
    );
    await screen.findByText('Brak aktywności w grupie');
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktywność' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nowa aktywność' });
    fireEvent.change(within(dialog).getByLabelText('Nazwa aktywności'), {
      target: { value: 'X' },
    });
    fireEvent.change(within(dialog).getByLabelText('Liczba punktów'), { target: { value: '5' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj aktywność' }));

    const pointsInput = within(dialog).getByLabelText('Liczba punktów');
    await waitFor(() => expect(pointsInput.getAttribute('aria-invalid')).toBe('true'));
    expect(within(dialog).getByText('Podaj dodatnią liczbę punktów.')).toBeTruthy();
  });

  it('creates an activity from a template, keeping the template name when the name is empty', async () => {
    const created = {
      ...points,
      id: 'a4',
      name: 'Projekt',
      description: 'Projekt zespołowy',
      points: 20,
    };
    const fetchMock = await renderPanel(
      routes([], [template], {
        ['POST ' + ACTIVITIES_URL + '/from-template']: [() => jsonResponse(201, created)],
      }),
    );
    await screen.findByText('Brak aktywności w grupie');
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktywność' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nowa aktywność' });
    fireEvent.click(await within(dialog).findByRole('radio', { name: 'Z szablonu' }));

    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj aktywność' }));
    expect(within(dialog).getByText('Wybierz szablon z listy.')).toBeTruthy();

    const combobox = within(dialog).getByRole('combobox', { name: 'Szablon' });
    fireEvent.click(combobox);
    fireEvent.click(within(dialog).getByRole('option', { name: /Projekt/ }));
    expect(within(dialog).getByText(/Nagroda z szablonu: 20 pkt/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj aktywność' }));

    expect(await screen.findByText('Projekt')).toBeTruthy();
    expect(bodyOf(calls(fetchMock, 'POST', ACTIVITIES_URL + '/from-template')[0])).toEqual({
      templateId: 't1',
    });
  });

  it('sends the name override when creating from a template', async () => {
    const fetchMock = await renderPanel(
      routes([], [template], {
        ['POST ' + ACTIVITIES_URL + '/from-template']: [
          () => jsonResponse(201, { ...points, name: 'Projekt 2' }),
        ],
      }),
    );
    await screen.findByText('Brak aktywności w grupie');
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktywność' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nowa aktywność' });
    fireEvent.click(await within(dialog).findByRole('radio', { name: 'Z szablonu' }));
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Szablon' }));
    fireEvent.click(within(dialog).getByRole('option', { name: /Projekt/ }));
    fireEvent.change(within(dialog).getByLabelText('Nazwa (opcjonalnie)'), {
      target: { value: 'Projekt 2' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj aktywność' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodyOf(calls(fetchMock, 'POST', ACTIVITIES_URL + '/from-template')[0])).toEqual({
      templateId: 't1',
      name: 'Projekt 2',
    });
  });

  it('disables "Z szablonu" when the lecturer has no templates', async () => {
    await renderPanel(routes([], []));
    await screen.findByText('Brak aktywności w grupie');
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktywność' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nowa aktywność' });
    expect(await within(dialog).findByText(/Nie masz jeszcze szablonów/)).toBeTruthy();
    expect(
      (within(dialog).getByRole('radio', { name: 'Z szablonu' }) as HTMLInputElement).disabled,
    ).toBe(true);
  });
});

describe('GroupActivitiesPanel edit', () => {
  it('prefills the form and sends only the changed fields', async () => {
    const fetchMock = await renderPanel(
      routes([points], [template], {
        ['PATCH ' + ACTIVITIES_URL + '/a1']: [
          () => jsonResponse(200, { ...points, name: 'Kolokwium 1a', points: 12 }),
        ],
      }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Edytuj aktywność Kolokwium 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edycja aktywności' });
    expect((within(dialog).getByLabelText('Nazwa aktywności') as HTMLInputElement).value).toBe(
      'Kolokwium 1',
    );
    expect((within(dialog).getByLabelText('Liczba punktów') as HTMLInputElement).value).toBe('10');
    expect((within(dialog).getByLabelText('Typ nagrody') as HTMLSelectElement).disabled).toBe(
      false,
    );

    fireEvent.change(within(dialog).getByLabelText('Nazwa aktywności'), {
      target: { value: 'Kolokwium 1a' },
    });
    fireEvent.change(within(dialog).getByLabelText('Liczba punktów'), { target: { value: '12' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Zapisz zmiany' }));

    expect(await screen.findByText('Kolokwium 1a')).toBeTruthy();
    expect(bodyOf(calls(fetchMock, 'PATCH', ACTIVITIES_URL + '/a1')[0])).toEqual({
      name: 'Kolokwium 1a',
      points: 12,
    });
  });

  it('locks the reward type when the activity has awards, but still allows editing points', async () => {
    const locked = { ...points, awardCount: 2 };
    const fetchMock = await renderPanel(
      routes([locked], [template], {
        ['PATCH ' + ACTIVITIES_URL + '/a1']: [() => jsonResponse(200, { ...locked, points: 8 })],
      }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Edytuj aktywność Kolokwium 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edycja aktywności' });
    expect((within(dialog).getByLabelText('Typ nagrody') as HTMLSelectElement).disabled).toBe(true);
    expect(within(dialog).getByText(/Typu nagrody nie można zmienić/)).toBeTruthy();

    fireEvent.change(within(dialog).getByLabelText('Liczba punktów'), { target: { value: '8' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Zapisz zmiany' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodyOf(calls(fetchMock, 'PATCH', ACTIVITIES_URL + '/a1')[0])).toEqual({ points: 8 });
  });

  it('shows a 409 from the server at the reward type field', async () => {
    await renderPanel(
      routes([points], [template], {
        ['PATCH ' + ACTIVITIES_URL + '/a1']: [
          () =>
            jsonResponse(409, {
              statusCode: 409,
              message: 'Cannot change rewardType of an activity that already has awards',
            }),
        ],
      }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Edytuj aktywność Kolokwium 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edycja aktywności' });
    fireEvent.change(within(dialog).getByLabelText('Typ nagrody'), { target: { value: 'badge' } });
    fireEvent.change(within(dialog).getByLabelText('Nazwa odznaki'), {
      target: { value: 'Pilny' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Zapisz zmiany' }));

    expect(
      await within(dialog).findByText(
        'Nie można zmienić typu nagrody, ponieważ aktywność ma już przyznane nagrody.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Edycja aktywności' })).toBeTruthy();
  });

  it('closes without a request when nothing changed', async () => {
    const fetchMock = await renderPanel(routes([points]));
    fireEvent.click(await screen.findByRole('button', { name: 'Edytuj aktywność Kolokwium 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edycja aktywności' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Zapisz zmiany' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls(fetchMock, 'PATCH', ACTIVITIES_URL + '/a1')).toHaveLength(0);
  });
});

describe('GroupActivitiesPanel save as template and delete', () => {
  it('saves an activity as a template and shows a confirmation', async () => {
    const fetchMock = await renderPanel(
      routes([badge], [], {
        ['POST ' + TEMPLATES_URL]: [
          () => jsonResponse(201, { ...template, name: badge.name, rewardType: 'badge' }),
        ],
      }),
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Zapisz aktywność Aktywność na zajęciach jako szablon',
      }),
    );
    expect(
      await screen.findByText(
        'Zapisano aktywność „Aktywność na zajęciach” jako szablon „Aktywność na zajęciach”.',
      ),
    ).toBeTruthy();
    expect(bodyOf(calls(fetchMock, 'POST', TEMPLATES_URL)[0])).toEqual({
      name: 'Aktywność na zajęciach',
      description: null,
      rewardType: 'badge',
      badgeName: 'Aktywny student',
    });
  });

  it('offers a just saved template when the next activity is created', async () => {
    const saved: ActivityTemplateDto = {
      ...template,
      id: 't2',
      name: 'Kolokwium 1',
      description: 'Zakres: wykłady 1-3',
      points: 10,
    };
    const fetchMock = await renderPanel(
      routes([points], [], {
        ['GET ' + TEMPLATES_URL]: [() => jsonResponse(200, []), () => jsonResponse(200, [saved])],
        ['POST ' + TEMPLATES_URL]: [() => jsonResponse(201, saved)],
        ['POST ' + ACTIVITIES_URL + '/from-template']: [
          () => jsonResponse(201, { ...points, id: 'a5', name: 'Kolokwium 2' }),
        ],
      }),
    );
    await screen.findByText('Kolokwium 1');
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktywność' }));
    const first = await screen.findByRole('dialog', { name: 'Nowa aktywność' });
    expect(await within(first).findByText(/Nie masz jeszcze szablonów/)).toBeTruthy();
    fireEvent.click(within(first).getByRole('button', { name: 'Anuluj' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(
      screen.getByRole('button', { name: 'Zapisz aktywność Kolokwium 1 jako szablon' }),
    );
    await screen.findByText('Zapisano aktywność „Kolokwium 1” jako szablon „Kolokwium 1”.');

    fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktywność' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nowa aktywność' });
    const radio = within(dialog).getByRole('radio', { name: 'Z szablonu' }) as HTMLInputElement;
    await waitFor(() => expect(radio.disabled).toBe(false));
    fireEvent.click(radio);
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Szablon' }));
    fireEvent.click(within(dialog).getByRole('option', { name: 'Kolokwium 1 (10 pkt)' }));
    fireEvent.change(within(dialog).getByLabelText('Nazwa (opcjonalnie)'), {
      target: { value: 'Kolokwium 2' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj aktywność' }));

    expect(await screen.findByText('Kolokwium 2')).toBeTruthy();
    expect(bodyOf(calls(fetchMock, 'POST', ACTIVITIES_URL + '/from-template')[0])).toEqual({
      templateId: 't2',
      name: 'Kolokwium 2',
    });
  });

  it('shows an error toast when saving as a template fails', async () => {
    await renderPanel(
      routes([points], [], {
        ['POST ' + TEMPLATES_URL]: [
          () => jsonResponse(403, { statusCode: 403, message: 'Forbidden resource' }),
        ],
      }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Zapisz aktywność Kolokwium 1 jako szablon' }),
    );
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Nie udało się zapisać aktywności jako szablonu. Nie masz uprawnień do zarządzania aktywnościami w tej grupie.',
    );
  });

  it('asks for confirmation, warns about awards and removes the activity', async () => {
    const fetchMock = await renderPanel(
      routes([points, badge], [], {
        ['DELETE ' + ACTIVITIES_URL + '/a2']: [() => new Response(null, { status: 204 })],
        ['GET ' + ACTIVITIES_URL]: [
          () => jsonResponse(200, [points, badge]),
          () => jsonResponse(200, [points]),
        ],
      }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Usuń aktywność Aktywność na zajęciach' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Usuń aktywność' });
    expect(
      within(dialog).getByText(/usunie także przyznane w niej nagrody \(3 nagrody\)/),
    ).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Anuluj' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls(fetchMock, 'DELETE', ACTIVITIES_URL + '/a2')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Usuń aktywność Aktywność na zajęciach' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Usuń aktywność' })).getByRole('button', {
        name: 'Usuń',
      }),
    );

    expect(await screen.findByText('Usunięto aktywność „Aktywność na zajęciach”.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Aktywność na zajęciach')).toBeNull());
    expect(screen.getByRole('heading', { name: 'Aktywności (1)' })).toBeTruthy();
    expect(calls(fetchMock, 'DELETE', ACTIVITIES_URL + '/a2')).toHaveLength(1);
  });

  it('does not warn about awards for an activity without awards and keeps it on a failed delete', async () => {
    await renderPanel(
      routes([points], [], {
        ['DELETE ' + ACTIVITIES_URL + '/a1']: [
          () => jsonResponse(404, { statusCode: 404, message: 'Activity not found' }),
        ],
      }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Usuń aktywność Kolokwium 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Usuń aktywność' });
    expect(within(dialog).getByText(/Usunąć aktywność „Kolokwium 1”\?/)).toBeTruthy();
    expect(within(dialog).queryByText(/usunie także/)).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }));
    expect(
      await within(dialog).findByText('Aktywność nie istnieje lub została już usunięta.'),
    ).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Usuń aktywność' })).toBeTruthy();
  });
});

describe('GroupActivitiesPanel CodeRabbit review fixes (PR #59)', () => {
  const template2: ActivityTemplateDto = { ...template, id: 't2', name: 'Egzamin', points: 30 };
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  async function fillScratch(dialog: HTMLElement, name: string) {
    fireEvent.change(within(dialog).getByLabelText('Nazwa aktywności'), {
      target: { value: name },
    });
    fireEvent.change(within(dialog).getByLabelText('Liczba punktów'), { target: { value: '5' } });
  }

  it('chooses a template with Enter without submitting the form with the previous template', async () => {
    const fetchMock = await renderPanel(
      routes([], [template, template2], {
        ['POST ' + ACTIVITIES_URL + '/from-template']: [
          () => jsonResponse(201, { ...points, id: 'a5', name: 'Egzamin', points: 30 }),
        ],
      }),
    );
    await screen.findByText('Brak aktywności w grupie');
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktywność' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nowa aktywność' });
    fireEvent.click(await within(dialog).findByRole('radio', { name: 'Z szablonu' }));

    const combobox = within(dialog).getByRole('combobox', { name: 'Szablon' });
    fireEvent.click(combobox);
    fireEvent.click(within(dialog).getByRole('option', { name: /Projekt/ }));
    expect((combobox as HTMLInputElement).value).toMatch(/^Projekt/);

    // Reopen the list, move to the second template and select it with Enter.
    fireEvent.keyDown(combobox, { key: 'ArrowDown' });
    fireEvent.keyDown(combobox, { key: 'ArrowDown' });
    fireEvent.keyDown(combobox, { key: 'Enter' });
    await act(tick);

    expect(calls(fetchMock, 'POST', ACTIVITIES_URL + '/from-template')).toHaveLength(0);
    expect(screen.getByRole('dialog', { name: 'Nowa aktywność' })).toBeTruthy();
    expect((combobox as HTMLInputElement).value).toMatch(/^Egzamin/);
    expect(combobox.getAttribute('aria-expanded')).toBe('false');

    // Enter with the list closed still submits, now with the newly chosen template.
    fireEvent.keyDown(combobox, { key: 'Enter' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodyOf(calls(fetchMock, 'POST', ACTIVITIES_URL + '/from-template')[0])).toEqual({
      templateId: 't2',
    });
  });

  it('ignores a reload after delete that arrives after a newer activity was created', async () => {
    let resolveReload: ((value: Response) => void) | undefined;
    await renderPanel(
      routes([points, badge], [template], {
        ['DELETE ' + ACTIVITIES_URL + '/a2']: [() => new Response(null, { status: 204 })],
        ['POST ' + ACTIVITIES_URL]: [
          () => jsonResponse(201, { ...points, id: 'a3', name: 'Kartkówka' }),
        ],
        ['GET ' + ACTIVITIES_URL]: [
          () => jsonResponse(200, [points, badge]),
          () =>
            new Promise<Response>((res) => {
              resolveReload = res;
            }),
        ],
      }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Usuń aktywność Aktywność na zajęciach' }),
    );
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Usuń aktywność' })).getByRole('button', {
        name: 'Usuń',
      }),
    );
    await waitFor(() => expect(resolveReload).toBeDefined());

    fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktywność' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nowa aktywność' });
    await fillScratch(dialog, 'Kartkówka');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj aktywność' }));
    expect(await screen.findByText('Kartkówka')).toBeTruthy();

    // The reload started after the delete still lists only "Kolokwium 1".
    await act(async () => {
      resolveReload?.(jsonResponse(200, [points]));
      await tick();
    });
    expect(screen.getByText('Kartkówka')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Aktywności (2)' })).toBeTruthy();
  });

  it('shows an activity created while the list is still loading', async () => {
    let resolveInitial: ((value: Response) => void) | undefined;
    mockApi(
      routes([], [template], {
        ['POST ' + ACTIVITIES_URL]: [
          () => jsonResponse(201, { ...points, id: 'a3', name: 'Kartkówka' }),
        ],
        ['GET ' + ACTIVITIES_URL]: [
          () =>
            new Promise<Response>((res) => {
              resolveInitial = res;
            }),
          () => jsonResponse(200, [points, { ...points, id: 'a3', name: 'Kartkówka' }]),
        ],
      }),
    );
    render(<GroupActivitiesPanel groupId={GROUP_ID} />);
    expect(await screen.findByText('Ładowanie aktywności…')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktywność' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nowa aktywność' });
    await fillScratch(dialog, 'Kartkówka');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj aktywność' }));
    expect(await screen.findByText('Dodano aktywność „Kartkówka”.')).toBeTruthy();

    expect(await screen.findByText('Kartkówka')).toBeTruthy();
    // The initial load, sent before the create, must not replace the fresh list.
    await act(async () => {
      resolveInitial?.(jsonResponse(200, [points]));
      await tick();
    });
    expect(screen.getByText('Kartkówka')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Aktywności (2)' })).toBeTruthy();
  });

  it('shows an activity created while the list showed an error', async () => {
    await renderPanel(
      routes([], [template], {
        ['POST ' + ACTIVITIES_URL]: [
          () => jsonResponse(201, { ...points, id: 'a3', name: 'Kartkówka' }),
        ],
        ['GET ' + ACTIVITIES_URL]: [
          () => jsonResponse(500, { statusCode: 500, message: 'Internal server error' }),
          () => jsonResponse(200, [{ ...points, id: 'a3', name: 'Kartkówka' }]),
        ],
      }),
    );
    expect(await screen.findByRole('button', { name: 'Spróbuj ponownie' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktywność' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nowa aktywność' });
    await fillScratch(dialog, 'Kartkówka');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj aktywność' }));

    expect(await screen.findByText('Kartkówka')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Spróbuj ponownie' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Aktywności (1)' })).toBeTruthy();
  });

  it('tells the page when a create, edit or delete dialog is opened', async () => {
    const onDialogOpen = vi.fn();
    mockApi(routes([points]));
    render(<GroupActivitiesPanel groupId={GROUP_ID} onDialogOpen={onDialogOpen} />);
    await screen.findByText('Kolokwium 1');

    fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktywność' }));
    expect(onDialogOpen).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Edytuj aktywność Kolokwium 1' }));
    expect(onDialogOpen).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Usuń aktywność Kolokwium 1' }));
    expect(onDialogOpen).toHaveBeenCalledTimes(3);
  });

  it('keeps an activity submitted during initial loading when the list became ready before the save finished and another activity was created', async () => {
    let resolveInitial: ((value: Response) => void) | undefined;
    let resolveA: ((value: Response) => void) | undefined;
    let resolveReload: ((value: Response) => void) | undefined;
    const activityA = { ...points, id: 'aA', name: 'Aktywność A' };
    const activityB = { ...points, id: 'aB', name: 'Aktywność B' };
    mockApi(
      routes([], [template], {
        ['POST ' + ACTIVITIES_URL]: [
          () =>
            new Promise<Response>((res) => {
              resolveA = res;
            }),
          () => jsonResponse(201, activityB),
        ],
        ['GET ' + ACTIVITIES_URL]: [
          () =>
            new Promise<Response>((res) => {
              resolveInitial = res;
            }),
          () =>
            new Promise<Response>((res) => {
              resolveReload = res;
            }),
        ],
      }),
    );
    render(<GroupActivitiesPanel groupId={GROUP_ID} />);
    expect(await screen.findByText('Ładowanie aktywności…')).toBeTruthy();

    // POST A is sent while the initial list is still loading.
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktywność' }));
    let dialog = await screen.findByRole('dialog', { name: 'Nowa aktywność' });
    await fillScratch(dialog, 'Aktywność A');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj aktywność' }));
    await waitFor(() => expect(resolveA).toBeDefined());

    // The initial GET returns an empty list, so the list is ready.
    await act(async () => {
      resolveInitial?.(jsonResponse(200, []));
      await tick();
    });
    expect(screen.getByText('Brak aktywności w grupie')).toBeTruthy();

    // POST A finishes after that.
    await act(async () => {
      resolveA?.(jsonResponse(201, activityA));
      await tick();
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Aktywność A')).toBeTruthy();

    // Another activity B is created before any reload answers.
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktywność' }));
    dialog = await screen.findByRole('dialog', { name: 'Nowa aktywność' });
    await fillScratch(dialog, 'Aktywność B');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj aktywność' }));
    expect(await screen.findByText('Aktywność B')).toBeTruthy();

    await act(async () => {
      resolveReload?.(jsonResponse(200, [activityA, activityB]));
      await tick();
    });
    expect(screen.getByText('Aktywność A')).toBeTruthy();
    expect(screen.getByText('Aktywność B')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Aktywności (2)' })).toBeTruthy();
  });

  it('keeps an activity submitted while the list showed an error when a retry loaded the list before the save finished and another activity was created', async () => {
    let resolveA: ((value: Response) => void) | undefined;
    let resolveReload: ((value: Response) => void) | undefined;
    const activityA = { ...points, id: 'aA', name: 'Aktywność A' };
    const activityB = { ...points, id: 'aB', name: 'Aktywność B' };
    mockApi(
      routes([], [template], {
        ['POST ' + ACTIVITIES_URL]: [
          () =>
            new Promise<Response>((res) => {
              resolveA = res;
            }),
          () => jsonResponse(201, activityB),
        ],
        ['GET ' + ACTIVITIES_URL]: [
          () => jsonResponse(500, { statusCode: 500, message: 'Internal server error' }),
          () => jsonResponse(200, []),
          () =>
            new Promise<Response>((res) => {
              resolveReload = res;
            }),
        ],
      }),
    );
    render(<GroupActivitiesPanel groupId={GROUP_ID} />);
    expect(await screen.findByRole('button', { name: 'Spróbuj ponownie' })).toBeTruthy();

    // POST A is sent while the list shows the load error.
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktywność' }));
    let dialog = await screen.findByRole('dialog', { name: 'Nowa aktywność' });
    await fillScratch(dialog, 'Aktywność A');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj aktywność' }));
    await waitFor(() => expect(resolveA).toBeDefined());

    // The retry loads an empty list, so the list is ready.
    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
    await screen.findByText('Brak aktywności w grupie');

    await act(async () => {
      resolveA?.(jsonResponse(201, activityA));
      await tick();
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Aktywność A')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Dodaj aktywność' }));
    dialog = await screen.findByRole('dialog', { name: 'Nowa aktywność' });
    await fillScratch(dialog, 'Aktywność B');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj aktywność' }));
    expect(await screen.findByText('Aktywność B')).toBeTruthy();

    await act(async () => {
      resolveReload?.(jsonResponse(200, [activityA, activityB]));
      await tick();
    });
    expect(screen.getByText('Aktywność A')).toBeTruthy();
    expect(screen.getByText('Aktywność B')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Aktywności (2)' })).toBeTruthy();
  });
});

describe('GroupActivitiesPanel import of activity results (SCRUM-148)', () => {
  it('opens the import dialog from an activity row and reloads the list after new awards', async () => {
    const report = {
      activityId: 'a1',
      awarded: 2,
      awardedLogins: ['s1', 's2'],
      alreadyAwarded: 0,
      alreadyAwardedLogins: [],
      notInGroupLogins: [],
      skipped: 0,
      invalid: 0,
      errors: [],
    };
    const fetchMock = await renderPanel({
      ...routes([points], [template], {
        'POST /api/groups/g1/activities/a1/import': [() => jsonResponse(200, report)],
      }),
      ['GET ' + ACTIVITIES_URL]: [
        () => jsonResponse(200, [points]),
        () => jsonResponse(200, [{ ...points, awardCount: 2 }]),
      ],
    });
    await screen.findByRole('button', { name: 'Importuj wyniki aktywności Kolokwium 1 z CSV' });
    const rowCount = () =>
      screen.getByText('Kolokwium 1').closest('tr')?.querySelector('.activities__count')
        ?.textContent;
    expect(rowCount()).toBe('0');
    fireEvent.click(
      screen.getByRole('button', { name: 'Importuj wyniki aktywności Kolokwium 1 z CSV' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('heading', { name: 'Import wyników: Kolokwium 1' }),
    ).toBeTruthy();

    const file = new File(['login,wynik\ns1,5\ns2,5\n'], 'wyniki.csv', { type: 'text/csv' });
    fireEvent.change(within(dialog).getByLabelText('Plik CSV z wynikami'), {
      target: { files: [file] },
    });
    await within(dialog).findByLabelText('Kolumna wyniku');
    fireEvent.change(within(dialog).getByLabelText('Kolumna wyniku'), { target: { value: '1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Importuj' }));
    await within(dialog).findByRole('heading', { name: 'Raport importu wyników' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Zamknij' }));

    expect(
      await screen.findByText(
        'Zaimportowano wyniki aktywności „Kolokwium 1”: przyznano: 2, już miało nagrodę: 0.',
      ),
    ).toBeTruthy();
    await waitFor(() => expect(calls(fetchMock, 'GET', ACTIVITIES_URL)).toHaveLength(2));
    await waitFor(() => expect(rowCount()).toBe('2'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('GroupActivitiesPanel import refreshes students (review of SCRUM-148)', () => {
  async function importWith(report: Record<string, unknown>) {
    const onAwardsChanged = vi.fn();
    const fetchMock = mockApi({
      ...routes([points], [template], {
        'POST /api/groups/g1/activities/a1/import': [() => jsonResponse(200, report)],
      }),
      ['GET ' + ACTIVITIES_URL]: [
        () => jsonResponse(200, [points]),
        () => jsonResponse(200, [{ ...points, awardCount: 2 }]),
      ],
    });
    render(<GroupActivitiesPanel groupId={GROUP_ID} onAwardsChanged={onAwardsChanged} />);
    await screen.findByRole('button', { name: 'Importuj wyniki aktywności Kolokwium 1 z CSV' });
    fireEvent.click(
      screen.getByRole('button', { name: 'Importuj wyniki aktywności Kolokwium 1 z CSV' }),
    );
    const dialog = await screen.findByRole('dialog');
    const file = new File(['login,wynik\ns1,5\n'], 'wyniki.csv', { type: 'text/csv' });
    fireEvent.change(within(dialog).getByLabelText('Plik CSV z wynikami'), {
      target: { files: [file] },
    });
    await within(dialog).findByLabelText('Kolumna wyniku');
    fireEvent.change(within(dialog).getByLabelText('Kolumna wyniku'), { target: { value: '1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Importuj' }));
    await within(dialog).findByRole('heading', { name: 'Raport importu wyników' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Zamknij' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    return { onAwardsChanged, fetchMock };
  }

  const base = {
    activityId: 'a1',
    awardedLogins: [],
    alreadyAwarded: 0,
    alreadyAwardedLogins: [],
    notInGroupLogins: [],
    skipped: 0,
    invalid: 0,
    errors: [],
  };

  it('notifies the page (pointsTotal) and reloads the list once when the import adds awards', async () => {
    const { onAwardsChanged, fetchMock } = await importWith({
      ...base,
      awarded: 2,
      awardedLogins: ['s1', 's2'],
    });
    expect(onAwardsChanged).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(calls(fetchMock, 'GET', ACTIVITIES_URL)).toHaveLength(2));
    expect(calls(fetchMock, 'GET', ACTIVITIES_URL)).toHaveLength(2);
  });

  it('does not notify the page or reload when the import adds no awards', async () => {
    const { onAwardsChanged, fetchMock } = await importWith({
      ...base,
      awarded: 0,
      alreadyAwarded: 1,
      alreadyAwardedLogins: ['s1'],
    });
    expect(onAwardsChanged).not.toHaveBeenCalled();
    expect(calls(fetchMock, 'GET', ACTIVITIES_URL)).toHaveLength(1);
  });
});

describe('GroupActivitiesPanel grading (SCRUM-145, SCRUM-157)', () => {
  it('opens the grading dialog from "Oceń" and reloads the list so awardCount updates', async () => {
    const fetchMock = await renderPanel(
      routes([points], [template], {
        ['GET ' + ACTIVITIES_URL]: [
          () => jsonResponse(200, [points]),
          () => jsonResponse(200, [{ ...points, awardCount: 2 }]),
        ],
        ['GET /api/groups/g1/students']: [
          () =>
            jsonResponse(200, [
              { id: 's1', login: 'anna', assignedAt: '2026-11-18T10:00:00.000Z', pointsTotal: 0 },
              { id: 's2', login: 'bartek', assignedAt: '2026-11-18T10:00:00.000Z', pointsTotal: 0 },
            ]),
        ],
        ['GET /api/groups/g1/activities/a1/awards']: [() => jsonResponse(200, [])],
        ['POST /api/groups/g1/activities/a1/awards']: [
          () =>
            jsonResponse(200, {
              awardedLogins: ['anna', 'bartek'],
              updatedLogins: [],
              alreadyAwardedLogins: [],
              notInGroupLogins: [],
            }),
        ],
      }),
    );
    await screen.findByText('Kolokwium 1');
    fireEvent.click(screen.getByRole('button', { name: 'Oceń aktywność Kolokwium 1' }));
    const grading = await screen.findByRole('dialog', { name: 'Ocenianie: Kolokwium 1' });
    fireEvent.click(await within(grading).findByRole('checkbox', { name: 'Zaznacz wszystkich' }));
    fireEvent.click(within(grading).getByRole('button', { name: 'Przyznaj' }));
    await within(grading).findByText('Przyznano nagrodę: 2.');
    await waitFor(() =>
      expect(within(screen.getAllByRole('row')[1]).getAllByRole('cell')[2].textContent).toBe('2'),
    );
    expect(calls(fetchMock, 'GET', ACTIVITIES_URL)).toHaveLength(2);
    fireEvent.click(within(grading).getByRole('button', { name: 'Anuluj' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Ocenianie: Kolokwium 1' })).toBeNull(),
    );
  });
});
