// @vitest-environment jsdom
import type { CourseDto, GroupDto } from '@gamification/shared';
import type { GroupCatalogItemDto } from '@gamification/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GroupFormPage } from './GroupFormPage';
import { jsonResponse, mockApi } from '../test/api';
import { polyfillDialog } from '../test/dialog';

const COURSE_A: CourseDto = {
  id: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
  name: 'Programowanie obiektowe',
  code: 'PO',
  academicYear: '2026/27',
  semester: 'winter',
  degreeLevel: 'engineer',
  studyForm: 'full_time',
  description: null,
  createdBy: '9e8d7c6b-5a4f-4e3d-2c1b-0a9f8e7d6c5b',
  groupCount: 1,
  createdAt: '2026-11-18T10:00:00.000Z',
  updatedAt: '2026-11-18T10:00:00.000Z',
};

const COURSE_B: CourseDto = {
  ...COURSE_A,
  id: 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff',
  name: 'Algorytmy',
  code: null,
};

const GROUP_ID = '6f1c2b8e-3d4a-4c5b-9e6f-7a8b9c0d1e2f';

const group: GroupDto = {
  id: GROUP_ID,
  courseId: COURSE_A.id,
  courseName: COURSE_A.name,
  courseCode: COURSE_A.code,
  lecturerId: '9e8d7c6b-5a4f-4e3d-2c1b-0a9f8e7d6c5b',
  lecturerLogin: 'lecturer1',
  name: 'Programowanie obiektowe – gr. 2',
  semester: 'zimowy 2026/2027',
  description: 'Wtorek 10:15',
  studentCount: 2,
  createdAt: '2026-11-18T10:00:00.000Z',
  updatedAt: '2026-11-18T10:00:00.000Z',
};

const CATALOG_A = `GET /api/groups/catalog?courseId=${COURSE_A.id}`;

const catalogGroups: GroupCatalogItemDto[] = [
  {
    id: 'g1',
    courseId: COURSE_A.id,
    courseName: COURSE_A.name,
    courseCode: COURSE_A.code,
    name: 'Grupa 1',
    semester: 'zimowy 2026/2027',
    lecturerLogin: 'lecturer1',
  },
  {
    id: 'g2',
    courseId: COURSE_A.id,
    courseName: COURSE_A.name,
    courseCode: COURSE_A.code,
    name: 'Grupa 2',
    semester: null,
    lecturerLogin: 'lecturer2',
  },
];

/** Stands in for the group list and shows the toast passed in the location state. */
function ListProbe() {
  const state = useLocation().state as { toast?: string } | null;
  return (
    <>
      <p>Lista grup</p>
      <p data-testid="toast">{state?.toast ?? ''}</p>
    </>
  );
}

function chooseCourse(query: string, optionName: RegExp) {
  fireEvent.change(screen.getByRole('combobox', { name: 'Przedmiot' }), {
    target: { value: query },
  });
  fireEvent.click(screen.getByRole('option', { name: optionName }));
}

