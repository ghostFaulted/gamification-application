import { useEffect, useState, type MouseEvent } from 'react';
import type { GroupDto } from '@gamification/shared';
import { Link, useLocation, useNavigate } from 'react-router';
import { userFacingApiError } from '../api/client';
import { fetchGroups } from '../api/groups';
import { useAuth } from '../auth/AuthContext';
import { Alert, Button, ButtonLink } from '../components/ui';
import {
  ArrowRightIcon,
  BookIcon,
  PlusIcon,
  SpinnerIcon,
  UploadIcon,
  UsersIcon,
} from '../components/ui/icons';
import {
  COURSES_PATH,
  GROUP_NEW_PATH,
  groupEditPath,
  groupImportPath,
  ROLE_LABELS,
  groupPath,
} from '../routes/roles';
import './LecturerGroupsPage.css';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; groups: GroupDto[] };

const TOAST_MS = 6000;

interface ListLocationState {
  toast?: string;
}

/** Group list: the lecturer's groups, or all groups for an admin (SCRUM-76 / SCRUM-22). */
export function LecturerGroupsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const location = useLocation();
  const navigate = useNavigate();
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  // Bumped by "Spróbuj ponownie" to load the list again.
  const [attempt, setAttempt] = useState(0);
  const toast = (location.state as ListLocationState | null)?.toast ?? null;

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      navigate('.', { replace: true, state: {} });
    }, TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast, navigate]);

  useEffect(() => {
    const controller = new AbortController();
    fetchGroups(controller.signal)
      .then((groups) => setState({ status: 'ready', groups }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: 'error',
          message: userFacingApiError(error, 'Nie udało się pobrać listy grup. Spróbuj ponownie.'),
        });
      });
    return () => controller.abort();
  }, [attempt]);

  function retry() {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }

  const title = isAdmin ? 'Grupy' : 'Moje grupy';

  return (
    <main className="groups">
      {toast && (
        <Alert type="success" className="groups__toast">
          {toast}
        </Alert>
      )}

      <div className="groups__header">
        <div>
          {user && (
            <p className="page-eyebrow">
              {ROLE_LABELS[user.role]}
              {state.status === 'ready' && eyebrowSemester(state.groups)}
            </p>
          )}
          <h1 className="groups__title">{title}</h1>
          {state.status === 'ready' && state.groups.length > 0 && (
            <p className="groups__subtitle">{subtitle(state.groups)}</p>
          )}
        </div>
        <div className="groups__actions">
          <ButtonLink to={COURSES_PATH} variant="secondary">
            <BookIcon />
            Zarządzaj przedmiotami
          </ButtonLink>
          <ButtonLink to={GROUP_NEW_PATH}>
            <PlusIcon />
            Nowa grupa
          </ButtonLink>
        </div>
      </div>

      {state.status === 'loading' && (
        <p className="groups__loading" role="status">
          <SpinnerIcon className="groups__spinner" />
          Ładowanie grup…
        </p>
      )}

      {state.status === 'error' && (
        <div className="groups__error">
          <Alert type="error">{state.message}</Alert>
          <Button variant="secondary" onClick={retry}>
            Spróbuj ponownie
          </Button>
        </div>
      )}

      {state.status === 'ready' && state.groups.length === 0 && (
        <section className="groups__empty" aria-labelledby="groups-empty-title">
          <UsersIcon className="groups__empty-icon" />
          <h2 id="groups-empty-title" className="groups__empty-title">
            {isAdmin ? 'Brak grup' : 'Nie masz jeszcze żadnych grup'}
          </h2>
          <p className="groups__empty-text">
            Utwórz grupę zajęciową, a potem zaimportuj do niej listę studentów z pliku CSV (kolumna
            login albo eksport Moodle).
          </p>
          <ButtonLink to={GROUP_NEW_PATH}>Utwórz pierwszą grupę</ButtonLink>
        </section>
      )}

      {state.status === 'ready' && state.groups.length > 0 && (
        <ul className="groups__list" aria-label="Lista grup">
          {state.groups.map((group) => (
            <li key={group.id}>
              <GroupCard group={group} />
            </li>
          ))}
          <li>
            <Link to={GROUP_NEW_PATH} className="groups__new-card">
              <span className="groups__new-icon" aria-hidden="true">
                <PlusIcon />
              </span>
              <span className="groups__new-title">Utwórz nową grupę</span>
              <span className="groups__new-text">Wybierz przedmiot i nadaj nazwę</span>
            </Link>
          </li>
        </ul>
      )}

      <Alert type="info">
        Listę uczestników zaimportujesz z pliku CSV: kolumna login albo eksport ocen z Moodle (Numer
        ID i E-mail).
      </Alert>
    </main>
  );
}

