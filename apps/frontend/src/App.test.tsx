// @vitest-environment jsdom
import type {
  AuthUser,
  GroupCatalogItemDto,
  GroupDto,
  GroupStudentDto,
} from '@gamification/shared';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { AuthContext, type AuthContextValue } from './auth/AuthContext';
import { jsonResponse, mockApi } from './test/api';

const GROUP_ID = '6f1c2b8e-3d4a-4c5b-9e6f-7a8b9c0d1e2f';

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
  studentCount: 1,
  createdAt: '2026-11-18T10:00:00.000Z',
  updatedAt: '2026-11-18T10:00:00.000Z',
};

const student: GroupStudentDto = {
  id: 'id-1',
  login: 's500001',
  assignedAt: '2026-11-18T10:00:00.000Z',
};

const catalogItem: GroupCatalogItemDto = {
  id: group.id,
  courseId: group.courseId,
  courseName: group.courseName,
  courseCode: group.courseCode,
  name: group.name,
  semester: group.semester,
  lecturerLogin: group.lecturerLogin,
};

function authValue(user: AuthUser | null): AuthContextValue {
  return {
    user,
    sessionStatus: 'ready',
    sessionError: null,
    retrySessionCheck: vi.fn(),
    logoutReason: null,
    isLoggingOut: false,
    logoutError: null,
    login: vi.fn(),
    logout: vi.fn(),
  };
}

function LocationPath() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}</div>;
}

function renderAt(path: string, user: AuthUser | null) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthContext.Provider value={authValue(user)}>
        <LocationPath />
        <AppRoutes />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

const lecturer: AuthUser = { login: 'lecturer1', role: 'lecturer' };
const admin: AuthUser = { login: 'admin1', role: 'admin' };
const studentUser: AuthUser = { login: 's500001', role: 'student' };

