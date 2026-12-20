// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_STORAGE_KEY, applyTheme, resolveInitialTheme } from '../theme';
import { ThemeToggle } from './ThemeToggle';

function stubSystemTheme(dark: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches: dark && query.includes('dark'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })),
  );
}

beforeEach(() => {
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
  stubSystemTheme(false);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function toggle() {
  return screen.getByRole('switch', { name: 'Motyw ciemny' });
}

describe('ThemeToggle', () => {
  it('is one switch that starts off (light) when nothing is saved', () => {
    render(<ThemeToggle />);

    expect(screen.getAllByRole('switch')).toHaveLength(1);
    expect(toggle().getAttribute('aria-checked')).toBe('false');
  });

  it('follows the system preference when nothing is saved', () => {
    stubSystemTheme(true);
    expect(resolveInitialTheme()).toBe('dark');

    render(<ThemeToggle />);
    expect(toggle().getAttribute('aria-checked')).toBe('true');
  });

  it('a click anywhere on it flips light and dark in both directions and saves the choice', () => {
    render(<ThemeToggle />);

    fireEvent.click(toggle());
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(toggle().getAttribute('aria-checked')).toBe('true');

    fireEvent.click(toggle());
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(toggle().getAttribute('aria-checked')).toBe('false');
  });

  it('is a native button, so Space and Enter activate it', () => {
    render(<ThemeToggle />);
    expect(toggle().tagName).toBe('BUTTON');
    expect(toggle().getAttribute('type')).toBe('button');
  });

  it('prefers the saved choice over the system preference after a reload', () => {
    stubSystemTheme(true);
    applyTheme('light');
    delete document.documentElement.dataset.theme;

    render(<ThemeToggle />);
    expect(toggle().getAttribute('aria-checked')).toBe('false');
  });

  it('ignores an invalid saved value', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'purple');
    expect(resolveInitialTheme()).toBe('light');
  });
});
