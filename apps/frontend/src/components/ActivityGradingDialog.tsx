import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { MAX_BULK_ACTIVITY_AWARDS } from '@gamification/shared';
import type {
  ActivityAwardDto,
  BulkActivityAwardReport,
  GroupActivityDto,
  GroupStudentDto,
} from '@gamification/shared';
import {
  activityAwardErrorMessage,
  awardActivity,
  deleteActivityAward,
  fetchActivityAwards,
  updateActivityAward,
} from '../api/activities';
import { fetchGroupStudents } from '../api/groups';
import { activityRewardLabel, formatActivityPoints } from '../activities/activityForm';
import {
  awardValueLabel,
  bulkAwardSkipped,
  bulkAwardSummary,
  defaultAwardPointsText,
  overridePointsToSend,
  parseOverridePoints,
} from '../activities/awardForm';
import { Alert, Button, Dialog, Input } from './ui';
import { AwardIcon, SpinnerIcon } from './ui/icons';
import './ActivityGradingDialog.css';

export interface ActivityGradingDialogProps {
  groupId: string;
  activity: GroupActivityDto;
  onClose: () => void;
  /**
   * Called after every successful award, edit, reset or revoke (and after a failed one caused
   * by stale data), so the page can refresh pointsTotal and the award counts.
   */
  onAwardsChanged: () => void;
}

type DataState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; students: GroupStudentDto[]; awards: ActivityAwardDto[] };

type Notice = { type: 'success' | 'info' | 'error'; lines: string[] };

const selectionLimitMessage = `Możesz zaznaczyć maksymalnie ${MAX_BULK_ACTIVITY_AWARDS} studentów naraz.`;

function retainSelectedStudents(students: GroupStudentDto[], selected: ReadonlySet<string>) {
  const remaining = students.filter((student) => selected.has(student.id));
  return remaining.length === selected.size ? selected : new Set(remaining.map(({ id }) => id));
}

/** Enter inside per-student edit controls must not trigger the dialog's "Przyznaj". */
function stopEnter(event: KeyboardEvent<HTMLElement>) {
  if (event.key === 'Enter') event.stopPropagation();
}

/**
 * Grading dialog of one activity (SCRUM-145, SCRUM-157), opened with "Oceń" in the activity row.
 * The lecturer selects students with checkboxes and gives them one shared award (base points by
 * default, optionally changed; "Nadpisz istniejące oceny" overwrites existing awards). Students
 * who already have the award can have their overridePoints changed or reset to the base value,
 * or have the award revoked.
 */
