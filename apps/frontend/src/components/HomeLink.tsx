import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { homePath } from '../routes/roles';

/** Logo / brand link to the start page of the current role (or /login when signed out). */
export function HomeLink({ className, children }: { className?: string; children: ReactNode }) {
  const { user } = useAuth();

  return (
    <Link to={homePath(user)} className={className} aria-label="Grywalizacja – strona główna">
      {children}
    </Link>
  );
}
