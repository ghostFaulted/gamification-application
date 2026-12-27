import { useState } from 'react';
import {
  GROUP_RANK_DESCRIPTION_MAX_LENGTH,
  GROUP_RANK_NAME_MAX_LENGTH,
  type GroupRankDto,
} from '@gamification/shared';
import { createGroupRank, rankSaveError, updateGroupRank, type RankField } from '../api/ranks';
import {
  changedRankFields,
  EMPTY_RANK_FORM,
  parseRankForm,
  rankFormValues,
  type RankFormErrors,
  type RankFormValues,
} from '../ranks/rankForm';
import { Alert, Dialog, Input } from './ui';
import { AwardIcon } from './ui/icons';
import './ActivityForm.css';

/**
 * Create/edit dialog for a group rank (SCRUM-184). Saves through the API itself; a duplicate
 * threshold (409) is shown next to the minPoints field and the dialog stays open.
 */
export function RankForm({
  groupId,
  rank,
  onCancel,
  onSaved,
}: {
  groupId: string;
  /** Rank to edit; null creates a new one. */
  rank: GroupRankDto | null;
  onCancel: () => void;
  onSaved: (rank: GroupRankDto, mode: 'create' | 'edit') => void;
}) {
  const [values, setValues] = useState<RankFormValues>(() =>
    rank ? rankFormValues(rank) : EMPTY_RANK_FORM,
  );
  const [errors, setErrors] = useState<RankFormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function update(field: RankField, value: string) {
    setValues((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  }

  async function submit() {
    if (submitting) return;
    setFormError(null);
    const parsed = parseRankForm(values);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    const changes = rank ? changedRankFields(parsed.body, rank) : null;
    // Nothing changed: close like "Anuluj" (the backend rejects an empty PATCH with 400).
    if (changes && Object.keys(changes).length === 0) {
      onCancel();
      return;
    }
    setSubmitting(true);
    try {
      if (rank && changes) {
        onSaved(await updateGroupRank(groupId, rank.id, changes), 'edit');
      } else {
        onSaved(await createGroupRank(groupId, parsed.body), 'create');
      }
    } catch (error) {
      const { field, message } = rankSaveError(error);
      if (field) setErrors({ [field]: message });
      else setFormError(message);
      setSubmitting(false);
    }
  }

  const descriptionError = errors.didacticDescription;

  return (
    <Dialog
      open
      title={rank ? 'Edycja rangi' : 'Nowa ranga'}
      icon={<AwardIcon />}
      confirmLabel={rank ? 'Zapisz zmiany' : 'Dodaj rangę'}
      confirmLoading={submitting}
      className="activity-form"
      onCancel={onCancel}
      onConfirm={() => void submit()}
    >
      <div className="activity-form__fields">
        <Input
          id="rank-name"
          label="Nazwa rangi"
          placeholder="np. Odkrywca"
          value={values.name}
          onChange={(event) => update('name', event.target.value)}
          error={errors.name}
          maxLength={GROUP_RANK_NAME_MAX_LENGTH}
          disabled={submitting}
          autoFocus
          required
        />
        <Input
          id="rank-min-points"
          label="Próg punktowy"
          placeholder="np. 50"
          hint="Liczba punktów, od której student otrzymuje rangę. Każda ranga musi mieć inny próg."
          inputMode="decimal"
          value={values.minPoints}
          onChange={(event) => update('minPoints', event.target.value)}
          error={errors.minPoints}
          disabled={submitting}
          required
        />
        <div className="ui-input">
          <label className="ui-input__label" htmlFor="rank-description">
            Opis dydaktyczny (opcjonalnie)
          </label>
          <div className={'ui-input__field' + (descriptionError ? ' ui-input__field--error' : '')}>
            <textarea
              id="rank-description"
              className="ui-input__control activity-form__textarea"
              rows={3}
              value={values.didacticDescription}
              onChange={(event) => update('didacticDescription', event.target.value)}
              maxLength={GROUP_RANK_DESCRIPTION_MAX_LENGTH}
              disabled={submitting}
              aria-invalid={Boolean(descriptionError)}
              aria-describedby={descriptionError ? 'rank-description-error' : undefined}
            />
          </div>
          {descriptionError && (
            <span
              id="rank-description-error"
              className="ui-input__message ui-input__message--error"
            >
              {descriptionError}
            </span>
          )}
        </div>
      </div>

      {formError && (
        <Alert type="error" className="activity-form__error">
          {formError}
        </Alert>
      )}
    </Dialog>
  );
}
