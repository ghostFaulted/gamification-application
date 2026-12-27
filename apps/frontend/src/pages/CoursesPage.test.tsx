// @vitest-environment jsdom
import type { AuthUser, CourseDto } from '@gamification/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../auth/AuthContext';
import { jsonResponse, mockApi } from '../test/api';
import { polyfillDialog } from '../test/dialog';
import { CoursesPage } from './CoursesPage';

const po: CourseDto = {
  id: 'c1',
  name: 'Programowanie obiektowe',
  code: 'PO',
  academicYear: '2026/27',
  semester: 'winter',
  degreeLevel: 'bachelor',
  studyForm: 'full_time',
  description: null,
  createdBy: 'u1',
  groupCount: 3,
  createdAt: '2026-11-18T10:00:00.000Z',
  updatedAt: '2026-11-18T10:00:00.000Z',
};

const ms: CourseDto = {
  ...po,
  id: 'c2',
  name: 'Metody statystyczne',
  code: null,
  semester: 'summer',
  degreeLevel: 'master',
  studyForm: 'part_time',
  groupCount: 0,
};

const lecturer: AuthUser = { login: 'lecturer1', role: 'lecturer' };
const admin: AuthUser = { login: 'admin1', role: 'admin' };

function renderPage(user: AuthUser = lecturer) {
  return render(
    <AuthContext.Provider value={{ user } as AuthContextValue}>
      <MemoryRouter initialEntries={['/courses']}>
        <CoursesPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

function rowOf(name: string): HTMLElement {
  const row = screen.getByText(name).closest('tr');
  if (!row) throw new Error(`No row for ${name}`);
  return row;
}

beforeAll(() => {
  polyfillDialog();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CoursesPage', () => {
  it('lists courses with their details and group counts', async () => {
    mockApi({ 'GET /api/courses': [() => jsonResponse(200, [po, ms])] });
    renderPage();

    expect(screen.getByText('Ładowanie przedmiotów…')).toBeTruthy();
    expect(await screen.findByText('2 przedmioty')).toBeTruthy();

    const poCells = within(rowOf('Programowanie obiektowe')).getAllByRole('cell');
    expect(poCells.map((cell) => cell.textContent)).toEqual([
      'POProgramowanie obiektowe',
      'PO',
      '2026/27',
      'zimowy',
      'I stopnia (licencjackie), stacjonarne',
      '3',
      'EdytujUsuń',
    ]);
    const msCells = within(rowOf('Metody statystyczne')).getAllByRole('cell');
    expect(msCells[1].textContent).toBe('—');
    expect(msCells[3].textContent).toBe('letni');
    expect(msCells[4].textContent).toBe('II stopnia (magisterskie), niestacjonarne');
    expect(screen.getByRole('link', { name: 'Moje grupy' }).getAttribute('href')).toBe('/lecturer');
  });

  it('shows the empty state and opens the form from it', async () => {
    mockApi({ 'GET /api/courses': [() => jsonResponse(200, [])] });
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Brak przedmiotów' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj pierwszy przedmiot' }));
    expect(screen.getByRole('heading', { name: 'Nowy przedmiot' })).toBeTruthy();
  });

  it('shows a load error and retries', async () => {
    mockApi({
      'GET /api/courses': [
        () => jsonResponse(500, { message: 'Internal server error' }),
        () => jsonResponse(200, [po]),
      ],
    });
    renderPage();

    expect(
      await screen.findByText('Nie udało się pobrać listy przedmiotów. Spróbuj ponownie.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
    expect(await screen.findByText('Programowanie obiektowe')).toBeTruthy();
  });

  it('adds a course to the list and shows a toast', async () => {
    const created = { ...ms, id: 'c3', name: 'Sieci komputerowe', code: 'SK' };
    mockApi({
      'GET /api/courses': [() => jsonResponse(200, [po])],
      'POST /api/courses': [() => jsonResponse(201, created)],
    });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Dodaj przedmiot' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Nazwa przedmiotu'), {
      target: { value: 'Sieci komputerowe' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj przedmiot' }));

    expect(await screen.findByText('Dodano przedmiot „Sieci komputerowe”.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(rowOf('Sieci komputerowe')).toBeTruthy();
    expect(screen.getByText('2 przedmioty')).toBeTruthy();
  });

  it('edits a course in place', async () => {
    mockApi({
      'GET /api/courses': [() => jsonResponse(200, [po])],
      'PATCH /api/courses/c1': [() => jsonResponse(200, { ...po, name: 'Programowanie w C++' })],
    });
    renderPage();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Edytuj przedmiot Programowanie obiektowe' }),
    );
    fireEvent.change(screen.getByLabelText('Nazwa przedmiotu'), {
      target: { value: 'Programowanie w C++' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz zmiany' }));

    expect(
      await screen.findByText('Zapisano zmiany w przedmiocie „Programowanie w C++”.'),
    ).toBeTruthy();
    expect(screen.queryByText('Programowanie obiektowe')).toBeNull();
  });

  it('does not let a lecturer delete a course with groups', async () => {
    mockApi({ 'GET /api/courses': [() => jsonResponse(200, [po, ms])] });
    renderPage(lecturer);

    const locked = (await screen.findByRole('button', {
      name: 'Usuń przedmiot Programowanie obiektowe',
    })) as HTMLButtonElement;
    expect(locked.disabled).toBe(true);
    expect(locked.getAttribute('aria-describedby')).toBe('courses-delete-note');
    expect(screen.getByText(/Przedmiot z grupami usuwa administrator\./)).toBeTruthy();
    const free = screen.getByRole('button', {
      name: 'Usuń przedmiot Metody statystyczne',
    }) as HTMLButtonElement;
    expect(free.disabled).toBe(false);
  });

  it('shows the 403 for a lecturer deleting someone else’s course', async () => {
    mockApi({
      'GET /api/courses': [() => jsonResponse(200, [ms])],
      'DELETE /api/courses/c2': [
        () =>
          jsonResponse(403, {
            statusCode: 403,
            message: 'You can only delete courses you created',
          }),
      ],
    });
    renderPage(lecturer);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Usuń przedmiot Metody statystyczne' }),
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain(
      'Usunąć przedmiot „Metody statystyczne”? Tej operacji nie można cofnąć.',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }));

    expect(
      await screen.findByText('Możesz usuwać tylko przedmioty utworzone przez siebie.'),
    ).toBeTruthy();
    expect(rowOf('Metody statystyczne')).toBeTruthy();
  });

  it('warns an admin about the cascade even when the listed group count is zero', async () => {
    mockApi({ 'GET /api/courses': [() => jsonResponse(200, [ms])] });
    renderPage(admin);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Usuń przedmiot Metody statystyczne' }),
    );

    expect(within(screen.getByRole('dialog')).getByRole('note').textContent).toBe(
      'Usunięcie przedmiotu „Metody statystyczne” usunie także wszystkie przypisane do niego grupy (jeśli są) wraz ze studentami i punktami. Tej operacji nie można cofnąć.',
    );
  });

  it('does not show the cascade warning to a lecturer, who can delete only an empty course', async () => {
    mockApi({ 'GET /api/courses': [() => jsonResponse(200, [ms])] });
    renderPage(lecturer);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Usuń przedmiot Metody statystyczne' }),
    );

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('note')).toBeNull();
    expect(
      within(dialog).getByText(
        'Usunąć przedmiot „Metody statystyczne”? Tej operacji nie można cofnąć.',
      ),
    ).toBeTruthy();
  });

  it('warns an admin about the cascade and removes the course', async () => {
    mockApi({
      'GET /api/courses': [() => jsonResponse(200, [po, ms])],
      'DELETE /api/courses/c1': [() => new Response(null, { status: 204 })],
    });
    renderPage(admin);

    expect(await screen.findByRole('link', { name: 'Grupy' })).toBeTruthy();
    expect(screen.queryByText(/Przedmiot z grupami usuwa administrator/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Usuń przedmiot Programowanie obiektowe' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('note').textContent).toBe(
      'Usunięcie przedmiotu „Programowanie obiektowe” usunie także 3 grupy wraz ze studentami i punktami. Tej operacji nie można cofnąć.',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }));

    expect(await screen.findByText('Usunięto przedmiot „Programowanie obiektowe”.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Programowanie obiektowe')).toBeNull());
    expect(screen.getByText('1 przedmiot')).toBeTruthy();
  });
});
