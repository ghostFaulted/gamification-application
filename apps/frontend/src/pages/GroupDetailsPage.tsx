import { useEffect, useRef, useState, type ChangeEvent, type Ref } from 'react';
import type { AwardPointsResponse, GroupDto, GroupStudentDto } from '@gamification/shared';
import { Link } from 'react-router';
import {
  fetchGroup,
  fetchGroupPoints,
  fetchGroupStudents,
  importGroupStudents,
  pointsHistoryErrorMessage,
  studentPointsEntry,
} from '../api/groups';
import { useAuth } from '../auth/AuthContext';
import { AwardPointsDialog } from '../components/AwardPointsDialog';
import { DeleteStudentDialog } from '../components/DeleteStudentDialog';
import { ImportError, validateCsvFile } from '../api/users';
import { GroupStudentsTable } from '../components/GroupStudentsTable';
import { GroupActivitiesPanel } from '../components/GroupActivitiesPanel';
import { GroupRanksPanel } from '../components/GroupRanksPanel';
import {
  StudentPointsHistoryDialog,
  type StudentPointsHistoryView,
} from '../components/StudentPointsHistoryDialog';
import { Alert, Button, ButtonLink } from '../components/ui';
import {
  AlertCircleIcon,
  EditIcon,
  SpinnerIcon,
  UploadIcon,
  UsersIcon,
} from '../components/ui/icons';
import { awardSuccessToast } from '../points';
import { GROUPS_LIST_PATH, ROLE_LABELS, groupEditPath } from '../routes/roles';
import {
  groupMeta,
  importSummary,
  importSummaryType,
  studentCountLabel,
  toGroupLoadError,
  type GroupLoadError,
} from './groupDetails';
import './GroupDetailsPage.css';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; error: GroupLoadError }
  | { status: 'ready'; group: GroupDto; students: GroupStudentDto[] };

type ImportState =
  { status: 'idle' } | { status: 'uploading' } | { status: 'error'; message: string };

type ImportToast = { message: string; type: 'success' | 'error' | 'info' };

/** How long the "Zaimportowano…" toast stays on screen. */
const TOAST_MS = 6000;

const LIST_REFRESH_FAILED = 'Nie udało się odświeżyć listy studentów.';