function isCardChrome(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('a, button'));
}

function GroupCard({ group }: { group: GroupDto }) {
  const navigate = useNavigate();
  const detailsPath = groupPath(group.id);
  const course = group.courseCode ? `${group.courseName} (${group.courseCode})` : group.courseName;
  const meta = [course, group.semester].filter(Boolean).join(' · ');

  function handleCardClick(event: MouseEvent<HTMLElement>) {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (isCardChrome(event.target)) return;
    void navigate(detailsPath);
  }

  return (
    <article className="group-card deco-corner" onClick={handleCardClick}>
      <div className="group-card__top">
        <span className="course-tile" aria-hidden="true">
          {group.courseCode ?? group.courseName.slice(0, 2).toUpperCase()}
        </span>
        <div className="group-card__heading">
          <h2 className="group-card__name">
            <Link to={detailsPath} className="group-card__link">
              {group.name}
            </Link>
          </h2>
          <p className="group-card__meta">{meta}</p>
        </div>
        <div className="group-card__actions">
          <ButtonLink
            to={groupEditPath(group.id)}
            variant="secondary"
            className="group-card__edit"
            aria-label={`Edytuj grupę ${group.name}`}
          >
            Edytuj
          </ButtonLink>
        </div>
      </div>
      {group.description && <p className="group-card__description">{group.description}</p>}

      {group.studentCount > 0 ? (
        <div className="group-card__footer">
          <p className="group-card__count">
            <UsersIcon className="group-card__icon" width={16} height={16} />
            {studentCountLabel(group.studentCount)}
          </p>
          <span className="group-card__open" aria-hidden="true">
            Otwórz
            <ArrowRightIcon />
          </span>
        </div>
      ) : (
        <div className="group-card__empty">
          <UsersIcon className="group-card__icon" />
          <p className="group-card__empty-title">Brak studentów w grupie</p>
          <p className="group-card__empty-text">
            Zaimportuj listę uczestników z pliku CSV (kolumna login albo eksport Moodle).
          </p>
          <ButtonLink
            to={groupImportPath(group.id)}
            variant="secondary"
            aria-label={`Import studentów z CSV do grupy ${group.name}`}
          >
            <UploadIcon width={16} height={16} />
            Import studentów z CSV
          </ButtonLink>
        </div>
      )}
    </article>
  );
}

/** " / Semestr zimowy 2026/2027" for the eyebrow label, when all groups share one semester. */
function eyebrowSemester(groups: GroupDto[]): string {
  const semesters = new Set(groups.map((group) => group.semester));
  const [semester] = semesters;
  return semesters.size === 1 && semester ? ' / Semestr ' + semester : '';
}

/** "Semestr zimowy 2026/2027 · 3 grupy zajęciowe"; the semester only if all groups share it. */
function subtitle(groups: GroupDto[]): string {
  const semesters = new Set(groups.map((group) => group.semester));
  const [semester] = semesters;
  const count = groupCountLabel(groups.length);
  return semesters.size === 1 && semester ? `Semestr ${semester} · ${count}` : count;
}

function studentCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'student' : 'studentów'}`;
}

// Polish plural: 1 grupa, 2–4 grupy (but 12–14 grup), 5+ grup.
function groupCountLabel(count: number): string {
  if (count === 1) return '1 grupa zajęciowa';
  const lastDigit = count % 10;
  const lastTwo = count % 100;
  if (lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14)) {
    return `${count} grupy zajęciowe`;
  }
  return `${count} grup zajęciowych`;
}
