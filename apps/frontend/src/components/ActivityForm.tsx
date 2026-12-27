import { useEffect, useState, type ChangeEvent } from 'react';
import type { ActivityTemplateDto, GroupActivityDto } from '@gamification/shared';
import {
  activitySaveError,
  activityTypeLocked,
  createGroupActivity,
  createGroupActivityFromTemplate,
  fetchActivityTemplates,
  MAX_ACTIVITY_DESCRIPTION_LENGTH,
  MAX_ACTIVITY_NAME_LENGTH,
  MAX_BADGE_NAME_LENGTH,
  updateGroupActivity,
  type ActivityField,
} from '../api/activities';
import {
  activityFormValues,
  activityRewardLabel,
  EMPTY_ACTIVITY_FORM,
  toCreateActivityRequest,
  toCreateFromTemplateRequest,
  toUpdateActivityRequest,
  validateActivityForm,
  type ActivityFormErrors,
  type ActivityFormValues,
  type ActivitySource,
} from '../activities/activityForm';
import { Alert, Combobox, Dialog, Input } from './ui';
import './ActivityForm.css';
import { PlusIcon } from './ui/icons';

export interface ActivityFormProps {
  groupId: string;
  /** Activity to edit; without it the form creates a new activity. */
  activity?: GroupActivityDto | null;
  onCancel: () => void;
  /** Called with the activity returned by the API. */
  onSaved: (activity: GroupActivityDto, mode: 'create' | 'edit') => void;
}

type TemplatesState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; templates: ActivityTemplateDto[] };

const REWARD_TYPE_LABELS = { points: 'Punkty', badge: 'Odznaka' } as const;

export const REWARD_TYPE_LOCKED_HINT =
  'Typu nagrody nie można zmienić, ponieważ aktywność ma już przyznane nagrody. Nazwę, opis i wartość nagrody można nadal edytować.';

function templateLabel(template: ActivityTemplateDto): string {
  return template.name + ' (' + activityRewardLabel(template) + ')';
}

/**
 * Create/edit dialog for a group activity (SCRUM-144). A new activity can be created from
 * scratch or copied from a template. Saves through the API itself and shows client and
 * server errors (activitySaveError) next to the matching field.
 */
