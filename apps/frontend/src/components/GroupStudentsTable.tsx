import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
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
  historyLoadingId,
  onAwarded,
  onAwardError,
  externalAward,
  onRemove,
}: {
  groupId: string;
  students: readonly GroupStudentDto[];
  onAward: (student: GroupStudentDto, amountText: string) => void;
  onShowHistory: (student: GroupStudentDto) => void;
  /** Student id whose history is being fetched before the dialog opens. */
  historyLoadingId?: string | null;
  onAwarded: (result: AwardPointsResponse) => void;
  onAwardError: (message: string) => void;
  /** Award from AwardPointsDialog; updates the placeholder and clears that row's draft. */
  externalAward?: AwardPointsResponse | null;
  /** Opens the confirmation for removing the student from the group (SCRUM-121). */
  onRemove: (student: GroupStudentDto) => void;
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
    if (!(el instanceof HTMLInputElement)) {
      pendingFocusId.current = null;
      return;
    }
    if (!el.disabled) {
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

  function placeholderFor(studentId: string): string {
    const lastAwarded = lastAwards[studentId];
    return lastAwarded === undefined ? '+0' : formatAwardedPlaceholder(lastAwarded);
  }

  // All award inputs share the width of the longest value so the column stays aligned.
  const awardChars = Math.max(
    0,
    ...students.map((student) => (drafts[student.id] || placeholderFor(student.id)).length),
  );

  return (
    <div className="students-table__wrap">
      <table className="students-table" style={{ '--chars': awardChars } as CSSProperties}>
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
            const nextStudent = students[(index + 1) % students.length] ?? student;
            // Busy is aria-disabled, not disabled: a disabled button loses focus, and closing the
            // history could not bring it back.
            const historyBusy = historyLoadingId === student.id;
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
                    aria-label={`Historia punktów studenta ${student.login}: ${formatPoints(studentPointsTotal(student))} pkt`}
                    aria-busy={historyBusy || undefined}
                    aria-disabled={historyBusy || undefined}
                    onClick={() => {
                      if (!historyBusy) onShowHistory(student);
                    }}
                  >
                    {formatPoints(studentPointsTotal(student))}
                    {historyBusy ? (
                      <SpinnerIcon className="students-table__history-spinner" />
                    ) : (
                      <HistoryIcon className="students-table__history-icon" />
                    )}
                  </button>
                </td>
                <td className="students-table__actions">
                  <div className="students-table__row-actions">
                    <InlineAwardField
                      groupId={groupId}
                      student={student}
                      nextStudentId={nextStudent?.id ?? student.id}
                      amountText={drafts[student.id] ?? ''}
                      placeholder={placeholderFor(student.id)}
                      onAmountTextChange={(text) => setDraft(student.id, text)}
                      onAwarded={(result) => {
                        rememberAward(result);
                        onAwarded(result);
                      }}
                      onAwardError={onAwardError}
                      onFocusInput={focusAwardInput}
                      onOpenDialog={() => onAward(student, drafts[student.id] ?? '')}
                    />
                    <Button
                      variant="danger-secondary"
                      className="students-table__remove"
                      aria-label={`Wypisz studenta ${student.login}`}
                      onClick={() => onRemove(student)}
                    >
                      Wypisz
                    </Button>
                  </div>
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
  const [showZeroError, setShowZeroError] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [iconHovered, setIconHovered] = useState(false);
  const limitHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const restoreFocus = useRef(false);
  const parsed = parseAwardAmountInput(amountText);
  const amountError = awardAmountFieldError(amountText);
  const fieldMessage = limitHint ?? (showZeroError ? amountError : null);
  const invalid = Boolean(fieldMessage);
  const hasDraft = amountText !== '';
  const popoverOpen = Boolean(fieldMessage) && (inputFocused || iconHovered);

  if (amountText === '' && showZeroError) {
    setShowZeroError(false);
  }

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

  useLayoutEffect(() => {
    if (!popoverOpen) return;

    function place() {
      const message = messageRef.current;
      const wrap = wrapRef.current;
      if (!message || !wrap) return;
      const rect = wrap.getBoundingClientRect();
      const popover = message.getBoundingClientRect();
      const gap = 4;
      const margin = 16;
      const fitsBelow = popover.height <= window.innerHeight - rect.bottom - gap;
      const top = fitsBelow ? rect.bottom + gap : rect.top - popover.height - gap;
      const maxLeft = window.innerWidth - popover.width - margin;
      const left = Math.min(Math.max(rect.left, margin), Math.max(margin, maxLeft));
      message.style.top = `${top}px`;
      message.style.left = `${left}px`;
    }
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [popoverOpen, fieldMessage]);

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
      if (showZeroError && !awardAmountFieldError(next)) setShowZeroError(false);
      return;
    }
    const reason = awardAmountInputRejection(next);
    if (reason) showLimitHint(reason);
  }

  function clearField() {
    onAmountTextChange('');
    clearLimitHint();
    setShowZeroError(false);
  }

  async function submit() {
    if (inFlight.current) return;
    if (!parsed.ok) {
      if (amountError) {
        setShowZeroError(true);
        return;
      }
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
          <div ref={wrapRef} className="students-table__award-input-wrap">
            <input
              ref={inputRef}
              id={awardInputId(student.id)}
              type="text"
              className="students-table__award-input"
              size={1}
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
              onFocus={() => setInputFocused(true)}
              onBlur={() => {
                setInputFocused(false);
                if (awardAmountFieldError(amountText)) setShowZeroError(true);
              }}
            />
            <span
              className="students-table__award-trailing"
              onMouseDown={(event) => {
                event.preventDefault();
                inputRef.current?.focus();
              }}
            >
              {submitting ? (
                <SpinnerIcon className="students-table__award-spinner" />
              ) : invalid ? (
                <span
                  className="students-table__award-error-icon"
                  aria-hidden="true"
                  onMouseEnter={() => setIconHovered(true)}
                  onMouseLeave={() => setIconHovered(false)}
                >
                  !
                </span>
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
            {fieldMessage && (
              <p
                ref={messageRef}
                id={messageId}
                className={[
                  'students-table__award-message',
                  popoverOpen && 'students-table__award-message--open',
                ]
                  .filter(Boolean)
                  .join(' ')}
                role="alert"
                aria-live="polite"
              >
                {fieldMessage}
              </p>
            )}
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
    </div>
  );
}
