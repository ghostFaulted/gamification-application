import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { CourseDto, GroupCatalogItemDto, GroupDto } from '@gamification/shared';
import { ApiError } from '../api/client';
import { courseGroupsErrorMessage, fetchCourseGroups } from '../api/courses';
import {
  createGroup,
  fetchCourses,
  fetchGroup,
  groupErrorMessage,
  updateGroup,
} from '../api/groups';
import { CourseForm } from '../components/CourseForm';
import { DeleteGroupDialog } from '../components/DeleteGroupDialog';
import { Alert, Button, ButtonLink, Combobox, Input } from '../components/ui';
import { SpinnerIcon } from '../components/ui/icons';
import { courseDetails, courseLabel, courseMatchesQuery } from '../courses';
import { GROUPS_LIST_PATH } from '../routes/roles';
import { hasGroupNamed, suggestGroupName } from './groupForm';
import '../components/ui/Input.css';
import './GroupFormPage.css';

/** Same limits as groups.validation.ts in the backend. */
const MAX_NAME_LENGTH = 120;
const MAX_SEMESTER_LENGTH = 32;
const MAX_DESCRIPTION_LENGTH = 2000;

type Mode = 'create' | 'edit';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; courses: CourseDto[]; group: GroupDto | null };

interface FormValues {
  courseId: string;
  name: string;
  semester: string;
  description: string;
}

type FieldErrors = Partial<Record<keyof FormValues, string>>;

/** Groups of the selected course (GET /api/groups/catalog?courseId=), for that course only. */
type CourseGroupsState =
  | { courseId: string; status: 'error'; message: string }
  | { courseId: string; status: 'ready'; groups: GroupCatalogItemDto[] };

const EMPTY_VALUES: FormValues = { courseId: '', name: '', semester: '', description: '' };

/** Location state read by LecturerGroupsPage to show a toast after saving. */
export interface GroupListToastState {
  toast: string;
}

/** Mirrors the backend validation; texts are trimmed, empty optional fields become null. */
function validate(values: FormValues, mode: Mode): FieldErrors {
  const errors: FieldErrors = {};
  if (mode === 'create' && !values.courseId) errors.courseId = 'Wybierz przedmiot.';
  const name = values.name.trim();
  if (!name) errors.name = 'Podaj nazwę grupy.';
  else if (name.length > MAX_NAME_LENGTH) {
    errors.name = `Nazwa grupy może mieć maksymalnie ${MAX_NAME_LENGTH} znaków.`;
  }
  if (values.semester.trim().length > MAX_SEMESTER_LENGTH) {
    errors.semester = `Semestr może mieć maksymalnie ${MAX_SEMESTER_LENGTH} znaki.`;
  }
  if (values.description.trim().length > MAX_DESCRIPTION_LENGTH) {
    errors.description = `Opis może mieć maksymalnie ${MAX_DESCRIPTION_LENGTH} znaków.`;
  }
  return errors;
}

