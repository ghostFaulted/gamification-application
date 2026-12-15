// @vitest-environment jsdom
import type { ActivityImportReport, GroupActivityDto } from '@gamification/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ImportActivityResultsDialog } from './ImportActivityResultsDialog';
import { jsonResponse, mockApi } from '../test/api';
import { polyfillDialog } from '../test/dialog';

const activity: GroupActivityDto = {
  id: 'a1',
  groupId: 'g1',
  name: 'Kolokwium 1',
  description: null,
  rewardType: 'points',
  points: 10,
  badgeName: null,
  awardCount: 0,
  createdAt: '2026-12-14T10:00:00.000Z',
  updatedAt: '2026-12-14T10:00:00.000Z',
};

const IMPORT_URL = '/api/groups/g1/activities/a1/import';

const report: ActivityImportReport = {
  activityId: 'a1',
  awarded: 1,
  awardedLogins: ['s1'],
  alreadyAwarded: 1,
  alreadyAwardedLogins: ['s2'],
  notInGroupLogins: ['outsider'],
  skipped: 2,
  invalid: 1,
  errors: [{ row: 5, value: 's3', reason: 'Result is not a number of points' }],
};

function renderDialog(handler = () => jsonResponse(200, report)) {
  const fetchMock = mockApi({ ['POST ' + IMPORT_URL]: [handler] });
  const onImported = vi.fn();
  const onCancel = vi.fn();
  render(
    <ImportActivityResultsDialog
      groupId="g1"
      activity={activity}
      onCancel={onCancel}
      onImported={onImported}
    />,
  );
  return { fetchMock, onImported, onCancel };
}

async function chooseFile(content: string, name = 'wyniki.csv') {
  const file = new File([content], name, { type: 'text/csv' });
  fireEvent.change(screen.getByLabelText('Plik CSV z wynikami'), { target: { files: [file] } });
  return file;
}

beforeAll(() => {
  polyfillDialog();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ImportActivityResultsDialog (SCRUM-148)', () => {
  it('shows detected headers and preselects the login column', async () => {
    renderDialog();
    await chooseFile('Imię;login;Punkty\nJan;s1;5\n');

    const headers = await screen.findByRole('list', { name: 'Wykryte nagłówki' });
    expect(
      within(headers)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Imię', 'login', 'Punkty']);
    expect(screen.getByText(/separator średnik, wierszy z danymi: 1/)).toBeTruthy();
    expect((screen.getByLabelText('Kolumna studenta') as HTMLSelectElement).value).toBe('1');
    expect((screen.getByLabelText('Login') as HTMLInputElement).checked).toBe(true);
  });

  it('does not preselect a login or e-mail column whose header is duplicated', async () => {
    renderDialog();
    await chooseFile('login,Login,wynik\ns1,s1,5\n');
    expect(((await screen.findByLabelText('Kolumna studenta')) as HTMLSelectElement).value).toBe(
      '',
    );

    await chooseFile('E-mail,e-mail,wynik\ns1@x,s1@x,5\n', 'maile.csv');
    await screen.findByText(/plik „maile.csv”/);
    expect((screen.getByLabelText('Kolumna studenta') as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('Login') as HTMLInputElement).checked).toBe(true);
  });

  it('preselects the e-mail column when the login header is duplicated', async () => {
    renderDialog();
    await chooseFile('login,LOGIN,E-mail,wynik\ns1,s1,s1@x,5\n');
    expect(((await screen.findByLabelText('Kolumna studenta')) as HTMLSelectElement).value).toBe(
      '2',
    );
    expect((screen.getByLabelText('E-mail') as HTMLInputElement).checked).toBe(true);
  });

  it('does not send the import when a duplicated column is selected', async () => {
    const { fetchMock } = renderDialog();
    await chooseFile('login,Login,wynik\ns1,s1,5\n');
    await screen.findByLabelText('Kolumna studenta');
    fireEvent.change(screen.getByLabelText('Kolumna studenta'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Kolumna wyniku'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Importuj' }));

    expect(
      await screen.findByText(
        'Nagłówek kolumny studenta powtarza się w pliku. Wybierz inną kolumnę.',
      ),
    ).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => url === IMPORT_URL)).toBe(false);
  });

  it('requires both columns and different ones', async () => {
    const { fetchMock } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Importuj' }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Wybierz plik CSV.');

    await chooseFile('kol1,kol2\na,b\n');
    await screen.findByLabelText('Kolumna studenta');
    fireEvent.click(screen.getByRole('button', { name: 'Importuj' }));
    expect(await screen.findByText('Wybierz kolumnę studenta.')).toBeTruthy();
    expect(screen.getByText('Wybierz kolumnę wyniku.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Kolumna studenta'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Kolumna wyniku'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Importuj' }));
    expect(
      await screen.findByText('Kolumna wyniku musi być inna niż kolumna studenta.'),
    ).toBeTruthy();
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
  });

  it('sends the file and mapping, then shows the report', async () => {
    const { fetchMock, onImported } = renderDialog();
    const file = await chooseFile('E-mail,Ocena\ns1@st.amu.edu.pl,5\n');
    await screen.findByLabelText('Kolumna studenta');
    expect((screen.getByLabelText('E-mail') as HTMLInputElement).checked).toBe(true);
    fireEvent.change(screen.getByLabelText('Kolumna wyniku'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Importuj' }));

    expect(await screen.findByRole('heading', { name: 'Raport importu wyników' })).toBeTruthy();
    const call = fetchMock.mock.calls.find(([url]) => url === IMPORT_URL)!;
    const body = (call[1] as RequestInit).body as FormData;
    expect((body.get('file') as File).name).toBe(file.name);
    expect(body.get('studentColumn')).toBe('E-mail');
    expect(body.get('studentIdentifier')).toBe('email');
    expect(body.get('resultColumn')).toBe('Ocena');

    expect(screen.getByText('Przyznano nagrody').nextSibling?.textContent).toBe('1');
    expect(screen.getByText('s1')).toBeTruthy();
    expect(screen.getByText('outsider')).toBeTruthy();
    expect(screen.getByText('Wynik nie jest liczbą punktów')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Anuluj' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Zamknij' }));
    expect(onImported).toHaveBeenCalledWith(report);
  });

  it('shows a Polish error when the import fails and keeps the form', async () => {
    renderDialog(() => jsonResponse(404, { message: 'Activity not found', statusCode: 404 }));
    await chooseFile('login,wynik\ns1,5\n');
    await screen.findByLabelText('Kolumna studenta');
    fireEvent.change(screen.getByLabelText('Kolumna wyniku'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Importuj' }));

    expect(
      await screen.findByText(
        'Aktywność lub grupa nie istnieje albo została usunięta. Odśwież listę.',
      ),
    ).toBeTruthy();
    expect(screen.getByLabelText('Kolumna wyniku')).toBeTruthy();
  });

  it('rejects a non-CSV file and a file with one column', async () => {
    renderDialog();
    await chooseFile('x', 'wyniki.txt');
    expect(await screen.findByText('Dozwolone są tylko pliki .csv.')).toBeTruthy();

    await chooseFile('login\ns1\n');
    await waitFor(() =>
      expect(
        screen.getByText('Plik CSV musi mieć co najmniej dwie kolumny: studenta i wynik.'),
      ).toBeTruthy(),
    );
  });
});