export function ActivityGradingDialog({
  groupId,
  activity,
  onClose,
  onAwardsChanged,
}: ActivityGradingDialogProps) {
  const isPoints = activity.rewardType === 'points';
  const [data, setData] = useState<DataState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [pointsText, setPointsText] = useState(() => defaultAwardPointsText(activity));
  const [pointsError, setPointsError] = useState<string | null>(null);
  const [overwrite, setOverwrite] = useState(false);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  // Per-student edit (SCRUM-157).
  const [editTexts, setEditTexts] = useState<Record<string, string>>({});
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null);
  const [busyStudentId, setBusyStudentId] = useState<string | null>(null);
  // Incremented whenever awards change locally, so a reload started earlier cannot
  // overwrite the newer state.
  const dataVersion = useRef(0);
  const focusRow = useRef<string | null>(null);
  const busy = submitting || busyStudentId !== null;

  useEffect(() => {
    if (busy || focusRow.current === null) return;
    document.getElementById('grading-select-' + focusRow.current)?.focus();
    focusRow.current = null;
  }, [busy, revokeTarget]);

  function applyRoster(students: GroupStudentDto[], awards: ActivityAwardDto[]) {
    setData({ status: 'ready', students, awards });
    setSelected((current) => retainSelectedStudents(students, current));
    setSelectionError(null);
  }

  useEffect(() => {
    const controller = new AbortController();
    const version = dataVersion.current;
    Promise.all([
      fetchGroupStudents(groupId, controller.signal),
      fetchActivityAwards(groupId, activity.id, controller.signal),
    ])
      .then(([students, awards]) => {
        if (controller.signal.aborted || version !== dataVersion.current) return;
        applyRoster(students, awards);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || version !== dataVersion.current) return;
        setData({ status: 'error', message: activityAwardErrorMessage(error, 'load') });
      });
    return () => controller.abort();
  }, [groupId, activity.id, attempt]);

  /** Single-row changes are already reflected locally. Bulk results require a fresh list. */
  async function reloadData(requireFreshList = false) {
    const version = dataVersion.current;
    try {
      const [students, awards] = await Promise.all([
        fetchGroupStudents(groupId),
        fetchActivityAwards(groupId, activity.id),
      ]);
      if (version !== dataVersion.current) return;
      applyRoster(students, awards);
    } catch {
      if (requireFreshList && version === dataVersion.current) {
        setData({
          status: 'error',
          message: 'Nie udało się odświeżyć listy po ocenieniu. Spróbuj ponownie pobrać wyniki.',
        });
      }
    }
  }

  function retry() {
    setData({ status: 'loading' });
    setAttempt((n) => n + 1);
  }

  function toggleStudent(studentId: string) {
    if (!selected.has(studentId) && selected.size >= MAX_BULK_ACTIVITY_AWARDS) {
      setSelectionError(selectionLimitMessage);
      return;
    }
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
    setSelectionError(null);
  }

  function toggleAll(students: GroupStudentDto[]) {
    if (students.length > MAX_BULK_ACTIVITY_AWARDS) {
      setSelectionError(selectionLimitMessage);
      return;
    }
    setSelected((current) =>
      current.size === students.length ? new Set() : new Set(students.map((s) => s.id)),
    );
    setSelectionError(null);
  }

  async function submit() {
    if (busy || data.status !== 'ready') return;
    const studentIds = data.students.filter((s) => selected.has(s.id)).map((s) => s.id);
    if (studentIds.length === 0) {
      setSelectionError('Zaznacz co najmniej jednego studenta.');
      return;
    }
    let overridePoints: number | null = null;
    if (isPoints) {
      const parsed = parseOverridePoints(pointsText);
      if (!parsed.ok) {
        setPointsError(parsed.message);
        return;
      }
      overridePoints = overridePointsToSend(parsed.value, activity);
    }
    setPointsError(null);
    setSelectionError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const report: BulkActivityAwardReport = await awardActivity(groupId, activity.id, {
        studentIds,
        overridePoints,
        overwriteExisting: isPoints && overwrite,
      });
      dataVersion.current += 1;
      setNotice({
        type: bulkAwardSkipped(report) ? 'info' : 'success',
        lines: bulkAwardSummary(report, activity.rewardType),
      });
      setSelected(new Set());
      onAwardsChanged();
      await reloadData(true);
    } catch (error) {
      setNotice({ type: 'error', lines: [activityAwardErrorMessage(error, 'award')] });
    } finally {
      setSubmitting(false);
    }
  }

  function clearEdit(studentId: string) {
    setEditTexts((prev) => {
      const next = { ...prev };
      delete next[studentId];
      return next;
    });
    setEditErrors((prev) => ({ ...prev, [studentId]: '' }));
  }

  function editTextOf(award: ActivityAwardDto): string {
    return editTexts[award.studentId] ?? formatActivityPoints(award.effectivePoints ?? 0);
  }

  async function saveEdit(award: ActivityAwardDto, reset: boolean) {
    if (busy) return;
    let overridePoints: number | null = null;
    if (!reset) {
      const parsed = parseOverridePoints(editTextOf(award));
      if (!parsed.ok) {
        setEditErrors((prev) => ({ ...prev, [award.studentId]: parsed.message }));
        return;
      }
      overridePoints = overridePointsToSend(parsed.value, activity);
    }
    setEditErrors((prev) => ({ ...prev, [award.studentId]: '' }));
    setNotice(null);
    setBusyStudentId(award.studentId);
    try {
      const updated = await updateActivityAward(groupId, activity.id, award.studentId, {
        overridePoints,
      });
      dataVersion.current += 1;
      setData((current) =>
        current.status === 'ready'
          ? {
              ...current,
              awards: current.awards.map((item) =>
                item.studentId === updated.studentId ? updated : item,
              ),
            }
          : current,
      );
      clearEdit(award.studentId);
      setNotice({
        type: 'success',
        lines: [
          (reset ? 'Przywrócono wartość bazową dla ' : 'Zapisano ocenę studenta ') +
            award.studentLogin +
            ': ' +
            awardValueLabel(activity, updated.effectivePoints) +
            '.',
        ],
      });
      onAwardsChanged();
      await reloadData();
    } catch (error) {
      setNotice({ type: 'error', lines: [activityAwardErrorMessage(error, 'update')] });
      onAwardsChanged();
      await reloadData();
    } finally {
      if (reset) focusRow.current = award.studentId;
      setBusyStudentId(null);
    }
  }

  function closeRevokeConfirmation(studentId: string) {
    focusRow.current = studentId;
    setRevokeTarget(null);
  }

  async function revoke(award: ActivityAwardDto) {
    if (busy) return;
    setNotice(null);
    setBusyStudentId(award.studentId);
    try {
      await deleteActivityAward(groupId, activity.id, award.studentId);
      clearEdit(award.studentId);
      dataVersion.current += 1;
      setData((current) =>
        current.status === 'ready'
          ? {
              ...current,
              awards: current.awards.filter((item) => item.studentId !== award.studentId),
            }
          : current,
      );
      setNotice({
        type: 'success',
        lines: ['Cofnięto nagrodę studenta ' + award.studentLogin + '.'],
      });
    } catch (error) {
      setNotice({ type: 'error', lines: [activityAwardErrorMessage(error, 'delete')] });
    } finally {
      closeRevokeConfirmation(award.studentId);
      setBusyStudentId(null);
      onAwardsChanged();
      await reloadData();
    }
  }

  const awardsByStudent = new Map<string, ActivityAwardDto>(
    data.status === 'ready' ? data.awards.map((award) => [award.studentId, award]) : [],
  );
  const ready = data.status === 'ready';
  const students = ready ? data.students : [];
  const allSelected = students.length > 0 && selected.size === students.length;

  return (
    <Dialog
      open
      title={'Ocenianie: ' + activity.name}
      icon={<AwardIcon />}
      confirmLabel="Przyznaj"
      confirmLoading={submitting}
      confirmDisabled={!ready || busyStudentId !== null || students.length === 0}
      className="grading"
      onCancel={onClose}
      onConfirm={() => void submit()}
    >
      <p className="grading__reward">
        Nagroda bazowa: <strong>{activityRewardLabel(activity)}</strong>
      </p>

      {data.status === 'loading' && (
        <p className="grading__loading" role="status">
          <SpinnerIcon className="group-view__spinner" />
          Ładowanie studentów i nagród…
        </p>
      )}

      {data.status === 'error' && (
        <div className="grading__error">
          <Alert type="error">{data.message}</Alert>
          <Button variant="secondary" onClick={retry}>
            Spróbuj ponownie
          </Button>
        </div>
      )}

      {notice && (
        <Alert type={notice.type} className="grading__notice">
          {notice.lines.map((line) => (
            <span key={line} className="grading__notice-line">
              {line}
            </span>
          ))}
        </Alert>
      )}

      {ready && (
        <>
          {isPoints && (
            <Input
              id="grading-points"
              label="Ocena (punkty)"
              inputMode="decimal"
              value={pointsText}
              onChange={(event) => {
                setPointsText(event.target.value);
                setPointsError(null);
              }}
              error={pointsError ?? undefined}
              hint={
                'Domyślnie wartość bazowa aktywności (' +
                formatActivityPoints(activity.points ?? 0) +
                ' pkt). Jeśli wpiszesz tę wartość, ocena będzie się zmieniać wraz z wartością bazową.'
              }
              disabled={busy}
              autoFocus
            />
          )}

          {isPoints && (
            <label className="grading__checkbox">
              <input
                type="checkbox"
                checked={overwrite}
                disabled={busy}
                onChange={(event) => setOverwrite(event.target.checked)}
              />
              Nadpisz istniejące oceny
            </label>
          )}

          {students.length === 0 ? (
            <p className="grading__empty">W grupie nie ma studentów do ocenienia.</p>
          ) : (
            <fieldset className="grading__students" disabled={busy}>
              <legend className="ui-input__label">Studenci</legend>
              <label className="grading__checkbox grading__select-all">
                <input type="checkbox" checked={allSelected} onChange={() => toggleAll(students)} />
                Zaznacz wszystkich
              </label>
              {selectionError && (
                <p className="grading__field-error" role="alert">
                  {selectionError}
                </p>
              )}
              <ul className="grading__list">
                {students.map((student) => {
                  const award = awardsByStudent.get(student.id);
                  const overridden = award !== undefined && award.overridePoints !== null;
                  const confirming = revokeTarget === student.id;
                  return (
                    <li key={student.id} className="grading__student">
                      <div className="grading__student-head">
                        <label className="grading__checkbox">
                          <input
                            type="checkbox"
                            id={'grading-select-' + student.id}
                            checked={selected.has(student.id)}
                            onChange={() => toggleStudent(student.id)}
                          />
                          <span className="grading__login">{student.login}</span>
                        </label>
                        <span className="grading__status">
                          {award
                            ? 'Nagroda: ' +
                              awardValueLabel(activity, award.effectivePoints) +
                              (overridden ? ' (nadpisana)' : '')
                            : 'Brak nagrody'}
                        </span>
                      </div>

                      {award && (
                        <div className="grading__award-actions" onKeyDown={stopEnter}>
                          {isPoints && !confirming && (
                            <>
                              <label
                                className="grading__edit-label"
                                htmlFor={'grading-edit-' + student.id}
                              >
                                Punkty
                              </label>
                              <input
                                id={'grading-edit-' + student.id}
                                className="grading__edit-input"
                                inputMode="decimal"
                                aria-label={'Punkty studenta ' + student.login}
                                aria-invalid={Boolean(editErrors[student.id])}
                                value={editTextOf(award)}
                                onChange={(event) => {
                                  const value = event.target.value;
                                  setEditTexts((prev) => ({ ...prev, [student.id]: value }));
                                  setEditErrors((prev) => ({ ...prev, [student.id]: '' }));
                                }}
                              />
                              <Button
                                variant="secondary"
                                aria-label={'Zapisz ocenę studenta ' + student.login}
                                loading={busyStudentId === student.id}
                                onClick={() => void saveEdit(award, false)}
                              >
                                Zapisz
                              </Button>
                              {overridden && (
                                <Button
                                  variant="secondary"
                                  aria-label={
                                    'Przywróć wartość bazową dla studenta ' + student.login
                                  }
                                  onClick={() => void saveEdit(award, true)}
                                >
                                  Przywróć wartość bazową
                                </Button>
                              )}
                            </>
                          )}
                          {!confirming ? (
                            <Button
                              variant="danger-secondary"
                              aria-label={'Cofnij nagrodę studenta ' + student.login}
                              onClick={() => setRevokeTarget(student.id)}
                            >
                              Cofnij nagrodę
                            </Button>
                          ) : (
                            <>
                              <span className="grading__confirm-text">
                                Cofnąć nagrodę studenta {student.login}?
                              </span>
                              <Button
                                variant="danger"
                                aria-label={'Potwierdź cofnięcie nagrody studenta ' + student.login}
                                loading={busyStudentId === student.id}
                                onClick={() => void revoke(award)}
                              >
                                Cofnij
                              </Button>
                              <Button
                                variant="secondary"
                                autoFocus
                                aria-label={'Anuluj cofnięcie nagrody studenta ' + student.login}
                                disabled={busyStudentId === student.id}
                                onClick={() => closeRevokeConfirmation(student.id)}
                              >
                                Anuluj
                              </Button>
                            </>
                          )}
                          {editErrors[student.id] && (
                            <p className="grading__field-error" role="alert">
                              {editErrors[student.id]}
                            </p>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          )}

          {data.awards.some((award) => !students.some((s) => s.id === award.studentId)) && (
            <p className="grading__hint">
              Część nagród należy do studentów, którzy nie są już w grupie; nie są oni pokazani na
              liście.
            </p>
          )}
        </>
      )}
    </Dialog>
  );
}
