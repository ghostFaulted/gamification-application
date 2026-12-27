// @vitest-environment jsdom
import type { AuthUser } from '@gamification/shared';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { AuthContext, type AuthContextValue } from '../auth/AuthContext';
import { RoleHomePage } from './RoleHomePage';

function renderHome(user: AuthUser) {
  return render(
    <AuthContext.Provider value={{ user } as AuthContextValue}>
      <MemoryRouter>
        <RoleHomePage role={user.role} />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

afterEach(() => {
  cleanup();
});

describe('RoleHomePage', () => {
  it('links the admin to groups, courses and the CSV import (SCRUM-113)', () => {
    renderHome({ login: 'admin1', role: 'admin' });

    expect(screen.getByRole('heading', { level: 1, name: 'Panel: Administrator' })).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Sekcje administratora' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => [link.getAttribute('href'), link.textContent]),
    ).toEqual([
      ['/lecturer', 'Grupy zajęcioweZarządzaj grupami i punktamiOtwórz grupy'],
      ['/courses', 'PrzedmiotyTwórz, edytuj i usuwaj przedmiotyOtwórz przedmioty'],
      ['/import', 'Import studentów z CSVZaimportuj konta studentów z pliku CSVPrzejdź do importu'],
    ]);
  });

  it('keeps the plain import link for a lecturer', () => {
    renderHome({ login: 'lecturer1', role: 'lecturer' });

    expect(screen.getByRole('link', { name: 'Import studentów z CSV' }).getAttribute('href')).toBe(
      '/import',
    );
    expect(screen.queryByRole('link', { name: /Przedmioty/ })).toBeNull();
  });

  it('shows no links on the student start page', () => {
    renderHome({ login: 'student1', role: 'student' });

    expect(screen.queryByRole('link')).toBeNull();
  });
});