function renderCreate() {
  return render(
    <MemoryRouter initialEntries={['/lecturer/groups/new']}>
      <Routes>
        <Route path="/lecturer/groups/new" element={<GroupFormPage mode="create" />} />
        <Route path="/lecturer" element={<ListProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

function renderEdit() {
  return render(
    <MemoryRouter initialEntries={[`/lecturer/groups/${GROUP_ID}/edit`]}>
      <Routes>
        <Route path="/lecturer/groups/:groupId/edit" element={<GroupFormPage mode="edit" />} />
        <Route path="/lecturer" element={<ListProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeAll(() => {
  polyfillDialog();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('GroupFormPage', () => {
  it('validates a new group on the client before calling the API', async () => {
    const fetchMock = mockApi({
      'GET /api/courses': [() => jsonResponse(200, [COURSE_A, COURSE_B])],
    });
    renderCreate();

    expect(await screen.findByRole('heading', { name: 'Nowa grupa' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Utwórz grupę' }));

    expect(screen.getByText('Wybierz przedmiot.')).toBeTruthy();
    expect(screen.getByText('Podaj nazwę grupy.')).toBeTruthy();
    expect(
      fetchMock.mock.calls.some(([url, init]) => url === '/api/groups' && init?.method === 'POST'),
    ).toBe(false);
  });

  it('shows a field error when the group name is already used in the course (409)', async () => {
    const fetchMock = mockApi({
      'GET /api/courses': [() => jsonResponse(200, [COURSE_A, COURSE_B])],
      [CATALOG_A]: [() => jsonResponse(200, catalogGroups)],
      'POST /api/groups': [
        () =>
          jsonResponse(409, { statusCode: 409, message: 'A group with this name already exists' }),
      ],
    });
    renderCreate();
    await screen.findByRole('heading', { name: 'Nowa grupa' });

    chooseCourse('PO', /Programowanie obiektowe/);
    fireEvent.change(screen.getByLabelText('Nazwa grupy'), { target: { value: 'Grupa 1' } });
    // Non-blocking: the warning does not stop the request, the server answers 409.
    expect(
      await screen.findByText('W tym przedmiocie istnieje już grupa o tej nazwie.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Utwórz grupę' }));

    expect(
      await screen.findByText('Grupa o tej nazwie już istnieje w tym przedmiocie.'),
    ).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/groups',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(screen.queryByText('Lista grup')).toBeNull();
  });

  it('prefills the edit form and keeps the course read-only', async () => {
    mockApi({
      [`GET /api/groups/${GROUP_ID}`]: [() => jsonResponse(200, group)],
    });
    renderEdit();

    expect(await screen.findByRole('heading', { name: 'Edycja grupy' })).toBeTruthy();
    expect((screen.getByLabelText('Nazwa grupy') as HTMLInputElement).value).toBe(group.name);
    expect((screen.getByLabelText('Semestr (opcjonalnie)') as HTMLInputElement).value).toBe(
      'zimowy 2026/2027',
    );
    expect((screen.getByLabelText('Opis (opcjonalnie)') as HTMLTextAreaElement).value).toBe(
      'Wtorek 10:15',
    );
    const course = screen.getByLabelText('Przedmiot') as HTMLInputElement;
    expect(course.value).toBe('Programowanie obiektowe (PO)');
    expect(course.disabled).toBe(true);
    expect(screen.getByText('Przedmiotu nie można zmienić po utworzeniu grupy.')).toBeTruthy();
  });

  it('goes back to the group list on cancel without saving', async () => {
    const fetchMock = mockApi({
      [`GET /api/groups/${GROUP_ID}`]: [() => jsonResponse(200, group)],
    });
    renderEdit();
    await screen.findByRole('heading', { name: 'Edycja grupy' });

    fireEvent.change(screen.getByLabelText('Nazwa grupy'), { target: { value: 'Inna nazwa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));

    expect(await screen.findByText('Lista grup')).toBeTruthy();
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) => url === `/api/groups/${GROUP_ID}` && init?.method === 'PATCH',
      ),
    ).toBe(false);
  });

  it('searches courses by name or code and shows an empty result', async () => {
    mockApi({ 'GET /api/courses': [() => jsonResponse(200, [COURSE_A, COURSE_B])] });
    renderCreate();
    const combobox = await screen.findByRole('combobox', { name: 'Przedmiot' });

    fireEvent.change(combobox, { target: { value: 'po' } });
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Programowanie obiektowe (PO)2026/27 · zimowy · I stopnia (inżynierskie), stacjonarne',
    ]);
    fireEvent.change(combobox, { target: { value: 'algo' } });
    expect(screen.getByRole('option', { name: /Algorytmy/ })).toBeTruthy();
    fireEvent.change(combobox, { target: { value: 'chemia' } });
    expect(screen.getByText('Brak pasujących przedmiotów')).toBeTruthy();
  });

  it('lists the groups of the chosen course and suggests the next name', async () => {
    const fetchMock = mockApi({
      'GET /api/courses': [() => jsonResponse(200, [COURSE_A, COURSE_B])],
      [CATALOG_A]: [() => jsonResponse(200, catalogGroups)],
    });
    renderCreate();
    await screen.findByRole('heading', { name: 'Nowa grupa' });

    chooseCourse('Prog', /Programowanie obiektowe/);
    expect((screen.getByRole('combobox', { name: 'Przedmiot' }) as HTMLInputElement).value).toBe(
      'Programowanie obiektowe (PO)',
    );
    const list = await screen.findByRole('list', { name: 'Istniejące grupy' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Grupa 1lecturer1 · zimowy 2026/2027', 'Grupa 2lecturer2']);
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/groups/catalog?courseId=${COURSE_A.id}`,
      expect.anything(),
    );

    expect(screen.getByText('Propozycja:').textContent).toBe('Propozycja: Grupa 3');
    fireEvent.click(screen.getByRole('button', { name: 'Użyj nazwy Grupa 3' }));
    expect((screen.getByLabelText('Nazwa grupy') as HTMLInputElement).value).toBe('Grupa 3');
    expect(screen.queryByRole('button', { name: 'Użyj nazwy Grupa 3' })).toBeNull();
  });

  it('shows an empty course and a failed group list without blocking the form', async () => {
    mockApi({
      'GET /api/courses': [() => jsonResponse(200, [COURSE_A, COURSE_B])],
      [`GET /api/groups/catalog?courseId=${COURSE_B.id}`]: [
        () => jsonResponse(500, { message: 'Internal' }),
        () => jsonResponse(200, []),
      ],
    });
    renderCreate();
    await screen.findByRole('heading', { name: 'Nowa grupa' });

    chooseCourse('Alg', /Algorytmy/);
    expect(await screen.findByText('Nie udało się pobrać grup tego przedmiotu.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
    expect(await screen.findByText('W tym przedmiocie nie ma jeszcze grup.')).toBeTruthy();
    expect(screen.getByText('Propozycja:').textContent).toBe('Propozycja: Grupa 1');
  });

  it('creates a course in the modal and selects it', async () => {
    const created: CourseDto = {
      ...COURSE_B,
      id: 'cccccccc-dddd-4eee-8fff-000000000000',
      name: 'Sieci komputerowe',
      code: 'SK',
      groupCount: 0,
    };
    mockApi({
      'GET /api/courses': [() => jsonResponse(200, [])],
      'POST /api/courses': [() => jsonResponse(201, created)],
      [`GET /api/groups/catalog?courseId=${created.id}`]: [() => jsonResponse(200, [])],
    });
    renderCreate();

    // No dead end without courses: the form stays and offers creating one.
    expect(
      await screen.findByText(
        'Nie ma jeszcze żadnego przedmiotu. Utwórz pierwszy przyciskiem „Utwórz przedmiot”.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Utwórz grupę' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Utwórz przedmiot' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Nazwa przedmiotu'), {
      target: { value: 'Sieci komputerowe' },
    });
    fireEvent.change(within(dialog).getByLabelText('Kod (opcjonalnie)'), {
      target: { value: 'SK' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj przedmiot' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((screen.getByRole('combobox', { name: 'Przedmiot' }) as HTMLInputElement).value).toBe(
      'Sieci komputerowe (SK)',
    );
    expect(await screen.findByText('W tym przedmiocie nie ma jeszcze grup.')).toBeTruthy();
  });

  it('goes to the group list with a toast after creating a group', async () => {
    const fetchMock = mockApi({
      'GET /api/courses': [() => jsonResponse(200, [COURSE_A])],
      [CATALOG_A]: [() => jsonResponse(200, catalogGroups)],
      'POST /api/groups': [() => jsonResponse(201, { ...group, name: 'Grupa 3' })],
    });
    renderCreate();

    // A single course is preselected.
    expect(await screen.findByRole('list', { name: 'Istniejące grupy' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Użyj nazwy Grupa 3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Utwórz grupę' }));

    expect(await screen.findByText('Lista grup')).toBeTruthy();
    expect(screen.getByTestId('toast').textContent).toBe('Utworzono grupę „Grupa 3”.');
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      name: 'Grupa 3',
      semester: null,
      description: null,
      courseId: COURSE_A.id,
    });
  });

  it('goes to the group list with a toast after editing a group', async () => {
    mockApi({
      [`GET /api/groups/${GROUP_ID}`]: [() => jsonResponse(200, group)],
      [`PATCH /api/groups/${GROUP_ID}`]: [() => jsonResponse(200, { ...group, name: 'Nowa' })],
    });
    renderEdit();
    await screen.findByRole('heading', { name: 'Edycja grupy' });

    fireEvent.change(screen.getByLabelText('Nazwa grupy'), { target: { value: 'Nowa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz zmiany' }));

    expect(await screen.findByText('Lista grup')).toBeTruthy();
    expect(screen.getByTestId('toast').textContent).toBe('Zapisano zmiany w grupie „Nowa”.');
  });

  describe('deleting a group from the edit page (SCRUM-135, SCRUM-136)', () => {
    const CONFIRM_LABEL = 'Wpisz nazwę grupy, aby potwierdzić';

    function confirmButton(): HTMLButtonElement {
      const dialog = screen.getByRole('dialog', { name: 'Usuń grupę' });
      return within(dialog).getByRole('button', { name: 'Usuń' }) as HTMLButtonElement;
    }

    it('shows "Usuń grupę" below the form, outside it and separate from "Zapisz zmiany"', async () => {
      mockApi({ [`GET /api/groups/${GROUP_ID}`]: [() => jsonResponse(200, group)] });
      renderEdit();
      await screen.findByRole('heading', { name: 'Edycja grupy' });

      const deleteButton = screen.getByRole('button', { name: 'Usuń grupę' });
      const saveButton = screen.getByRole('button', { name: 'Zapisz zmiany' });
      expect(deleteButton.closest('form')).toBeNull();
      expect(deleteButton.closest('section')?.contains(saveButton)).toBe(false);
      // The delete section comes after the form in the page order.
      expect(
        saveButton.compareDocumentPosition(deleteButton) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(deleteButton.className).toContain('ui-button--danger-secondary');
    });

    it('does not offer deleting a group on the create page', async () => {
      mockApi({ 'GET /api/courses': [() => jsonResponse(200, [COURSE_A])] });
      renderCreate();
      await screen.findByRole('heading', { name: 'Nowa grupa' });

      expect(screen.queryByRole('button', { name: 'Usuń grupę' })).toBeNull();
      expect(screen.queryByRole('heading', { name: 'Usuwanie grupy' })).toBeNull();
    });

    it('enables "Usuń" only after the exact group name is typed', async () => {
      mockApi({ [`GET /api/groups/${GROUP_ID}`]: [() => jsonResponse(200, group)] });
      renderEdit();
      await screen.findByRole('heading', { name: 'Edycja grupy' });

      fireEvent.click(screen.getByRole('button', { name: 'Usuń grupę' }));
      const dialog = await screen.findByRole('dialog', { name: 'Usuń grupę' });
      expect(
        within(dialog).getByText(/Usunąć grupę „Programowanie obiektowe – gr. 2”\?/),
      ).toBeTruthy();
      expect(
        within(dialog).getByText(/Studenci zostaną z niej wypisani \(2 studentów\)/),
      ).toBeTruthy();
      const input = within(dialog).getByLabelText(CONFIRM_LABEL) as HTMLInputElement;
      expect(confirmButton().disabled).toBe(true);
      expect(confirmButton().className).toContain('ui-button--danger');
      expect(within(dialog).getByRole('button', { name: 'Anuluj' }).className).toContain(
        'ui-button--secondary',
      );

      // Different case, surrounding spaces or a prefix are not the exact name.
      for (const value of [
        group.name.toLowerCase(),
        ` ${group.name}`,
        `${group.name} `,
        group.name.slice(0, -1),
      ]) {
        fireEvent.change(input, { target: { value } });
        expect(confirmButton().disabled).toBe(true);
      }

      fireEvent.change(input, { target: { value: group.name } });
      expect(confirmButton().disabled).toBe(false);

      fireEvent.change(input, { target: { value: '' } });
      expect(confirmButton().disabled).toBe(true);
    });

    it('does not delete when Enter is pressed before the name matches', async () => {
      const fetchMock = mockApi({
        [`GET /api/groups/${GROUP_ID}`]: [() => jsonResponse(200, group)],
        [`DELETE /api/groups/${GROUP_ID}`]: [() => new Response(null, { status: 204 })],
      });
      renderEdit();
      await screen.findByRole('heading', { name: 'Edycja grupy' });

      fireEvent.click(screen.getByRole('button', { name: 'Usuń grupę' }));
      const input = await screen.findByLabelText(CONFIRM_LABEL);
      fireEvent.change(input, { target: { value: 'Programowanie' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      fireEvent.click(confirmButton());

      expect(
        fetchMock.mock.calls.some(
          ([url, init]) => url === `/api/groups/${GROUP_ID}` && init?.method === 'DELETE',
        ),
      ).toBe(false);
      expect(screen.getByRole('dialog', { name: 'Usuń grupę' })).toBeTruthy();
    });

    it('closes the dialog on cancel without deleting and asks for the name again', async () => {
      const fetchMock = mockApi({
        [`GET /api/groups/${GROUP_ID}`]: [() => jsonResponse(200, group)],
      });
      renderEdit();
      await screen.findByRole('heading', { name: 'Edycja grupy' });

      fireEvent.click(screen.getByRole('button', { name: 'Usuń grupę' }));
      const input = await screen.findByLabelText(CONFIRM_LABEL);
      fireEvent.change(input, { target: { value: group.name } });
      const dialog = screen.getByRole('dialog', { name: 'Usuń grupę' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Anuluj' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

      expect(
        fetchMock.mock.calls.some(
          ([url, init]) => url === `/api/groups/${GROUP_ID}` && init?.method === 'DELETE',
        ),
      ).toBe(false);
      expect(screen.getByRole('heading', { name: 'Edycja grupy' })).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: 'Usuń grupę' }));
      expect(((await screen.findByLabelText(CONFIRM_LABEL)) as HTMLInputElement).value).toBe('');
      expect(confirmButton().disabled).toBe(true);
    });

    it('deletes the group after the name is confirmed and returns to the list with a toast', async () => {
      const fetchMock = mockApi({
        [`GET /api/groups/${GROUP_ID}`]: [() => jsonResponse(200, group)],
        [`DELETE /api/groups/${GROUP_ID}`]: [() => new Response(null, { status: 204 })],
      });
      renderEdit();
      await screen.findByRole('heading', { name: 'Edycja grupy' });

      fireEvent.click(screen.getByRole('button', { name: 'Usuń grupę' }));
      fireEvent.change(await screen.findByLabelText(CONFIRM_LABEL), {
        target: { value: group.name },
      });
      fireEvent.click(confirmButton());

      expect(await screen.findByText('Lista grup')).toBeTruthy();
      expect(screen.getByTestId('toast').textContent).toBe(
        'Usunięto grupę „Programowanie obiektowe – gr. 2”.',
      );
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) => url === `/api/groups/${GROUP_ID}` && init?.method === 'DELETE',
        ),
      ).toBe(true);
    });

    it('keeps the dialog open and shows a Polish error when deletion fails', async () => {
      mockApi({
        [`GET /api/groups/${GROUP_ID}`]: [() => jsonResponse(200, group)],
        [`DELETE /api/groups/${GROUP_ID}`]: [
          () => jsonResponse(403, { statusCode: 403, message: 'Forbidden' }),
        ],
      });
      renderEdit();
      await screen.findByRole('heading', { name: 'Edycja grupy' });

      fireEvent.click(screen.getByRole('button', { name: 'Usuń grupę' }));
      fireEvent.change(await screen.findByLabelText(CONFIRM_LABEL), {
        target: { value: group.name },
      });
      fireEvent.click(confirmButton());

      expect((await screen.findByRole('alert')).textContent).toBe('Nie masz dostępu do tej grupy.');
      expect(screen.getByRole('dialog', { name: 'Usuń grupę' })).toBeTruthy();
      expect(screen.getByRole('heading', { name: 'Edycja grupy' })).toBeTruthy();
    });

    it('confirms against the saved group name, not an unsaved change in the form', async () => {
      mockApi({ [`GET /api/groups/${GROUP_ID}`]: [() => jsonResponse(200, group)] });
      renderEdit();
      await screen.findByRole('heading', { name: 'Edycja grupy' });

      fireEvent.change(screen.getByLabelText('Nazwa grupy'), { target: { value: 'Nowa nazwa' } });
      fireEvent.click(screen.getByRole('button', { name: 'Usuń grupę' }));
      const input = await screen.findByLabelText(CONFIRM_LABEL);

      fireEvent.change(input, { target: { value: 'Nowa nazwa' } });
      expect(confirmButton().disabled).toBe(true);
      fireEvent.change(input, { target: { value: group.name } });
      expect(confirmButton().disabled).toBe(false);
    });

    describe('group names containing line breaks', () => {
      async function openDeleteFor(name: string) {
        mockApi({ [`GET /api/groups/${GROUP_ID}`]: [() => jsonResponse(200, { ...group, name })] });
        renderEdit();
        await screen.findByRole('heading', { name: 'Edycja grupy' });
        fireEvent.click(screen.getByRole('button', { name: 'Usuń grupę' }));
        const field = (await screen.findByLabelText(CONFIRM_LABEL)) as
          HTMLInputElement | HTMLTextAreaElement;
        return field;
      }

      it.each([
        ['LF', 'Grupa\nA'],
        ['CRLF', 'Grupa\r\nA'],
        ['CR', 'Grupa\rA'],
      ])(
        'uses a multiline field for a name with %s and enables "Usuń" on the exact name',
        async (_kind, name) => {
          const field = await openDeleteFor(name);

          expect(field.tagName).toBe('TEXTAREA');
          expect(confirmButton().disabled).toBe(true);

          // Like a browser, the field reports typed line breaks as LF.
          fireEvent.change(field, { target: { value: 'Grupa\n' } });
          expect(confirmButton().disabled).toBe(true);
          fireEvent.change(field, { target: { value: 'grupa\na' } });
          expect(confirmButton().disabled).toBe(true);
          fireEvent.change(field, { target: { value: 'Grupa\nA ' } });
          expect(confirmButton().disabled).toBe(true);

          fireEvent.change(field, { target: { value: 'Grupa\nA' } });
          expect(confirmButton().disabled).toBe(false);
        },
      );

      it('does not delete a group with a line break in its name on Enter in the multiline field', async () => {
        const name = 'Grupa\nA';
        const field = await openDeleteFor(name);

        fireEvent.keyDown(field, { key: 'Enter' });
        expect(confirmButton().disabled).toBe(true);
        expect(screen.getByRole('dialog', { name: 'Usuń grupę' })).toBeTruthy();
      });

      it('keeps the single-line field for names without line breaks', async () => {
        const field = await openDeleteFor(group.name);
        expect(field.tagName).toBe('INPUT');
      });
    });
  });
});
