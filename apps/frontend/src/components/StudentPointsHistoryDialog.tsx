import { useCallback, useEffect, useState } from 'react';
import type { GroupStudentDto, GroupStudentPointsDto } from '@gamification/shared';
import { fetchGroupPoints, pointsHistoryErrorMessage, studentPointsEntry } from '../api/groups';
import { formatPoints, formatSignedPoints, formatTransactionDate, newestFirst } from '../points';
import { Alert, Button, Dialog } from './ui';
import { SpinnerIcon } from './ui/icons';
import './StudentPointsHistoryDialog.css';

/** Data the dialog opens with: fetch has already finished (success or error). */
export type StudentPointsHistoryView =
  { status: 'error'; message: string } | { status: 'ready'; entry: GroupStudentPointsDto | null };

type HistoryState = StudentPointsHistoryView | { status: 'loading' };

/** Read-only history of one student's point transactions in a group (SCRUM-127). */
export function StudentPointsHistoryDialog({
  groupId,
  student,
  initialView,
  onClose,
}: {
  groupId: string;
  student: Pick<GroupStudentDto, 'id' | 'login'>;
  initialView: StudentPointsHistoryView;
  onClose: () => void;
}) {
  const [state, setState] = useState<HistoryState>(initialView);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (attempt === 0) return;
    const controller = new AbortController();
    fetchGroupPoints(groupId, controller.signal)
      .then((entries) => {
        setState({ status: 'ready', entry: studentPointsEntry(entries, student.id) });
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

      <div className="points-history__body">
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
      </div>
    </Dialog>
  );
}