/** Create (POST /api/groups) or edit (PATCH /api/groups/:id) a group; back to the group list. */
export function GroupFormPage({ mode }: { mode: Mode }) {
  const { groupId = '' } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  // Bumped by "Spróbuj ponownie" to load the data again.
  const [attempt, setAttempt] = useState(0);
  const [values, setValues] = useState<FormValues>(EMPTY_VALUES);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [courseFormOpen, setCourseFormOpen] = useState(false);
  const [courseGroups, setCourseGroups] = useState<CourseGroupsState | null>(null);
  // Bumped by "Spróbuj ponownie" next to the course's group list.
  const [groupsAttempt, setGroupsAttempt] = useState(0);
  // Edit mode only: the delete confirmation dialog is open (SCRUM-135).
  const [deleteOpen, setDeleteOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const load =
      mode === 'edit'
        ? fetchGroup(groupId, controller.signal).then((group) => {
            setValues({
              courseId: group.courseId,
              name: group.name,
              semester: group.semester ?? '',
              description: group.description ?? '',
            });
            setState({ status: 'ready', courses: [], group });
          })
        : fetchCourses(controller.signal).then((courses) => {
            setValues({ ...EMPTY_VALUES, courseId: courses.length === 1 ? courses[0].id : '' });
            setState({ status: 'ready', courses, group: null });
          });
    load.catch((error: unknown) => {
      if (controller.signal.aborted) return;
      setState({ status: 'error', message: groupErrorMessage(error) });
    });
    return () => controller.abort();
  }, [mode, groupId, attempt]);

  // Existing groups of the chosen course (create mode only); a new choice aborts the old request.
  const selectedCourseId = mode === 'create' ? values.courseId : '';
  useEffect(() => {
    if (!selectedCourseId) return;
    const controller = new AbortController();
    fetchCourseGroups(selectedCourseId, controller.signal)
      .then((groups) => setCourseGroups({ courseId: selectedCourseId, status: 'ready', groups }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setCourseGroups({
          courseId: selectedCourseId,
          status: 'error',
          message: courseGroupsErrorMessage(error),
        });
      });
    return () => controller.abort();
  }, [selectedCourseId, groupsAttempt]);

  function retryCourseGroups() {
    setCourseGroups(null);
    setGroupsAttempt((n) => n + 1);
  }

  function handleCourseCreated(course: CourseDto) {
    setCourseFormOpen(false);
    setState((prev) =>
      prev.status === 'ready' ? { ...prev, courses: [...prev.courses, course] } : prev,
    );
    update('courseId', course.id);
  }

  function retry() {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }

  function update(field: keyof FormValues, value: string) {
    setValues((prev) => ({ ...prev, [field]: value }));
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    const errors = validate(values, mode);
    setFieldErrors(errors);
    setSubmitError(null);
    if (Object.values(errors).some(Boolean)) return;

    const body = {
      name: values.name.trim(),
      semester: values.semester.trim() || null,
      description: values.description.trim() || null,
    };

    setIsSubmitting(true);
    try {
      const saved =
        mode === 'edit'
          ? await updateGroup(groupId, body)
          : await createGroup({ ...body, courseId: values.courseId });
      const toast: GroupListToastState = {
        toast:
          mode === 'edit'
            ? `Zapisano zmiany w grupie „${saved.name}”.`
            : `Utworzono grupę „${saved.name}”.`,
      };
      void navigate(GROUPS_LIST_PATH, { state: toast });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setFieldErrors({ name: 'Grupa o tej nazwie już istnieje w tym przedmiocie.' });
      } else if (error instanceof ApiError && /course not found/i.test(error.message)) {
        setFieldErrors({ courseId: 'Wybrany przedmiot nie istnieje. Odśwież stronę.' });
      } else if (error instanceof ApiError && error.status === 400) {
        setSubmitError('Sprawdź poprawność danych w formularzu.');
      } else {
        setSubmitError(groupErrorMessage(error));
      }
      setIsSubmitting(false);
    }
  }

  const title = mode === 'edit' ? 'Edycja grupy' : 'Nowa grupa';

  if (state.status === 'loading') {
    return (
      <main className="group-form">
        <p className="group-form__loading" role="status">
          <SpinnerIcon className="group-form__spinner" />
          {mode === 'edit' ? 'Ładowanie grupy…' : 'Ładowanie przedmiotów…'}
        </p>
      </main>
    );
  }

  if (state.status === 'error') {
    return (
      <main className="group-form">
        <div className="group-form__card">
          <h1 className="group-form__title">{title}</h1>
          <Alert type="error">{state.message}</Alert>
          <div className="group-form__actions">
            <ButtonLink to={GROUPS_LIST_PATH} variant="secondary">
              Wróć do listy grup
            </ButtonLink>
            <Button onClick={retry}>Spróbuj ponownie</Button>
          </div>
        </div>
      </main>
    );
  }

  const { courses, group } = state;
  const noCourses = mode === 'create' && courses.length === 0;
  const selectedCourse = courses.find((course) => course.id === values.courseId) ?? null;
  const descriptionError = fieldErrors.description;
  const groupsOfCourse =
    selectedCourseId && courseGroups?.courseId === selectedCourseId ? courseGroups : null;
  const existingNames =
    groupsOfCourse?.status === 'ready' ? groupsOfCourse.groups.map((item) => item.name) : null;
  const suggestion = existingNames ? suggestGroupName(existingNames) : null;
  const nameTaken = existingNames ? hasGroupNamed(existingNames, values.name) : false;

  return (
    <main className="group-form">
      <div className="group-form__card">
        <h1 className="group-form__title">{title}</h1>
        <p className="group-form__subtitle">
          {mode === 'edit'
            ? 'Zmień nazwę, semestr lub opis grupy zajęciowej.'
            : 'Utwórz grupę zajęciową, a potem zaimportuj do niej studentów z pliku CSV.'}
        </p>

        <form className="group-form__form" onSubmit={handleSubmit} noValidate>
          {group ? (
            <Input
              id="group-course"
              label="Przedmiot"
              value={courseLabel({ name: group.courseName, code: group.courseCode })}
              hint="Przedmiotu nie można zmienić po utworzeniu grupy."
              disabled
              readOnly
            />
          ) : (
            <>
              <div className="group-form__course-row">
                <Combobox
                  id="group-course"
                  label="Przedmiot"
                  items={courses}
                  value={selectedCourse}
                  onChange={(course) => update('courseId', course?.id ?? '')}
                  getKey={(course) => course.id}
                  getLabel={courseLabel}
                  filter={courseMatchesQuery}
                  renderOption={(course) => (
                    <span className="group-form__option">
                      <span className="group-form__option-name">{courseLabel(course)}</span>
                      <span className="group-form__option-details">{courseDetails(course)}</span>
                    </span>
                  )}
                  placeholder={noCourses ? 'Brak przedmiotów' : 'Wyszukaj po nazwie lub kodzie'}
                  emptyText="Brak pasujących przedmiotów"
                  hint={
                    noCourses
                      ? 'Nie ma jeszcze żadnego przedmiotu. Utwórz pierwszy przyciskiem „Utwórz przedmiot”.'
                      : 'Nie ma przedmiotu na liście? Utwórz go obok.'
                  }
                  error={fieldErrors.courseId}
                  disabled={isSubmitting}
                  required
                />
                <Button
                  variant="secondary"
                  className="group-form__new-course"
                  onClick={() => setCourseFormOpen(true)}
                  disabled={isSubmitting}
                >
                  Utwórz przedmiot
                </Button>
              </div>

              {selectedCourseId && (
                <section className="group-form__existing" aria-labelledby="group-existing-title">
                  <h2 id="group-existing-title" className="group-form__existing-title">
                    Istniejące grupy w tym przedmiocie
                  </h2>
                  {!groupsOfCourse && (
                    <p className="group-form__existing-status" role="status">
                      <SpinnerIcon className="group-form__spinner" />
                      Ładowanie grup…
                    </p>
                  )}
                  {groupsOfCourse?.status === 'error' && (
                    <div className="group-form__existing-error">
                      <Alert type="error">{groupsOfCourse.message}</Alert>
                      <Button variant="secondary" onClick={retryCourseGroups}>
                        Spróbuj ponownie
                      </Button>
                    </div>
                  )}
                  {groupsOfCourse?.status === 'ready' && groupsOfCourse.groups.length === 0 && (
                    <p className="group-form__existing-status">
                      W tym przedmiocie nie ma jeszcze grup.
                    </p>
                  )}
                  {groupsOfCourse?.status === 'ready' && groupsOfCourse.groups.length > 0 && (
                    <ul className="group-form__existing-list" aria-label="Istniejące grupy">
                      {groupsOfCourse.groups.map((item) => (
                        <li key={item.id} className="group-form__existing-item">
                          <span className="group-form__existing-name">{item.name}</span>
                          <span className="group-form__existing-meta">
                            {[item.lecturerLogin, item.semester].filter(Boolean).join(' · ')}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
            </>
          )}

          <Input
            id="group-name"
            label="Nazwa grupy"
            placeholder="np. Grupa 1"
            value={values.name}
            onChange={(e) => update('name', e.target.value)}
            error={fieldErrors.name}
            maxLength={MAX_NAME_LENGTH}
            disabled={isSubmitting}
            required
          />

          {suggestion && (
            <div className="group-form__name-hint">
              <span>
                Propozycja: <strong>{suggestion}</strong>
              </span>
              {values.name.trim() !== suggestion && (
                <Button
                  variant="secondary"
                  className="group-form__use-name"
                  aria-label={`Użyj nazwy ${suggestion}`}
                  onClick={() => update('name', suggestion)}
                  disabled={isSubmitting}
                >
                  Użyj
                </Button>
              )}
            </div>
          )}
          {nameTaken && (
            <Alert type="info">W tym przedmiocie istnieje już grupa o tej nazwie.</Alert>
          )}

          <Input
            id="group-semester"
            label="Semestr (opcjonalnie)"
            placeholder="np. zimowy 2026/2027"
            value={values.semester}
            onChange={(e) => update('semester', e.target.value)}
            error={fieldErrors.semester}
            maxLength={MAX_SEMESTER_LENGTH}
            disabled={isSubmitting}
          />

          <div className="ui-input">
            <label className="ui-input__label" htmlFor="group-description">
              Opis (opcjonalnie)
            </label>
            <div className={`ui-input__field${descriptionError ? ' ui-input__field--error' : ''}`}>
              <textarea
                id="group-description"
                className="ui-input__control group-form__textarea"
                rows={4}
                value={values.description}
                onChange={(e) => update('description', e.target.value)}
                maxLength={MAX_DESCRIPTION_LENGTH}
                disabled={isSubmitting}
                aria-invalid={Boolean(descriptionError)}
                aria-describedby={descriptionError ? 'group-description-error' : undefined}
              />
            </div>
            {descriptionError && (
              <span
                id="group-description-error"
                className="ui-input__message ui-input__message--error"
              >
                {descriptionError}
              </span>
            )}
          </div>

          {submitError && <Alert type="error">{submitError}</Alert>}

          <div className="group-form__actions">
            <Button
              type="button"
              variant="secondary"
              onClick={() => void navigate(GROUPS_LIST_PATH)}
              disabled={isSubmitting}
            >
              Anuluj
            </Button>
            <Button type="submit" loading={isSubmitting}>
              {mode === 'edit' ? 'Zapisz zmiany' : 'Utwórz grupę'}
            </Button>
          </div>
        </form>

        {mode === 'edit' && group && (
          <section className="group-form__danger" aria-labelledby="group-delete-title">
            <h2 id="group-delete-title" className="group-form__danger-title">
              Usuwanie grupy
            </h2>
            <p className="group-form__danger-text">
              Usunięcie grupy „{group.name}” wypisze z niej studentów i usunie ich punkty. Tej
              operacji nie można cofnąć.
            </p>
            <Button
              variant="danger-secondary"
              className="group-form__delete"
              onClick={() => setDeleteOpen(true)}
              disabled={isSubmitting}
            >
              Usuń grupę
            </Button>
          </section>
        )}
      </div>

      {deleteOpen && group && (
        <DeleteGroupDialog
          group={{ id: group.id, name: group.name, studentCount: group.studentCount }}
          onCancel={() => setDeleteOpen(false)}
          onDeleted={(name) => {
            void navigate(GROUPS_LIST_PATH, { state: { toast: `Usunięto grupę „${name}”.` } });
          }}
        />
      )}

      {courseFormOpen && (
        <CourseForm
          courses={courses}
          title="Nowy przedmiot"
          onCancel={() => setCourseFormOpen(false)}
          onSaved={handleCourseCreated}
        />
      )}
    </main>
  );
}