/** Group details with its students (SCRUM-78, Figma "06 Grupa po imporcie"). */
export function GroupDetailsPage({ groupId }: { groupId: string }) {
  const { user } = useAuth();
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  // Bumped to load the group again: "Spróbuj ponownie" (with the spinner).
  const [attempt, setAttempt] = useState(0);
  const [importState, setImportState] = useState<ImportState>({ status: 'idle' });
  const [toast, setToast] = useState<ImportToast | null>(null);
  // Set when an import succeeded but reloading the student list failed; the current list stays.
  const [refreshError, setRefreshError] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<GroupStudentDto | null>(null);
  const studentsTitle = useRef<HTMLHeadingElement>(null);
  const focusTitleAfterRemoval = useRef(false);
  const [awardTarget, setAwardTarget] = useState<{
    student: GroupStudentDto;
    amountText: string;
  } | null>(null);
  const [historyTarget, setHistoryTarget] = useState<{
    student: GroupStudentDto;
    view: StudentPointsHistoryView;
  } | null>(null);
  const [historyLoadingId, setHistoryLoadingId] = useState<string | null>(null);
  const [externalAward, setExternalAward] = useState<AwardPointsResponse | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const refreshAbort = useRef<AbortController | null>(null);
  // Students confirmed removed on this page; filtered out of list responses that were already in flight.
  const removedStudentIds = useRef(new Set<string>());
  const historyAbort = useRef<AbortController | null>(null);
  const historyRequestId = useRef(0);
  // Same list path for lecturers and admins; ROLE_HOME.admin is a placeholder, not the list.
  const groupsPath = GROUPS_LIST_PATH;

  useEffect(() => {
    refreshAbort.current?.abort();
    removedStudentIds.current.clear();
    const controller = new AbortController();
    Promise.all([
      fetchGroup(groupId, controller.signal),
      fetchGroupStudents(groupId, controller.signal),
    ])
      .then(([group, fetched]) => {
        const students = withoutRemovedStudents(fetched, removedStudentIds.current);
        setState({ status: 'ready', group: withStudentCount(group, students.length), students });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: 'error', error: toGroupLoadError(error) });
      });
    return () => {
      controller.abort();
      refreshAbort.current?.abort();
      historyAbort.current?.abort();
    };
  }, [groupId, attempt]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  function retry() {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }

  async function refreshStudents() {
    refreshAbort.current?.abort();
    // A refresh started now is sent after every confirmed removal, so the server list is current.
    removedStudentIds.current.clear();
    const controller = new AbortController();
    refreshAbort.current = controller;
    setIsRefreshing(true);
    try {
      const [group, fetched] = await Promise.all([
        fetchGroup(groupId, controller.signal),
        fetchGroupStudents(groupId, controller.signal),
      ]);
      if (controller.signal.aborted) return;
      const students = withoutRemovedStudents(fetched, removedStudentIds.current);
      setState({ status: 'ready', group: withStudentCount(group, students.length), students });
      setRefreshError(false);
    } catch {
      if (controller.signal.aborted) return;
      setRefreshError(true);
    } finally {
      if (!controller.signal.aborted) {
        setIsRefreshing(false);
        if (refreshAbort.current === controller) refreshAbort.current = null;
      }
    }
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Cleared so that choosing the same file again fires another change.
    event.target.value = '';
    if (!file) return;

    const invalid = validateCsvFile(file);
    if (invalid) {
      setImportState({ status: 'error', message: invalid });
      return;
    }

    setToast(null);
    setRefreshError(false);
    setImportState({ status: 'uploading' });
    try {
      const report = await importGroupStudents(groupId, file);
      setImportState({ status: 'idle' });
      setToast({ message: importSummary(report), type: importSummaryType(report) });
      await refreshStudents();
    } catch (error) {
      setImportState({
        status: 'error',
        message:
          error instanceof ImportError
            ? error.message
            : 'Nie udało się zaimportować pliku. Spróbuj ponownie.',
      });
    }
  }

  function applyAwardResult(result: AwardPointsResponse) {
    // A refresh started before this award may return the previous pointsTotal.
    const pendingRefresh = refreshAbort.current;
    const refreshInFlight = pendingRefresh !== null && !pendingRefresh.signal.aborted;
    if (refreshInFlight) {
      pendingRefresh.abort();
      refreshAbort.current = null;
      setIsRefreshing(false);
    }
    setState((current) => {
      if (current.status !== 'ready') return current;
      return {
        ...current,
        students: current.students.map((student) =>
          student.id === result.studentId
            ? { ...student, pointsTotal: result.pointsTotal }
            : student,
        ),
      };
    });
    // The cancelled refresh may also carry imported students or activity awards.
    // Fetch again after the award so those changes are not lost.
    if (refreshInFlight) void refreshStudents();
  }

  async function openHistory(student: GroupStudentDto) {
    historyAbort.current?.abort();
    const controller = new AbortController();
    historyAbort.current = controller;
    const requestId = ++historyRequestId.current;
    setHistoryLoadingId(student.id);
    try {
      const entries = await fetchGroupPoints(groupId, controller.signal);
      if (requestId !== historyRequestId.current) return;
      setHistoryTarget({
        student,
        view: { status: 'ready', entry: studentPointsEntry(entries, student.id) },
      });
    } catch (error) {
      if (controller.signal.aborted || requestId !== historyRequestId.current) return;
      setHistoryTarget({
        student,
        view: { status: 'error', message: pointsHistoryErrorMessage(error) },
      });
    } finally {
      if (requestId === historyRequestId.current) {
        setHistoryLoadingId(null);
        historyAbort.current = null;
      }
    }
  }

  /** Drops a pending or already loaded points history, so it cannot open over another dialog. */
  function cancelHistory() {
    historyAbort.current?.abort();
    historyRequestId.current += 1;
    historyAbort.current = null;
    setHistoryLoadingId(null);
    setHistoryTarget(null);
  }

  function openRemoveDialog(student: GroupStudentDto) {
    // Drop a history request or deferred history view, so it cannot open over the confirmation
    // or pop up after it is cancelled.
    if (historyLoadingId !== null || historyTarget !== null) {
      historyAbort.current?.abort();
      historyRequestId.current += 1;
      historyAbort.current = null;
      setHistoryLoadingId(null);
      setHistoryTarget(null);
    }
    setRemoveTarget(student);
  }

  function handleStudentRemoved(
    student: Pick<GroupStudentDto, 'id' | 'login'>,
    alreadyRemoved = false,
  ) {
    removedStudentIds.current.add(student.id);
    setState((current) => {
      if (current.status !== 'ready') return current;
      const students = current.students.filter((item) => item.id !== student.id);
      return {
        ...current,
        group: { ...current.group, studentCount: students.length },
        students,
      };
    });
    setRemoveTarget(null);
    if (historyTarget?.student.id === student.id || historyLoadingId === student.id) {
      historyAbort.current?.abort();
      historyRequestId.current += 1;
      historyAbort.current = null;
      setHistoryLoadingId(null);
      setHistoryTarget(null);
    }
    setToast(
      alreadyRemoved
        ? { type: 'info', message: `Student ${student.login} nie należał już do tej grupy.` }
        : { type: 'success', message: `Wypisano studenta ${student.login} z grupy.` },
    );
    // The row button that opened the dialog is gone; focus the list heading once the dialog unmounts.
    focusTitleAfterRemoval.current = true;
  }

  useEffect(() => {
    if (removeTarget || !focusTitleAfterRemoval.current) return;
    focusTitleAfterRemoval.current = false;
    studentsTitle.current?.focus();
  }, [removeTarget]);

  function handleAwarded(result: AwardPointsResponse) {
    const awardedStudent = awardTarget?.student;
    const login = awardedStudent?.login ?? '';
    applyAwardResult(result);
    setExternalAward(result);
    setAwardTarget(null);
    setToast({ type: 'success', message: awardSuccessToast(result.amount, login) });

    // A history fetch that finished (or is still in flight) for this student
    // would otherwise open with pre-award totals after the form closes.
    if (historyTarget?.student.id === result.studentId || historyLoadingId === result.studentId) {
      setHistoryTarget(null);
      const student = historyTarget?.student ?? awardedStudent;
      if (student) void openHistory({ ...student, pointsTotal: result.pointsTotal });
    }
  }

  return (
    <main className="group-view">
      <nav className="group-view__breadcrumb" aria-label="Ścieżka">
        <Link to={groupsPath} className="group-view__breadcrumb-link">
          Moje grupy
        </Link>
        {state.status === 'ready' && (
          <>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{state.group.name}</span>
          </>
        )}
      </nav>

      {toast && (
        <Alert type={toast.type} className="group-view__toast">
          {toast.message}
        </Alert>
      )}

      {state.status === 'loading' && (
        <p className="group-view__loading" role="status">
          <SpinnerIcon className="group-view__spinner" />
          Ładowanie grupy…
        </p>
      )}

      {state.status === 'error' && state.error.kind === 'failed' && (
        <div className="group-view__error">
          <Alert type="error">{state.error.message}</Alert>
          <Button variant="secondary" onClick={retry}>
            Spróbuj ponownie
          </Button>
        </div>
      )}

      {state.status === 'error' && state.error.kind !== 'failed' && (
        <section className="group-view__blocked" aria-labelledby="group-blocked-title">
          <AlertCircleIcon className="group-view__blocked-icon" />
          <h1 id="group-blocked-title" className="group-view__blocked-title">
            {state.error.kind === 'forbidden'
              ? 'Brak dostępu do tej grupy'
              : 'Nie znaleziono grupy'}
          </h1>
          <p className="group-view__blocked-text">
            {state.error.kind === 'forbidden'
              ? 'Ta grupa należy do innego prowadzącego. Możesz przeglądać tylko własne grupy.'
              : 'Grupa nie istnieje albo została usunięta. Sprawdź adres lub wróć do listy grup.'}
          </p>
          <ButtonLink to={groupsPath} variant="secondary">
            Wróć do listy grup
          </ButtonLink>
        </section>
      )}

      {state.status === 'ready' && (
        <>
          <header className="group-view__header">
            <div className="group-view__identity">
              <span className="course-tile group-view__tile" aria-hidden="true">
                {state.group.courseCode ?? state.group.courseName.slice(0, 2).toUpperCase()}
              </span>
              <div>
                {user && <p className="page-eyebrow">{ROLE_LABELS[user.role]} / Grupa zajęciowa</p>}
                <h1 className="group-view__title">{state.group.name}</h1>
                <p className="group-view__meta group-view__meta--text">
                  {groupMeta(state.group, state.students.length)}
                </p>
                <ul className="group-view__chips" aria-hidden="true">
                  <li className="chip">
                    {state.group.courseCode
                      ? state.group.courseName + ' (' + state.group.courseCode + ')'
                      : state.group.courseName}
                  </li>
                  {state.group.semester && <li className="chip">{state.group.semester}</li>}
                  <li className="chip">
                    <UsersIcon width={14} height={14} />
                    {studentCountLabel(state.students.length)}
                  </li>
                </ul>
                {state.group.description && (
                  <p className="group-view__description">{state.group.description}</p>
                )}
              </div>
            </div>
            <input
              ref={fileInput}
              type="file"
              accept=".csv,text/csv"
              className="group-view__file"
              aria-label="Plik CSV ze studentami"
              tabIndex={-1}
              onChange={(event) => void handleFile(event)}
            />
            <div className="group-view__actions">
              <Button
                variant="secondary"
                loading={importState.status === 'uploading'}
                onClick={() => fileInput.current?.click()}
              >
                <UploadIcon width={16} height={16} />
                {importState.status === 'uploading' ? 'Importowanie…' : 'Import studentów z CSV'}
              </Button>
              <ButtonLink to={groupEditPath(state.group.id)} variant="secondary">
                <EditIcon />
                Edytuj grupę
              </ButtonLink>
            </div>
          </header>

          {importState.status === 'error' && <Alert type="error">{importState.message}</Alert>}

          {refreshError && (
            <div className="group-view__error">
              <Alert type="error">{LIST_REFRESH_FAILED}</Alert>
              <Button
                variant="secondary"
                loading={isRefreshing}
                onClick={() => void refreshStudents()}
              >
                Spróbuj ponownie
              </Button>
            </div>
          )}

          <div className="group-view__columns">
            <GroupStudentsPanel
              groupId={state.group.id}
              students={state.students}
              onAward={(student, amountText) => setAwardTarget({ student, amountText })}
              onShowHistory={(student) => void openHistory(student)}
              historyLoadingId={historyLoadingId}
              onAwarded={applyAwardResult}
              onAwardError={(message) => setToast({ type: 'error', message })}
              externalAward={externalAward}
              onRemove={openRemoveDialog}
              titleRef={studentsTitle}
            />

            <div className="group-view__side">
              <GroupActivitiesPanel
                groupId={state.group.id}
                onDialogOpen={cancelHistory}
                onAwardsChanged={() => void refreshStudents()}
              />
              <GroupRanksPanel groupId={state.group.id} onDialogOpen={cancelHistory} />
            </div>
          </div>

          {removeTarget && (
            <DeleteStudentDialog
              groupId={state.group.id}
              student={removeTarget}
              onCancel={() => setRemoveTarget(null)}
              onRemoved={handleStudentRemoved}
            />
          )}

          {awardTarget && (
            <AwardPointsDialog
              groupId={state.group.id}
              student={awardTarget.student}
              initialAmountText={awardTarget.amountText}
              onCancel={() => setAwardTarget(null)}
              onAwarded={handleAwarded}
            />
          )}

          {historyTarget && !awardTarget && !removeTarget && (
            <StudentPointsHistoryDialog
              groupId={state.group.id}
              student={historyTarget.student}
              initialView={historyTarget.view}
              onClose={() => setHistoryTarget(null)}
            />
          )}
        </>
      )}
    </main>
  );
}

