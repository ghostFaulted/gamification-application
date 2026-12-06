// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { login } from '../api/auth';
import { AuthContext, type AuthContextValue } from '../auth/AuthContext';
import { jsonResponse, mockApi } from '../test/api';
import { LoginPage } from './LoginPage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const authValue: AuthContextValue = {
  user: null,
  sessionStatus: 'ready',
  sessionError: null,
  retrySessionCheck: () => {},
  logoutReason: null,
  isLoggingOut: false,
  logoutError: null,
  login: async (credentials) => {
    await login(credentials);
  },
  logout: async () => {},
};

function renderLoginPage() {
  return render(
    <MemoryRouter>
      <AuthContext.Provider value={authValue}>
        <LoginPage />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

function submit(loginValue: string, password: string) {
  fireEvent.change(screen.getByLabelText('Login'), { target: { value: loginValue } });
  fireEvent.change(screen.getByLabelText('Hasło'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Zaloguj się' }));
}

describe('LoginPage rate limit', () => {
  it('shows the rate-limit message when the API answers 429', async () => {
    mockApi({
      'POST /api/auth/login': [
        () =>
          jsonResponse(429, {
            statusCode: 429,
            message: 'Too many login attempts, try again later',
          }),
      ],
    });
    renderLoginPage();

    submit('student1', 'secret');

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Zbyt wiele prób logowania, spróbuj za chwilę.');
    // The "wrong credentials" hint under the password field is only for a 401.
    expect(screen.queryByText(/Sprawdź login i hasło/)).toBeNull();
  });

  it('replaces the message when the next attempt gets another answer', async () => {
    mockApi({
      'POST /api/auth/login': [
        () => jsonResponse(429, { message: 'Too many login attempts, try again later' }),
        () => jsonResponse(401, { message: 'Invalid login or password' }),
      ],
    });
    renderLoginPage();

    submit('student1', 'secret');
    await screen.findByText(/Zbyt wiele prób logowania/);

    fireEvent.click(screen.getByRole('button', { name: 'Zaloguj się' }));

    await waitFor(() => expect(screen.queryByText(/Zbyt wiele prób logowania/)).toBeNull());
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Nieprawidłowy login lub hasło.',
    );
  });
});
