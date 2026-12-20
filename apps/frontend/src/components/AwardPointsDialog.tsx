import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { AwardPointsResponse, GroupStudentDto } from '@gamification/shared';
import { awardPointsErrorMessage, awardStudentPoints } from '../api/groups';
import {
  COMMENT_MAX_LENGTH,
  MAX_AWARD_AMOUNT,
  POINT_STEP,
  addPointStep,
  awardAmountFieldError,
  awardAmountStepperBase,
  awardAmountInputRejection,
  awardAmountLimitMessage,
  clampAwardAmount,
  formatPoints,
  isAllowedAwardAmountInput,
  parseAwardAmountInput,
  prefillAwardAmountInput,
} from '../points';
import { Alert, Dialog } from './ui';
import { StarIcon } from './ui/icons';
import './AwardPointsDialog.css';

function initialAmountTextFromNumber(initialAmount: number): string {
  const value = clampAwardAmount(initialAmount);
  return value === 0 ? '' : formatPoints(value);
}

export function AwardPointsDialog({
  groupId,
  student,
  onCancel,
  onAwarded,
  initialAmount = 0,
  initialAmountText,
}: {
  groupId: string;
  student: Pick<GroupStudentDto, 'id' | 'login'> & Partial<Pick<GroupStudentDto, 'pointsTotal'>>;
  onCancel: () => void;
  onAwarded: (result: AwardPointsResponse) => void;
  /** Starting amount (clamped to the backend limit); the dialog normally starts empty. */
  initialAmount?: number;
  /**
   * Raw or typed draft from the inline field. When provided (including ''), this is
   * used instead of initialAmount: valid amounts are normalized, partial/invalid text is kept.
   */
  initialAmountText?: string;
}) {
  const [amountText, setAmountText] = useState(() =>
    initialAmountText !== undefined
      ? prefillAwardAmountInput(initialAmountText)
      : initialAmountTextFromNumber(initialAmount),
  );
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [limitHint, setLimitHint] = useState<string | null>(null);
  const [showZeroError, setShowZeroError] = useState(false);
  const limitHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);
  const parsed = parseAwardAmountInput(amountText);
  const amountError = awardAmountFieldError(amountText);
  const visibleAmountError = showZeroError ? amountError : null;
  const canSubmit = parsed.ok && !submitting;
  const stepperSource = clampAwardAmount(awardAmountStepperBase(amountText));
  const atMin = stepperSource <= -MAX_AWARD_AMOUNT;
  const atMax = stepperSource >= MAX_AWARD_AMOUNT;
  const fieldMessage = limitHint ?? visibleAmountError;
  const valueRowInvalid = Boolean(fieldMessage);

  function clearLimitHint() {
    if (limitHintTimer.current) {
      clearTimeout(limitHintTimer.current);
      limitHintTimer.current = null;
    }
    setLimitHint(null);
  }

  function showLimitHint(reason: 'decimals' | 'range' | 'invalid') {
    setLimitHint(awardAmountLimitMessage(reason));
    if (limitHintTimer.current) clearTimeout(limitHintTimer.current);
    limitHintTimer.current = setTimeout(() => {
      limitHintTimer.current = null;
      setLimitHint(null);
    }, 2000);
  }

  useEffect(() => {
    return () => {
      if (limitHintTimer.current) clearTimeout(limitHintTimer.current);
    };
  }, []);

  function step(direction: 1 | -1) {
    const next = addPointStep(stepperSource, direction);
    setAmountText(formatPoints(next));
    setShowZeroError(next === 0);
    if (Math.abs(next) >= MAX_AWARD_AMOUNT) {
      showLimitHint('range');
    } else {
      clearLimitHint();
    }
  }

  function onAmountChange(next: string) {
    if (isAllowedAwardAmountInput(next)) {
      setAmountText(next);
      clearLimitHint();
      if (showZeroError && !awardAmountFieldError(next)) setShowZeroError(false);
      return;
    }
    const reason = awardAmountInputRejection(next);
    if (reason) showLimitHint(reason);
  }

  async function submit() {
    if (inFlight.current) return;
    if (!parsed.ok) {
      if (amountError) setShowZeroError(true);
      return;
    }
    inFlight.current = true;
    setError(null);
    setSubmitting(true);
    try {
      const trimmed = comment.trim();
      const result = await awardStudentPoints(groupId, student.id, {
        amount: parsed.value,
        ...(trimmed ? { comment: trimmed } : {}),
      });
      onAwarded(result);
    } catch (caught) {
      setError(awardPointsErrorMessage(caught));
      setSubmitting(false);
    } finally {
      inFlight.current = false;
    }
  }

  return (
    <Dialog
      open
      className="award-points-dialog"
      title="Przyznaj punkty"
      icon={<StarIcon />}
      confirmLabel={submitting ? 'Zapisywanie…' : 'Przyznaj'}
      confirmLoading={submitting}
      confirmDisabled={!canSubmit}
      onCancel={onCancel}
      onConfirm={() => void submit()}
    >
      <p className="award-points__student">Student: {student.login}</p>
      {typeof student.pointsTotal === 'number' && (
        <dl className="award-points__summary">
          <div className="award-points__stat">
            <dt>Obecnie</dt>
            <dd>{formatPoints(student.pointsTotal)} pkt</dd>
          </div>
          <div className="award-points__stat">
            <dt>Zmiana</dt>
            <dd
              className={
                parsed.ok && parsed.value < 0
                  ? 'award-points__change award-points__change--negative'
                  : 'award-points__change'
              }
            >
              {parsed.ok ? (parsed.value > 0 ? '+' : '') + formatPoints(parsed.value) : '0'} pkt
            </dd>
          </div>
          <div className="award-points__stat">
            <dt>Po zapisie</dt>
            <dd>
              {formatPoints(
                Math.round((student.pointsTotal + (parsed.ok ? parsed.value : 0)) * 100) / 100,
              )}{' '}
              pkt
            </dd>
          </div>
        </dl>
      )}
      <hr className="award-points__rule" />

      <div className="award-points__amount">
        <label htmlFor="award-points-amount" className="award-points__legend">
          Liczba punktów
        </label>
        <div
          className={[
            'award-points__value-row',
            valueRowInvalid && 'award-points__value-row--error',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          <div
            className="award-points__value-wrap"
            style={{ '--chars': (amountText !== '' ? amountText : '0').length } as CSSProperties}
          >
            <input
              id="award-points-amount"
              type="text"
              className="award-points__value"
              size={1}
              inputMode="decimal"
              autoComplete="off"
              autoFocus
              spellCheck={false}
              placeholder="0"
              value={amountText}
              aria-invalid={valueRowInvalid}
              aria-describedby={
                fieldMessage ? 'award-points-amount-message' : 'award-points-amount-hint'
              }
              onChange={(event) => onAmountChange(event.target.value)}
              onBlur={() => {
                if (parsed.ok) setAmountText(formatPoints(parsed.value));
                else if (amountError) setShowZeroError(true);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && amountError) setShowZeroError(true);
              }}
            />
            <span className="award-points__unit" aria-hidden="true">
              pkt
            </span>
          </div>
        </div>
        <div className="award-points__stepper">
          <button
            type="button"
            className="award-points__step"
            aria-label={`Zmniejsz o ${formatPoints(POINT_STEP)} pkt`}
            disabled={atMin}
            onClick={() => step(-1)}
          >
            −
          </button>
          <button
            type="button"
            className="award-points__step"
            aria-label={`Zwiększ o ${formatPoints(POINT_STEP)} pkt`}
            disabled={atMax}
            onClick={() => step(1)}
          >
            +
          </button>
        </div>
        <p id="award-points-amount-hint" className="award-points__hint">
          Krok: {formatPoints(POINT_STEP)} pkt
        </p>
        <p
          id="award-points-amount-message"
          className={[
            'award-points__field-error',
            !fieldMessage && 'award-points__field-error--hidden',
          ]
            .filter(Boolean)
            .join(' ')}
          aria-live="polite"
          role={visibleAmountError && !limitHint ? 'alert' : undefined}
        >
          {fieldMessage ?? ' '}
        </p>
      </div>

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
