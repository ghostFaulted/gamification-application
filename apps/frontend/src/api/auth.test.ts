// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoginError, login } from './auth';
import { jsonResponse, mockApi } from '../test/api';

afterEach(() => {
  vi.unstubAllGlobals();
});

async function loginError(status: number, body?: unknown): Promise<LoginError> {
  mockApi({ 'POST /api/auth/login': [() => jsonResponse(status, body)] });
  const error = await login({ login: 'student1', password: 'secret' }).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(LoginError);
  return error as LoginError;
}

describe('login', () => {
  it('returns the signed-in user', async () => {
    mockApi({
      'POST /api/auth/login': [
        () => jsonResponse(200, { user: { login: 'student1', role: 'student' } }),
      ],
    });

    await expect(login({ login: 'student1', password: 'secret' })).resolves.toEqual({
      login: 'student1',
      role: 'student',
    });
  });

  it('shows the Polish rate-limit message for HTTP 429', async () => {
    const error = await loginError(429, {
      statusCode: 429,
      message: 'Too many login attempts, try again later',
    });

    expect(error.message).toBe('Zbyt wiele prób logowania, spróbuj za chwilę.');
    expect(error.status).toBe(429);
  });

  it('keeps the existing messages for 401 and 503', async () => {
    expect((await loginError(401, { message: 'Invalid login or password' })).message).toBe(
      'Nieprawidłowy login lub hasło.',
    );
    expect(
      (await loginError(503, { message: 'Authentication service is unavailable' })).message,
    ).toBe('Serwer LDAP jest niedostępny. Spróbuj ponownie później.');
  });
});
