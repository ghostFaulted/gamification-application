import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { AwardPointsResponse, GroupStudentDto } from '@gamification/shared';
import { awardPointsErrorMessage, awardStudentPoints, studentPointsTotal } from '../api/groups';
import { isComposingKey } from '../keyboard';
import {
  awardAmountFieldError,
  awardAmountInputRejection,
  awardAmountLimitMessage,
  formatAwardedPlaceholder,
  formatPoints,
  isAllowedAwardAmountInput,
  parseAwardAmountInput,
} from '../points';
import { Button } from './ui';
import { CheckIcon, HistoryIcon, SpinnerIcon } from './ui/icons';
import './GroupStudentsTable.css';

export const INLINE_AWARD_HIGHLIGHT_MS = 1600;

function awardInputId(studentId: string) {
  return `inline-award-input-${studentId}`;
}

/** Students of a group: Lp., Login, Punkty, Akcje (SCRUM-93). */
export function GroupStudentsTable({
  groupId,
  students,
  onAward,
  onShowHistory,
  onAwarded,
  onAwardError,
  externalAward,
}: {
  groupId: string;
  students: readonly GroupStudentDto[];
  onAward: (student: GroupStudentDto, amountText: string) => void;
  onShowHistory: (student: GroupStudentDto) => void;
  onAwarded: (result: AwardPointsResponse) => void;
  onAwardError: (message: string) => void;
  /** Award from AwardPointsDialog; updates the placeholder and clears that row's draft. */
  externalAward?: AwardPointsResponse | null;
}) {
  const [highlighted, setHighlighted] = useState<{ id: string; token: number } | null>(null);
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const [lastAwards, setLastAwards] = useState<Readonly<Record<string, number>>>({});
  const [appliedExternalId, setAppliedExternalId] = useState<string | null>(null);
  const pendingFocusId = useRef<string | null>(null);

  useLayoutEffect(() => {
    const id = pendingFocusId.current;
    if (!id) return;
    const el = document.getElementById(awardInputId(id));
    if (el instanceof HTMLInputElement && !el.disabled) {
      el.focus();
      pendingFocusId.current = null;
    }
  });

  useEffect(() => {
    if (!highlighted) return;
    const timer = setTimeout(() => setHighlighted(null), INLINE_AWARD_HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [highlighted]);

  function markAwarded(studentId: string) {
    setHighlighted((prev) => ({ id: studentId, token: (prev?.token ?? 0) + 1 }));
  }

  function rememberAward(result: AwardPointsResponse) {
    setLastAwards((prev) => ({ ...prev, [result.studentId]: result.amount }));
    setDrafts((prev) => ({ ...prev, [result.studentId]: '' }));
    markAwarded(result.studentId);
  }

  if (externalAward && appliedExternalId !== externalAward.id) {
    setAppliedExternalId(externalAward.id);
    setLastAwards((prev) => ({ ...prev, [externalAward.studentId]: externalAward.amount }));
    setDrafts((prev) => ({ ...prev, [externalAward.studentId]: '' }));
    markAwarded(externalAward.studentId);
  }

  function focusAwardInput(studentId: string) {
    pendingFocusId.current = studentId;
    const el = document.getElementById(awardInputId(studentId));
    if (el instanceof HTMLInputElement && !el.disabled) {
      el.focus();
      pendingFocusId.current = null;
    }
  }

  function setDraft(studentId: string, text: string) {
    setDrafts((prev) => ({ ...prev, [studentId]: text }));
  }

  return (
    <div className="students-table__wrap">
      <table className="students-table">
        <thead>
          <tr>
            <th scope="col" className="students-table__index">
              Lp.
            </th>
            <th scope="col">Login</th>
            <th scope="col" className="students-table__points">
              Punkty
            </th>
            <th scope="col" className="students-table__actions">
              Akcje
            </th>
          </tr>
        </thead>
        <tbody>
          {students.map((student, index) => {
            const nextStudent = students[index + 1];
            const lastAwarded = lastAwards[student.id];
            return (
              <tr
                key={student.id}
                className={
                  highlighted?.id === student.id ? 'students-table__row--awarded' : undefined
                }
              >
                <td className="students-table__index">{index + 1}</td>
                <td className="students-table__login">{student.login}</td>
                <td className="students-table__points">
                  <button
                    type="button"
                    className="students-table__history"
                    aria-label={`Historia punktów studenta ${student.login}`}
                    onClick={() => onShowHistory(student)}
                  >
                    {formatPoints(studentPointsTotal(student))}
                    <HistoryIcon className="students-table__history-icon" />
                  </button>
                </td>
                <td className="students-table__actions">
                  <InlineAwardField
                    groupId={groupId}
                    student={student}
                    nextStudentId={nextStudent?.id ?? student.id}
                    amountText={drafts[student.id] ?? ''}
                    placeholder={
                      lastAwarded === undefined ? '+0' : formatAwardedPlaceholder(lastAwarded)
                    }
                    onAmountTextChange={(text) => setDraft(student.id, text)}
                    onAwarded={(result) => {
                      rememberAward(result);
                      onAwarded(result);
                    }}
                    onAwardError={onAwardError}
                    onFocusInput={focusAwardInput}
                    onOpenDialog={() => onAward(student, drafts[student.id] ?? '')}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function InlineAwardField({
  groupId,
  student,
  nextStudentId,
  amountText,
  placeholder,
  onAmountTextChange,
  onAwarded,
  onAwardError,
  onFocusInput,
  onOpenDialog,
}: {
  groupId: string;
  student: Pick<GroupStudentDto, 'id' | 'login'>;
  nextStudentId: string;
  amountText: string;
  placeholder: string;
  onAmountTextChange: (text: string) => void;
  onAwarded: (result: AwardPointsResponse) => void;
  onAwardError: (message: string) => void;
  onFocusInput: (studentId: string) => void;
  onOpenDialog: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [limitHint, setLimitHint] = useState<string | null>(null);
  const limitHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef(false);
  const parsed = parseAwardAmountInput(amountText);
  const amountError = awardAmountFieldError(amountText);
  const fieldMessage = limitHint ?? amountError;
  const invalid = Boolean(fieldMessage);
  const hasDraft = amountText !== '';

  useEffect(() => {
    return () => {
      if (limitHintTimer.current) clearTimeout(limitHintTimer.current);
    };
  }, []);

  useLayoutEffect(() => {
    if (submitting || !restoreFocus.current) return;
    restoreFocus.current = false;
    inputRef.current?.focus();
  }, [submitting]);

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

  function onAmountChange(next: string) {
    if (isAllowedAwardAmountInput(next)) {
      onAmountTextChange(next);
      clearLimitHint();
      return;
    }
    const reason = awardAmountInputRejection(next);
    if (reason) showLimitHint(reason);
  }

  function clearField() {
    onAmountTextChange('');
    clearLimitHint();
  }

  async function submit() {
    if (inFlight.current) return;
    if (!parsed.ok) {
      if (amountError) return;
      const reason = awardAmountInputRejection(amountText);
      if (reason) showLimitHint(reason);
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    clearLimitHint();
    try {
      const result = await awardStudentPoints(groupId, student.id, { amount: parsed.value });
      onAwarded(result);
      onFocusInput(nextStudentId);
    } catch (error) {
      onAwardError(awardPointsErrorMessage(error));
      const active = document.activeElement;
      if (
        !active ||
        active === document.body ||
        active === document.documentElement ||
        active === inputRef.current
      ) {
        restoreFocus.current = true;
      }
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (isComposingKey(event)) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      void submit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      clearField();
    }
  }

  const messageId = `inline-award-message-${student.id}`;

  return (
    <div
      className={['students-table__award-field', invalid && 'students-table__award-field--invalid']
        .filter(Boolean)
        .join(' ')}
    >
      <div className="students-table__actions-row">
        <div className="students-table__award-input-row">
          <div className="students-table__award-input-wrap">
            <input
              ref={inputRef}
              id={awardInputId(student.id)}
              type="text"
              className="students-table__award-input"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              placeholder={placeholder}
              value={amountText}
              disabled={submitting}
              aria-label={`Punkty dla ${student.login}`}
              aria-invalid={invalid}
              aria-busy={submitting || undefined}
              aria-describedby={fieldMessage ? messageId : undefined}
              onChange={(event) => onAmountChange(event.target.value)}
              onKeyDown={onKeyDown}
            />
            <span className="students-table__award-trailing">
              {submitting ? (
                <SpinnerIcon className="students-table__award-spinner" />
              ) : hasDraft ? (
                <button
                  type="button"
                  className="students-table__confirm"
                  aria-label={`Zatwierdź punkty dla ${student.login}`}
                  onClick={() => void submit()}
                >
                  <CheckIcon className="students-table__confirm-icon" />
                </button>
              ) : null}
            </span>
          </div>
        </div>
        <Button
          variant="secondary"
          className="students-table__award"
          aria-label={`Przyznaj punkty studentowi ${student.login}`}
          disabled={submitting}
          onClick={() => {
            if (inFlight.current) return;
            onOpenDialog();
          }}
        >
          + Przyznaj
        </Button>
      </div>
      <p
        id={messageId}
        className={[
          'students-table__award-message',
          !fieldMessage && 'students-table__award-message--hidden',
        ]
          .filter(Boolean)
          .join(' ')}
        aria-live="polite"
      >
        {fieldMessage ?? ''}
      </p>
    </div>
  );
}
