// @vitest-environment jsdom
import type {
  AuthUser,
  GroupDto,
  GroupStudentDto,
  GroupStudentsImportReport,
} from '@gamification/shared';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../auth/AuthContext';
import { GroupDetailsPage } from './GroupDetailsPage';
import { jsonResponse, mockApi as mockApiBase, type ApiHandler } from '../test/api';
import { polyfillDialog } from '../test/dialog';

/**
 * Like mockApi, but answers the "Aktywności" and "Rangi" panels' list requests with an empty
 * list unless the test provides its own handler.
 */
function mockApi(routes: Record<string, ApiHandler[]>): ReturnType<typeof mockApiBase> {
  return mockApiBase({
    [`GET ${GROUP_URL}/activities`]: [() => jsonResponse(200, [])],
    [`GET ${GROUP_URL}/ranks`]: [() => jsonResponse(200, [])],
    ...routes,
  });
}

const GROUP_ID = '6f1c2b8e-3d4a-4c5b-9e6f-7a8b9c0d1e2f';
const GROUP_URL = `/api/groups/${GROUP_ID}`;
const STUDENTS_URL = `${GROUP_URL}/students`;
const IMPORT_URL = `${STUDENTS_URL}/import`;

const group: GroupDto = {
  id: GROUP_ID,
  courseId: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
  courseName: 'Programowanie obiektowe',
  courseCode: 'PO',
  lecturerId: '9e8d7c6b-5a4f-4e3d-2c1b-0a9f8e7d6c5b',
  lecturerLogin: 'lecturer1',
  name: 'Programowanie obiektowe – gr. 2',
  semester: 'zimowy 2026/2027',
  description: null,
  studentCount: 2,
  createdAt: '2026-11-18T10:00:00.000Z',
  updatedAt: '2026-11-18T10:00:00.000Z',
};

function student(n: number): GroupStudentDto {
  return { id: `id-${n}`, login: `s50000${n}`, assignedAt: '2026-11-18T10:00:00.000Z' };
}

const report: GroupStudentsImportReport = {
  added: 1,
  addedLogins: ['s500003'],
  createdAccounts: 1,
  createdLogins: ['s500003'],
  alreadyInGroup: 2,
  alreadyInGroupLogins: ['s500001', 's500002'],
  notStudentLogins: [],
  duplicatesInFile: 0,
  invalid: 0,
  errors: [],
};

function okGroup(
  students: GroupStudentDto[] = [student(1), student(2)],
): Record<string, ApiHandler[]> {
  return {
    [`GET ${GROUP_URL}`]: [() => jsonResponse(200, { ...group, studentCount: students.length })],
    [`GET ${STUDENTS_URL}`]: [() => jsonResponse(200, students)],
  };
}

function ListProbe() {
  const location = useLocation();
  const toast = (location.state as { toast?: string } | null)?.toast;
  return <div data-testid="list-page">{toast}</div>;
}

