import { useEffect, useRef, type ReactNode } from 'react';
import { NavLink } from 'react-router';
import type { Role } from '@gamification/shared';
import { useAuth } from '../auth/AuthContext';
import { COURSES_PATH, ROLE_HOME, ROLE_LABELS, STUDENT_GROUPS_PATH } from '../routes/roles';
import { HomeLink } from './HomeLink';
import { ThemeToggle } from './ThemeToggle';
import { Button } from './ui';
import { BookIcon, HomeIcon, LogOutIcon, UploadIcon, UsersIcon } from './ui/icons';
import './AppHeader.css';

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
}

const NAV_ICON_SIZE = { width: 16, height: 16 };

/** Navigation of each role; every target is an existing route that the role can already open. */
const NAV_ITEMS: Record<Role, NavItem[]> = {
  student: [{ to: STUDENT_GROUPS_PATH, label: 'Grupy', icon: <UsersIcon {...NAV_ICON_SIZE} /> }],
  lecturer: [
    { to: ROLE_HOME.lecturer, label: 'Moje grupy', icon: <UsersIcon {...NAV_ICON_SIZE} /> },
    { to: COURSES_PATH, label: 'Przedmioty', icon: <BookIcon /> },
  ],
  admin: [
    { to: ROLE_HOME.admin, label: 'Panel', icon: <HomeIcon />, end: true },
    { to: ROLE_HOME.lecturer, label: 'Grupy', icon: <UsersIcon {...NAV_ICON_SIZE} /> },
    { to: COURSES_PATH, label: 'Przedmioty', icon: <BookIcon /> },
    { to: '/import', label: 'Import CSV', icon: <UploadIcon {...NAV_ICON_SIZE} /> },
  ],
};

const NAV_LABELS: Record<Role, string> = {
  student: 'Nawigacja studenta',
  lecturer: 'Nawigacja prowadzącego',
  admin: 'Nawigacja administratora',
};

export function AppHeader() {
  const { user, isLoggingOut, logoutError, logout } = useAuth();
  const navItems = user ? NAV_ITEMS[user.role] : [];
  const headerRef = useRef<HTMLElement>(null);

  // Publishes the header height so fixed toasts stay below it when the header wraps on narrow screens.
  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const root = document.documentElement;
    const update = () =>
      root.style.setProperty('--app-header-height', header.getBoundingClientRect().height + 'px');
    update();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    observer?.observe(header);
    window.addEventListener('resize', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
      root.style.removeProperty('--app-header-height');
    };
  }, []);

  return (
    <header ref={headerRef} className="app-header">
      <div className="app-header__start">
        <HomeLink className="app-header__brand">
          <span className="app-header__logo" aria-hidden="true">
            G
          </span>
          <span className="app-header__name">Grywalizacja</span>
        </HomeLink>
        {user && navItems.length > 0 && (
          <nav className="app-header__nav" aria-label={NAV_LABELS[user.role]}>
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  ['app-header__nav-link', isActive && 'app-header__nav-link--active']
                    .filter(Boolean)
                    .join(' ')
                }
              >
                {item.icon}
                {item.label}
              </NavLink>
            ))}
          </nav>
        )}
      </div>
      <div className="app-header__user">
        {logoutError && (
          <span className="app-header__error" role="alert">
            {logoutError}
          </span>
        )}
        <span className="app-header__account" title="Zalogowany użytkownik">
          <span className="app-header__avatar" aria-hidden="true">
            {user?.login.slice(0, 2).toUpperCase()}
          </span>
          <span className="app-header__login">{user?.login}</span>
          {user && <span className="app-header__role">{ROLE_LABELS[user.role]}</span>}
        </span>
        <ThemeToggle />
        <Button variant="ghost" onClick={() => void logout()} disabled={isLoggingOut}>
          <LogOutIcon />
          {isLoggingOut ? 'Wylogowywanie…' : 'Wyloguj'}
        </Button>
      </div>
    </header>
  );
}
