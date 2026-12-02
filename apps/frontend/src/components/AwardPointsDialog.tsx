import { useState } from 'react';
import type { AwardPointsResponse, GroupStudentDto } from '@gamification/shared';
import { awardPointsErrorMessage, awardStudentPoints } from '../api/groups';
import {
  COMMENT_MAX_LENGTH,
  MAX_AWARD_AMOUNT,
  POINT_PRESETS,
  POINT_STEP,
  addPointStep,
  clampAwardAmount,
  formatPoints,
  isAwardableAmount,
} from '../points';
import { Alert, Dialog } from './ui';
import './AwardPointsDialog.css';

export function AwardPointsDialog({
  groupId,
  student,
  onCancel,
  onAwarded,
  initialAmount = 0,
}: {
  groupId: string;
  student: Pick<GroupStudentDto, 'id' | 'login'>;
  onCancel: () => void;
  onAwarded: (result: AwardPointsResponse) => void;
  /** Starting amount (clamped to the backend limit); the dialog normally starts at 0. */
  initialAmount?: number;
}) {
  const [amount, setAmount] = useState(() => clampAwardAmount(initialAmount));
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canSubmit = isAwardableAmount(amount) && !submitting;

  async function submit() {
    if (!canSubmit) return;
    setError(null);
    setSubmitting(true);
    try {
      const trimmed = comment.trim();
      const result = await awardStudentPoints(groupId, student.id, {
        amount,
        ...(trimmed ? { comment: trimmed } : {}),
      });
      onAwarded(result);
    } catch (caught) {
      setError(awardPointsErrorMessage(caught));
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      className="award-points-dialog"
      title="Przyznaj punkty"
      confirmLabel={submitting ? 'Zapisywanie…' : 'Przyznaj'}
      confirmLoading={submitting}
      confirmDisabled={!canSubmit}
      cancelVariant="danger-secondary"
      onCancel={onCancel}
      onConfirm={() => void submit()}
    >
      <p className="award-points__student">Student: {student.login}</p>
      <hr className="award-points__rule" />

      <fieldset className="award-points__amount">
        <legend className="award-points__legend">Wybierz liczbę punktów</legend>
        <p className="award-points__value" aria-live="polite">{`${formatPoints(amount)} pkt`}</p>
        <div className="award-points__stepper">
          <button
            type="button"
            className="award-points__step"
            aria-label={`Zmniejsz o ${formatPoints(POINT_STEP)} pkt`}
            disabled={amount <= -MAX_AWARD_AMOUNT}
            onClick={() => setAmount((value) => addPointStep(value, -1))}
          >
            −
          </button>
          <button
            type="button"
            className="award-points__step"
            aria-label={`Zwiększ o ${formatPoints(POINT_STEP)} pkt`}
            disabled={amount >= MAX_AWARD_AMOUNT}
            onClick={() => setAmount((value) => addPointStep(value, 1))}
          >
            +
          </button>
        </div>
        <p className="award-points__hint">Krok: {formatPoints(POINT_STEP)} pkt</p>
        <div className="award-points__presets" role="group" aria-label="Gotowe wartości">
          {POINT_PRESETS.map((preset) => {
            const selected = amount === preset;
            return (
              <button
                key={preset}
                type="button"
                className={['award-points__preset', selected && 'award-points__preset--selected']
                  .filter(Boolean)
                  .join(' ')}
                aria-pressed={selected}
                onClick={() => setAmount(clampAwardAmount(preset))}
              >
                {formatPoints(preset)}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="award-points__comment">
        <div className="award-points__comment-head">
          <label htmlFor="award-points-comment">Komentarz (opcjonalnie)</label>
          <span className="award-points__counter" aria-live="polite">
            {comment.length}/{COMMENT_MAX_LENGTH}
          </span>
        </div>
        <textarea
          id="award-points-comment"
          className="award-points__textarea"
          rows={3}
          maxLength={COMMENT_MAX_LENGTH}
          placeholder="Np. Aktywność podczas zajęć…"
          value={comment}
          onChange={(event) => setComment(event.target.value)}
        />
      </div>

      {error && (
        <Alert type="error" className="ui-dialog__error">
          {error}
        </Alert>
      )}

      <hr className="award-points__rule" />
    </Dialog>
  );
}