function renderPage(user: AuthUser = { login: 'lecturer1', role: 'lecturer' }) {
  const auth = { user } as AuthContextValue;
  return render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[`/lecturer/groups/${GROUP_ID}`]}>
        <Routes>
          <Route
            path="/lecturer/groups/:groupId"
            element={<GroupDetailsPage groupId={GROUP_ID} />}
          />
          <Route path="/lecturer" element={<ListProbe />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

function chooseFile(file: File) {
  fireEvent.change(screen.getByLabelText('Plik CSV ze studentami'), { target: { files: [file] } });
}

beforeAll(() => {
  polyfillDialog();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function historyButtonName(login: string, total = '0') {
  return `Historia punktów studenta ${login}: ${total} pkt`;
}

describe('GroupDetailsPage', () => {
  it('loads the group and its students and shows them in the table', async () => {
    const fetchMock = mockApi(okGroup());
    renderPage();

    expect(screen.getByRole('status').textContent).toContain('Ładowanie grupy');
    expect(await screen.findByRole('heading', { level: 1, name: group.name })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(GROUP_URL, expect.anything());
    expect(fetchMock).toHaveBeenCalledWith(STUDENTS_URL, expect.anything());
    expect(
      screen.getByText('Programowanie obiektowe (PO) · zimowy 2026/2027 · 2 studentów'),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Lista studentów (2)' })).toBeTruthy();
    expect(screen.getAllByRole('row').map((row) => row.textContent)).toEqual([
      'Lp.LoginPunktyAkcje',
      '1s5000010+ PrzyznajWypisz',
      '2s5000020+ PrzyznajWypisz',
    ]);

    const breadcrumb = screen.getByRole('navigation', { name: 'Ścieżka' });
    const groupsLink = within(breadcrumb).getByRole('link', { name: 'Moje grupy' });
    expect(groupsLink.getAttribute('href')).toBe('/lecturer');
    expect(within(breadcrumb).getByText(group.name).getAttribute('aria-current')).toBe('page');
  });

  it('shows the group ranks panel', async () => {
    const fetchMock = mockApi(okGroup());
    renderPage();

    expect(await screen.findByRole('heading', { level: 2, name: 'Rangi (0)' })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(`${GROUP_URL}/ranks`, expect.anything());
  });

  it('counts students in the header from the fetched list, not the stale studentCount', async () => {
    mockApi({
      [`GET ${GROUP_URL}`]: [() => jsonResponse(200, { ...group, studentCount: 5 })],
      [`GET ${STUDENTS_URL}`]: [() => jsonResponse(200, [student(1), student(2), student(3)])],
    });
    renderPage();

    expect(
      await screen.findByText('Programowanie obiektowe (PO) · zimowy 2026/2027 · 3 studentów'),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Lista studentów (3)' })).toBeTruthy();
  });

  it('shows the empty state for a group without students', async () => {
    mockApi(okGroup([]));
    renderPage();

    expect(await screen.findByText('Brak studentów w grupie')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Lista studentów (0)' })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows a readable message for a missing group (404)', async () => {
    mockApi({
      [`GET ${GROUP_URL}`]: [() => jsonResponse(404, { statusCode: 404, message: 'Not found' })],
      [`GET ${STUDENTS_URL}`]: [() => jsonResponse(404, { statusCode: 404, message: 'Not found' })],
    });
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Nie znaleziono grupy' })).toBeTruthy();
    const back = screen.getByRole('link', { name: 'Wróć do listy grup' });
    expect(back.getAttribute('href')).toBe('/lecturer');
  });

  it('treats a malformed id (400) like a missing group', async () => {
    mockApi({
      [`GET ${GROUP_URL}`]: [() => jsonResponse(400, { statusCode: 400, message: 'Bad id' })],
      [`GET ${STUDENTS_URL}`]: [() => jsonResponse(400, { statusCode: 400, message: 'Bad id' })],
    });
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Nie znaleziono grupy' })).toBeTruthy();
  });

  it("shows a readable message for another lecturer's group (403)", async () => {
    mockApi({
      [`GET ${GROUP_URL}`]: [() => jsonResponse(403, { statusCode: 403, message: 'Forbidden' })],
      [`GET ${STUDENTS_URL}`]: [() => jsonResponse(403, { statusCode: 403, message: 'Forbidden' })],
    });
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Brak dostępu do tej grupy' })).toBeTruthy();
  });

  it('lets the user retry after a server error', async () => {
    const routes = okGroup();
    routes[`GET ${STUDENTS_URL}`] = [
      () => jsonResponse(500, { statusCode: 500, message: 'Internal server error' }),
      () => jsonResponse(200, [student(1)]),
    ];
    mockApi(routes);
    renderPage();

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Nie udało się pobrać danych grupy.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));

    expect(await screen.findByRole('heading', { name: 'Lista studentów (1)' })).toBeTruthy();
  });

  it('links "Moje grupy" to the group list for an admin', async () => {
    mockApi(okGroup());
    renderPage({ login: 'admin1', role: 'admin' });

    await screen.findByRole('heading', { level: 1, name: group.name });
    expect(screen.getByRole('link', { name: 'Moje grupy' }).getAttribute('href')).toBe('/lecturer');
  });

  it('imports a CSV into the group, reloads the list and shows a toast', async () => {
    const routes = okGroup();
    routes[`GET ${STUDENTS_URL}`] = [
      () => jsonResponse(200, [student(1), student(2)]),
      () => jsonResponse(200, [student(1), student(2), student(3)]),
    ];
    routes[`POST ${IMPORT_URL}`] = [() => jsonResponse(200, report)];
    const fetchMock = mockApi(routes);
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    chooseFile(new File(['login\ns500003\n'], 'grupa.csv', { type: 'text/csv' }));

    expect(await screen.findByRole('heading', { name: 'Lista studentów (3)' })).toBeTruthy();
    const successToast = screen.getByText(
      'Zaimportowano 1 studenta. Utworzono konta: 1. Już w grupie: 2.',
    );
    expect(successToast.closest('.ui-alert')?.className).toContain('ui-alert--success');
    expect(successToast.closest('.ui-alert')?.getAttribute('role')).toBe('status');
    const importCall = fetchMock.mock.calls.find(([url]) => url === IMPORT_URL);
    expect(importCall?.[1]?.method).toBe('POST');
    expect(importCall?.[1]?.body).toBeInstanceOf(FormData);
    // The list was refreshed in place, without the full-page spinner.
    expect(screen.queryByText('Ładowanie grupy…')).toBeNull();
  });

  it('keeps the list and shows a retry alert when refresh after an import fails', async () => {
    const routes = okGroup();
    routes[`GET ${GROUP_URL}`] = [
      () => jsonResponse(200, { ...group, studentCount: 2 }),
      () => jsonResponse(500, { statusCode: 500, message: 'Internal server error' }),
      () => jsonResponse(200, { ...group, studentCount: 3 }),
    ];
    routes[`GET ${STUDENTS_URL}`] = [
      () => jsonResponse(200, [student(1), student(2)]),
      () => jsonResponse(500, { statusCode: 500, message: 'Internal server error' }),
      () => jsonResponse(200, [student(1), student(2), student(3)]),
    ];
    routes[`POST ${IMPORT_URL}`] = [() => jsonResponse(200, report)];
    mockApi(routes);
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    chooseFile(new File(['login\ns500003\n'], 'grupa.csv', { type: 'text/csv' }));

    expect(
      await screen.findByText('Zaimportowano 1 studenta. Utworzono konta: 1. Już w grupie: 2.'),
    ).toBeTruthy();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Nie udało się odświeżyć listy studentów.',
    );
    expect(screen.getByRole('heading', { name: 'Lista studentów (2)' })).toBeTruthy();
    expect(screen.queryByText('Ładowanie grupy…')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));

    expect(await screen.findByRole('heading', { name: 'Lista studentów (3)' })).toBeTruthy();
    expect(
      screen.getByText('Zaimportowano 1 studenta. Utworzono konta: 1. Już w grupie: 2.'),
    ).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('rejects a non-CSV file before sending it', async () => {
    const fetchMock = mockApi(okGroup());
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    chooseFile(new File(['x'], 'lista.txt', { type: 'text/plain' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Plik musi mieć rozszerzenie .csv.',
    );
    expect(fetchMock.mock.calls.some(([url]) => url === IMPORT_URL)).toBe(false);
  });

  it('shows the import error and keeps the list', async () => {
    const routes = okGroup();
    routes[`POST ${IMPORT_URL}`] = [
      () =>
        jsonResponse(400, {
          statusCode: 400,
          message:
            'CSV file is missing required "login" header (or the Moodle export columns "Numer ID" and "E-mail")',
        }),
    ];
    mockApi(routes);
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    chooseFile(new File(['name\nx\n'], 'grupa.csv', { type: 'text/csv' }));

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'Brak wymaganych kolumn. Plik musi mieć kolumnę „login” albo eksport Moodle z kolumnami „Numer ID” i „E-mail”.',
      ),
    );
    expect(screen.getByRole('heading', { name: 'Lista studentów (2)' })).toBeTruthy();
    expect(screen.getByRole('alert').className).toContain('ui-alert--error');
  });

  it('shows a red summary toast with counters when the import added nobody', async () => {
    const emptyAdd: GroupStudentsImportReport = {
      added: 0,
      addedLogins: [],
      createdAccounts: 0,
      createdLogins: [],
      alreadyInGroup: 4,
      alreadyInGroupLogins: ['s1', 's2', 's3', 's4'],
      notStudentLogins: ['lecturer2'],
      duplicatesInFile: 1,
      invalid: 1,
      errors: [{ row: 8, value: 'Jan Kowalski', reason: 'Nieprawidłowy login' }],
    };
    const routes = okGroup();
    routes[`POST ${IMPORT_URL}`] = [() => jsonResponse(200, emptyAdd)];
    mockApi(routes);
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    chooseFile(new File(['login\ns1\n'], 'grupa.csv', { type: 'text/csv' }));

    const toast = await screen.findByRole('alert');
    expect(toast.textContent).toBe(
      'Nie dodano nowych studentów. Już w grupie: 4. Pominięte konta pracowników: 1. Duplikaty w pliku: 1. Błędne wiersze: 1.',
    );
    expect(toast.className).toContain('ui-alert--error');
  });

  it('keeps the summary toast green when students were added, even if some rows were skipped', async () => {
    const withSkips: GroupStudentsImportReport = {
      ...report,
      added: 2,
      addedLogins: ['s500003', 's500004'],
      notStudentLogins: ['lecturer2'],
      duplicatesInFile: 1,
      invalid: 1,
      errors: [{ row: 8, value: 'Jan Kowalski', reason: 'Nieprawidłowy login' }],
    };
    const routes = okGroup();
    routes[`GET ${STUDENTS_URL}`] = [
      () => jsonResponse(200, [student(1), student(2)]),
      () => jsonResponse(200, [student(1), student(2), student(3), student(4)]),
    ];
    routes[`POST ${IMPORT_URL}`] = [() => jsonResponse(200, withSkips)];
    mockApi(routes);
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    chooseFile(new File(['login\ns500003\n'], 'grupa.csv', { type: 'text/csv' }));

    const toast = await screen.findByText(
      'Zaimportowano 2 studentów. Utworzono konta: 1. Już w grupie: 2. Pominięte konta pracowników: 1. Duplikaty w pliku: 1. Błędne wiersze: 1.',
    );
    expect(toast.closest('.ui-alert')?.className).toContain('ui-alert--success');
    expect(toast.closest('.ui-alert')?.getAttribute('role')).toBe('status');
  });

  it('does not offer deleting the group here; deletion is on the edit page', async () => {
    mockApi(okGroup());
    renderPage();
    await screen.findByRole('heading', { level: 1, name: group.name });

    expect(screen.queryByRole('button', { name: 'Usuń grupę' })).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Usuń grupę' })).toBeNull();
  });

  it('shows 0 when pointsTotal is missing and formats a fractional total with a comma', async () => {
    mockApi({
      [`GET ${GROUP_URL}`]: [() => jsonResponse(200, { ...group, studentCount: 2 })],
      [`GET ${STUDENTS_URL}`]: [
        () => jsonResponse(200, [student(1), { ...student(2), pointsTotal: 12.5 }]),
      ],
    });
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    expect(screen.getAllByRole('row').map((row) => row.textContent)).toEqual([
      'Lp.LoginPunktyAkcje',
      '1s5000010+ PrzyznajWypisz',
      '2s50000212,5+ PrzyznajWypisz',
    ]);
  });

  it('awards points, updates the row from pointsTotal and shows a success toast', async () => {
    const pointsUrl = `${STUDENTS_URL}/${student(1).id}/points`;
    mockApi({
      ...okGroup(),
      [`POST ${pointsUrl}`]: [
        () =>
          jsonResponse(201, {
            id: 'tx-1',
            studentId: student(1).id,
            amount: 1.5,
            comment: null,
            awardedBy: group.lecturerId,
            createdAt: '2026-12-01T01:00:00.000Z',
            pointsTotal: 1.5,
          }),
      ],
    });
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    fireEvent.click(screen.getByRole('button', { name: 'Przyznaj punkty studentowi s500001' }));
    expect(await screen.findByRole('dialog', { name: 'Przyznaj punkty' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Liczba punktów'), { target: { value: '1,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Przyznaj' }));

    expect(await screen.findByText('Przyznano 1,5 pkt studentowi s500001')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getAllByRole('row').map((row) => row.textContent)).toEqual([
      'Lp.LoginPunktyAkcje',
      '1s5000011,5+ PrzyznajWypisz',
      '2s5000020+ PrzyznajWypisz',
    ]);
  });

  it('awards points from the inline field and updates the row without opening the dialog', async () => {
    const pointsUrl = `${STUDENTS_URL}/${student(1).id}/points`;
    mockApi({
      ...okGroup(),
      [`POST ${pointsUrl}`]: [
        () =>
          jsonResponse(201, {
            id: 'tx-inline',
            studentId: student(1).id,
            amount: 2,
            comment: null,
            awardedBy: group.lecturerId,
            createdAt: '2026-12-01T01:00:00.000Z',
            pointsTotal: 2,
          }),
      ],
    });
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    const field = screen.getByRole('textbox', { name: 'Punkty dla s500001' });
    fireEvent.change(field, { target: { value: '2' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    await waitFor(() => expect(field).toHaveProperty('value', ''));
    expect(screen.queryByRole('dialog', { name: 'Przyznaj punkty' })).toBeNull();
    expect(screen.getAllByRole('row').map((row) => row.textContent)).toEqual([
      'Lp.LoginPunktyAkcje',
      '1s5000012+ PrzyznajWypisz',
      '2s5000020+ PrzyznajWypisz',
    ]);
    expect(document.activeElement).toBe(
      screen.getByRole('textbox', { name: 'Punkty dla s500002' }),
    );
    expect(field.getAttribute('placeholder')).toBe('+2');
    expect(
      screen.getByRole('textbox', { name: 'Punkty dla s500002' }).getAttribute('placeholder'),
    ).toBe('+0');
  });

  it('opens the dialog with the inline draft, keeps it on cancel, and clears it after a successful award', async () => {
    const pointsUrl = `${STUDENTS_URL}/${student(1).id}/points`;
    mockApi({
      ...okGroup(),
      [`POST ${pointsUrl}`]: [
        () =>
          jsonResponse(201, {
            id: 'tx-dialog',
            studentId: student(1).id,
            amount: 2.5,
            comment: null,
            awardedBy: group.lecturerId,
            createdAt: '2026-12-01T01:00:00.000Z',
            pointsTotal: 2.5,
          }),
      ],
    });
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    const field = screen.getByRole('textbox', { name: 'Punkty dla s500001' });
    fireEvent.change(field, { target: { value: '1,' } });
    fireEvent.click(screen.getByRole('button', { name: 'Przyznaj punkty studentowi s500001' }));
    expect(await screen.findByRole('dialog', { name: 'Przyznaj punkty' })).toBeTruthy();
    expect((screen.getByLabelText('Liczba punktów') as HTMLInputElement).value).toBe('1,');
    fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));
    expect(screen.queryByRole('dialog', { name: 'Przyznaj punkty' })).toBeNull();
    expect(field).toHaveProperty('value', '1,');
    expect(field.getAttribute('placeholder')).toBe('+0');

    fireEvent.change(field, { target: { value: '2,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Przyznaj punkty studentowi s500001' }));
    expect(await screen.findByRole('dialog', { name: 'Przyznaj punkty' })).toBeTruthy();
    expect((screen.getByLabelText('Liczba punktów') as HTMLInputElement).value).toBe('2,5');
    fireEvent.click(screen.getByRole('button', { name: 'Przyznaj' }));

    expect(await screen.findByText('Przyznano 2,5 pkt studentowi s500001')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(field).toHaveProperty('value', '');
    expect(field.getAttribute('placeholder')).toBe('+2,5');
    expect(
      screen.getByRole('textbox', { name: 'Punkty dla s500002' }).getAttribute('placeholder'),
    ).toBe('+0');
  });

  it('keeps the award modal open when the API returns an error', async () => {
    const pointsUrl = `${STUDENTS_URL}/${student(1).id}/points`;
    mockApi({
      ...okGroup(),
      [`POST ${pointsUrl}`]: [() => jsonResponse(404, { statusCode: 404, message: 'Not found' })],
    });
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    fireEvent.click(screen.getByRole('button', { name: 'Przyznaj punkty studentowi s500001' }));
    fireEvent.change(await screen.findByLabelText('Liczba punktów'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Przyznaj' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Nie znaleziono grupy lub studenta.',
    );
    expect(screen.getByRole('dialog', { name: 'Przyznaj punkty' })).toBeTruthy();
    expect(screen.getAllByRole('row')[1].textContent).toBe('1s5000010+ PrzyznajWypisz');
  });

  it('imports a Moodle CSV inline and switches toast from green to red on re-import (SCRUM-101/102)', async () => {
    const moodleCreated: GroupStudentsImportReport = {
      added: 1,
      addedLogins: ['s500003'],
      createdAccounts: 1,
      createdLogins: ['s500003'],
      alreadyInGroup: 2,
      alreadyInGroupLogins: ['s500001', 's500002'],
      notStudentLogins: ['lecturer1'],
      duplicatesInFile: 0,
      invalid: 0,
      errors: [],
    };
    const moodleReimport: GroupStudentsImportReport = {
      ...moodleCreated,
      added: 0,
      addedLogins: [],
      createdAccounts: 0,
      createdLogins: [],
      alreadyInGroup: 3,
      alreadyInGroupLogins: ['s500001', 's500002', 's500003'],
    };

    const routes = okGroup();
    routes[`GET ${STUDENTS_URL}`] = [
      () => jsonResponse(200, [student(1), student(2)]),
      () => jsonResponse(200, [student(1), student(2), student(3)]),
      () => jsonResponse(200, [student(1), student(2), student(3)]),
    ];
    routes[`POST ${IMPORT_URL}`] = [
      () => jsonResponse(200, moodleCreated),
      () => jsonResponse(200, moodleReimport),
    ];
    mockApi(routes);
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    const moodleFile = new File(
      [
        'Imię,Nazwisko,Numer ID,E-mail,w całym kursie (Punkty)\r\n' +
          'Jan,Kowalski,123456,s500003@st.amu.edu.pl,26.00\r\n',
      ],
      'Oceny.csv',
      { type: 'text/csv' },
    );

    chooseFile(moodleFile);
    const successToast = await screen.findByText(
      'Zaimportowano 1 studenta. Utworzono konta: 1. Już w grupie: 2. Pominięte konta pracowników: 1.',
    );
    expect(successToast.closest('.ui-alert')?.className).toContain('ui-alert--success');

    chooseFile(moodleFile);
    const errorToast = await screen.findByRole('alert');
    expect(errorToast.className).toContain('ui-alert--error');
    expect(errorToast.textContent).toBe(
      'Nie dodano nowych studentów. Już w grupie: 3. Pominięte konta pracowników: 1.',
    );
  });
});

describe('GroupDetailsPage points history', () => {
  const POINTS_URL = `${GROUP_URL}/points`;

  it('fetches first, shows a busy state on the clicked button, then opens the dialog', async () => {
    let resolve: ((value: Response) => void) | undefined;
    const routes = okGroup();
    routes[`GET ${POINTS_URL}`] = [
      () =>
        new Promise<Response>((res) => {
          resolve = res;
        }),
    ];
    const fetchMock = mockApi(routes);
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalledWith(POINTS_URL, expect.anything());

    const button = screen.getByRole('button', { name: historyButtonName('s500002') });
    const other = screen.getByRole('button', { name: historyButtonName('s500001') });
    fireEvent.click(button);

    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBe('true'));
    // Not natively disabled, so it keeps focus and gets it back when the history closes.
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button).toHaveProperty('disabled', false);
    fireEvent.click(button);
    expect(fetchMock.mock.calls.filter((call) => String(call[0]) === POINTS_URL)).toHaveLength(1);
    expect(button.querySelector('.students-table__history-spinner')).toBeTruthy();
    expect(other.getAttribute('aria-busy')).toBeNull();
    expect(other).toHaveProperty('disabled', false);
    expect(fetchMock).toHaveBeenCalledWith(POINTS_URL, expect.anything());

    resolve?.(
      jsonResponse(200, [
        {
          studentId: 'id-2',
          login: 's500002',
          pointsTotal: 3,
          transactions: [
            {
              id: 'tx-1',
              amount: 3,
              comment: 'Zadanie domowe',
              awardedBy: group.lecturerId,
              awardedByLogin: 'lecturer1',
              createdAt: '2026-12-01T12:00:00.000Z',
            },
          ],
        },
      ]),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Historia punktów' });
    expect(within(dialog).getByText('Zadanie domowe')).toBeTruthy();
    expect(within(dialog).getByText('Student: s500002 · Suma: 3 pkt')).toBeTruthy();
    expect(within(dialog).queryByText('Ładowanie historii…')).toBeNull();
    expect(button.getAttribute('aria-busy')).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Zamknij' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens the dialog on a failed load and keeps the page usable', async () => {
    const routes = okGroup();
    routes[`GET ${POINTS_URL}`] = [() => jsonResponse(500, { message: 'boom' })];
    mockApi(routes);
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    fireEvent.click(screen.getByRole('button', { name: historyButtonName('s500001') }));
    expect(screen.queryByRole('dialog')).toBeNull();

    const dialog = await screen.findByRole('dialog', { name: 'Historia punktów' });
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'Nie udało się wczytać historii punktów. Spróbuj ponownie.',
    );

    fireEvent.click(within(dialog).getByRole('button', { name: 'Zamknij' }));
    expect(screen.getByRole('heading', { name: 'Lista studentów (2)' })).toBeTruthy();
  });

  it('opens the history dialog only after the award form is closed', async () => {
    let resolveHistory: ((value: Response) => void) | undefined;
    const routes = okGroup();
    routes[`GET ${POINTS_URL}`] = [
      () =>
        new Promise<Response>((res) => {
          resolveHistory = res;
        }),
    ];
    mockApi(routes);
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    fireEvent.click(screen.getByRole('button', { name: historyButtonName('s500002') }));
    await waitFor(() =>
      expect(
        screen
          .getByRole('button', { name: historyButtonName('s500002') })
          .getAttribute('aria-busy'),
      ).toBe('true'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Przyznaj punkty studentowi s500001' }));
    expect(await screen.findByRole('dialog', { name: 'Przyznaj punkty' })).toBeTruthy();

    await act(async () => {
      resolveHistory?.(
        jsonResponse(200, [
          {
            studentId: 'id-2',
            login: 's500002',
            pointsTotal: 3,
            transactions: [
              {
                id: 'tx-1',
                amount: 3,
                comment: 'Zadanie domowe',
                awardedBy: group.lecturerId,
                awardedByLogin: 'lecturer1',
                createdAt: '2026-12-01T12:00:00.000Z',
              },
            ],
          },
        ]),
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });

    expect(screen.getByRole('dialog', { name: 'Przyznaj punkty' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Historia punktów' })).toBeNull();
    expect(screen.queryByText('Zadanie domowe')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));
    const dialog = await screen.findByRole('dialog', { name: 'Historia punktów' });
    expect(within(dialog).getByText('Zadanie domowe')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Przyznaj punkty' })).toBeNull();
  });

  it('refetches deferred history after awarding points to the same student', async () => {
    let resolveFirst: ((value: Response) => void) | undefined;
    let resolveSecond: ((value: Response) => void) | undefined;
    const awardUrl = `${STUDENTS_URL}/${student(1).id}/points`;
    const routes = okGroup();
    routes[`GET ${POINTS_URL}`] = [
      () =>
        new Promise<Response>((res) => {
          resolveFirst = res;
        }),
      () =>
        new Promise<Response>((res) => {
          resolveSecond = res;
        }),
    ];
    routes[`POST ${awardUrl}`] = [
      () =>
        jsonResponse(201, {
          id: 'tx-new',
          studentId: student(1).id,
          amount: 2,
          comment: 'Nowa nagroda',
          awardedBy: group.lecturerId,
          createdAt: '2026-12-01T13:00:00.000Z',
          pointsTotal: 3,
        }),
    ];
    mockApi(routes);
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    fireEvent.click(screen.getByRole('button', { name: historyButtonName('s500001') }));
    await waitFor(() =>
      expect(
        screen
          .getByRole('button', { name: historyButtonName('s500001') })
          .getAttribute('aria-busy'),
      ).toBe('true'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Przyznaj punkty studentowi s500001' }));
    expect(await screen.findByRole('dialog', { name: 'Przyznaj punkty' })).toBeTruthy();

    await act(async () => {
      resolveFirst?.(
        jsonResponse(200, [
          {
            studentId: 'id-1',
            login: 's500001',
            pointsTotal: 1,
            transactions: [
              {
                id: 'tx-old',
                amount: 1,
                comment: 'Stary wpis',
                awardedBy: group.lecturerId,
                awardedByLogin: 'lecturer1',
                createdAt: '2026-12-01T12:00:00.000Z',
              },
            ],
          },
        ]),
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });

    expect(screen.getByRole('dialog', { name: 'Przyznaj punkty' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Historia punktów' })).toBeNull();
    expect(screen.queryByText('Stary wpis')).toBeNull();

    fireEvent.change(screen.getByLabelText('Liczba punktów'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Przyznaj' }));

    expect(await screen.findByText('Przyznano 2 pkt studentowi s500001')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Przyznaj punkty' })).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Historia punktów' })).toBeNull();
    expect(screen.queryByText('Stary wpis')).toBeNull();
    expect(screen.queryByText('Student: s500001 · Suma: 1 pkt')).toBeNull();

    await waitFor(() =>
      expect(
        screen
          .getByRole('button', { name: historyButtonName('s500001', '3') })
          .getAttribute('aria-busy'),
      ).toBe('true'),
    );

    await act(async () => {
      resolveSecond?.(
        jsonResponse(200, [
          {
            studentId: 'id-1',
            login: 's500001',
            pointsTotal: 3,
            transactions: [
              {
                id: 'tx-old',
                amount: 1,
                comment: 'Stary wpis',
                awardedBy: group.lecturerId,
                awardedByLogin: 'lecturer1',
                createdAt: '2026-12-01T12:00:00.000Z',
              },
              {
                id: 'tx-new',
                amount: 2,
                comment: 'Nowa nagroda',
                awardedBy: group.lecturerId,
                awardedByLogin: 'lecturer1',
                createdAt: '2026-12-01T13:00:00.000Z',
              },
            ],
          },
        ]),
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });

    const dialog = await screen.findByRole('dialog', { name: 'Historia punktów' });
    expect(within(dialog).getByText('Nowa nagroda')).toBeTruthy();
    expect(within(dialog).getByText('Stary wpis')).toBeTruthy();
    expect(within(dialog).getByText('Student: s500001 · Suma: 3 pkt')).toBeTruthy();
  });

  it('keeps a deferred history view when points are awarded to a different student', async () => {
    let resolveHistory: ((value: Response) => void) | undefined;
    const awardUrl = `${STUDENTS_URL}/${student(1).id}/points`;
    const routes = okGroup();
    routes[`GET ${POINTS_URL}`] = [
      () =>
        new Promise<Response>((res) => {
          resolveHistory = res;
        }),
    ];
    routes[`POST ${awardUrl}`] = [
      () =>
        jsonResponse(201, {
          id: 'tx-other',
          studentId: student(1).id,
          amount: 2,
          comment: null,
          awardedBy: group.lecturerId,
          createdAt: '2026-12-01T13:00:00.000Z',
          pointsTotal: 2,
        }),
    ];
    const fetchMock = mockApi(routes);
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    fireEvent.click(screen.getByRole('button', { name: historyButtonName('s500002') }));
    await waitFor(() =>
      expect(
        screen
          .getByRole('button', { name: historyButtonName('s500002') })
          .getAttribute('aria-busy'),
      ).toBe('true'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Przyznaj punkty studentowi s500001' }));
    expect(await screen.findByRole('dialog', { name: 'Przyznaj punkty' })).toBeTruthy();

    await act(async () => {
      resolveHistory?.(
        jsonResponse(200, [
          {
            studentId: 'id-2',
            login: 's500002',
            pointsTotal: 3,
            transactions: [
              {
                id: 'tx-1',
                amount: 3,
                comment: 'Zadanie domowe',
                awardedBy: group.lecturerId,
                awardedByLogin: 'lecturer1',
                createdAt: '2026-12-01T12:00:00.000Z',
              },
            ],
          },
        ]),
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });

    fireEvent.change(screen.getByLabelText('Liczba punktów'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Przyznaj' }));

    expect(await screen.findByText('Przyznano 2 pkt studentowi s500001')).toBeTruthy();
    const dialog = await screen.findByRole('dialog', { name: 'Historia punktów' });
    expect(within(dialog).getByText('Zadanie domowe')).toBeTruthy();
    expect(within(dialog).getByText('Student: s500002 · Suma: 3 pkt')).toBeTruthy();
    expect(fetchMock.mock.calls.filter((call) => String(call[0]) === POINTS_URL)).toHaveLength(1);
  });

  it('ignores a stale history response when another student is clicked', async () => {
    let resolveFirst: ((value: Response) => void) | undefined;
    let resolveSecond: ((value: Response) => void) | undefined;
    const routes = okGroup();
    routes[`GET ${POINTS_URL}`] = [
      () =>
        new Promise<Response>((res) => {
          resolveFirst = res;
        }),
      () =>
        new Promise<Response>((res) => {
          resolveSecond = res;
        }),
    ];
    mockApi(routes);
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    fireEvent.click(screen.getByRole('button', { name: historyButtonName('s500001') }));
    const firstButton = screen.getByRole('button', { name: historyButtonName('s500001') });
    await waitFor(() => expect(firstButton.getAttribute('aria-busy')).toBe('true'));

    fireEvent.click(screen.getByRole('button', { name: historyButtonName('s500002') }));
    const secondButton = screen.getByRole('button', { name: historyButtonName('s500002') });
    await waitFor(() => expect(secondButton.getAttribute('aria-busy')).toBe('true'));
    expect(firstButton.getAttribute('aria-busy')).toBeNull();

    await act(async () => {
      resolveFirst?.(
        jsonResponse(200, [
          {
            studentId: 'id-1',
            login: 's500001',
            pointsTotal: 1,
            transactions: [
              {
                id: 'tx-stale',
                amount: 1,
                comment: 'Stary wpis',
                awardedBy: group.lecturerId,
                awardedByLogin: 'lecturer1',
                createdAt: '2026-12-01T12:00:00.000Z',
              },
            ],
          },
        ]),
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('Stary wpis')).toBeNull();

    resolveSecond?.(
      jsonResponse(200, [
        {
          studentId: 'id-2',
          login: 's500002',
          pointsTotal: 3,
          transactions: [
            {
              id: 'tx-fresh',
              amount: 3,
              comment: 'Nowy wpis',
              awardedBy: group.lecturerId,
              awardedByLogin: 'lecturer1',
              createdAt: '2026-12-01T12:00:00.000Z',
            },
          ],
        },
      ]),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Historia punktów' });
    expect(within(dialog).getByText('Nowy wpis')).toBeTruthy();
    expect(within(dialog).getByText('Student: s500002 · Suma: 3 pkt')).toBeTruthy();
    expect(screen.queryByText('Stary wpis')).toBeNull();
  });
});

describe('GroupDetailsPage remove student', () => {
  const REMOVE_URL_1 = `${STUDENTS_URL}/${student(1).id}`;

  it('asks for confirmation, removes the student, updates the counters and shows a toast', async () => {
    const fetchMock = mockApi({
      ...okGroup(),
      [`DELETE ${REMOVE_URL_1}`]: [() => new Response(null, { status: 204 })],
    });
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    fireEvent.click(screen.getByRole('button', { name: 'Wypisz studenta s500001' }));
    const dialog = await screen.findByRole('dialog', { name: 'Wypisz studenta' });
    expect(within(dialog).getByText('Wypisać studenta s500001 z grupy?')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Anuluj' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('s500001')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Wypisz studenta s500001' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Wypisz studenta' })).getByRole('button', {
        name: 'Wypisz',
      }),
    );

    expect(await screen.findByRole('heading', { name: 'Lista studentów (1)' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText('s500001')).toBeNull();
    expect(screen.getByText('s500002')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Wypisano studenta s500001 z grupy.');
    expect(
      fetchMock.mock.calls.filter(
        ([url, init]) => url === REMOVE_URL_1 && init?.method === 'DELETE',
      ),
    ).toHaveLength(1);
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { name: 'Lista studentów (1)' }),
      ),
    );
  });

  it('shows the empty state after removing the last student', async () => {
    mockApi({
      ...okGroup([student(1)]),
      [`DELETE ${REMOVE_URL_1}`]: [() => new Response(null, { status: 204 })],
    });
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (1)' });

    fireEvent.click(screen.getByRole('button', { name: 'Wypisz studenta s500001' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Wypisz studenta' })).getByRole('button', {
        name: 'Wypisz',
      }),
    );

    expect(await screen.findByRole('heading', { name: 'Lista studentów (0)' })).toBeTruthy();
    expect(screen.getByText('Brak studentów w grupie')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('keeps the student in the table and shows a Polish error in the dialog when removal fails', async () => {
    mockApi({
      ...okGroup(),
      [`DELETE ${REMOVE_URL_1}`]: [
        () => jsonResponse(403, { statusCode: 403, message: 'Forbidden' }),
      ],
    });
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    fireEvent.click(screen.getByRole('button', { name: 'Wypisz studenta s500001' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Wypisz studenta' })).getByRole('button', {
        name: 'Wypisz',
      }),
    );

    expect((await screen.findByRole('alert')).textContent).toBe('Nie masz dostępu do tej grupy.');
    expect(screen.getByRole('dialog', { name: 'Wypisz studenta' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Lista studentów (2)' })).toBeTruthy();
    expect(screen.getByText('s500001')).toBeTruthy();
    expect(screen.queryByText('Wypisano studenta s500001 z grupy.')).toBeNull();
  });
  it('does not open a pending history dialog over the remove confirmation or after it is cancelled', async () => {
    let resolveHistory: ((value: Response) => void) | undefined;
    const routes = okGroup();
    routes[`GET ${GROUP_URL}/points`] = [
      () =>
        new Promise<Response>((res) => {
          resolveHistory = res;
        }),
    ];
    mockApi(routes);
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    fireEvent.click(screen.getByRole('button', { name: historyButtonName('s500001') }));
    await waitFor(() =>
      expect(
        screen
          .getByRole('button', { name: historyButtonName('s500001') })
          .getAttribute('aria-busy'),
      ).toBe('true'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Wypisz studenta s500002' }));
    expect(await screen.findByRole('dialog', { name: 'Wypisz studenta' })).toBeTruthy();

    await act(async () => {
      resolveHistory?.(
        jsonResponse(200, [
          {
            studentId: 'id-1',
            login: 's500001',
            pointsTotal: 3,
            transactions: [
              {
                id: 'tx-1',
                amount: 3,
                comment: 'Zadanie domowe',
                awardedBy: group.lecturerId,
                awardedByLogin: 'lecturer1',
                createdAt: '2026-12-01T12:00:00.000Z',
              },
            ],
          },
        ]),
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });

    expect(screen.getByRole('dialog', { name: 'Wypisz studenta' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Historia punktów' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByRole('dialog', { name: 'Historia punktów' })).toBeNull();
    expect(screen.queryByText('Zadanie domowe')).toBeNull();
    expect(
      screen.getByRole('button', { name: historyButtonName('s500001') }).getAttribute('aria-busy'),
    ).toBeNull();
  });

  it('treats a 404 "student is not a member" as done: removes the row and shows an info toast', async () => {
    mockApi({
      ...okGroup(),
      [`DELETE ${REMOVE_URL_1}`]: [
        () =>
          jsonResponse(404, { statusCode: 404, message: 'Student is not a member of this group' }),
      ],
    });
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    fireEvent.click(screen.getByRole('button', { name: 'Wypisz studenta s500001' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Wypisz studenta' })).getByRole('button', {
        name: 'Wypisz',
      }),
    );

    expect(await screen.findByRole('heading', { name: 'Lista studentów (1)' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText('s500001')).toBeNull();
    expect(screen.getByText('s500002')).toBeTruthy();
    const toast = screen.getByRole('status');
    expect(toast.textContent).toBe('Student s500001 nie należał już do tej grupy.');
    expect(toast.className).toContain('ui-alert--info');
    expect(screen.queryByText('Wypisano studenta s500001 z grupy.')).toBeNull();
  });

  it('keeps the remove dialog open with an error on a 404 for a missing group', async () => {
    mockApi({
      ...okGroup(),
      [`DELETE ${REMOVE_URL_1}`]: [
        () => jsonResponse(404, { statusCode: 404, message: 'Group not found' }),
      ],
    });
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    fireEvent.click(screen.getByRole('button', { name: 'Wypisz studenta s500001' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Wypisz studenta' })).getByRole('button', {
        name: 'Wypisz',
      }),
    );

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Grupa nie istnieje lub została usunięta.',
    );
    expect(screen.getByRole('dialog', { name: 'Wypisz studenta' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Lista studentów (2)' })).toBeTruthy();
    expect(screen.getByText('s500001')).toBeTruthy();
  });
  it('keeps students added by an import when a removal completes during the post-import refresh', async () => {
    let resolveStudents: ((value: Response) => void) | undefined;
    let resolveGroup: ((value: Response) => void) | undefined;
    const routes = okGroup([student(1)]);
    routes[`GET ${GROUP_URL}`] = [
      () => jsonResponse(200, { ...group, studentCount: 1 }),
      () =>
        new Promise<Response>((res) => {
          resolveGroup = res;
        }),
    ];
    routes[`GET ${STUDENTS_URL}`] = [
      () => jsonResponse(200, [student(1)]),
      () =>
        new Promise<Response>((res) => {
          resolveStudents = res;
        }),
    ];
    routes[`POST ${IMPORT_URL}`] = [() => jsonResponse(200, report)];
    routes[`DELETE ${REMOVE_URL_1}`] = [() => new Response(null, { status: 204 })];
    mockApi(routes);
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (1)' });

    // The import adds s500003; the list refresh that follows stays in flight.
    chooseFile(new File(['login\ns500003\n'], 'grupa.csv', { type: 'text/csv' }));
    await waitFor(() => expect(resolveStudents).toBeDefined());

    // Meanwhile s500001 is removed.
    fireEvent.click(screen.getByRole('button', { name: 'Wypisz studenta s500001' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Wypisz studenta' })).getByRole('button', {
        name: 'Wypisz',
      }),
    );
    expect(await screen.findByRole('heading', { name: 'Lista studentów (0)' })).toBeTruthy();

    // The refresh response still lists s500001 (read before the removal) plus the imported s500003.
    await act(async () => {
      resolveGroup?.(jsonResponse(200, { ...group, studentCount: 2 }));
      resolveStudents?.(jsonResponse(200, [student(1), student(3)]));
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });

    expect(await screen.findByRole('heading', { name: 'Lista studentów (1)' })).toBeTruthy();
    expect(screen.getByText('s500003')).toBeTruthy();
    expect(screen.queryByText('s500001')).toBeNull();
    expect(screen.queryByText('Brak studentów w grupie')).toBeNull();
  });
});

describe('GroupDetailsPage activities section (SCRUM-144)', () => {
  const activity = {
    id: 'a1',
    groupId: GROUP_ID,
    name: 'Kolokwium 1',
    description: null,
    rewardType: 'points',
    points: 10,
    badgeName: null,
    awardCount: 0,
    createdAt: '2026-12-14T10:00:00.000Z',
    updatedAt: '2026-12-14T10:00:00.000Z',
  };

  it('shows the "Aktywności" panel next to the student list', async () => {
    mockApi({
      ...okGroup(),
      ['GET ' + GROUP_URL + '/activities']: [() => jsonResponse(200, [activity])],
    });
    renderPage();
    await screen.findByRole('heading', { level: 1, name: group.name });

    const students = await screen.findByRole('region', { name: 'Lista studentów (2)' });
    const activities = await screen.findByRole('region', { name: 'Aktywności (1)' });
    expect(students.compareDocumentPosition(activities) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(within(activities).getByText('Kolokwium 1')).toBeTruthy();
    expect(within(activities).getByRole('button', { name: 'Dodaj aktywność' })).toBeTruthy();
  });

  it('creates an activity from the group page', async () => {
    const fetchMock = mockApi({
      ...okGroup(),
      ['POST ' + GROUP_URL + '/activities']: [
        () => jsonResponse(201, { ...activity, id: 'a2', name: 'Kartkówka', points: 3 }),
      ],
    });
    renderPage();
    const activities = await screen.findByRole('region', { name: 'Aktywności (0)' });

    fireEvent.click(within(activities).getByRole('button', { name: 'Dodaj aktywność' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nowa aktywność' });
    fireEvent.change(within(dialog).getByLabelText('Nazwa aktywności'), {
      target: { value: 'Kartkówka' },
    });
    fireEvent.change(within(dialog).getByLabelText('Liczba punktów'), { target: { value: '3' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj aktywność' }));

    expect(await screen.findByRole('region', { name: 'Aktywności (1)' })).toBeTruthy();
    expect(within(activities).getByText('Kartkówka')).toBeTruthy();
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) => url === GROUP_URL + '/activities' && init?.method === 'POST',
      ),
    ).toBe(true);
  });

  it.each([
    ['Dodaj aktywność', 'Nowa aktywność'],
    ['Edytuj aktywność Kolokwium 1', 'Edycja aktywności'],
    ['Usuń aktywność Kolokwium 1', 'Usuń aktywność'],
  ])(
    'does not open a pending history dialog over "%s" (%s) or after it is cancelled',
    async (buttonName, dialogName) => {
      let resolveHistory: ((value: Response) => void) | undefined;
      const routes = okGroup();
      routes['GET ' + GROUP_URL + '/activities'] = [() => jsonResponse(200, [activity])];
      routes['GET ' + GROUP_URL + '/points'] = [
        () =>
          new Promise<Response>((res) => {
            resolveHistory = res;
          }),
      ];
      mockApi(routes);
      renderPage();
      await screen.findByRole('heading', { name: 'Lista studentów (2)' });
      await screen.findByRole('region', { name: 'Aktywności (1)' });

      fireEvent.click(screen.getByRole('button', { name: historyButtonName('s500001') }));
      await waitFor(() =>
        expect(
          screen
            .getByRole('button', { name: historyButtonName('s500001') })
            .getAttribute('aria-busy'),
        ).toBe('true'),
      );

      fireEvent.click(screen.getByRole('button', { name: buttonName }));
      expect(await screen.findByRole('dialog', { name: dialogName })).toBeTruthy();

      await act(async () => {
        resolveHistory?.(
          jsonResponse(200, [
            {
              studentId: 'id-1',
              login: 's500001',
              pointsTotal: 3,
              transactions: [],
            },
          ]),
        );
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      });

      expect(screen.getByRole('dialog', { name: dialogName })).toBeTruthy();
      expect(screen.queryByRole('dialog', { name: 'Historia punktów' })).toBeNull();

      fireEvent.click(
        within(screen.getByRole('dialog', { name: dialogName })).getByRole('button', {
          name: 'Anuluj',
        }),
      );
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(screen.queryByRole('dialog', { name: 'Historia punktów' })).toBeNull();
      expect(
        screen
          .getByRole('button', { name: historyButtonName('s500001') })
          .getAttribute('aria-busy'),
      ).toBeNull();
    },
  );

  it('shows the activities error without blocking the student list', async () => {
    mockApi({
      ...okGroup(),
      ['GET ' + GROUP_URL + '/activities']: [
        () => jsonResponse(500, { statusCode: 500, message: 'Internal server error' }),
      ],
    });
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Lista studentów (2)' })).toBeTruthy();
    const activities = screen.getByRole('region', { name: 'Aktywności' });
    expect((await within(activities).findByRole('alert')).textContent).toBe(
      'Nie udało się pobrać listy aktywności. Spróbuj ponownie.',
    );
  });
});

describe('GroupDetailsPage activity awards (SCRUM-145, SCRUM-157)', () => {
  const activitiesUrl = GROUP_URL + '/activities';
  const awardsUrl = activitiesUrl + '/a1/awards';
  const kolokwium = {
    id: 'a1',
    groupId: GROUP_ID,
    name: 'Kolokwium',
    description: null,
    rewardType: 'points',
    points: 10,
    badgeName: null,
    awardCount: 0,
    createdAt: '2026-12-14T10:00:00.000Z',
    updatedAt: '2026-12-14T10:00:00.000Z',
  };

  it('refreshes pointsTotal in the students table after awarding without reloading the page', async () => {
    const fetchMock = mockApi({
      ['GET ' + GROUP_URL]: [() => jsonResponse(200, group)],
      ['GET ' + STUDENTS_URL]: [
        () => jsonResponse(200, [student(1), student(2)]),
        () =>
          jsonResponse(200, [
            { ...student(1), pointsTotal: 10 },
            { ...student(2), pointsTotal: 2.5 },
          ]),
      ],
      ['GET ' + activitiesUrl]: [() => jsonResponse(200, [kolokwium])],
      ['GET ' + awardsUrl]: [() => jsonResponse(200, [])],
      ['POST ' + awardsUrl]: [
        () =>
          jsonResponse(200, {
            awardedLogins: [student(1).login, student(2).login],
            updatedLogins: [],
            alreadyAwardedLogins: [],
            notInGroupLogins: [],
          }),
      ],
    });
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });
    fireEvent.click(await screen.findByRole('button', { name: 'Oceń aktywność Kolokwium' }));
    const grading = await screen.findByRole('dialog', { name: 'Ocenianie: Kolokwium' });
    fireEvent.click(await within(grading).findByRole('checkbox', { name: 'Zaznacz wszystkich' }));
    fireEvent.change(within(grading).getByLabelText('Ocena (punkty)'), {
      target: { value: '10' },
    });
    fireEvent.click(within(grading).getByRole('button', { name: 'Przyznaj' }));
    await within(grading).findByText('Przyznano nagrodę: 2.');

    await waitFor(() => {
      const rows = screen
        .getAllByRole('row')
        .map((row) => row.textContent)
        .filter((text) => text?.includes('s50000'));
      expect(rows.some((text) => text?.includes('10'))).toBe(true);
      expect(rows.some((text) => text?.includes('2,5'))).toBe(true);
    });
    const studentCalls = fetchMock.mock.calls.filter(
      ([u, init]) => u === STUDENTS_URL && (init?.method ?? 'GET') === 'GET',
    );
    expect(studentCalls.length).toBeGreaterThanOrEqual(3);
  });
});

describe('GroupDetailsPage manual award during a refresh (SCRUM-171)', () => {
  const pointsUrl = STUDENTS_URL + '/' + student(1).id + '/points';
  const awarded = () =>
    jsonResponse(201, {
      id: 'tx-race',
      studentId: student(1).id,
      amount: 2,
      comment: null,
      awardedBy: group.lecturerId,
      createdAt: '2026-12-01T01:00:00.000Z',
      pointsTotal: 2,
    });

  function deferred() {
    let resolve!: (value: Response) => void;
    const promise = new Promise<Response>((r) => {
      resolve = r;
    });
    return { promise, resolve };
  }

  function awardInline() {
    const field = screen.getByRole('textbox', { name: 'Punkty dla s500001' });
    fireEvent.change(field, { target: { value: '2' } });
    fireEvent.keyDown(field, { key: 'Enter' });
  }

  function awardInDialog() {
    fireEvent.click(screen.getByRole('button', { name: 'Przyznaj punkty studentowi s500001' }));
    fireEvent.change(screen.getByLabelText('Liczba punktów'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Przyznaj' }));
  }

  const count = (fetchMock: ReturnType<typeof mockApi>, url: string) =>
    fetchMock.mock.calls.filter(([u, init]) => u === url && (init?.method ?? 'GET') === 'GET');

  async function flush() {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it.each([
    { via: 'dialog', staleResult: 'students' },
    { via: 'inline field', staleResult: 'students' },
    { via: 'dialog', staleResult: 'error' },
  ] as const)(
    'aborts an in-flight refresh after an award from the $via and ignores a stale $staleResult response',
    async ({ via, staleResult }) => {
      const stale = deferred();
      const fresh = deferred();
      const routes = okGroup();
      routes['GET ' + STUDENTS_URL] = [
        () => jsonResponse(200, [student(1), student(2)]),
        () => stale.promise,
        () => fresh.promise,
      ];
      routes['POST ' + IMPORT_URL] = [() => jsonResponse(200, report)];
      routes['POST ' + pointsUrl] = [awarded];
      const fetchMock = mockApi(routes);
      renderPage();
      await screen.findByRole('heading', { name: 'Lista studentów (2)' });

      chooseFile(new File(['login\ns500003\n'], 'grupa.csv', { type: 'text/csv' }));
      await waitFor(() => expect(count(fetchMock, STUDENTS_URL)).toHaveLength(2));
      const oldStudentsSignal = count(fetchMock, STUDENTS_URL)[1][1]?.signal;
      const oldGroupSignal = count(fetchMock, GROUP_URL)[1][1]?.signal;
      expect(oldStudentsSignal?.aborted).toBe(false);

      if (via === 'dialog') awardInDialog();
      else awardInline();

      await screen.findByRole('button', { name: historyButtonName('s500001', '2') });
      expect(oldStudentsSignal?.aborted).toBe(true);
      expect(oldGroupSignal?.aborted).toBe(true);
      await waitFor(() => expect(count(fetchMock, STUDENTS_URL)).toHaveLength(3));

      // The mock resolves even though the request was aborted.
      await act(async () => {
        stale.resolve(
          staleResult === 'error'
            ? jsonResponse(500, { statusCode: 500, message: 'Internal server error' })
            : jsonResponse(200, [student(1), student(2)]),
        );
      });
      await flush();
      expect(screen.getByRole('button', { name: historyButtonName('s500001', '2') })).toBeTruthy();
      expect(screen.queryByText('Nie udało się odświeżyć listy studentów.')).toBeNull();

      await act(async () => {
        fresh.resolve(
          jsonResponse(200, [{ ...student(1), pointsTotal: 2 }, student(2), student(3)]),
        );
      });
      expect(await screen.findByRole('heading', { name: 'Lista studentów (3)' })).toBeTruthy();
      expect(screen.getByRole('button', { name: historyButtonName('s500001', '2') })).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it('keeps an in-flight refresh when awarding points fails', async () => {
    const pending = deferred();
    const routes = okGroup();
    routes['GET ' + STUDENTS_URL] = [
      () => jsonResponse(200, [student(1), student(2)]),
      () => pending.promise,
    ];
    routes['POST ' + IMPORT_URL] = [() => jsonResponse(200, report)];
    routes['POST ' + pointsUrl] = [
      () => jsonResponse(404, { statusCode: 404, message: 'Not found' }),
    ];
    const fetchMock = mockApi(routes);
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    chooseFile(new File(['login\ns500003\n'], 'grupa.csv', { type: 'text/csv' }));
    await waitFor(() => expect(count(fetchMock, STUDENTS_URL)).toHaveLength(2));
    awardInDialog();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Nie znaleziono grupy lub studenta.',
    );
    expect(count(fetchMock, STUDENTS_URL)[1][1]?.signal?.aborted).toBe(false);
    expect(count(fetchMock, STUDENTS_URL)).toHaveLength(2);

    await act(async () => {
      pending.resolve(jsonResponse(200, [student(1), student(2), student(3)]));
    });
    expect(
      await screen.findByRole('heading', { name: 'Lista studentów (3)', hidden: true }),
    ).toBeTruthy();
  });

  it('does not reload the list after a manual award when the previous refresh has finished', async () => {
    const routes = okGroup();
    routes['POST ' + IMPORT_URL] = [() => jsonResponse(200, report)];
    routes['POST ' + pointsUrl] = [awarded];
    const fetchMock = mockApi(routes);
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    chooseFile(new File(['login\ns500003\n'], 'grupa.csv', { type: 'text/csv' }));
    await waitFor(() => expect(count(fetchMock, STUDENTS_URL)).toHaveLength(2));
    await flush();

    awardInDialog();
    await screen.findByRole('button', { name: historyButtonName('s500001', '2') });
    await flush();
    expect(count(fetchMock, STUDENTS_URL)).toHaveLength(2);
  });

  it('keeps the awarded total and offers a retry when the restarted refresh fails', async () => {
    const stale = deferred();
    const routes = okGroup();
    routes['GET ' + STUDENTS_URL] = [
      () => jsonResponse(200, [student(1), student(2)]),
      () => stale.promise,
      () => jsonResponse(500, { statusCode: 500, message: 'Internal server error' }),
      () => jsonResponse(200, [{ ...student(1), pointsTotal: 2 }, student(2), student(3)]),
    ];
    routes['POST ' + IMPORT_URL] = [() => jsonResponse(200, report)];
    routes['POST ' + pointsUrl] = [awarded];
    const fetchMock = mockApi(routes);
    renderPage();
    await screen.findByRole('heading', { name: 'Lista studentów (2)' });

    chooseFile(new File(['login\ns500003\n'], 'grupa.csv', { type: 'text/csv' }));
    await waitFor(() => expect(count(fetchMock, STUDENTS_URL)).toHaveLength(2));
    awardInline();

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Nie udało się odświeżyć listy studentów.',
    );
    expect(screen.getByRole('button', { name: historyButtonName('s500001', '2') })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
    expect(await screen.findByRole('heading', { name: 'Lista studentów (3)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: historyButtonName('s500001', '2') })).toBeTruthy();
    await act(async () => {
      stale.resolve(jsonResponse(200, [student(1), student(2)]));
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