export function ActivityForm({ groupId, activity, onCancel, onSaved }: ActivityFormProps) {
  const isEdit = Boolean(activity);
  const typeLocked = activity ? activityTypeLocked(activity) : false;
  const [values, setValues] = useState<ActivityFormValues>(() =>
    activity ? activityFormValues(activity) : EMPTY_ACTIVITY_FORM,
  );
  const [fieldErrors, setFieldErrors] = useState<ActivityFormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [templates, setTemplates] = useState<TemplatesState>({ status: 'loading' });
  const [templatesAttempt, setTemplatesAttempt] = useState(0);

  // Templates are needed only for creating; loaded when the dialog opens.
  useEffect(() => {
    if (isEdit) return;
    const controller = new AbortController();
    fetchActivityTemplates(controller.signal)
      .then((list) => setTemplates({ status: 'ready', templates: list }))
      .catch(() => {
        if (!controller.signal.aborted) setTemplates({ status: 'error' });
      });
    return () => controller.abort();
  }, [isEdit, templatesAttempt]);

  const fromTemplate = !isEdit && values.source === 'template';
  const selectedTemplate =
    templates.status === 'ready'
      ? (templates.templates.find((item) => item.id === values.templateId) ?? null)
      : null;

  function update<K extends keyof ActivityFormValues>(field: K, value: ActivityFormValues[K]) {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (field !== 'source' && field !== 'rewardType') {
      setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  }

  function onText(field: 'name' | 'points' | 'badgeName') {
    return (event: ChangeEvent<HTMLInputElement>) => update(field, event.target.value);
  }

  function chooseSource(source: ActivitySource) {
    setValues((prev) => ({ ...prev, source }));
    setFieldErrors({});
    setFormError(null);
  }

  function applyServerError(error: unknown) {
    const { field, message } = activitySaveError(error);
    const target = serverField(field);
    if (target) setFieldErrors({ [target]: message });
    else setFormError(message);
  }

  async function submit() {
    if (submitting) return;
    const mode = isEdit ? 'edit' : 'create';
    const errors = validateActivityForm(values, mode);
    setFieldErrors(errors);
    setFormError(null);
    if (Object.values(errors).some(Boolean)) return;

    setSubmitting(true);
    try {
      if (activity) {
        const body = toUpdateActivityRequest(values, activity);
        // Nothing changed: close without a request (the backend rejects an empty PATCH with 400).
        const saved =
          Object.keys(body).length === 0
            ? activity
            : await updateGroupActivity(groupId, activity.id, body);
        onSaved(saved, 'edit');
        return;
      }
      const created = fromTemplate
        ? await createGroupActivityFromTemplate(groupId, toCreateFromTemplateRequest(values))
        : await createGroupActivity(groupId, toCreateActivityRequest(values));
      onSaved(created, 'create');
    } catch (error) {
      applyServerError(error);
      setSubmitting(false);
    }
  }

  const noTemplates = templates.status === 'ready' && templates.templates.length === 0;

  return (
    <Dialog
      open
      title={isEdit ? 'Edycja aktywności' : 'Nowa aktywność'}
      icon={<PlusIcon />}
      confirmLabel={isEdit ? 'Zapisz zmiany' : 'Dodaj aktywność'}
      confirmLoading={submitting}
      className="activity-form"
      onCancel={onCancel}
      onConfirm={() => void submit()}
    >
      <div className="activity-form__fields">
        {!isEdit && (
          <fieldset className="activity-form__source" disabled={submitting}>
            <legend className="ui-input__label">Sposób utworzenia</legend>
            <label className="activity-form__radio">
              <input
                type="radio"
                name="activity-source"
                value="scratch"
                checked={values.source === 'scratch'}
                onChange={() => chooseSource('scratch')}
              />
              Od zera
            </label>
            <label className="activity-form__radio">
              <input
                type="radio"
                name="activity-source"
                value="template"
                checked={values.source === 'template'}
                disabled={noTemplates || templates.status === 'error'}
                onChange={() => chooseSource('template')}
              />
              Z szablonu
            </label>
            {noTemplates && (
              <p className="activity-form__hint">
                Nie masz jeszcze szablonów. Zapisz aktywność jako szablon, aby użyć jej ponownie.
              </p>
            )}
            {templates.status === 'error' && (
              <p className="activity-form__hint">
                Nie udało się pobrać szablonów.{' '}
                <button
                  type="button"
                  className="activity-form__link"
                  onClick={() => {
                    setTemplates({ status: 'loading' });
                    setTemplatesAttempt((n) => n + 1);
                  }}
                >
                  Spróbuj ponownie
                </button>
              </p>
            )}
          </fieldset>
        )}

        {fromTemplate && (
          <Combobox
            id="activity-template"
            label="Szablon"
            items={templates.status === 'ready' ? templates.templates : []}
            value={selectedTemplate}
            onChange={(template) => update('templateId', template?.id ?? '')}
            getKey={(template) => template.id}
            getLabel={templateLabel}
            placeholder={
              templates.status === 'loading' ? 'Ładowanie szablonów…' : 'Wyszukaj szablon'
            }
            emptyText="Brak pasujących szablonów"
            hint={
              selectedTemplate
                ? 'Nagroda z szablonu: ' +
                  activityRewardLabel(selectedTemplate) +
                  '. Nowa aktywność jest niezależną kopią szablonu.'
                : 'Nowa aktywność będzie niezależną kopią wybranego szablonu.'
            }
            error={fieldErrors.templateId}
            disabled={submitting || templates.status !== 'ready'}
            required
          />
        )}

        <Input
          id="activity-name"
          label={fromTemplate ? 'Nazwa (opcjonalnie)' : 'Nazwa aktywności'}
          placeholder={fromTemplate && selectedTemplate ? selectedTemplate.name : 'np. Kolokwium 1'}
          hint={fromTemplate ? 'Puste pole – nazwa zostanie skopiowana z szablonu.' : undefined}
          value={values.name}
          onChange={onText('name')}
          error={fieldErrors.name}
          maxLength={MAX_ACTIVITY_NAME_LENGTH}
          disabled={submitting}
          autoFocus
          required={!fromTemplate}
        />

        <div className="ui-input">
          <label className="ui-input__label" htmlFor="activity-description">
            Opis (opcjonalnie)
          </label>
          <div
            className={
              'ui-input__field' + (fieldErrors.description ? ' ui-input__field--error' : '')
            }
          >
            <textarea
              id="activity-description"
              className="ui-input__control activity-form__textarea"
              rows={3}
              value={values.description}
              onChange={(event) => update('description', event.target.value)}
              maxLength={MAX_ACTIVITY_DESCRIPTION_LENGTH}
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.description)}
              aria-describedby={fieldErrors.description ? 'activity-description-error' : undefined}
            />
          </div>
          {fieldErrors.description && (
            <span
              id="activity-description-error"
              className="ui-input__message ui-input__message--error"
            >
              {fieldErrors.description}
            </span>
          )}
        </div>

        {!fromTemplate && (
          <>
            <div className="ui-input">
              <label className="ui-input__label" htmlFor="activity-reward-type">
                Typ nagrody
              </label>
              <div
                className={
                  'ui-input__field' + (fieldErrors.rewardType ? ' ui-input__field--error' : '')
                }
              >
                <select
                  id="activity-reward-type"
                  className="ui-input__control"
                  value={values.rewardType}
                  onChange={(event) => {
                    update('rewardType', event.target.value as ActivityFormValues['rewardType']);
                    setFieldErrors((prev) => ({
                      ...prev,
                      rewardType: undefined,
                      points: undefined,
                      badgeName: undefined,
                    }));
                  }}
                  disabled={submitting || typeLocked}
                  aria-invalid={Boolean(fieldErrors.rewardType)}
                  aria-describedby={
                    fieldErrors.rewardType
                      ? 'activity-reward-type-error'
                      : typeLocked
                        ? 'activity-reward-type-hint'
                        : undefined
                  }
                >
                  {(Object.keys(REWARD_TYPE_LABELS) as (keyof typeof REWARD_TYPE_LABELS)[]).map(
                    (option) => (
                      <option key={option} value={option}>
                        {REWARD_TYPE_LABELS[option]}
                      </option>
                    ),
                  )}
                </select>
              </div>
              {fieldErrors.rewardType ? (
                <span
                  id="activity-reward-type-error"
                  className="ui-input__message ui-input__message--error"
                >
                  {fieldErrors.rewardType}
                </span>
              ) : (
                typeLocked && (
                  <span id="activity-reward-type-hint" className="ui-input__message">
                    {REWARD_TYPE_LOCKED_HINT}
                  </span>
                )
              )}
            </div>

            {values.rewardType === 'points' ? (
              <Input
                id="activity-points"
                label="Liczba punktów"
                placeholder="np. 10"
                inputMode="decimal"
                value={values.points}
                onChange={onText('points')}
                error={fieldErrors.points}
                disabled={submitting}
                required
              />
            ) : (
              <Input
                id="activity-badge-name"
                label="Nazwa odznaki"
                placeholder="np. Aktywny student"
                value={values.badgeName}
                onChange={onText('badgeName')}
                error={fieldErrors.badgeName}
                maxLength={MAX_BADGE_NAME_LENGTH}
                disabled={submitting}
                required
              />
            )}
          </>
        )}
      </div>

      {formError && (
        <Alert type="error" className="activity-form__error">
          {formError}
        </Alert>
      )}
    </Dialog>
  );
}

/** Maps a server error field to a form field; null shows the message as a form-level alert. */
function serverField(field: ActivityField | null): keyof ActivityFormErrors | null {
  if (field === 'rewardType') return 'rewardType';
  if (field === 'name' || field === 'description' || field === 'points') return field;
  if (field === 'badgeName' || field === 'templateId') return field;
  return null;
}
