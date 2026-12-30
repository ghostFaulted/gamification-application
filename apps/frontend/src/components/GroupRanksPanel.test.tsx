// @vitest-environment jsdom
import type { GroupRankDto } from '@gamification/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GroupRanksPanel } from './GroupRanksPanel';
import { jsonResponse, mockApi, type ApiHandler } from '../test/api';
import { polyfillDialog } from '../test/dialog';

const URL = '/api/groups/g1/ranks';
const DUPLICATE = 'Inna ranga w tej grupie ma już taki próg punktowy. Podaj inną wartość.';

function rank(id: string, name: string, minPoints: number): GroupRankDto {
  return {
    id,
    groupId: 'g1',
    name,
    minPoints,
    didacticDescription: null,
    createdAt: '2026-12-14T10:00:00.000Z',
    updatedAt: '2026-12-14T10:00:00.000Z',
  };
}

const novice = rank('r1', 'Nowicjusz', 0);
const master = { ...rank('r2', 'Mistrz', 100), didacticDescription: 'Zna cały materiał' };

function error(status: number, message: string): ApiHandler {
  return () => jsonResponse(status, { statusCode: status, message });
}

function renderPanel(ranks: GroupRankDto[], extra: Record<string, ApiHandler[]> = {}) {
  const fetchMock = mockApi({ [`GET ${URL}`]: [() => jsonResponse(200, ranks)], ...extra });
  const onDialogOpen = vi.fn();
  render(<GroupRanksPanel groupId="g1" onDialogOpen={onDialogOpen} />);
  return { fetchMock, onDialogOpen };
}

function bodies(fetchMock: ReturnType<typeof mockApi>, method: string): unknown[] {
  return fetchMock.mock.calls
    .filter(([, init]) => init?.method === method)
    .map(([, init]) => (init?.body ? JSON.parse(String(init.body)) : undefined));
}

function names(): (string | null)[] {
  return screen
    .getAllByRole('listitem')
    .map((item) => item.querySelector('.ranks__name')!.textContent);
}

function fill(dialog: HTMLElement, label: string, value: string) {
  fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
}

function confirm(dialog: HTMLElement, name: string) {
  fireEvent.click(within(dialog).getByRole('button', { name }));
}

