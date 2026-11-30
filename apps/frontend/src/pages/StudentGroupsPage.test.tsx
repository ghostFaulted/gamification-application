// @vitest-environment jsdom
import type { GroupCatalogItemDto } from '@gamification/shared';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, mockApi } from '../test/api';
import { StudentGroupsPage } from './StudentGroupsPage';

const po1: GroupCatalogItemDto = {
  id: '6f1c2b8e-3d4a-4c5b-9e6f-7a8b9c0d1e2f',
  courseId: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
  courseName: 'Programowanie obiektowe',
  courseCode: 'PO',
  name: 'Programowanie obiektowe – gr. 1',
  semester: 'zimowy 2026/2027',
  lecturerLogin: 'lecturer1',
};

const po2: GroupCatalogItemDto = {
  ...po1,
  id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
  name: 'Programowanie obiektowe – gr. 2',
  lecturerLogin: 'lecturer2',
};

const bd: GroupCatalogItemDto = {
  id: 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff',
  courseId: '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e',
  courseName: 'Bazy danych',
  courseCode: null,
  name: 'Bazy danych – gr. 1',
  semester: null,
  lecturerLogin: 'lecturer3',
};

function renderPage() {
  return render(
    <MemoryRouter>
      <StudentGroupsPage />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('StudentGroupsPage', () => {
  it('shows the empty state when there are no groups', async () => {
    mockApi({ 'GET /api/groups/catalog': [() => jsonResponse(200, [])] });
    renderPage();

    expect(screen.getByRole('status').textContent).toBe('Ładowanie grup…');
    expect(await screen.findByRole('heading', { name: 'Brak grup' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Brak grup');
    expect(screen.getByRole('heading', { level: 1, name: 'Grupy zajęciowe' })).toBeTruthy();
    expect(screen.getByText('Nie utworzono jeszcze żadnych grup zajęciowych.')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByText(/dołącz/i)).toBeNull();
  });

  it('lists groups grouped by course, with the lecturer and without the roster', async () => {
    mockApi({ 'GET /api/groups/catalog': [() => jsonResponse(200, [po1, po2, bd])] });
    renderPage();

    expect((await screen.findByRole('status')).textContent).toBe('3 grupy zajęciowe');
    expect(screen.getByRole('heading', { level: 1, name: 'Grupy zajęciowe' })).toBeTruthy();

    const poSection = screen
      .getByRole('heading', { name: 'Programowanie obiektowe (PO)' })
      .closest('section');
    if (!poSection) throw new Error('Missing PO section');
    const po = within(poSection);
    expect(po.getByText(po1.name)).toBeTruthy();
    expect(po.getByText(po2.name)).toBeTruthy();
    expect(po.getByText('zimowy 2026/2027 · Prowadzący: lecturer1')).toBeTruthy();
    expect(po.getByText('zimowy 2026/2027 · Prowadzący: lecturer2')).toBeTruthy();

    const bdSection = screen.getByRole('heading', { name: 'Bazy danych' }).closest('section');
    if (!bdSection) throw new Error('Missing BD section');
    expect(within(bdSection).getByText(bd.name)).toBeTruthy();
    expect(within(bdSection).getByText('Prowadzący: lecturer3')).toBeTruthy();

    expect(screen.queryByText(/studentów/i)).toBeNull();
    expect(screen.queryByText(/skład/i)).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button', { name: /dołącz/i })).toBeNull();
  });

  it('lets the user retry after a failed load', async () => {
    mockApi({
      'GET /api/groups/catalog': [
        () => jsonResponse(500, { statusCode: 500, message: 'Internal server error' }),
        () => jsonResponse(200, [bd]),
      ],
    });
    renderPage();

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Nie udało się pobrać listy grup. Spróbuj ponownie.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));

    expect(await screen.findByText(bd.name)).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('1 grupa zajęciowa');
  });
});
