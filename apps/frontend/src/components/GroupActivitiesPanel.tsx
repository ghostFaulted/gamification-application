import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  ActivityImportReport,
  ActivityTemplateDto,
  GroupActivityDto,
} from '@gamification/shared';
import {
  activitiesLoadErrorMessage,
  activitySaveError,
  fetchGroupActivities,
  saveActivityAsTemplate,
} from '../api/activities';
import { activityRewardLabel } from '../activities/activityForm';
import { Alert, Button } from './ui';
import { BookmarkIcon, EditIcon, PlusIcon, SpinnerIcon, TrashIcon } from './ui/icons';
import { ActivityForm } from './ActivityForm';
import { ActivityGradingDialog } from './ActivityGradingDialog';
import { DeleteActivityDialog } from './DeleteActivityDialog';
import { ImportActivityResultsDialog } from './ImportActivityResultsDialog';
import './GroupActivitiesPanel.css';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; activities: GroupActivityDto[] };

type FormState = { mode: 'create' } | { mode: 'edit'; activity: GroupActivityDto };

type Toast = { message: string; type: 'success' | 'error' };

/** How long a toast stays on screen. */
const TOAST_MS = 6000;

/**
 * "Aktywności" panel on the group page (SCRUM-144): list of the group's activities, creating
 * one from scratch or from a template, editing, saving as a template and deleting.
 * "Oceń" opens the grading dialog of an activity (SCRUM-145, SCRUM-157).
 */
