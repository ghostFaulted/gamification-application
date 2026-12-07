// @vitest-environment jsdom
import type { AuthUser } from '@gamification/shared';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../auth/AuthContext';
import { homePath } from '../routes/roles';
import { AppHeader } from './AppHeader';

function authValue(user: AuthUser): AuthContextValue {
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

function renderHeader(user: AuthUser) {
  render(
    <MemoryRouter>
      <AuthContext.Provider value={authValue(user)}>
        <AppHeader />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
});

describe('AppHeader', () => {
  it('links the logo to the start page of the signed-in role', () => {
    const cases: AuthUser[] = [
      { login: 's500001', role: 'student' },
      { login: 'lecturer1', role: 'lecturer' },
      { login: 'admin1', role: 'admin' },
    ];

    for (const user of cases) {
      renderHeader(user);
      const link = screen.getByRole('link', { name: 'Grywalizacja – strona główna' });
      expect(link.getAttribute('href')).toBe(homePath(user));
      cleanup();
    }
  });

  it('keeps an accessible name when the brand text is hidden', () => {
    renderHeader({ login: 'lecturer1', role: 'lecturer' });
    const name = document.querySelector('.app-header__name');
    expect(name).not.toBeNull();
    (name as HTMLElement).style.display = 'none';
    expect(screen.getByRole('link', { name: 'Grywalizacja – strona główna' })).toBeTruthy();
  });
});
