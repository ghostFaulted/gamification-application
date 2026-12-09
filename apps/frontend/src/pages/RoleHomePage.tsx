import type { Role } from '@gamification/shared';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { FileIcon, UsersIcon } from '../components/ui/icons';
import { COURSES_PATH, GROUPS_LIST_PATH, IMPORT_ROLES, ROLE_LABELS } from '../routes/roles';
import './RoleHomePage.css';

const descriptions: Record<Role, string> = {
  student: 'Tu pojawią się Twoje kursy, zadania i punkty.',
  lecturer: 'Tu pojawią się Twoje kursy i grupy studentów.',
  admin: 'Zarządzaj grupami zajęciowymi, przedmiotami i importem studentów.',
};

interface AdminLink {
  to: string;
  title: string;
  description: string;
  icon: ReactNode;
}

// SCRUM-113: the admin home links to the group list and to course management.
const adminLinks: AdminLink[] = [
  {
    to: GROUPS_LIST_PATH,
    title: 'Grupy zajęciowe',
    description: 'Zarządzaj grupami i punktami',
    icon: <UsersIcon className="admin-links__icon" />,
  },
  {
    to: COURSES_PATH,
    title: 'Przedmioty',
    description: 'Twórz, edytuj i usuwaj przedmioty',
    icon: <FileIcon className="admin-links__icon" />,
  },
  {
    to: '/import',
    title: 'Import studentów z CSV',
    description: 'Zaimportuj konta studentów z pliku CSV',
    icon: <FileIcon className="admin-links__icon" />,
  },
];

/** Placeholder start page of a role, to be replaced by the real views; the admin page links to its sections. */
export function RoleHomePage({ role }: { role: Role }) {
  const { user } = useAuth();

  return (
    <main className="page">
      <h1>Panel: {ROLE_LABELS[role]}</h1>
      <p>Zalogowano jako {user?.login}.</p>
      <p>{descriptions[role]}</p>
      {role === 'admin' ? (
        <nav aria-label="Sekcje administratora">
          <ul className="admin-links">
            {adminLinks.map((link) => (
              <li key={link.to}>
                <Link to={link.to} className="admin-links__card">
                  {link.icon}
                  <span className="admin-links__text">
                    <span className="admin-links__title">{link.title}</span>
                    <span className="admin-links__description">{link.description}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : (
        IMPORT_ROLES.includes(role) && (
          <p>
            <Link to="/import">Import studentów z CSV</Link>
          </p>
        )
      )}
    </main>
  );
}
