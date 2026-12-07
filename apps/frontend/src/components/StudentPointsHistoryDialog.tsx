import { useCallback, useEffect, useState } from 'react';
import type { GroupStudentDto, GroupStudentPointsDto } from '@gamification/shared';
import { fetchGroupPoints, pointsHistoryErrorMessage } from '../api/groups';
import { formatPoints, formatSignedPoints, formatTransactionDate, newestFirst } from '../points';
import { Alert, Button, Dialog } from './ui';
import { SpinnerIcon } from './ui/icons';
import './StudentPointsHistoryDialog.css';

type HistoryState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; entry: GroupStudentPointsDto | null };

/** Read-only history of one student's point transactions in a group (SCRUM-127). */
export function StudentPointsHistoryDialog({
  groupId,
  student,
  onClose,
}: {
  groupId: string;
  student: Pick<GroupStudentDto, 'id' | 'login'>;
  onClose: () => void;
}) {
  const [state, setState] = useState<HistoryState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchGroupPoints(groupId, controller.signal)
      .then((entries) => {
        const entry = entries.find((item) => item.studentId === student.id) ?? null;
        setState({ status: 'ready', entry });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: 'error', message: pointsHistoryErrorMessage(error) });
      });
    return () => controller.abort();
  }, [groupId, student.id, attempt]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  const transactions = state.status === 'ready' ? newestFirst(state.entry?.transactions ?? []) : [];

  return (
    <Dialog
      open
      hideCancel
      className="points-history-dialog"
      title="Historia punktów"
      confirmLabel="Zamknij"
      onCancel={onClose}
      onConfirm={onClose}
    >
      <p className="points-history__student">
        Student: {student.login}
        {state.status === 'ready' && ` · Suma: ${formatPoints(state.entry?.pointsTotal ?? 0)} pkt`}
      </p>

      {state.status === 'loading' && (
        <p className="points-history__loading" role="status">
          <SpinnerIcon className="points-history__spinner" />
          Ładowanie historii…
        </p>
      )}

      {state.status === 'error' && (
        <div className="points-history__error">
          <Alert type="error">{state.message}</Alert>
          <Button variant="secondary" onClick={retry}>
            Spróbuj ponownie
          </Button>
        </div>
      )}

      {state.status === 'ready' && transactions.length === 0 && (
        <p className="points-history__empty">Brak przyznanych punktów.</p>
      )}

      {state.status === 'ready' && transactions.length > 0 && (
        <ol
          className="points-history__list"
          aria-label={`Historia punktów studenta ${student.login}`}
        >
          {transactions.map((transaction) => (
            <li key={transaction.id} className="points-history__item">
              <span
                className={[
                  'points-history__amount',
                  transaction.amount < 0 && 'points-history__amount--negative',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {formatSignedPoints(transaction.amount)}
              </span>
              <div className="points-history__details">
                <p className="points-history__meta">
                  <time dateTime={transaction.createdAt}>
                    {formatTransactionDate(transaction.createdAt)}
                  </time>
                  {' · '}
                  {transaction.awardedByLogin
                    ? `Przyznał(a): ${transaction.awardedByLogin}`
                    : 'Konto prowadzącego usunięte'}
                </p>
                {transaction.comment && (
                  <p className="points-history__comment">{transaction.comment}</p>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Dialog>
  );
}
