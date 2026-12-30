import { useEffect, useRef, useState } from 'react';
import type { GroupRankDto } from '@gamification/shared';
import { formatActivityPoints } from '../activities/activityForm';
import { fetchGroupRanks, ranksLoadErrorMessage } from '../api/ranks';
import { sortRanks } from '../ranks/rankForm';
import { Alert, Button, type AlertType } from './ui';
import { PlusIcon, SpinnerIcon } from './ui/icons';
import { DeleteRankDialog } from './DeleteRankDialog';
import { RankForm } from './RankForm';
import './GroupRanksPanel.css';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; ranks: GroupRankDto[] };

/** How long a toast stays on screen. */
const TOAST_MS = 6000;

/**
 * "Rangi" panel on the group page (SCRUM-184): rank thresholds ordered by minPoints, with
 * creating, editing and deleting.
 */
export function GroupRanksPanel({
  groupId,
  onDialogOpen,
}: {
  groupId: string;
  /** Called when a create, edit or delete dialog is opened from this panel. */
  onDialogOpen?: () => void;
}) {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  // rank: null = the form creates a new rank.
  const [form, setForm] = useState<{ rank: GroupRankDto | null } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<GroupRankDto | null>(null);
  const [toast, setToast] = useState<{ type: AlertType; message: string } | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const focusTitleAfterDelete = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    fetchGroupRanks(groupId, controller.signal)
      .then((ranks) => {
        if (!controller.signal.aborted) setState({ status: 'ready', ranks: sortRanks(ranks) });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: 'error', message: ranksLoadErrorMessage(error) });
      });
    return () => controller.abort();
  }, [groupId, attempt]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  // The row button that opened the dialog is gone, so focus moves to the panel heading.
  useEffect(() => {
    if (deleteTarget || !focusTitleAfterDelete.current) return;
    focusTitleAfterDelete.current = false;
    titleRef.current?.focus();
  }, [deleteTarget]);

  function retry() {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }

  function openForm(rank: GroupRankDto | null) {
    onDialogOpen?.();
    setForm({ rank });
  }

  function openDelete(rank: GroupRankDto) {
    onDialogOpen?.();
    setDeleteTarget(rank);
  }

  function updateRanks(change: (ranks: GroupRankDto[]) => GroupRankDto[]) {
    setState((current) =>
      current.status === 'ready' ? { status: 'ready', ranks: change(current.ranks) } : current,
    );
  }

  function handleSaved(saved: GroupRankDto, mode: 'create' | 'edit') {
    setForm(null);
    updateRanks((ranks) => sortRanks([...ranks.filter((rank) => rank.id !== saved.id), saved]));
    setToast({
      type: 'success',
      message:
        mode === 'create'
          ? `Dodano rangę „${saved.name}”.`
          : `Zapisano zmiany w randze „${saved.name}”.`,
    });
  }

  function handleDeleted(deleted: GroupRankDto, currentRanks: GroupRankDto[] | null) {
    focusTitleAfterDelete.current = true;
    setDeleteTarget(null);
    updateRanks((ranks) =>
      currentRanks ? sortRanks(currentRanks) : ranks.filter((rank) => rank.id !== deleted.id),
    );
    setToast(
      currentRanks
        ? { type: 'info', message: `Ranga „${deleted.name}” była już usunięta.` }
        : { type: 'success', message: `Usunięto rangę „${deleted.name}”.` },
    );
  }

  return (
    <section className="group-view__panel" aria-labelledby="group-ranks-title">
      {toast && (
        <Alert type={toast.type} className="group-view__toast ranks__toast">
          {toast.message}
        </Alert>
      )}
      <div className="ranks__header">
        <h2 id="group-ranks-title" ref={titleRef} tabIndex={-1} className="group-view__panel-title">
          Rangi{state.status === 'ready' ? ` (${state.ranks.length})` : ''}
        </h2>
        {/* Available once the list is loaded, so a saved rank always has a list to join. */}
        <Button
          variant="secondary"
          className="ranks__button"
          disabled={state.status !== 'ready'}
          onClick={() => openForm(null)}
        >
          <PlusIcon />
          Dodaj rangę
        </Button>
      </div>

      {state.status === 'loading' && (
        <p className="group-view__loading ranks__loading" role="status">
          <SpinnerIcon className="group-view__spinner" />
          Ładowanie rang…
        </p>
      )}

      {state.status === 'error' && (
        <div className="group-view__error ranks__error">
          <Alert type="error">{state.message}</Alert>
          <Button variant="secondary" onClick={retry}>
            Spróbuj ponownie
          </Button>
        </div>
      )}

      {state.status === 'ready' && state.ranks.length === 0 && (
        <div className="group-view__empty">
          <p className="group-view__empty-title">Brak rang w grupie</p>
          <p className="group-view__empty-text">
            Dodaj pierwszą rangę przyciskiem „Dodaj rangę” i ustaw próg punktowy, od którego
            otrzymują ją studenci.
          </p>
        </div>
      )}

      {state.status === 'ready' && state.ranks.length > 0 && (
        <ol className="ranks__list" aria-labelledby="group-ranks-title">
          {state.ranks.map((rank) => (
            <li key={rank.id} className="ranks__item">
              <div className="ranks__summary">
                <span className="ranks__name">{rank.name}</span>
                <span className="ranks__points">od {formatActivityPoints(rank.minPoints)} pkt</span>
              </div>
              {rank.didacticDescription && (
                <p className="ranks__description">{rank.didacticDescription}</p>
              )}
              <div className="ranks__actions">
                <Button
                  variant="secondary"
                  className="ranks__button"
                  aria-label={`Edytuj rangę ${rank.name}`}
                  onClick={() => openForm(rank)}
                >
                  Edytuj
                </Button>
                <Button
                  variant="danger-secondary"
                  className="ranks__button ranks__button--delete"
                  aria-label={`Usuń rangę ${rank.name}`}
                  onClick={() => openDelete(rank)}
                >
                  Usuń
                </Button>
              </div>
            </li>
          ))}
        </ol>
      )}

      {form && (
        <RankForm
          groupId={groupId}
          rank={form.rank}
          onCancel={() => setForm(null)}
          onSaved={handleSaved}
        />
      )}

      {deleteTarget && (
        <DeleteRankDialog
          groupId={groupId}
          rank={deleteTarget}
          onCancel={() => setDeleteTarget(null)}
          onDeleted={handleDeleted}
        />
      )}
    </section>
  );
}
