import { useEffect, useRef, useState } from 'react';
import type { GroupCatalogItemDto, StudentGroupPointsDto } from '@gamification/shared';
import { userFacingApiError } from '../api/client';
import { fetchGroupCatalog, fetchStudentPoints, studentPointsErrorMessage } from '../api/groups';
import { StudentProfileDialog } from '../components/StudentProfileDialog';
import { MyPointsHistoryDialog } from '../components/StudentPointsHistoryDialog';
import { Alert, Button } from '../components/ui';
import { SpinnerIcon, UsersIcon } from '../components/ui/icons';
import { formatPoints } from '../points';
import { courseHeading, groupCatalogByCourse } from './studentGroups';
import './StudentGroupsPage.css';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; groups: GroupCatalogItemDto[] };

/** The student's own points per enrolled group (GET /api/student/points), loaded next to the catalog. */
type PointsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; byGroupId: Map<string, StudentGroupPointsDto> };

function pointsByGroupId(
  groups: readonly StudentGroupPointsDto[],
): Map<string, StudentGroupPointsDto> {
  return new Map(groups.map((group) => [group.groupId, group]));
}

/**
 * Student catalog of all groups, grouped by course (SCRUM-105). Read-only — no joining.
 * Groups the student belongs to also show their points total and a "Historia" button
 * that opens their points history in that group (SCRUM-126).
 */
export function StudentGroupsPage() {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [points, setPoints] = useState<PointsState>({ status: 'loading' });
  const [pointsAttempt, setPointsAttempt] = useState(0);
  const profileButton = useRef<HTMLButtonElement>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [historyGroupId, setHistoryGroupId] = useState<string | null>(null);

  useEffect(() => {
    if (profileSaved) profileButton.current?.focus();
  }, [profileSaved]);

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

  useEffect(() => {
    const controller = new AbortController();
    fetchStudentPoints(controller.signal)
      .then((groups) => setPoints({ status: 'ready', byGroupId: pointsByGroupId(groups) }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setPoints({ status: 'error', message: studentPointsErrorMessage(error) });
      });
    return () => controller.abort();
  }, [pointsAttempt]);

  function retry() {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }

  function retryPoints() {
    setPoints({ status: 'loading' });
    setPointsAttempt((n) => n + 1);
  }

  const historyGroup =
    historyGroupId && points.status === 'ready'
      ? (points.byGroupId.get(historyGroupId) ?? null)
      : null;

  const sections = state.status === 'ready' ? groupCatalogByCourse(state.groups) : [];
  const statusMessage = catalogStatusMessage(state);

  return (
    <main className="student-groups">
      <div className="student-groups__header">
        <div>
          <p className="page-eyebrow">Student / Katalog grup</p>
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
        <Button
          variant="secondary"
          ref={profileButton}
          aria-haspopup="dialog"
          onClick={() => {
            setProfileSaved(false);
            setProfileOpen(true);
          }}
        >
          Mój profil
        </Button>
      </div>
      {profileOpen && (
        <StudentProfileDialog
          onClose={(saved) => {
            setProfileOpen(false);
            setProfileSaved(saved);
            if (!saved) profileButton.current?.focus();
          }}
        />
      )}
      {profileSaved && <Alert type="success">Profil zapisany.</Alert>}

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

      {state.status === 'ready' && sections.length > 0 && points.status === 'error' && (
        <div className="student-groups__points-error">
          <Alert type="error">{points.message}</Alert>
          <Button variant="secondary" onClick={retryPoints}>
            Spróbuj ponownie
          </Button>
        </div>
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
                    <div className="student-groups__info">
                      <p className="student-groups__name">{group.name}</p>
                      <p className="student-groups__meta">
                        {[group.semester, `Prowadzący: ${group.lecturerLogin}`]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <GroupPoints
                      points={points}
                      groupId={group.id}
                      onShowHistory={() => setHistoryGroupId(group.id)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {historyGroup && (
        <MyPointsHistoryDialog group={historyGroup} onClose={() => setHistoryGroupId(null)} />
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

/**
 * Points of the signed-in student on a catalog card: a placeholder while loading, nothing for
 * groups the student does not belong to (or when the points failed to load), otherwise the
 * total. The "Historia" button appears only when the group has at least one history entry
 * (by entry count, not by the total: +5 and -5 still has history).
 */
function GroupPoints({
  points,
  groupId,
  onShowHistory,
}: {
  points: PointsState;
  groupId: string;
  onShowHistory: () => void;
}) {
  if (points.status === 'loading') {
    return <span className="student-groups__points-placeholder" aria-hidden="true" />;
  }
  if (points.status === 'error') return null;
  const mine = points.byGroupId.get(groupId);
  if (!mine) return null;

  return (
    <div className="student-groups__points">
      <span className="student-groups__points-total">
        Suma: {formatPoints(mine.pointsTotal)} pkt
      </span>
      {mine.transactions.length > 0 && (
        <Button
          variant="secondary"
          className="student-groups__history"
          aria-label={`Historia punktów w grupie ${mine.groupName}`}
          onClick={onShowHistory}
        >
          Historia
        </Button>
      )}
    </div>
  );
}