export function GroupActivitiesPanel({
  groupId,
  onDialogOpen,
  onAwardsChanged,
}: {
  groupId: string;
  /** Called when a create, edit, delete or grading dialog is opened from this panel. */
  onDialogOpen?: () => void;
  /** Called after awards of an activity changed, so the page can refresh students' pointsTotal. */
  onAwardsChanged?: () => void;
}) {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [form, setForm] = useState<FormState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<GroupActivityDto | null>(null);
  const [gradingTarget, setGradingTarget] = useState<GroupActivityDto | null>(null);
  const [savingTemplateId, setSavingTemplateId] = useState<string | null>(null);
  const [importTarget, setImportTarget] = useState<GroupActivityDto | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const focusTitleAfterDelete = useRef(false);
  // Incremented on every local change to the list (create, edit, delete), so a list response
  // requested before that change cannot overwrite the newer local state when it arrives.
  const listVersion = useRef(0);
  // Latest list state, so a save callback kept by the form from an earlier render (the form
  // calls it after its request finishes) still sees the current status of the list.
  const stateRef = useRef(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    const controller = new AbortController();
    const version = listVersion.current;
    fetchGroupActivities(groupId, controller.signal)
      .then((activities) => {
        if (version !== listVersion.current) return;
        setState({ status: 'ready', activities });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || version !== listVersion.current) return;
        setState({ status: 'error', message: activitiesLoadErrorMessage(error) });
      });
    return () => controller.abort();
  }, [groupId, attempt]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (deleteTarget || !focusTitleAfterDelete.current) return;
    focusTitleAfterDelete.current = false;
    titleRef.current?.focus();
  }, [deleteTarget]);

  function retry() {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }

  /**
   * Reloads the list after a change; on failure keeps the current list and reports it.
   * The response is ignored if the list changed locally after the request was sent.
   */
  async function reload() {
    const version = listVersion.current;
    try {
      const activities = await fetchGroupActivities(groupId);
      if (version !== listVersion.current) return;
      setState({ status: 'ready', activities });
    } catch {
      if (version !== listVersion.current) return;
      setToast({ type: 'error', message: 'Nie udało się odświeżyć listy aktywności.' });
      // Without a list on screen (loading or error) the user needs the retry button.
      setState((current) =>
        current.status === 'ready'
          ? current
          : { status: 'error', message: activitiesLoadErrorMessage(undefined) },
      );
    }
  }

  function openDialog(open: () => void) {
    onDialogOpen?.();
    open();
  }

  function handleSaved(activity: GroupActivityDto, mode: 'create' | 'edit') {
    setForm(null);
    listVersion.current += 1;
    if (stateRef.current.status === 'ready') {
      setState((current) => {
        if (current.status !== 'ready') return current;
        const activities =
          mode === 'create'
            ? current.activities.some((item) => item.id === activity.id)
              ? current.activities
              : [...current.activities, activity]
            : current.activities.map((item) => (item.id === activity.id ? activity : item));
        return { status: 'ready', activities };
      });
    } else {
      // Saved while the list was still loading or showed an error: the new activity cannot be
      // added to a list that is not there, so load the fresh list from the server.
      void reload();
    }
    setToast({
      type: 'success',
      message:
        mode === 'create'
          ? 'Dodano aktywność „' + activity.name + '”.'
          : 'Zapisano zmiany w aktywności „' + activity.name + '”.',
    });
  }

  async function saveAsTemplate(activity: GroupActivityDto) {
    setSavingTemplateId(activity.id);
    setToast(null);
    try {
      const template: ActivityTemplateDto = await saveActivityAsTemplate(activity);
      setToast({
        type: 'success',
        message: 'Zapisano aktywność „' + activity.name + '” jako szablon „' + template.name + '”.',
      });
    } catch (error) {
      setToast({
        type: 'error',
        message:
          'Nie udało się zapisać aktywności jako szablonu. ' + activitySaveError(error).message,
      });
    } finally {
      setSavingTemplateId(null);
    }
  }

  /**
   * Awards changed after grading, import or deletion: reload the list so "Przyznane nagrody"
   * (awardCount) is current, and let the page reload the students' pointsTotal.
   */
  function handleAwardsChanged() {
    listVersion.current += 1;
    void reload();
    onAwardsChanged?.();
  }

  function handleDeleted(activity: { id: string; name: string }) {
    setDeleteTarget(null);
    setState((current) =>
      current.status === 'ready'
        ? {
            status: 'ready',
            activities: current.activities.filter((item) => item.id !== activity.id),
          }
        : current,
    );
    focusTitleAfterDelete.current = true;
    setToast({ type: 'success', message: 'Usunięto aktywność „' + activity.name + '”.' });
    handleAwardsChanged();
  }

  function closeImport() {
    setImportTarget(null);
  }

  function handleImported(report: ActivityImportReport) {
    const activity = importTarget;
    setImportTarget(null);
    if (!activity) return;
    // New awards change awardCount (and the reward type lock), so reload the list; the page
    // also reloads the students' pointsTotal, as after changes in the grading dialog.
    if (report.awarded > 0) {
      handleAwardsChanged();
    }
    setToast({
      type: 'success',
      message:
        'Zaimportowano wyniki aktywności „' +
        activity.name +
        '”: przyznano: ' +
        report.awarded +
        ', już miało nagrodę: ' +
        report.alreadyAwarded +
        '.',
    });
  }

  const count = state.status === 'ready' ? state.activities.length : null;

  return (
    <section className="group-view__panel activities" aria-labelledby="group-activities-title">
      {toast && (
        <Alert type={toast.type} className="group-view__toast">
          {toast.message}
        </Alert>
      )}
      <div className="activities__header">
        <h2
          id="group-activities-title"
          ref={titleRef}
          tabIndex={-1}
          className="group-view__panel-title"
        >
          Aktywności{count === null ? '' : ' (' + count + ')'}
        </h2>
        <Button
          variant="secondary"
          className="activities__add"
          onClick={() => openDialog(() => setForm({ mode: 'create' }))}
        >
          <PlusIcon />
          Dodaj aktywność
        </Button>
      </div>

      {state.status === 'loading' && (
        <p className="group-view__loading activities__loading" role="status">
          <SpinnerIcon className="group-view__spinner" />
          Ładowanie aktywności…
        </p>
      )}

      {state.status === 'error' && (
        <div className="activities__error">
          <Alert type="error">{state.message}</Alert>
          <Button variant="secondary" onClick={retry}>
            Spróbuj ponownie
          </Button>
        </div>
      )}

      {state.status === 'ready' && state.activities.length === 0 && (
        <div className="group-view__empty">
          <p className="group-view__empty-title">Brak aktywności w grupie</p>
          <p className="group-view__empty-text">
            Dodaj pierwszą aktywność przyciskiem „Dodaj aktywność” – od zera albo z zapisanego
            szablonu.
          </p>
        </div>
      )}

      {state.status === 'ready' && state.activities.length > 0 && (
        <div className="activities__wrap">
          <table className="activities__table" role="table">
            <thead>
              <tr role="row">
                <th scope="col" role="columnheader">
                  Nazwa
                </th>
                <th scope="col" role="columnheader">
                  Nagroda
                </th>
                <th scope="col" role="columnheader" className="activities__count">
                  Przyznane nagrody
                </th>
                <th scope="col" role="columnheader" className="activities__actions">
                  Akcje
                </th>
              </tr>
            </thead>
            <tbody>
              {state.activities.map((activity) => (
                <tr key={activity.id} role="row">
                  <td role="cell" className="activities__name">
                    <span className="activities__name-text">{activity.name}</span>
                    {activity.description && (
                      <span className="activities__description">{activity.description}</span>
                    )}
                  </td>
                  <td
                    role="cell"
                    className={
                      activity.rewardType === 'badge'
                        ? 'activities__reward activities__reward--badge'
                        : 'activities__reward'
                    }
                  >
                    {activityRewardLabel(activity)}
                  </td>
                  <td role="cell" className="activities__count">
                    {activity.awardCount}
                  </td>
                  <td role="cell" className="activities__actions">
                    <div className="activities__row-actions">
                      <Button
                        variant="secondary"
                        aria-label={'Oceń aktywność ' + activity.name}
                        onClick={() => openDialog(() => setGradingTarget(activity))}
                      >
                        Oceń
                      </Button>
                      <Button
                        variant="secondary"
                        aria-label={'Importuj wyniki aktywności ' + activity.name + ' z CSV'}
                        onClick={() => openDialog(() => setImportTarget(activity))}
                      >
                        Importuj
                      </Button>
                      <Button
                        variant="ghost"
                        className="activities__icon-button activities__icon-button--first"
                        title="Edytuj"
                        aria-label={'Edytuj aktywność ' + activity.name}
                        onClick={() => openDialog(() => setForm({ mode: 'edit', activity }))}
                      >
                        <EditIcon />
                      </Button>
                      <Button
                        variant="ghost"
                        className="activities__icon-button"
                        title="Zapisz jako szablon"
                        aria-label={'Zapisz aktywność ' + activity.name + ' jako szablon'}
                        loading={savingTemplateId === activity.id}
                        disabled={savingTemplateId !== null}
                        onClick={() => void saveAsTemplate(activity)}
                      >
                        {savingTemplateId !== activity.id && <BookmarkIcon />}
                      </Button>
                      <Button
                        variant="danger-secondary"
                        className="activities__icon-button"
                        title="Usuń"
                        aria-label={'Usuń aktywność ' + activity.name}
                        onClick={() => openDialog(() => setDeleteTarget(activity))}
                      >
                        <TrashIcon />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {form && (
        <ActivityForm
          groupId={groupId}
          activity={form.mode === 'edit' ? form.activity : null}
          onCancel={() => setForm(null)}
          onSaved={handleSaved}
        />
      )}

      {importTarget && (
        <ImportActivityResultsDialog
          groupId={groupId}
          activity={importTarget}
          onCancel={closeImport}
          onImported={handleImported}
        />
      )}

      {gradingTarget && (
        <ActivityGradingDialog
          groupId={groupId}
          activity={gradingTarget}
          onClose={() => setGradingTarget(null)}
          onAwardsChanged={handleAwardsChanged}
        />
      )}

      {deleteTarget && (
        <DeleteActivityDialog
          groupId={groupId}
          activity={deleteTarget}
          onCancel={() => setDeleteTarget(null)}
          onDeleted={handleDeleted}
        />
      )}
    </section>
  );
}