async function openCreate() {
  await screen.findByRole('heading', { name: /^Rangi \(/ });
  fireEvent.click(screen.getByRole('button', { name: 'Dodaj rangę' }));
  return screen.getByRole('dialog', { name: 'Nowa ranga' });
}

beforeAll(() => {
  polyfillDialog();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('GroupRanksPanel', () => {
  it('lists ranks by threshold ascending with their descriptions', async () => {
    renderPanel([master, novice]);
    expect(await screen.findByRole('heading', { name: 'Rangi (2)' })).toBeTruthy();
    expect(names()).toEqual(['Nowicjusz', 'Mistrz']);
    expect(screen.getByText('od 0 pkt')).toBeTruthy();
    expect(screen.getByText('Zna cały materiał')).toBeTruthy();
  });

  it('retries after a load error and allows adding only once the list is loaded', async () => {
    renderPanel([], {
      [`GET ${URL}`]: [error(500, 'Internal server error'), () => jsonResponse(200, [])],
    });
    const add = screen.getByRole('button', { name: 'Dodaj rangę' }) as HTMLButtonElement;
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Nie udało się pobrać listy rang. Spróbuj ponownie.',
    );
    expect(add.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
    expect(await screen.findByText('Brak rang w grupie')).toBeTruthy();
    expect(add.disabled).toBe(false);
  });

  it('validates required fields before sending', async () => {
    const { fetchMock } = renderPanel([]);
    const dialog = await openCreate();
    confirm(dialog, 'Dodaj rangę');
    expect(within(dialog).getByText('Podaj nazwę rangi.')).toBeTruthy();
    expect(within(dialog).getByText('Podaj próg punktowy.')).toBeTruthy();
    expect(bodies(fetchMock, 'POST')).toEqual([]);
  });

  it('creates a rank and puts it in threshold order', async () => {
    const { fetchMock, onDialogOpen } = renderPanel([novice, master], {
      [`POST ${URL}`]: [() => jsonResponse(201, rank('r3', 'Adept', 12.5))],
    });
    const dialog = await openCreate();
    expect(onDialogOpen).toHaveBeenCalledTimes(1);
    fill(dialog, 'Nazwa rangi', ' Adept ');
    fill(dialog, 'Próg punktowy', '12,5');
    confirm(dialog, 'Dodaj rangę');

    expect(await screen.findByText('Dodano rangę „Adept”.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(names()).toEqual(['Nowicjusz', 'Adept', 'Mistrz']);
    expect(bodies(fetchMock, 'POST')).toEqual([
      { name: 'Adept', minPoints: 12.5, didacticDescription: null },
    ]);
  });

  it('shows a 409 at the threshold field, keeps the input and lets the user correct it', async () => {
    renderPanel([master], {
      [`POST ${URL}`]: [
        error(409, 'Rank with this minPoints already exists in the group'),
        () => jsonResponse(201, rank('r3', 'Ekspert', 101)),
      ],
    });
    const dialog = await openCreate();
    fill(dialog, 'Nazwa rangi', 'Ekspert');
    fill(dialog, 'Próg punktowy', '100');
    confirm(dialog, 'Dodaj rangę');

    expect(await within(dialog).findByText(DUPLICATE)).toBeTruthy();
    const points = within(dialog).getByLabelText('Próg punktowy') as HTMLInputElement;
    expect(points.getAttribute('aria-invalid')).toBe('true');
    expect(points.value).toBe('100');
    expect((within(dialog).getByLabelText('Nazwa rangi') as HTMLInputElement).value).toBe(
      'Ekspert',
    );

    fill(dialog, 'Próg punktowy', '101');
    expect(within(dialog).queryByText(DUPLICATE)).toBeNull();
    confirm(dialog, 'Dodaj rangę');
    await waitFor(() => expect(names()).toEqual(['Mistrz', 'Ekspert']));
  });

  it('edits only the changed fields and re-sorts the list', async () => {
    const { fetchMock } = renderPanel([novice, master], {
      [`PATCH ${URL}/r1`]: [() => jsonResponse(200, { ...novice, minPoints: 200 })],
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Edytuj rangę Nowicjusz' }));
    const dialog = screen.getByRole('dialog', { name: 'Edycja rangi' });
    expect((within(dialog).getByLabelText('Próg punktowy') as HTMLInputElement).value).toBe('0');
    fill(dialog, 'Próg punktowy', '200');
    confirm(dialog, 'Zapisz zmiany');

    await waitFor(() => expect(names()).toEqual(['Mistrz', 'Nowicjusz']));
    expect(bodies(fetchMock, 'PATCH')).toEqual([{ minPoints: 200 }]);
  });

  it('closes an unchanged edit without a request or a "saved" message', async () => {
    const { fetchMock } = renderPanel([novice]);
    fireEvent.click(await screen.findByRole('button', { name: 'Edytuj rangę Nowicjusz' }));
    confirm(screen.getByRole('dialog', { name: 'Edycja rangi' }), 'Zapisz zmiany');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText(/Zapisano zmiany/)).toBeNull();
    expect(bodies(fetchMock, 'PATCH')).toEqual([]);
  });

  it('shows a 409 when editing and a 403 as a form error', async () => {
    renderPanel([novice, master], {
      [`PATCH ${URL}/r1`]: [error(409, 'Duplicate'), error(403, 'Forbidden')],
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Edytuj rangę Nowicjusz' }));
    const dialog = screen.getByRole('dialog', { name: 'Edycja rangi' });
    fill(dialog, 'Próg punktowy', '100');
    confirm(dialog, 'Zapisz zmiany');
    expect(await within(dialog).findByText(DUPLICATE)).toBeTruthy();
    confirm(dialog, 'Zapisz zmiany');
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'Nie masz uprawnień do zarządzania rangami w tej grupie.',
    );
    expect(names()).toEqual(['Nowicjusz', 'Mistrz']);
  });

  it('deletes a rank only after confirmation', async () => {
    const { fetchMock } = renderPanel([novice, master], {
      [`DELETE ${URL}/r1`]: [() => new Response(null, { status: 204 })],
    });
    const remove = await screen.findByRole('button', { name: 'Usuń rangę Nowicjusz' });
    fireEvent.click(remove);
    const dialog = screen.getByRole('dialog', { name: 'Usuń rangę' });
    expect(dialog.textContent).toContain('Usunąć rangę „Nowicjusz” (od 0 pkt)?');
    confirm(dialog, 'Anuluj');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(bodies(fetchMock, 'DELETE')).toHaveLength(0);

    fireEvent.click(remove);
    confirm(screen.getByRole('dialog', { name: 'Usuń rangę' }), 'Usuń');
    expect(await screen.findByText('Usunięto rangę „Nowicjusz”.')).toBeTruthy();
    expect(names()).toEqual(['Mistrz']);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Rangi (1)' }));
  });

  it('keeps the rank when deleting fails and drops it when it was already gone', async () => {
    renderPanel([novice], {
      [`GET ${URL}`]: [() => jsonResponse(200, [novice]), () => jsonResponse(200, [])],
      [`DELETE ${URL}/r1`]: [error(500, 'Internal server error'), error(404, 'Not Found')],
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Usuń rangę Nowicjusz' }));
    const dialog = screen.getByRole('dialog', { name: 'Usuń rangę' });
    confirm(dialog, 'Usuń');
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'Nie udało się usunąć rangi. Spróbuj ponownie.',
    );
    expect(names()).toEqual(['Nowicjusz']);
    confirm(dialog, 'Usuń');
    expect(await screen.findByText('Ranga „Nowicjusz” była już usunięta.')).toBeTruthy();
    expect(screen.getByText('Brak rang w grupie')).toBeTruthy();
  });

  it('shows the reloaded list, sorted, when the rank was already gone', async () => {
    const adept = rank('r3', 'Adept', 50);
    const expert = rank('r4', 'Ekspert', 200);
    renderPanel([novice, master], {
      // Another session deleted both ranks and added two new ones.
      [`GET ${URL}`]: [
        () => jsonResponse(200, [novice, master]),
        () => jsonResponse(200, [expert, adept]),
      ],
      [`DELETE ${URL}/r1`]: [error(404, 'Not Found')],
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Usuń rangę Nowicjusz' }));
    confirm(screen.getByRole('dialog', { name: 'Usuń rangę' }), 'Usuń');
    expect(await screen.findByText('Ranga „Nowicjusz” była już usunięta.')).toBeTruthy();
    expect(names()).toEqual(['Adept', 'Ekspert']);
  });

  it.each<[string, ApiHandler, string]>([
    ['the group is gone', error(404, 'Not Found'), 'Grupa nie istnieje lub została usunięta.'],
    [
      'the rank is still listed',
      () => jsonResponse(200, [novice]),
      'Nie udało się usunąć rangi. Spróbuj ponownie.',
    ],
  ])('keeps the rank after a 404 when %s', async (_case, secondList, message) => {
    renderPanel([novice], {
      [`GET ${URL}`]: [() => jsonResponse(200, [novice]), secondList],
      // The wording must not matter, even when it mentions the rank.
      [`DELETE ${URL}/r1`]: [error(404, 'Rank not found')],
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Usuń rangę Nowicjusz' }));
    const dialog = screen.getByRole('dialog', { name: 'Usuń rangę' });
    confirm(dialog, 'Usuń');
    expect((await within(dialog).findByRole('alert')).textContent).toBe(message);
    expect(names()).toEqual(['Nowicjusz']);
  });
});
