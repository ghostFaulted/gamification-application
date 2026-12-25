// @vitest-environment jsdom
import { AVATAR_IDS } from '@gamification/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mockApi, jsonResponse, type ApiHandler } from '../test/api';
import { polyfillDialog } from '../test/dialog';
import { StudentGroupsPage } from './StudentGroupsPage';

beforeAll(polyfillDialog);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const initial = () => jsonResponse(200, { nickname: 'Lis_123', avatarId: 'fox' });
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const avatar = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });
const input = () => screen.findByRole<HTMLInputElement>('textbox', { name: 'Pseudonim' });
const save = () => button('Zapisz zmiany');

function openProfile(get: ApiHandler[] = [initial], patch: ApiHandler[] = [initial]) {
  const api = mockApi({
    'GET /api/groups/catalog': [() => jsonResponse(200, [])],
    'GET /api/student/points': [() => jsonResponse(200, [])],
    'GET /api/student/profile': get,
    'PATCH /api/student/profile': patch,
  });
  render(<StudentGroupsPage />);
  expect(api.mock.calls.some(([url]) => url === '/api/student/profile')).toBe(false);
  fireEvent.click(button('Mój profil'));
  return api;
}

describe('Student profile', () => {
  it('loads the saved selection and discards cancelled edits', async () => {
    const api = openProfile();
    expect((await input()).value).toBe('Lis_123');
    expect(screen.getAllByRole('radio').map((node) => node.getAttribute('value'))).toEqual(
      AVATAR_IDS,
    );
    expect(avatar('Lis').checked).toBe(true);
    expect(save().disabled).toBe(true);
    fireEvent.click(avatar('Sowa'));
    fireEvent.click(button('Anuluj'));
    expect(document.activeElement).toBe(button('Mój profil'));
    fireEvent.click(button('Mój profil'));
    await input();
    expect(avatar('Lis').checked).toBe(true);
    expect(api.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);
  });
  it('allows an avatar without a nickname after retrying a failed load', async () => {
    const api = openProfile(
      [() => jsonResponse(503, {}), () => jsonResponse(200, { nickname: null, avatarId: null })],
      [() => jsonResponse(200, { nickname: null, avatarId: 'owl' })],
    );
    fireEvent.click(await screen.findByText('Spróbuj ponownie'));
    expect((await input()).value).toBe('');
    fireEvent.click(avatar('Sowa'));
    fireEvent.click(save());
    await screen.findByText('Profil zapisany.');
    expect(api.mock.calls.at(-1)?.[1]?.body).toBe(JSON.stringify({ avatarId: 'owl' }));
    expect(document.activeElement).toBe(button('Mój profil'));
  });
  it('validates nickname edits and sends only the normalized nickname on Enter', async () => {
    const api = openProfile();
    const field = await input();
    for (const value of ['', 'ab', 'a'.repeat(33), ' Lis', 'Lis ', 'A  B', 'Kot!']) {
      fireEvent.change(field, { target: { value } });
      expect(field.getAttribute('aria-invalid')).toBe('true');
      expect(save().disabled).toBe(true);
    }
    fireEvent.change(field, { target: { value: 'Z\u0307uk' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await screen.findByText('Profil zapisany.');
    expect(api.mock.calls.at(-1)?.[1]?.body).toBe(JSON.stringify({ nickname: 'Żuk' }));
  });
  it('keeps the selected avatar through a conflict and retries with the new nickname', async () => {
    const api = openProfile(
      [initial],
      [
        () => jsonResponse(409, {}),
        () => jsonResponse(200, { nickname: 'Sowa2', avatarId: 'owl' }),
      ],
    );
    const field = await input();
    fireEvent.change(field, { target: { value: 'Sowa' } });
    fireEvent.click(avatar('Sowa'));
    fireEvent.click(save());
    await screen.findByText(/pseudonim jest już zajęty/);
    expect(avatar('Sowa').checked).toBe(true);
    expect(save().disabled).toBe(true);
    fireEvent.change(field, { target: { value: 'sOWA' } });
    expect(screen.getByText(/pseudonim jest już zajęty/)).toBeTruthy();
    expect(save().disabled).toBe(true);
    fireEvent.change(field, { target: { value: 'Sowa2' } });
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    await screen.findByText('Profil zapisany.');
    expect(api.mock.calls.at(-1)?.[1]?.body).toBe(
      JSON.stringify({ nickname: 'Sowa2', avatarId: 'owl' }),
    );
  });
  it('keeps every rejected nickname blocked across later conflicts and case changes', async () => {
    openProfile([initial], [() => jsonResponse(409, {}), () => jsonResponse(409, {})]);
    const field = await input();
    fireEvent.change(field, { target: { value: 'Sowa' } });
    fireEvent.click(save());
    await screen.findByText(/pseudonim jest już zajęty/);
    fireEvent.change(field, { target: { value: 'Kot' } });
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    await screen.findByText(/pseudonim jest już zajęty/);
    fireEvent.change(field, { target: { value: 'sOWA' } });
    expect(screen.getByText(/pseudonim jest już zajęty/)).toBeTruthy();
    expect(save().disabled).toBe(true);
    fireEvent.change(field, { target: { value: 'kOt' } });
    expect(screen.getByText(/pseudonim jest już zajęty/)).toBeTruthy();
    expect(save().disabled).toBe(true);
  });
  it('keeps the draft and explains a server validation failure in Polish', async () => {
    openProfile([initial], [() => jsonResponse(400, { message: 'Invalid input' })]);
    const field = await input();
    fireEvent.change(field, { target: { value: 'Kot' } });
    fireEvent.click(save());
    expect((await screen.findByRole('alert')).textContent).toContain('Sprawdź pseudonim');
    expect(field.value).toBe('Kot');
  });
});
