import { useEffect, useState, type ReactNode } from 'react';
import type {
  GroupLeaderboardEntryDto,
  StudentGroupPointsDto,
  StudentGroupProgressDto,
} from '@gamification/shared';
import { Link } from 'react-router';
import { ApiError, userFacingApiError } from '../api/client';
import { fetchStudentPoints } from '../api/groups';
import { fetchStudentGroupProgress } from '../api/studentProgress';
import { StudentAvatar } from '../components/StudentAvatar';
import { MyPointsHistoryDialog } from '../components/StudentPointsHistoryDialog';
import { Alert, Button, ButtonLink } from '../components/ui';
import {
  AlertCircleIcon,
  CheckCircleIcon,
  HistoryIcon,
  LockIcon,
  SpinnerIcon,
  StarIcon,
  UsersIcon,
} from '../components/ui/icons';
import { formatPoints } from '../points';
import { STUDENT_GROUPS_PATH } from '../routes/roles';
import { rankProgressRange, rankStatus, type RankStatus } from './studentGroupProgress';
import './StudentGroupProgressPage.css';

type LoadState =
  | { status: 'loading' }
  | { status: 'unavailable' }
  | { status: 'error'; message: string }
  | { status: 'ready'; progress: StudentGroupProgressDto };

/** The group's details and the student's own points history in it. */
type GroupState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; group: StudentGroupPointsDto | null };

const RANK_STATUS_LABELS: Record<RankStatus, string> = {
  reached: 'Zdobyta',
  current: 'Aktualna',
  next: 'Następna',
  locked: 'Przed Tobą',
};

/**
 * "Ranking i rangi" of one group for a student (SCRUM-188): progress to the next rank, all ranks
 * of the group, the anonymous leaderboard with the student's own row highlighted, and the
 * student's points history (SCRUM-126).
 */
