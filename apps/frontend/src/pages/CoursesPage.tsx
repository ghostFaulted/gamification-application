import { useEffect, useState } from 'react';
import type { CourseDto } from '@gamification/shared';
import { coursesLoadErrorMessage, fetchCourses } from '../api/courses';
import { useAuth } from '../auth/AuthContext';
import { CourseForm } from '../components/CourseForm';
import { DeleteCourseDialog, type DeleteCourseTarget } from '../components/DeleteCourseDialog';
import { Alert, Button, ButtonLink } from '../components/ui';
import { EditIcon, PlusIcon, SpinnerIcon } from '../components/ui/icons';
import {
  DEGREE_LEVEL_LABELS,
  SEMESTER_LABELS,
  STUDY_FORM_LABELS,
  courseCountLabel,
} from '../courses';
import { GROUPS_LIST_PATH } from '../routes/roles';
import './CoursesPage.css';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; courses: CourseDto[] };

type OpenDialog =
  { type: 'create' } | { type: 'edit'; course: CourseDto } | { type: 'delete'; course: CourseDto };

const TOAST_MS = 6000;
const DELETE_NOTE_ID = 'courses-delete-note';
const LOCKED_DELETE_TITLE =
  'Przedmiot ma przypisane grupy. Usunąć go razem z grupami może tylko administrator.';

/**
 * Course list with create, edit and delete (SCRUM-117), for lecturers and admins.
 * Only an admin can delete a course with groups (the groups go with it); a lecturer can
 * delete only an empty course they created (the API answers 403/409 otherwise).
 */