function GroupStudentsPanel({
  groupId,
  students,
  onAward,
  onShowHistory,
  historyLoadingId,
  onAwarded,
  onAwardError,
  externalAward,
  onRemove,
  titleRef,
}: {
  groupId: string;
  students: readonly GroupStudentDto[];
  onAward: (student: GroupStudentDto, amountText: string) => void;
  onShowHistory: (student: GroupStudentDto) => void;
  historyLoadingId?: string | null;
  onAwarded: (result: AwardPointsResponse) => void;
  onAwardError: (message: string) => void;
  externalAward?: AwardPointsResponse | null;
  onRemove: (student: GroupStudentDto) => void;
  titleRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <section className="group-view__panel" aria-labelledby="group-students-title">
      <h2
        id="group-students-title"
        ref={titleRef}
        tabIndex={-1}
        className="group-view__panel-title"
      >
        Lista studentów ({students.length})
      </h2>
      {students.length === 0 ? (
        <div className="group-view__empty">
          <p className="group-view__empty-title">Brak studentów w grupie</p>
          <p className="group-view__empty-text">
            Do tej grupy nie przypisano jeszcze studentów. Dodaj ich przyciskiem „Import studentów z
            CSV” – wystarczy plik z kolumną login albo eksport ocen z Moodle (Numer ID i E-mail).
          </p>
        </div>
      ) : (
        <GroupStudentsTable
          groupId={groupId}
          students={students}
          onAward={onAward}
          onShowHistory={onShowHistory}
          historyLoadingId={historyLoadingId}
          onAwarded={onAwarded}
          onAwardError={onAwardError}
          externalAward={externalAward}
          onRemove={onRemove}
        />
      )}
    </section>
  );
}

/** Drops students whose removal from the group was confirmed while this response was in flight. */
function withoutRemovedStudents(
  students: GroupStudentDto[],
  removedIds: ReadonlySet<string>,
): GroupStudentDto[] {
  return removedIds.size === 0
    ? students
    : students.filter((student) => !removedIds.has(student.id));
}

function withStudentCount(group: GroupDto, studentCount: number): GroupDto {
  return group.studentCount === studentCount ? group : { ...group, studentCount };
}
