import { useState } from 'react';
import { applyTheme, currentTheme, type Theme } from '../theme';
import { MoonIcon, SunIcon } from './ui/icons';
import './ThemeToggle.css';

/** One switch: a click anywhere on it flips light <-> dark. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const dark = theme === 'dark';

  function toggle() {
    const next: Theme = dark ? 'light' : 'dark';
    applyTheme(next);
    setTheme(next);
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label="Motyw ciemny"
      title={dark ? 'Przełącz na motyw jasny' : 'Przełącz na motyw ciemny'}
      className={'theme-toggle' + (dark ? ' theme-toggle--dark' : '')}
      onClick={toggle}
    >
      <span className="theme-toggle__thumb" aria-hidden="true" />
      <span className="theme-toggle__icon theme-toggle__icon--sun" aria-hidden="true">
        <SunIcon width={15} height={15} />
      </span>
      <span className="theme-toggle__icon theme-toggle__icon--moon" aria-hidden="true">
        <MoonIcon width={15} height={15} />
      </span>
    </button>
  );
}