function stubGroupView() {
  mockApi({
    [`GET /api/groups/${GROUP_ID}`]: [() => jsonResponse(200, group)],
    [`GET /api/groups/${GROUP_ID}/students`]: [() => jsonResponse(200, [student])],
    'GET /api/groups': [() => jsonResponse(200, [group])],
    'GET /api/groups/catalog': [() => jsonResponse(200, [catalogItem])],
    'GET /api/student/points': [() => jsonResponse(200, [])],
    'GET /api/courses': [() => jsonResponse(200, [])],
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('group view routes', () => {
  it('opens the group view at /lecturer/groups/:id', async () => {
    stubGroupView();
    renderAt(`/lecturer/groups/${GROUP_ID}`, lecturer);

    expect(await screen.findByRole('heading', { level: 1, name: group.name })).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe(`/lecturer/groups/${GROUP_ID}`);
  });

  it('redirects /groups/:id to /lecturer/groups/:id', async () => {
    stubGroupView();
    renderAt(`/groups/${GROUP_ID}`, lecturer);

    expect(await screen.findByRole('heading', { level: 1, name: group.name })).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe(`/lecturer/groups/${GROUP_ID}`);
  });

  it('lets an admin open the group view and the group list', async () => {
    stubGroupView();
    renderAt(`/lecturer/groups/${GROUP_ID}`, admin);

    expect(await screen.findByRole('heading', { level: 1, name: group.name })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Moje grupy' }).getAttribute('href')).toBe('/lecturer');
  });

  it('lets an admin open the group list at /lecturer', async () => {
    stubGroupView();
    renderAt('/lecturer', admin);

    expect(await screen.findByRole('heading', { level: 1, name: 'Grupy' })).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/lecturer');
    expect(screen.getByRole('link', { name: group.name }).getAttribute('href')).toBe(
      `/lecturer/groups/${GROUP_ID}`,
    );
  });

  it('does not treat /lecturer/groups/new as a group id', async () => {
    stubGroupView();
    renderAt('/lecturer/groups/new', lecturer);

    expect(await screen.findByRole('heading', { level: 1, name: 'Nowa grupa' })).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/lecturer/groups/new');
    expect(screen.queryByText('Ładowanie grupy…')).toBeNull();
  });

  it('lets an admin open the group create form', async () => {
    stubGroupView();
    renderAt('/lecturer/groups/new', admin);

    expect(await screen.findByRole('heading', { level: 1, name: 'Nowa grupa' })).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/lecturer/groups/new');
  });

  it('opens the edit form at /lecturer/groups/:id/edit, not the group view', async () => {
    stubGroupView();
    renderAt(`/lecturer/groups/${GROUP_ID}/edit`, lecturer);

    expect(await screen.findByRole('heading', { level: 1, name: 'Edycja grupy' })).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe(`/lecturer/groups/${GROUP_ID}/edit`);
  });

  it('sends a student away from the group view to their start page', async () => {
    stubGroupView();
    renderAt(`/lecturer/groups/${GROUP_ID}`, studentUser);

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/student'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Grupy zajęciowe' })).toBeTruthy();
  });
});

describe('student group catalog routes', () => {
  it('opens the catalog at /student for a signed-in student', async () => {
    stubGroupView();
    renderAt('/student', studentUser);

    expect(await screen.findByRole('heading', { level: 1, name: 'Grupy zajęciowe' })).toBeTruthy();
    expect(screen.getByText(group.name)).toBeTruthy();
    expect(screen.getByText(`zimowy 2026/2027 · Prowadzący: ${group.lecturerLogin}`)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Grupy' }).getAttribute('href')).toBe('/student');
    expect(screen.getByTestId('location').textContent).toBe('/student');
  });

  it('opens the ranks and leaderboard of a group for a student only', async () => {
    mockApi({
      'GET /api/student/points': [() => jsonResponse(200, [])],
      'GET /api/groups': [() => jsonResponse(200, [])],
      [`GET /api/student/groups/${GROUP_ID}/progress`]: [
        () =>
          jsonResponse(200, {
            pointsTotal: 0,
            currentRank: null,
            nextRank: null,
            pointsToNextRank: null,
            ranks: [],
            leaderboard: [],
          }),
      ],
    });
    renderAt(`/student/groups/${GROUP_ID}`, studentUser);
    expect(await screen.findByRole('table', { name: 'Ranking grupy' })).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe(`/student/groups/${GROUP_ID}`);

    cleanup();
    renderAt(`/student/groups/${GROUP_ID}`, lecturer);
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/lecturer'));
  });

  it('sends a signed-out user from /student to /login', async () => {
    renderAt('/student', null);

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/login'));
    expect(screen.queryByRole('heading', { name: 'Grupy zajęciowe' })).toBeNull();
  });

  it('sends a lecturer from /student to their start page', async () => {
    stubGroupView();
    renderAt('/student', lecturer);

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/lecturer'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Moje grupy' })).toBeTruthy();
  });

  it('marks the student "Grupy" link as the current page', async () => {
    stubGroupView();
    renderAt('/student', studentUser);

    const nav = await screen.findByRole('navigation', { name: 'Nawigacja studenta' });
    expect(within(nav).getByRole('link', { name: 'Grupy' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('does not show the student navigation to a lecturer or an admin', async () => {
    stubGroupView();
    renderAt('/lecturer', lecturer);
    expect(await screen.findByRole('heading', { level: 1, name: 'Moje grupy' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Nawigacja studenta' })).toBeNull();
    cleanup();

    renderAt('/lecturer', admin);
    expect(await screen.findByRole('heading', { level: 1, name: 'Grupy' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Nawigacja studenta' })).toBeNull();
  });

  it('sends an admin from /student to their start page', async () => {
    stubGroupView();
    renderAt('/student', admin);

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/admin'));
    expect(screen.queryByRole('heading', { level: 1, name: 'Grupy zajęciowe' })).toBeNull();
  });
});

describe('header home link', () => {
  it('is a home link on the login screen and on every signed-in view', async () => {
    stubGroupView();

    const cases: { path: string; user: AuthUser | null; href: string }[] = [
      { path: '/login', user: null, href: '/login' },
      { path: '/student', user: studentUser, href: '/student' },
      { path: '/lecturer', user: lecturer, href: '/lecturer' },
      { path: '/lecturer/groups/new', user: lecturer, href: '/lecturer' },
      { path: `/lecturer/groups/${GROUP_ID}`, user: lecturer, href: '/lecturer' },
      { path: `/lecturer/groups/${GROUP_ID}/edit`, user: lecturer, href: '/lecturer' },
      { path: `/lecturer/groups/${GROUP_ID}/import`, user: lecturer, href: '/lecturer' },
      { path: '/import', user: lecturer, href: '/lecturer' },
      { path: '/admin', user: admin, href: '/admin' },
      { path: '/lecturer', user: admin, href: '/admin' },
      { path: `/lecturer/groups/${GROUP_ID}`, user: admin, href: '/admin' },
      { path: '/import', user: admin, href: '/admin' },
    ];

    for (const { path, user, href } of cases) {
      renderAt(path, user);
      const link = await screen.findByRole('link', { name: 'Grywalizacja – strona główna' });
      expect({ path, href: link.getAttribute('href') }).toEqual({ path, href });
      cleanup();
    }
  });
});
