import { useEffect, useState } from 'react';
import type { GroupCatalogItemDto } from '@gamification/shared';
import { userFacingApiError } from '../api/client';
import { fetchGroupCatalog } from '../api/groups';
import { Alert, Button } from '../components/ui';
import { SpinnerIcon, UsersIcon } from '../components/ui/icons';
import { courseHeading, groupCatalogByCourse } from './studentGroups';
import './StudentGroupsPage.css';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; groups: GroupCatalogItemDto[] };

/** Student catalog of all groups, grouped by course (SCRUM-105). Read-only — no joining. */
export function StudentGroupsPage() {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchGroupCatalog(controller.signal)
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

  const sections = state.status === 'ready' ? groupCatalogByCourse(state.groups) : [];
  const statusMessage = catalogStatusMessage(state);

  return (
    <main className="student-groups">
      <div className="student-groups__header">
        <div>
          <h1 className="student-groups__title">Grupy zajęciowe</h1>
          <p
            className={
              state.status === 'ready' && state.groups.length > 0
                ? 'student-groups__subtitle'
                : 'student-groups__sr-status'
            }
            role="status"
          >
            {statusMessage}
          </p>
        </div>
      </div>

      {state.status === 'loading' && (
        <p className="student-groups__loading" aria-hidden="true">
          <SpinnerIcon className="student-groups__spinner" />
          Ładowanie grup…
        </p>
      )}

      {state.status === 'error' && (
        <div className="student-groups__error">
          <Alert type="error">{state.message}</Alert>
          <Button variant="secondary" onClick={retry}>
            Spróbuj ponownie
          </Button>
        </div>
      )}

      {state.status === 'ready' && state.groups.length === 0 && (
        <section className="student-groups__empty" aria-labelledby="student-groups-empty-title">
          <UsersIcon className="student-groups__empty-icon" />
          <h2 id="student-groups-empty-title" className="student-groups__empty-title">
            Brak grup
          </h2>
          <p className="student-groups__empty-text">
            Nie utworzono jeszcze żadnych grup zajęciowych.
          </p>
        </section>
      )}

      {state.status === 'ready' && sections.length > 0 && (
        <div className="student-groups__catalog">
          {sections.map((section) => (
            <section
              key={section.courseId}
              className="student-groups__course"
              aria-labelledby={`course-${section.courseId}`}
            >
              <h2 id={`course-${section.courseId}`} className="student-groups__course-title">
                {courseHeading(section)}
              </h2>
              <ul className="student-groups__list">
                {section.groups.map((group) => (
                  <li key={group.id} className="student-groups__row">
                    <p className="student-groups__name">{group.name}</p>
                    <p className="student-groups__meta">
                      {[group.semester, `Prowadzący: ${group.lecturerLogin}`]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}

function catalogStatusMessage(state: LoadState): string {
  if (state.status === 'loading') return 'Ładowanie grup…';
  if (state.status === 'error') return '';
  if (state.groups.length === 0) return 'Brak grup';
  return groupCountLabel(state.groups.length);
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