export function StudentGroupProgressPage({ groupId }: { groupId: string }) {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [groupState, setGroupState] = useState<GroupState>({ status: 'loading' });
  const [groupAttempt, setGroupAttempt] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const group = groupState.status === 'ready' ? groupState.group : null;

  useEffect(() => {
    const controller = new AbortController();
    fetchStudentGroupProgress(groupId, controller.signal)
      .then((progress) => setState({ status: 'ready', progress }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState(loadError(error));
      });
    return () => controller.abort();
  }, [groupId, attempt]);

  // The progress response has no group name or history. Without them the page still works.
  useEffect(() => {
    const controller = new AbortController();
    // The API returns ids in lower case, but the address may have them in capitals.
    const id = groupId.toLowerCase();
    fetchStudentPoints(controller.signal)
      .then((groups) =>
        setGroupState({
          status: 'ready',
          group: groups.find((item) => item.groupId === id) ?? null,
        }),
      )
      .catch(() => {
        if (!controller.signal.aborted) setGroupState({ status: 'error' });
      });
    return () => controller.abort();
  }, [groupId, groupAttempt]);

  /** Reloads the group too, so the total here and in the history come from the same moment. */
  function retry() {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
    retryGroup();
  }

  function retryGroup() {
    setGroupState({ status: 'loading' });
    setGroupAttempt((n) => n + 1);
  }

  const historyButton = group && group.transactions.length > 0 && (
    <Button variant="secondary" onClick={() => setHistoryOpen(true)}>
      <HistoryIcon width={16} height={16} />
      Historia punktów
    </Button>
  );

  return (
    <main className="group-view student-progress">
      <nav className="group-view__breadcrumb" aria-label="Okruszki">
        <Link to={STUDENT_GROUPS_PATH} className="group-view__breadcrumb-link">
          Grupy zajęciowe
        </Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Ranking i rangi</span>
      </nav>

      {state.status === 'unavailable' ? (
        <section className="group-view__blocked" aria-labelledby="progress-blocked-title">
          <AlertCircleIcon className="group-view__blocked-icon" />
          <h1 id="progress-blocked-title" className="group-view__blocked-title">
            Brak dostępu do rankingu
          </h1>
          <p className="group-view__blocked-text">
            Nie należysz do tej grupy albo grupa nie istnieje. Ranking widzą tylko studenci
            przypisani do grupy.
          </p>
          <ButtonLink to={STUDENT_GROUPS_PATH} variant="secondary">
            Wróć do listy grup
          </ButtonLink>
        </section>
      ) : (
        <header>
          <p className="page-eyebrow">Student / Ranking i rangi</p>
          <h1 className="group-view__title">{group?.groupName ?? 'Ranking i rangi'}</h1>
          {group && (
            <p className="group-view__meta">
              {[group.courseName, group.semester, `Prowadzący: ${group.lecturerLogin}`]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </header>
      )}

      {state.status === 'loading' && (
        <p className="group-view__loading" role="status">
          <SpinnerIcon className="group-view__spinner" />
          Ładowanie rankingu…
        </p>
      )}

      {state.status === 'error' && (
        <div className="group-view__error">
          <Alert type="error">{state.message}</Alert>
          <div className="student-progress__error-actions">
            <Button variant="secondary" onClick={retry}>
              Spróbuj ponownie
            </Button>
            {historyButton}
          </div>
        </div>
      )}

      {state.status === 'ready' && (
        <>
          <ProgressSummary progress={state.progress}>
            {historyButton}
            {groupState.status === 'error' && (
              <div className="progress-summary__history-error" role="alert">
                Nie udało się wczytać historii punktów.
                <Button variant="secondary" onClick={retryGroup}>
                  Spróbuj ponownie
                </Button>
              </div>
            )}
          </ProgressSummary>
          <div className="group-view__columns">
            <Leaderboard
              entries={state.progress.leaderboard}
              hasRanks={state.progress.ranks.length > 0}
            />
            <RankList progress={state.progress} />
          </div>
        </>
      )}

      {historyOpen && group && (
        <MyPointsHistoryDialog group={group} onClose={() => setHistoryOpen(false)} />
      )}
    </main>
  );
}

function loadError(error: unknown): LoadState {
  if (error instanceof ApiError && [400, 403, 404].includes(error.status)) {
    return { status: 'unavailable' };
  }
  return {
    status: 'error',
    message: userFacingApiError(error, 'Nie udało się wczytać rankingu. Spróbuj ponownie.'),
  };
}

/** Points, current rank, own position and the progress bar; children go next to the title. */
function ProgressSummary({
  progress,
  children,
}: {
  progress: StudentGroupProgressDto;
  children: ReactNode;
}) {
  const { currentRank, nextRank, pointsToNextRank, leaderboard } = progress;
  const range = rankProgressRange(progress);
  const me = leaderboard.find((entry) => entry.isMe);
  const remaining =
    nextRank && pointsToNextRank !== null
      ? `Brakuje ${formatPoints(pointsToNextRank)} pkt do rangi „${nextRank.name}”.`
      : null;

  return (
    <section
      className="group-view__panel progress-summary"
      aria-labelledby="progress-summary-title"
    >
      <div className="progress-summary__header">
        <h2 id="progress-summary-title" className="progress-summary__title">
          Twój postęp
        </h2>
        {children}
      </div>
      <dl className="progress-summary__stats">
        <div>
          <dt>Punkty</dt>
          <dd>{formatPoints(progress.pointsTotal)} pkt</dd>
        </div>
        <div>
          <dt>Aktualna ranga</dt>
          <dd>{currentRank?.name ?? 'Brak'}</dd>
        </div>
        {me && (
          <div>
            <dt>Miejsce</dt>
            <dd>
              {me.position} z {leaderboard.length}
            </dd>
          </div>
        )}
      </dl>
      {range && remaining && (
        <div>
          <p className="progress-summary__remaining">{remaining}</p>
          <div
            className="progress-summary__bar"
            role="progressbar"
            aria-label="Postęp do kolejnej rangi"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.floor(range.percent)}
            aria-valuetext={remaining}
          >
            <span style={{ width: `${range.percent}%` }} />
          </div>
          {/* Below a first rank at 0 pkt both ends would read "0 pkt". */}
          {range.to > range.from && (
            <div className="progress-summary__scale" aria-hidden="true">
              <span>{formatPoints(range.from)} pkt</span>
              <span>{formatPoints(range.to)} pkt</span>
            </div>
          )}
        </div>
      )}
      {!nextRank && currentRank && (
        <p className="progress-summary__remaining">Masz najwyższą rangę w tej grupie.</p>
      )}
    </section>
  );
}

function RankList({ progress }: { progress: StudentGroupProgressDto }) {
  return (
    <section className="group-view__panel" aria-labelledby="progress-ranks-title">
      <h2 id="progress-ranks-title" className="group-view__panel-title">
        Rangi ({progress.ranks.length})
      </h2>
      {progress.ranks.length === 0 ? (
        <div className="group-view__empty">
          <p className="group-view__empty-title">Brak rang w grupie</p>
          <p className="group-view__empty-text">Prowadzący nie ustawił jeszcze progów rang.</p>
        </div>
      ) : (
        <ol className="progress-ranks" aria-labelledby="progress-ranks-title">
          {progress.ranks.map((rank) => {
            const status = rankStatus(rank, progress);
            const Icon =
              status === 'current' ? StarIcon : status === 'reached' ? CheckCircleIcon : LockIcon;
            return (
              <li key={rank.minPoints} className={`progress-rank progress-rank--${status}`}>
                <Icon className="progress-rank__icon" width={20} height={20} />
                <div className="progress-rank__body">
                  <p className="progress-rank__name">{rank.name}</p>
                  <p className="progress-rank__meta">
                    od {formatPoints(rank.minPoints)} pkt ·{' '}
                    <span className="progress-rank__status">{RANK_STATUS_LABELS[status]}</span>
                  </p>
                  {rank.didacticDescription && (
                    <p className="progress-rank__description">{rank.didacticDescription}</p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/** Students without a rank show only their name; the header mentions ranks only if there are any. */
function Leaderboard({
  entries,
  hasRanks,
}: {
  entries: GroupLeaderboardEntryDto[];
  hasRanks: boolean;
}) {
  const me = entries.find((entry) => entry.isMe);
  return (
    <section className="group-view__panel" aria-labelledby="leaderboard-title">
      <h2 id="leaderboard-title" className="group-view__panel-title">
        Ranking grupy
      </h2>
      {me && (
        <p className="leaderboard__note">
          Ranking jest anonimowy. Inni widzą Cię jako „{me.displayName}”.
        </p>
      )}
      <div className="leaderboard__wrap">
        <table className="leaderboard" aria-labelledby="leaderboard-title">
          <thead>
            <tr>
              <th scope="col">Miejsce</th>
              <th scope="col">{hasRanks ? 'Student i ranga' : 'Student'}</th>
              <th scope="col" className="leaderboard__points">
                Punkty
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr
                key={entry.position}
                className={entry.isMe ? 'leaderboard__row--me' : undefined}
                aria-current={entry.isMe ? 'true' : undefined}
              >
                <td className="leaderboard__position">{entry.position}</td>
                <td>
                  <div className="leaderboard__student">
                    <span className="leaderboard__avatar">
                      {entry.avatarId ? (
                        <StudentAvatar id={entry.avatarId} />
                      ) : (
                        <UsersIcon width={18} height={18} />
                      )}
                    </span>
                    <div className="leaderboard__identity">
                      <span className="leaderboard__name">
                        {entry.displayName}
                        {entry.isMe && <span className="leaderboard__me">Ty</span>}
                      </span>
                      {entry.rankName && (
                        <span className="leaderboard__rank">{entry.rankName}</span>
                      )}
                    </div>
                  </div>
                </td>
                <td className="leaderboard__points">{formatPoints(entry.pointsTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
