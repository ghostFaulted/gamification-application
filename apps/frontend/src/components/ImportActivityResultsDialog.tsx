import { useId, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import type {
  ActivityImportReport,
  ActivityStudentIdentifier,
  GroupActivityDto,
} from '@gamification/shared';
import {
  activityImportErrorMessage,
  importActivityResults,
  translateActivityImportReason,
} from '../api/activities';
import { activityRewardLabel } from '../activities/activityForm';
import { MAX_CSV_SIZE_BYTES } from '../api/users';
import {
  normalizeHeader,
  readCsvHeaders,
  readFileAsUtf8,
  type CsvHeaderPreview,
} from '../activities/csvHeaders';
import { Alert, Dialog } from './ui';
import './ImportActivityResultsDialog.css';
import { CloseIcon, FileCheckIcon, FileErrorIcon, FileIcon, UploadIcon } from './ui/icons';

export interface ImportActivityResultsDialogProps {
  groupId: string;
  activity: GroupActivityDto;
  onCancel: () => void;
  /** Called once, with the report, after a successful import. */
  onImported: (report: ActivityImportReport) => void;
}

type FileState =
  | { status: 'none' }
  | { status: 'reading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; file: File; preview: CsvHeaderPreview };

/** Same limit as the backend mapping validation (MAX_IMPORT_COLUMN_NAME_LENGTH). */
const MAX_COLUMN_NAME_LENGTH = 200;

/** The backend mapping accepts only non-empty header names of at most 200 characters. */
function isMappableHeader(header: string): boolean {
  return header.trim() !== '' && header.length <= MAX_COLUMN_NAME_LENGTH;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const IDENTIFIER_LABELS: Record<ActivityStudentIdentifier, string> = {
  login: 'Login',
  email: 'E-mail',
};

/** Guesses the student column and identifier from header names. */
function guessStudentColumn(preview: CsvHeaderPreview): {
  index: string;
  identifier: ActivityStudentIdentifier;
} {
  const names = preview.headers.map(normalizeHeader);
  const duplicates = new Set(preview.duplicateIndexes);
  // A duplicated header cannot be mapped (the options are disabled, the backend rejects it).
  const findUnique = (matches: (name: string) => boolean) =>
    names.findIndex(
      (name, index) =>
        !duplicates.has(index) && isMappableHeader(preview.headers[index]) && matches(name),
    );
  const login = findUnique((name) => name === 'login');
  if (login >= 0) return { index: String(login), identifier: 'login' };
  const email = findUnique((name) => ['e-mail', 'email', 'mail'].includes(name));
  if (email >= 0) return { index: String(email), identifier: 'email' };
  return { index: '', identifier: 'login' };
}

function columnLabel(preview: CsvHeaderPreview, index: number): string {
  const header = preview.headers[index];
  return header === '' ? `(kolumna ${index + 1} bez nazwy)` : header;
}

/**
 * Imports activity results from a CSV (SCRUM-148): pick a file, check the detected headers,
 * choose the student column (login or e-mail) and the result column, then see the report.
 */
export function ImportActivityResultsDialog({
  groupId,
  activity,
  onCancel,
  onImported,
}: ImportActivityResultsDialogProps) {
  const ids = useId();
  const [fileState, setFileState] = useState<FileState>({ status: 'none' });
  const [studentColumn, setStudentColumn] = useState('');
  const [identifier, setIdentifier] = useState<ActivityStudentIdentifier>('login');
  const [resultColumn, setResultColumn] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ student?: string; result?: string }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [report, setReport] = useState<ActivityImportReport | null>(null);
  // Identifies the latest file selection, so a slower earlier read cannot overwrite its state.
  const selectionRef = useRef(0);
  const [isDragging, setIsDragging] = useState(false);
  // Name of the last file that failed validation, shown in the dropzone like on the import page.
  const [rejectedFileName, setRejectedFileName] = useState<string | null>(null);

  async function selectFile(file: File | undefined) {
    const selection = ++selectionRef.current;
    const isCurrent = () => selection === selectionRef.current;
    setSubmitError(null);
    setFieldErrors({});
    setStudentColumn('');
    setResultColumn('');
    setRejectedFileName(null);
    // The previously selected file must not stay available while the new one is checked or read.
    setFileState({ status: 'none' });
    if (!file) {
      return;
    }
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setRejectedFileName(file.name);
      setFileState({ status: 'error', message: 'Dozwolone są tylko pliki .csv.' });
      return;
    }
    if (file.size > MAX_CSV_SIZE_BYTES) {
      setRejectedFileName(file.name);
      setFileState({ status: 'error', message: 'Plik CSV jest za duży (maksymalnie 5 MB).' });
      return;
    }
    setFileState({ status: 'reading' });
    let text: string | null;
    try {
      text = await readFileAsUtf8(file);
    } catch {
      if (isCurrent()) {
        setRejectedFileName(file.name);
        setFileState({
          status: 'error',
          message: 'Nie udało się odczytać pliku. Wybierz plik ponownie.',
        });
      }
      return;
    }
    if (!isCurrent()) return;
    if (text === null) {
      setRejectedFileName(file.name);
      setFileState({
        status: 'error',
        message: 'Plik nie jest poprawnym plikiem CSV w kodowaniu UTF-8.',
      });
      return;
    }
    const result = readCsvHeaders(text);
    if (!result.ok) {
      setRejectedFileName(file.name);
      setFileState({ status: 'error', message: result.message });
      return;
    }
    if (result.preview.headers.length < 2) {
      setRejectedFileName(file.name);
      setFileState({
        status: 'error',
        message: 'Plik CSV musi mieć co najmniej dwie kolumny: studenta i wynik.',
      });
      return;
    }
    setFileState({ status: 'ready', file, preview: result.preview });
    const guess = guessStudentColumn(result.preview);
    setStudentColumn(guess.index);
    setIdentifier(guess.identifier);
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    void selectFile(file);
  }

  /** Removes the selected file and resets the column mapping chosen for it. */
  function clearFile() {
    if (submitting) return;
    // A read still in progress must not bring the removed file back.
    selectionRef.current += 1;
    setFileState({ status: 'none' });
    setStudentColumn('');
    setResultColumn('');
    setFieldErrors({});
    setSubmitError(null);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setIsDragging(false);
    // Like on the student import page, a drop while the import is running is ignored.
    if (submitting) return;
    const file = event.dataTransfer.files[0];
    // A drop of text or a link has no file. Keep the current selection and column mapping.
    if (!file) return;
    void selectFile(file);
  }

  async function submit() {
    if (submitting) return;
    if (report) {
      onImported(report);
      return;
    }
    if (fileState.status === 'reading') return;
    if (fileState.status !== 'ready') {
      setFileState({ status: 'error', message: 'Wybierz plik CSV.' });
      return;
    }
    const errors: { student?: string; result?: string } = {};
    if (studentColumn === '') errors.student = 'Wybierz kolumnę studenta.';
    if (resultColumn === '') errors.result = 'Wybierz kolumnę wyniku.';
    if (studentColumn !== '' && studentColumn === resultColumn) {
      errors.result = 'Kolumna wyniku musi być inna niż kolumna studenta.';
    }
    if (fileState.status === 'ready') {
      const duplicated = new Set(fileState.preview.duplicateIndexes.map(String));
      if (duplicated.has(studentColumn)) {
        errors.student = 'Nagłówek kolumny studenta powtarza się w pliku. Wybierz inną kolumnę.';
      }
      if (duplicated.has(resultColumn)) {
        errors.result = 'Nagłówek kolumny wyniku powtarza się w pliku. Wybierz inną kolumnę.';
      }
      const { headers } = fileState.preview;
      if (studentColumn !== '' && !isMappableHeader(headers[Number(studentColumn)])) {
        errors.student =
          'Kolumna studenta nie ma poprawnego nagłówka (pusty lub dłuższy niż 200 znaków). Popraw nagłówek w pliku.';
      }
      if (resultColumn !== '' && !isMappableHeader(headers[Number(resultColumn)])) {
        errors.result =
          'Kolumna wyniku nie ma poprawnego nagłówka (pusty lub dłuższy niż 200 znaków). Popraw nagłówek w pliku.';
      }
    }
    setFieldErrors(errors);
    if (errors.student || errors.result) return;

    const { preview, file } = fileState;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await importActivityResults(groupId, activity.id, file, {
        studentColumn: preview.headers[Number(studentColumn)],
        studentIdentifier: identifier,
        resultColumn: preview.headers[Number(resultColumn)],
      });
      setReport(result);
    } catch (error) {
      setSubmitError(activityImportErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }

  const preview = fileState.status === 'ready' ? fileState.preview : null;
  const duplicates = new Set(preview?.duplicateIndexes ?? []);
  const reading = fileState.status === 'reading';
  const fileError = fileState.status === 'error';
  const dropzoneClass = [
    'activity-import__dropzone',
    isDragging && 'activity-import__dropzone--active',
    fileState.status === 'ready' && 'activity-import__dropzone--selected',
    fileError && 'activity-import__dropzone--error',
    submitting && 'activity-import__dropzone--disabled',
  ]
    .filter(Boolean)
    .join(' ');

  function isSelectable(index: number) {
    return !duplicates.has(index) && !!preview && isMappableHeader(preview.headers[index]);
  }

  function columnOptions() {
    if (!preview) return null;
    return preview.headers.map((_, index) => (
      <option key={index} value={String(index)} disabled={!isSelectable(index)}>
        {columnLabel(preview, index)}
        {duplicates.has(index)
          ? ' (powtórzony nagłówek)'
          : !isMappableHeader(preview.headers[index])
            ? ' (niepoprawny nagłówek)'
            : ''}
      </option>
    ));
  }

  return (
    <Dialog
      open
      title={report ? 'Raport importu wyników' : `Import wyników: ${activity.name}`}
      icon={<UploadIcon />}
      confirmLabel={report ? 'Zamknij' : 'Importuj'}
      confirmLoading={submitting}
      confirmDisabled={reading}
      hideCancel={report !== null}
      className="activity-import"
      // Closing the report (Escape, backdrop) must behave like "Zamknij": the import already happened.
      onCancel={() => (report ? onImported(report) : onCancel())}
      onConfirm={() => void submit()}
    >
      {report ? (
        <ImportReportView report={report} />
      ) : (
        <div className="activity-import__fields">
          <p className="activity-import__activity">
            Aktywność: <strong>{activity.name}</strong> ({activityRewardLabel(activity)})
          </p>

          <div className="ui-input">
            <label className="ui-input__label" htmlFor={`${ids}-file`}>
              Plik CSV z wynikami
            </label>
            <label
              htmlFor={`${ids}-file`}
              className={dropzoneClass}
              onDragOver={(event) => {
                event.preventDefault();
                if (!submitting) setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
            >
              {fileError ? (
                <>
                  <FileErrorIcon className="activity-import__drop-icon" />
                  <span className="activity-import__drop-title">
                    {rejectedFileName
                      ? `Nieprawidłowy plik: ${rejectedFileName}`
                      : 'Nieprawidłowy plik'}
                  </span>
                  <span className="activity-import__drop-hint">
                    {!rejectedFileName
                      ? 'Wybierz plik CSV, aby kontynuować'
                      : !rejectedFileName.toLowerCase().endsWith('.csv')
                        ? 'Wybierz plik z rozszerzeniem .csv'
                        : fileState.status === 'error' &&
                            fileState.message === 'Plik CSV jest za duży (maksymalnie 5 MB).'
                          ? 'Wybierz mniejszy plik (maks. 5 MB)'
                          : 'Wybierz inny plik CSV'}
                  </span>
                </>
              ) : fileState.status === 'ready' ? (
                <>
                  <FileCheckIcon className="activity-import__drop-icon" />
                  <span className="activity-import__drop-title">Plik gotowy do importu</span>
                  <span className="activity-import__drop-hint">
                    {submitting
                      ? 'Trwa wysyłanie pliku…'
                      : 'Kliknij lub przeciągnij inny plik, aby go zmienić'}
                  </span>
                </>
              ) : (
                <>
                  <UploadIcon className="activity-import__drop-icon" />
                  <span className="activity-import__drop-title">
                    Przeciągnij plik CSV tutaj lub kliknij, aby wybrać
                  </span>
                  <span className="activity-import__drop-hint">
                    Obsługiwany format: .csv (UTF-8), maks. 5 MB
                  </span>
                </>
              )}
              <input
                id={`${ids}-file`}
                className="activity-import__input"
                type="file"
                accept=".csv,text/csv"
                disabled={submitting}
                onChange={onFileChange}
                aria-describedby={
                  fileError ? `${ids}-file-hint ${ids}-file-error` : `${ids}-file-hint`
                }
                aria-invalid={fileError}
              />
            </label>
            <span className="ui-input__message" id={`${ids}-file-hint`}>
              Pierwszy wiersz pliku to nagłówki kolumn. Separator: przecinek lub średnik.
            </span>

            {fileState.status === 'ready' && (
              <div className="activity-import__chip">
                <FileIcon className="activity-import__chip-icon" width={16} height={16} />
                <span className="activity-import__chip-name">{fileState.file.name}</span>
                <span className="activity-import__chip-size">
                  {formatFileSize(fileState.file.size)}
                </span>
                {!submitting && (
                  <button
                    type="button"
                    className="activity-import__chip-remove"
                    onClick={clearFile}
                    aria-label="Usuń plik"
                  >
                    <CloseIcon />
                  </button>
                )}
              </div>
            )}

            {reading && (
              <span className="ui-input__message" role="status">
                Wczytywanie pliku…
              </span>
            )}
            {fileState.status === 'error' && (
              <span
                id={`${ids}-file-error`}
                className="ui-input__message ui-input__message--error"
                role="alert"
              >
                {fileState.message}
              </span>
            )}
          </div>

          {preview && fileState.status === 'ready' && (
            <>
              <div className="activity-import__preview">
                <p className="activity-import__preview-title">
                  Wykryte nagłówki (plik „{fileState.file.name}”, separator{' '}
                  {preview.delimiter === ';' ? 'średnik' : 'przecinek'}, wierszy z danymi:{' '}
                  {preview.dataRows})
                </p>
                <ol className="activity-import__headers" aria-label="Wykryte nagłówki">
                  {preview.headers.map((_, index) => (
                    <li key={index}>
                      {columnLabel(preview, index)}
                      {duplicates.has(index) ? ' (powtórzony)' : ''}
                    </li>
                  ))}
                </ol>
              </div>

              <div className="ui-input">
                <label className="ui-input__label" htmlFor={`${ids}-student`}>
                  Kolumna studenta
                </label>
                <div
                  className={
                    'ui-input__field' + (fieldErrors.student ? ' ui-input__field--error' : '')
                  }
                >
                  <select
                    id={`${ids}-student`}
                    className="ui-input__control"
                    value={studentColumn}
                    disabled={submitting}
                    required
                    aria-invalid={Boolean(fieldErrors.student)}
                    aria-describedby={fieldErrors.student ? `${ids}-student-error` : undefined}
                    onChange={(event) => {
                      setStudentColumn(event.target.value);
                      setFieldErrors((prev) => ({ ...prev, student: undefined }));
                    }}
                  >
                    <option value="">— wybierz kolumnę —</option>
                    {columnOptions()}
                  </select>
                </div>
                {fieldErrors.student && (
                  <span
                    id={`${ids}-student-error`}
                    className="ui-input__message ui-input__message--error"
                    role="alert"
                  >
                    {fieldErrors.student}
                  </span>
                )}
              </div>

              <fieldset className="activity-import__identifier" disabled={submitting}>
                <legend className="ui-input__label">Kolumna studenta zawiera</legend>
                {(Object.keys(IDENTIFIER_LABELS) as ActivityStudentIdentifier[]).map((value) => (
                  <label key={value} className="activity-import__radio">
                    <input
                      type="radio"
                      name={`${ids}-identifier`}
                      value={value}
                      checked={identifier === value}
                      onChange={() => setIdentifier(value)}
                    />
                    {IDENTIFIER_LABELS[value]}
                  </label>
                ))}
                {identifier === 'email' && (
                  <p className="activity-import__hint">Login to część adresu przed znakiem „@”.</p>
                )}
              </fieldset>

              <div className="ui-input">
                <label className="ui-input__label" htmlFor={`${ids}-result`}>
                  Kolumna wyniku
                </label>
                <div
                  className={
                    'ui-input__field' + (fieldErrors.result ? ' ui-input__field--error' : '')
                  }
                >
                  <select
                    id={`${ids}-result`}
                    className="ui-input__control"
                    value={resultColumn}
                    disabled={submitting}
                    required
                    aria-invalid={Boolean(fieldErrors.result)}
                    aria-describedby={
                      fieldErrors.result
                        ? `${ids}-result-hint ${ids}-result-error`
                        : `${ids}-result-hint`
                    }
                    onChange={(event) => {
                      setResultColumn(event.target.value);
                      setFieldErrors((prev) => ({ ...prev, result: undefined }));
                    }}
                  >
                    <option value="">— wybierz kolumnę —</option>
                    {columnOptions()}
                  </select>
                </div>
                <span className="ui-input__message" id={`${ids}-result-hint`}>
                  {activity.rewardType === 'badge'
                    ? 'Odznaka: 1, tak, yes, true, x, +, zal lub ok przyznaje odznakę; puste, -, 0, nie lub false pomija wiersz.'
                    : 'Punkty: liczba z przecinkiem lub kropką, maks. 2 miejsca po przecinku; puste, - lub -0 pomija wiersz.'}
                </span>
                {fieldErrors.result && (
                  <span
                    id={`${ids}-result-error`}
                    className="ui-input__message ui-input__message--error"
                    role="alert"
                  >
                    {fieldErrors.result}
                  </span>
                )}
              </div>
            </>
          )}

          {submitError && <Alert type="error">{submitError}</Alert>}
        </div>
      )}
    </Dialog>
  );
}

function ImportReportView({ report }: { report: ActivityImportReport }) {
  return (
    <div className="activity-import__report">
      <dl className="activity-import__summary">
        <div>
          <dt>Przyznano nagrody</dt>
          <dd>{report.awarded}</dd>
        </div>
        <div>
          <dt>Już mieli nagrodę (bez zmian)</dt>
          <dd>{report.alreadyAwarded}</dd>
        </div>
        <div>
          <dt>Spoza grupy</dt>
          <dd>{report.notInGroupLogins.length}</dd>
        </div>
        <div>
          <dt>Pominięte wiersze (brak wyniku)</dt>
          <dd>{report.skipped}</dd>
        </div>
        <div>
          <dt>Nieprawidłowe wiersze</dt>
          <dd>{report.invalid}</dd>
        </div>
      </dl>

      <LoginList title="Przyznano" logins={report.awardedLogins} />
      <LoginList title="Już mieli nagrodę" logins={report.alreadyAwardedLogins} />
      <LoginList title="Spoza grupy (nie otrzymali nagrody)" logins={report.notInGroupLogins} />

      {report.errors.length > 0 && (
        <div className="activity-import__errors">
          <h3 className="activity-import__list-title">Błędy w wierszach</h3>
          <table className="activity-import__errors-table">
            <thead>
              <tr>
                <th scope="col">Wiersz</th>
                <th scope="col">Wartość</th>
                <th scope="col">Powód</th>
              </tr>
            </thead>
            <tbody>
              {report.errors.map((error, index) => (
                <tr key={`${error.row}-${index}`}>
                  <td>{error.row}</td>
                  <td>{error.value || '—'}</td>
                  <td>{translateActivityImportReason(error.reason)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function LoginList({ title, logins }: { title: string; logins: string[] }) {
  if (logins.length === 0) return null;
  return (
    <div className="activity-import__logins">
      <h3 className="activity-import__list-title">
        {title} ({logins.length})
      </h3>
      <p>{logins.join(', ')}</p>
    </div>
  );
}
