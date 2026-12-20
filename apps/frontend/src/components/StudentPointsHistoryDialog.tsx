import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type {
  GroupStudentDto,
  PointTransactionHistoryItem,
  StudentGroupPointsDto,
} from '@gamification/shared';
import { fetchGroupPoints, pointsHistoryErrorMessage, studentPointsEntry } from '../api/groups';
import { formatPoints } from '../points';
import { PointsHistoryList } from './PointsHistoryList';
import { Alert, Button, Dialog } from './ui';
import { HistoryIcon, SpinnerIcon } from './ui/icons';
import './StudentPointsHistoryDialog.css';

/** Total and transactions shown in the history, from either points endpoint. */
export interface PointsHistoryEntry {
  pointsTotal: number;
  transactions: PointTransactionHistoryItem[];
}

/** Data the dialog opens with: fetch has already finished (success or error). */
export type StudentPointsHistoryView =
  { status: 'error'; message: string } | { status: 'ready'; entry: PointsHistoryEntry | null };

type HistoryState = StudentPointsHistoryView | { status: 'loading' };

interface PointsHistoryDialogProps {
  /** Line above the history; the total is appended when the history is ready. */
  subject: ReactNode;
  /** Accessible name of the transaction list. */
  listLabel: string;
  initialView: StudentPointsHistoryView;
  /**
   * Loads the history again after "Spróbuj ponownie". Without it the dialog only renders
   * `initialView` and shows no retry button.
   */
  reload?: (signal: AbortSignal) => Promise<PointsHistoryEntry | null>;
  /** Polish message for a failed reload; required together with `reload`. */
  reloadErrorMessage?: (error: unknown) => string;
  onClose: () => void;
}

/**
 * Read-only history of point transactions of one student in one group, opened by the lecturer
 * from the group details (SCRUM-127) or by the student from their group catalog (SCRUM-126).
 */
function PointsHistoryDialog({
  subject,
  listLabel,
  initialView,
  reload,
  reloadErrorMessage,
  onClose,
}: PointsHistoryDialogProps) {
  const [state, setState] = useState<HistoryState>(initialView);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (attempt === 0 || !reload) return;
    const controller = new AbortController();
    reload(controller.signal)
      .then((entry) => {
        setState({ status: 'ready', entry });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: 'error', message: reloadErrorMessage?.(error) ?? '' });
      });
    return () => controller.abort();
  }, [attempt, reload, reloadErrorMessage]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  return (
    <Dialog
      open
      hideCancel
      className="points-history-dialog"
      title="Historia punktów"
      icon={<HistoryIcon />}
      confirmLabel="Zamknij"
      onCancel={onClose}
      onConfirm={onClose}
    >
      <p className="points-history__student">
        {subject}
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
            {reload && (
              <Button variant="secondary" onClick={retry}>
                Spróbuj ponownie
              </Button>
            )}
          </div>
        )}

        {state.status === 'ready' && (
          <PointsHistoryList transactions={state.entry?.transactions ?? []} label={listLabel} />
        )}
      </div>
    </Dialog>
  );
}

/** Lecturer view of one student's history in a group (SCRUM-127); retry uses GET /api/groups/:id/points. */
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
  const reload = useCallback(
    (signal: AbortSignal) =>
      fetchGroupPoints(groupId, signal).then((entries) => studentPointsEntry(entries, student.id)),
    [groupId, student.id],
  );

  return (
    <PointsHistoryDialog
      subject={`Student: ${student.login}`}
      listLabel={`Historia punktów studenta ${student.login}`}
      initialView={initialView}
      reload={reload}
      reloadErrorMessage={pointsHistoryErrorMessage}
      onClose={onClose}
    />
  );
}

/** Student's own history in one of their groups (SCRUM-126); renders the transactions it is given. */
export function MyPointsHistoryDialog({
  group,
  onClose,
}: {
  group: Pick<StudentGroupPointsDto, 'groupName' | 'pointsTotal' | 'transactions'>;
  onClose: () => void;
}) {
  return (
    <PointsHistoryDialog
      subject={group.groupName}
      listLabel={`Historia punktów w grupie ${group.groupName}`}
      initialView={{
        status: 'ready',
        entry: { pointsTotal: group.pointsTotal, transactions: group.transactions },
      }}
      onClose={onClose}
    />
  );
}
