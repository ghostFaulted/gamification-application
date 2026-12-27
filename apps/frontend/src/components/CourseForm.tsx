import { useState, type ChangeEvent } from 'react';
import type { CourseDto } from '@gamification/shared';
import { courseSaveError, createCourse, updateCourse } from '../api/courses';
import {
  DEGREE_LEVEL_LABELS,
  MAX_COURSE_CODE_LENGTH,
  MAX_COURSE_DESCRIPTION_LENGTH,
  MAX_COURSE_NAME_LENGTH,
  SEMESTER_LABELS,
  STUDY_FORM_LABELS,
  courseFormValues,
  courseLabel,
  coursesWithCode,
  toCourseRequest,
  validateCourseValues,
  type CourseField,
  type CourseFieldErrors,
  type CourseFormValues,
} from '../courses';
import { Alert, Dialog, Input } from './ui';
import './CourseForm.css';
import { BookIcon } from './ui/icons';

export interface CourseFormProps {
  /** Course to edit; without it the form creates a new course. */
  course?: CourseDto | null;
  /** Already loaded courses, for the non-blocking warning about a repeated code. */
  courses: readonly CourseDto[];
  /** Dialog title; defaults to "Nowy przedmiot" or "Edycja przedmiotu". */
  title?: string;
  onCancel: () => void;
  /** Called with the course returned by POST or PATCH /api/courses. */
  onSaved: (course: CourseDto) => void;
}

/**
 * Course create/edit form in a modal dialog (SCRUM-117). Saves through the API itself and
 * shows server errors (409 next to the code field), so a caller only handles `onSaved`;
 * the group form (SCRUM-118) reuses it for "Utwórz przedmiot". Enter in a text field
 * submits (handled by Dialog, there is no <form> inside the native dialog).
 */
export function CourseForm({ course, courses, title, onCancel, onSaved }: CourseFormProps) {
  const isEdit = Boolean(course);
  const [values, setValues] = useState<CourseFormValues>(() => courseFormValues(course));
  const [fieldErrors, setFieldErrors] = useState<CourseFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const duplicates = coursesWithCode(courses, values.code, course?.id);

  function update<K extends CourseField>(field: K, value: CourseFormValues[K]) {
    setValues((prev) => ({ ...prev, [field]: value }));
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
  }

  function onText(field: 'name' | 'code' | 'academicYear') {
    return (event: ChangeEvent<HTMLInputElement>) => update(field, event.target.value);
  }

  async function submit() {
    if (submitting) return;
    const errors = validateCourseValues(values);
    setFieldErrors(errors);
    setFormError(null);
    if (Object.values(errors).some(Boolean)) return;

    setSubmitting(true);
    try {
      const body = toCourseRequest(values);
      const saved = course ? await updateCourse(course.id, body) : await createCourse(body);
      onSaved(saved);
    } catch (error) {
      const { field, message } = courseSaveError(error);
      if (field) setFieldErrors({ [field]: message });
      else setFormError(message);
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      title={title ?? (isEdit ? 'Edycja przedmiotu' : 'Nowy przedmiot')}
      icon={<BookIcon />}
      confirmLabel={isEdit ? 'Zapisz zmiany' : 'Dodaj przedmiot'}
      confirmLoading={submitting}
      className="course-form"
      onCancel={onCancel}
      onConfirm={() => void submit()}
    >
      <div className="course-form__fields">
        <Input
          id="course-name"
          label="Nazwa przedmiotu"
          placeholder="np. Programowanie obiektowe"
          value={values.name}
          onChange={onText('name')}
          error={fieldErrors.name}
          maxLength={MAX_COURSE_NAME_LENGTH}
          disabled={submitting}
          autoFocus
          required
        />

        <Input
          id="course-code"
          label="Kod (opcjonalnie)"
          placeholder="np. PO-1"
          hint="Kod przedmiotu musi być unikalny."
          value={values.code}
          onChange={onText('code')}
          error={fieldErrors.code}
          maxLength={MAX_COURSE_CODE_LENGTH}
          disabled={submitting}
        />

        {duplicates.length > 0 && (
          <Alert type="info" className="course-form__duplicate" data-testid="course-duplicate">
            Kod „{values.code.trim()}” ma już{' '}
            {duplicates.map((item) => `${courseLabel(item)}, ${item.academicYear}`).join('; ')}.
            Sprawdź, czy nie dodajesz tego samego przedmiotu drugi raz.
          </Alert>
        )}

        <div className="course-form__row">
          <Input
            id="course-academic-year"
            label="Rok akademicki"
            placeholder="np. 2026/27"
            hint="Format RRRR/RR"
            value={values.academicYear}
            onChange={onText('academicYear')}
            error={fieldErrors.academicYear}
            maxLength={7}
            disabled={submitting}
            required
          />
          <SelectField
            id="course-semester"
            label="Semestr"
            value={values.semester}
            options={SEMESTER_LABELS}
            error={fieldErrors.semester}
            disabled={submitting}
            onChange={(value) => update('semester', value)}
          />
        </div>

        <div className="course-form__row">
          <SelectField
            id="course-degree-level"
            label="Stopień studiów"
            value={values.degreeLevel}
            options={DEGREE_LEVEL_LABELS}
            error={fieldErrors.degreeLevel}
            disabled={submitting}
            onChange={(value) => update('degreeLevel', value)}
          />
          <SelectField
            id="course-study-form"
            label="Forma studiów"
            value={values.studyForm}
            options={STUDY_FORM_LABELS}
            error={fieldErrors.studyForm}
            disabled={submitting}
            onChange={(value) => update('studyForm', value)}
          />
        </div>

        <div className="ui-input">
          <label className="ui-input__label" htmlFor="course-description">
            Opis (opcjonalnie)
          </label>
          <div
            className={`ui-input__field${fieldErrors.description ? ' ui-input__field--error' : ''}`}
          >
            <textarea
              id="course-description"
              className="ui-input__control course-form__textarea"
              rows={3}
              value={values.description}
              onChange={(event) => update('description', event.target.value)}
              maxLength={MAX_COURSE_DESCRIPTION_LENGTH}
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.description)}
              aria-describedby={fieldErrors.description ? 'course-description-error' : undefined}
            />
          </div>
          {fieldErrors.description && (
            <span
              id="course-description-error"
              className="ui-input__message ui-input__message--error"
            >
              {fieldErrors.description}
            </span>
          )}
        </div>
      </div>

      {formError && (
        <Alert type="error" className="course-form__error">
          {formError}
        </Alert>
      )}
    </Dialog>
  );
}

function SelectField<T extends string>({
  id,
  label,
  value,
  options,
  error,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: T;
  options: Record<T, string>;
  error?: string;
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  const errorId = `${id}-error`;
  return (
    <div className="ui-input">
      <label className="ui-input__label" htmlFor={id}>
        {label}
      </label>
      <div className={`ui-input__field${error ? ' ui-input__field--error' : ''}`}>
        <select
          id={id}
          className="ui-input__control"
          value={value}
          onChange={(event) => onChange(event.target.value as T)}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
        >
          {(Object.keys(options) as T[]).map((option) => (
            <option key={option} value={option}>
              {options[option]}
            </option>
          ))}
        </select>
      </div>
      {error && (
        <span id={errorId} className="ui-input__message ui-input__message--error">
          {error}
        </span>
      )}
    </div>
  );
}