export function CoursesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  // Bumped by "Spróbuj ponownie" to load the list again.
  const [attempt, setAttempt] = useState(0);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchCourses(controller.signal)
      .then((courses) => setState({ status: 'ready', courses }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: 'error', message: coursesLoadErrorMessage(error) });
      });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  function retry() {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }

  function updateCourses(change: (courses: CourseDto[]) => CourseDto[]) {
    setState((prev) =>
      prev.status === 'ready' ? { ...prev, courses: change(prev.courses) } : prev,
    );
  }

  function handleSaved(saved: CourseDto) {
    const wasEdit = dialog?.type === 'edit';
    setDialog(null);
    updateCourses((courses) =>
      wasEdit
        ? courses.map((course) => (course.id === saved.id ? saved : course))
        : [...courses, saved],
    );
    setToast(
      wasEdit
        ? `Zapisano zmiany w przedmiocie „${saved.name}”.`
        : `Dodano przedmiot „${saved.name}”.`,
    );
  }

  function handleDeleted(deleted: DeleteCourseTarget) {
    setDialog(null);
    updateCourses((courses) => courses.filter((course) => course.id !== deleted.id));
    setToast(`Usunięto przedmiot „${deleted.name}”.`);
  }

  const courses = state.status === 'ready' ? state.courses : [];

  return (
    <main className="courses">
      {toast && (
        <Alert type="success" className="courses__toast">
          {toast}
        </Alert>
      )}

      <div className="courses__header">
        <div>
          <p className="page-eyebrow">{isAdmin ? 'Administrator' : 'Prowadzący'} / Przedmioty</p>
          <h1 className="courses__title">Przedmioty</h1>
          {state.status === 'ready' && courses.length > 0 && (
            <p className="courses__subtitle">{courseCountLabel(courses.length)}</p>
          )}
        </div>
        <div className="courses__actions">
          <ButtonLink to={GROUPS_LIST_PATH} variant="secondary">
            {isAdmin ? 'Grupy' : 'Moje grupy'}
          </ButtonLink>
          {state.status === 'ready' && (
            <Button onClick={() => setDialog({ type: 'create' })}>
              <PlusIcon />
              Dodaj przedmiot
            </Button>
          )}
        </div>
      </div>

      {state.status === 'loading' && (
        <p className="courses__loading" role="status">
          <SpinnerIcon className="courses__spinner" />
          Ładowanie przedmiotów…
        </p>
      )}

      {state.status === 'error' && (
        <div className="courses__error">
          <Alert type="error">{state.message}</Alert>
          <Button variant="secondary" onClick={retry}>
            Spróbuj ponownie
          </Button>
        </div>
      )}

      {state.status === 'ready' && courses.length === 0 && (
        <section className="courses__empty" aria-labelledby="courses-empty-title">
          <h2 id="courses-empty-title" className="courses__empty-title">
            Brak przedmiotów
          </h2>
          <p className="courses__empty-text">
            Dodaj przedmiot, aby móc tworzyć w nim grupy zajęciowe.
          </p>
          <Button onClick={() => setDialog({ type: 'create' })}>Dodaj pierwszy przedmiot</Button>
        </section>
      )}

      {state.status === 'ready' && courses.length > 0 && (
        <>
          {!isAdmin && (
            <Alert type="info" id={DELETE_NOTE_ID}>
              Usunąć możesz tylko przedmiot utworzony przez siebie, do którego nie są przypisane
              grupy. Przedmiot z grupami usuwa administrator.
            </Alert>
          )}
          <div className="courses-table__wrap">
            <table className="courses-table" aria-label="Lista przedmiotów">
              <thead>
                <tr>
                  <th scope="col">Nazwa</th>
                  <th scope="col">Kod</th>
                  <th scope="col">Rok akademicki</th>
                  <th scope="col">Semestr</th>
                  <th scope="col">Stopień i forma</th>
                  <th scope="col" className="courses-table__count">
                    Grupy
                  </th>
                  <th scope="col" className="courses-table__actions">
                    <span className="courses-table__sr">Akcje</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {courses.map((course) => {
                  const deleteLocked = !isAdmin && course.groupCount > 0;
                  return (
                    <tr key={course.id}>
                      <td>
                        <div className="courses-table__course">
                          <span className="course-tile course-tile--sm" aria-hidden="true">
                            {course.code ?? course.name.slice(0, 2).toUpperCase()}
                          </span>
                          <div>
                            <span className="courses-table__name">{course.name}</span>
                            {course.description && (
                              <span className="courses-table__description">
                                {course.description}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="courses-table__code">
                        {course.code ? <span className="chip chip--code">{course.code}</span> : '—'}
                      </td>
                      <td>{course.academicYear}</td>
                      <td>{SEMESTER_LABELS[course.semester]}</td>
                      <td>
                        {DEGREE_LEVEL_LABELS[course.degreeLevel]},{' '}
                        {STUDY_FORM_LABELS[course.studyForm]}
                      </td>
                      <td className="courses-table__count">
                        <span className="chip courses-table__count-chip">{course.groupCount}</span>
                      </td>
                      <td className="courses-table__actions">
                        <div className="courses-table__buttons">
                          <Button
                            variant="secondary"
                            className="courses-table__button"
                            aria-label={`Edytuj przedmiot ${course.name}`}
                            onClick={() => setDialog({ type: 'edit', course })}
                          >
                            <EditIcon />
                            Edytuj
                          </Button>
                          <Button
                            variant="danger-secondary"
                            className="courses-table__button"
                            aria-label={`Usuń przedmiot ${course.name}`}
                            disabled={deleteLocked}
                            title={deleteLocked ? LOCKED_DELETE_TITLE : undefined}
                            aria-describedby={deleteLocked ? DELETE_NOTE_ID : undefined}
                            onClick={() => setDialog({ type: 'delete', course })}
                          >
                            Usuń
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {(dialog?.type === 'create' || dialog?.type === 'edit') && (
        <CourseForm
          key={dialog.type === 'edit' ? dialog.course.id : 'new'}
          course={dialog.type === 'edit' ? dialog.course : null}
          courses={courses}
          onCancel={() => setDialog(null)}
          onSaved={handleSaved}
        />
      )}

      {dialog?.type === 'delete' && (
        <DeleteCourseDialog
          course={dialog.course}
          cascadeDeletesGroups={isAdmin}
          onCancel={() => setDialog(null)}
          onDeleted={handleDeleted}
        />
      )}
    </main>
  );
}
