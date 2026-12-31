// @vitest-environment jsdom
import type { ActivityImportReport, GroupActivityDto } from '@gamification/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ImportActivityResultsDialog } from './ImportActivityResultsDialog';
import { jsonResponse, mockApi, type ApiHandler } from '../test/api';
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

function renderDialog(handler: ApiHandler = () => jsonResponse(200, report)) {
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

describe('ImportActivityResultsDialog file reading, report dismissal and column constraints', () => {
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  function fileWithRead(content: string, name: string, read: Promise<ArrayBuffer>) {
    const file = new File([content], name, { type: 'text/csv' });
    Object.defineProperty(file, 'arrayBuffer', { value: () => read });
    return file;
  }

  function select(file: File) {
    fireEvent.change(screen.getByLabelText('Plik CSV z wynikami'), { target: { files: [file] } });
  }

  it('shows a file error when the file cannot be read and hides the previous preview', async () => {
    renderDialog();
    await chooseFile('login,wynik\ns1,5\n', 'pierwszy.csv');
    await screen.findByText(/plik „pierwszy.csv”/);

    const failed = deferred<ArrayBuffer>();
    select(fileWithRead('login,wynik\n', 'drugi.csv', failed.promise));
    failed.reject(new DOMException('read failed', 'NotReadableError'));

    expect(
      await screen.findByText('Nie udało się odczytać pliku. Wybierz plik ponownie.'),
    ).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Wykryte nagłówki' })).toBeNull();
    expect(screen.queryByLabelText('Kolumna studenta')).toBeNull();
  });

  it('hides the previous file and disables import while the new file is being read', async () => {
    const { fetchMock } = renderDialog();
    await chooseFile('login,wynik\ns1,5\n', 'pierwszy.csv');
    await screen.findByText(/plik „pierwszy.csv”/);
    fireEvent.change(screen.getByLabelText('Kolumna wyniku'), { target: { value: '1' } });

    const pending = deferred<ArrayBuffer>();
    select(fileWithRead('E-mail;Punkty\ns2@x;5\n', 'drugi.csv', pending.promise));

    expect(await screen.findByText('Wczytywanie pliku…')).toBeTruthy();
    expect(screen.queryByText(/plik „pierwszy.csv”/)).toBeNull();
    expect(screen.queryByLabelText('Kolumna studenta')).toBeNull();
    const confirm = screen.getByRole('button', { name: 'Importuj' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.click(confirm);
    expect(fetchMock.mock.calls.some(([url]) => url === IMPORT_URL)).toBe(false);

    pending.resolve(await new Blob(['E-mail;Punkty\ns2@x;5\n']).arrayBuffer());
    await screen.findByText(/plik „drugi.csv”/);
    expect(screen.queryByText('Wczytywanie pliku…')).toBeNull();
    expect((screen.getByRole('button', { name: 'Importuj' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it('ignores a stale read that finishes after a newer selection', async () => {
    renderDialog();
    const slow = deferred<ArrayBuffer>();
    select(fileWithRead('login,wynik\ns1,5\n', 'wolny.csv', slow.promise));
    await screen.findByText('Wczytywanie pliku…');

    await chooseFile('E-mail;Punkty;Uwagi\ns2@x;5;ok\n', 'szybki.csv');
    await screen.findByText(/plik „szybki.csv”/);

    slow.resolve(await new Blob(['login,wynik\ns1,5\n']).arrayBuffer());
    await waitFor(() => expect(screen.queryByText(/plik „wolny.csv”/)).toBeNull());
    expect(screen.getByText(/plik „szybki.csv”/)).toBeTruthy();
    expect((screen.getByLabelText('Kolumna studenta') as HTMLSelectElement).value).toBe('0');
    expect((screen.getByLabelText('E-mail') as HTMLInputElement).checked).toBe(true);
  });

  it('treats Escape on the report like "Zamknij"', async () => {
    const { onImported, onCancel } = renderDialog();
    await chooseFile('login,wynik\ns1,5\n');
    await screen.findByLabelText('Kolumna studenta');
    fireEvent.change(screen.getByLabelText('Kolumna wyniku'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Importuj' }));
    await screen.findByRole('heading', { name: 'Raport importu wyników' });

    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(onImported).toHaveBeenCalledWith(report);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('treats a backdrop click on the report like "Zamknij"', async () => {
    const { onImported, onCancel } = renderDialog();
    await chooseFile('login,wynik\ns1,5\n');
    await screen.findByLabelText('Kolumna studenta');
    fireEvent.change(screen.getByLabelText('Kolumna wyniku'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Importuj' }));
    await screen.findByRole('heading', { name: 'Raport importu wyników' });

    fireEvent.click(screen.getByRole('dialog'));
    expect(onImported).toHaveBeenCalledWith(report);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('still cancels on Escape before an import', async () => {
    const { onImported, onCancel } = renderDialog();
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onImported).not.toHaveBeenCalled();
  });

  it('disables unnamed and too long headers in both column selects', async () => {
    renderDialog();
    const long = 'x'.repeat(201);
    await chooseFile(`login,,${long},wynik\ns1,a,b,5\n`);
    const student = (await screen.findByLabelText('Kolumna studenta')) as HTMLSelectElement;
    const result = screen.getByLabelText('Kolumna wyniku') as HTMLSelectElement;

    for (const select of [student, result]) {
      const options = within(select).getAllByRole('option') as HTMLOptionElement[];
      expect(options.map((o) => o.disabled)).toEqual([false, false, true, true, false]);
    }
    expect(within(student).getByText('(kolumna 2 bez nazwy) (niepoprawny nagłówek)')).toBeTruthy();
  });

  it('does not send a selected header that the backend would reject', async () => {
    const { fetchMock } = renderDialog();
    await chooseFile('login,,wynik\ns1,a,5\n');
    await screen.findByLabelText('Kolumna studenta');
    fireEvent.change(screen.getByLabelText('Kolumna wyniku'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Importuj' }));

    expect(
      await screen.findByText(
        'Kolumna wyniku nie ma poprawnego nagłówka (pusty lub dłuższy niż 200 znaków). Popraw nagłówek w pliku.',
      ),
    ).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => url === IMPORT_URL)).toBe(false);
  });
});

describe('ImportActivityResultsDialog accessibility, double submit and server errors (review of SCRUM-148)', () => {
  it('links select errors to the select with aria-describedby and role="alert"', async () => {
    renderDialog();
    await chooseFile('kol1,kol2\na,b\n');
    await screen.findByLabelText('Kolumna studenta');
    fireEvent.click(screen.getByRole('button', { name: 'Importuj' }));

    const studentError = await screen.findByText('Wybierz kolumnę studenta.');
    expect(studentError.getAttribute('role')).toBe('alert');
    expect(screen.getByLabelText('Kolumna studenta').getAttribute('aria-describedby')).toBe(
      studentError.id,
    );
    const resultError = screen.getByText('Wybierz kolumnę wyniku.');
    expect(resultError.getAttribute('role')).toBe('alert');
    expect(
      screen.getByLabelText('Kolumna wyniku').getAttribute('aria-describedby')?.split(' '),
    ).toContain(resultError.id);
  });

  it('shows a result format hint matching the reward type', async () => {
    renderDialog();
    await chooseFile('login,wynik\ns1,5\n');
    await screen.findByLabelText('Kolumna wyniku');
    expect(screen.getByText(/Punkty: liczba z przecinkiem lub kropką/)).toBeTruthy();
    expect(screen.getByLabelText('Kolumna wyniku').getAttribute('aria-describedby')).toMatch(
      /-result-hint$/,
    );
    cleanup();

    render(
      <ImportActivityResultsDialog
        groupId="g1"
        activity={{ ...activity, rewardType: 'badge', points: null, badgeName: 'Aktywny' }}
        onCancel={vi.fn()}
        onImported={vi.fn()}
      />,
    );
    await chooseFile('login,wynik\ns1,tak\n');
    await screen.findByLabelText('Kolumna wyniku');
    expect(screen.getByText(/Odznaka: 1, tak, yes, true, x, \+, zal lub ok/)).toBeTruthy();
  });

  it('sends only one request when "Importuj" is clicked twice', async () => {
    let resolveResponse!: (response: Response) => void;
    const { fetchMock } = renderDialog(
      () =>
        new Promise<Response>((resolve) => {
          resolveResponse = resolve;
        }),
    );
    await chooseFile('login,wynik\ns1,5\n');
    await screen.findByLabelText('Kolumna studenta');
    fireEvent.change(screen.getByLabelText('Kolumna wyniku'), { target: { value: '1' } });
    const button = screen.getByRole('button', { name: 'Importuj' });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(screen.getByRole('button', { name: /Importuj/ }));

    await waitFor(() =>
      expect(fetchMock.mock.calls.filter(([url]) => url === IMPORT_URL)).toHaveLength(1),
    );
    resolveResponse(jsonResponse(200, report));
    await screen.findByRole('heading', { name: 'Raport importu wyników' });
    expect(fetchMock.mock.calls.filter(([url]) => url === IMPORT_URL)).toHaveLength(1);
  });

  it('shows a Polish error for a 400 response and keeps the form', async () => {
    renderDialog(() =>
      jsonResponse(400, {
        message: 'studentColumn "login" matches more than one header of the CSV file',
        statusCode: 400,
      }),
    );
    await chooseFile('login,wynik\ns1,5\n');
    await screen.findByLabelText('Kolumna studenta');
    fireEvent.change(screen.getByLabelText('Kolumna wyniku'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Importuj' }));

    expect(
      await screen.findByText(
        'Wybrana kolumna występuje w pliku więcej niż raz. Zmień nazwy nagłówków w pliku.',
      ),
    ).toBeTruthy();
    expect(screen.getByLabelText('Kolumna wyniku')).toBeTruthy();
  });
});

describe('ImportActivityResultsDialog dropzone (SCRUM-164)', () => {
  function dropzone(): HTMLLabelElement {
    const zone = screen
      .getByLabelText('Plik CSV z wynikami')
      .closest('label.activity-import__dropzone');
    if (!zone) throw new Error('dropzone not found');
    return zone as HTMLLabelElement;
  }

  function drop(file: File) {
    fireEvent.drop(dropzone(), { dataTransfer: { files: [file], types: ['Files'] } });
  }

  it('accepts a CSV file dropped on the dropzone and shows its headers', async () => {
    renderDialog();
    expect(dropzone().textContent).toContain('Przeciągnij plik CSV tutaj lub kliknij, aby wybrać');

    fireEvent.dragOver(dropzone(), { dataTransfer: { files: [], types: ['Files'] } });
    expect(dropzone().classList.contains('activity-import__dropzone--active')).toBe(true);
    drop(new File(['login,wynik\ns1,5\n'], 'wyniki.csv', { type: 'text/csv' }));
    expect(dropzone().classList.contains('activity-import__dropzone--active')).toBe(false);

    await screen.findByText(/plik „wyniki.csv”/);
    expect(dropzone().classList.contains('activity-import__dropzone--selected')).toBe(true);
    expect(screen.getByText('Plik gotowy do importu')).toBeTruthy();
    expect((screen.getByLabelText('Kolumna studenta') as HTMLSelectElement).value).toBe('0');
    expect(screen.getByRole('button', { name: 'Usuń plik' })).toBeTruthy();
  });

  it('imports the file chosen by dropping, with the mapped columns', async () => {
    const { fetchMock } = renderDialog();
    drop(new File(['login;wynik\ns1;5\n'], 'wyniki.csv', { type: 'text/csv' }));
    await screen.findByLabelText('Kolumna studenta');
    fireEvent.change(screen.getByLabelText('Kolumna wyniku'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Importuj' }));

    await screen.findByRole('heading', { name: 'Raport importu wyników' });
    const call = fetchMock.mock.calls.find(([url]) => url === IMPORT_URL)!;
    const body = (call[1] as RequestInit).body as FormData;
    expect((body.get('file') as File).name).toBe('wyniki.csv');
    expect(body.get('resultColumn')).toBe('wynik');
  });

  it('rejects a dropped file that is not a CSV and marks the dropzone as invalid', async () => {
    renderDialog();
    drop(new File(['x'], 'wyniki.txt', { type: 'text/plain' }));

    expect(await screen.findByText('Dozwolone są tylko pliki .csv.')).toBeTruthy();
    expect(screen.getByText('Nieprawidłowy plik: wyniki.txt')).toBeTruthy();
    expect(screen.getByText('Wybierz plik z rozszerzeniem .csv')).toBeTruthy();
    expect(dropzone().classList.contains('activity-import__dropzone--error')).toBe(true);
    expect(screen.queryByLabelText('Kolumna studenta')).toBeNull();
    const input = screen.getByLabelText('Plik CSV z wynikami');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')?.split(' ')).toContain(
      screen.getByRole('alert').id,
    );
  });

  it('drops the previous file when a dropped replacement is invalid', async () => {
    renderDialog();
    await chooseFile('login,wynik\ns1,5\n', 'pierwszy.csv');
    await screen.findByText(/plik „pierwszy.csv”/);

    drop(new File(['x'], 'notatki.txt', { type: 'text/plain' }));

    expect(await screen.findByText('Dozwolone są tylko pliki .csv.')).toBeTruthy();
    expect(screen.queryByText(/plik „pierwszy.csv”/)).toBeNull();
    expect(screen.queryByLabelText('Kolumna studenta')).toBeNull();
  });

  it('ignores a file dropped while the import is running', async () => {
    let resolveResponse!: (response: Response) => void;
    const { fetchMock } = renderDialog(
      () =>
        new Promise<Response>((resolve) => {
          resolveResponse = resolve;
        }),
    );
    await chooseFile('login,wynik\ns1,5\n', 'pierwszy.csv');
    await screen.findByLabelText('Kolumna studenta');
    fireEvent.change(screen.getByLabelText('Kolumna wyniku'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Importuj' }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.filter(([url]) => url === IMPORT_URL)).toHaveLength(1),
    );
    expect(dropzone().classList.contains('activity-import__dropzone--disabled')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Usuń plik' })).toBeNull();

    fireEvent.dragOver(dropzone(), { dataTransfer: { files: [], types: ['Files'] } });
    expect(dropzone().classList.contains('activity-import__dropzone--active')).toBe(false);
    drop(new File(['E-mail,wynik\ns2@x,5\n'], 'drugi.csv', { type: 'text/csv' }));

    resolveResponse(jsonResponse(200, report));
    await screen.findByRole('heading', { name: 'Raport importu wyników' });
    const call = fetchMock.mock.calls.find(([url]) => url === IMPORT_URL)!;
    expect(((call[1] as RequestInit).body as FormData).get('file')).toHaveProperty(
      'name',
      'pierwszy.csv',
    );
  });

  it('removes the selected file with "Usuń plik" and resets the column mapping', async () => {
    const { fetchMock } = renderDialog();
    await chooseFile('login,wynik\ns1,5\n');
    await screen.findByLabelText('Kolumna studenta');
    fireEvent.change(screen.getByLabelText('Kolumna wyniku'), { target: { value: '1' } });

    fireEvent.click(screen.getByRole('button', { name: 'Usuń plik' }));

    expect(screen.queryByLabelText('Kolumna studenta')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Usuń plik' })).toBeNull();
    expect(dropzone().textContent).toContain('Przeciągnij plik CSV tutaj lub kliknij, aby wybrać');
    fireEvent.click(screen.getByRole('button', { name: 'Importuj' }));
    expect(await screen.findByText('Wybierz plik CSV.')).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => url === IMPORT_URL)).toBe(false);
  });

  it('keeps the selected CSV and column mapping when dropped data contains no file', async () => {
    renderDialog();
    drop(new File(['login,wynik\ns1,5\n'], 'wyniki.csv', { type: 'text/csv' }));
    await screen.findByLabelText('Kolumna studenta');
    fireEvent.change(screen.getByLabelText('Kolumna wyniku'), { target: { value: '1' } });

    fireEvent.drop(dropzone(), {
      dataTransfer: { files: [], types: ['text/plain'], getData: () => 'tekst' },
    });

    expect(await screen.findByText('Plik gotowy do importu')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Usuń plik' })).toBeTruthy();
    expect((screen.getByLabelText('Kolumna wyniku') as HTMLSelectElement).value).toBe('1');
    expect(dropzone().textContent).not.toContain(
      'Przeciągnij plik CSV tutaj lub kliknij, aby wybrać',
    );
  });

  it('shows "Nieprawidłowy plik" in the dropzone when the CSV has only one column', async () => {
    renderDialog();
    drop(new File(['login\ns1\n'], 'jedna.csv', { type: 'text/csv' }));

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Plik CSV musi mieć co najmniej dwie kolumny: studenta i wynik.',
    );
    expect(screen.getByText('Nieprawidłowy plik: jedna.csv')).toBeTruthy();
    expect(screen.getByText('Wybierz inny plik CSV')).toBeTruthy();
    expect(dropzone().classList.contains('activity-import__dropzone--error')).toBe(true);
    expect(dropzone().textContent).not.toContain('Wybierz mniejszy plik');
  });

  it('shows "Nieprawidłowy plik" in the dropzone when import is submitted without a file', async () => {
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Importuj' }));

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Wybierz plik CSV.');
    expect(dropzone().textContent).toContain('Nieprawidłowy plik');
    expect(dropzone().classList.contains('activity-import__dropzone--error')).toBe(true);
  });
});
