/** Step, limits, parsing and display format for manual point awards. */

export const POINT_STEP = 0.5;

export const COMMENT_MAX_LENGTH = 500;

/**
 * Same as MAX_POINTS_AMOUNT_ABS in the backend (apps/backend/src/groups/groups.validation.ts):
 * numeric(10, 2) allows up to 8 digits before the decimal point, and the API rejects
 * |amount| >= 100 000 000 (exclusive limit).
 */
export const MAX_POINTS_AMOUNT_ABS = 100_000_000;

/** Largest amount the lecturer can award in the UI: 9999,99 (or its negative). */
export const MAX_AWARD_AMOUNT = 9999.99;

const pointsFormat = new Intl.NumberFormat('pl-PL', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const INCOMPLETE_AMOUNT = new Set(['-', '+', ',', '.', '-,', '-.', '+,', '+.']);

/** 12 → "12", 12.5 → "12,5", 1.25 → "1,25". */
export function formatPoints(value: number): string {
  return pointsFormat.format(value);
}

/** Amount with an explicit plus for positive values: "+5", "+2,5", "-3", "-0,5". */
export function formatSignedPoints(amount: number): string {
  const formatted = formatPoints(amount);
  return amount > 0 ? `+${formatted}` : formatted;
}

/** Last awarded amount as a field placeholder: "+5", "+2,5", "-3", "-0,5". */
export function formatAwardedPlaceholder(amount: number): string {
  return formatSignedPoints(amount);
}

const transactionDateFormat = new Intl.DateTimeFormat('pl-PL', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** "01.12.2026, 14:30" in the browser's time zone; an unparsable value is returned as is. */
export function formatTransactionDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : transactionDateFormat.format(date);
}

/** The API lists transactions oldest first; the history shows the newest on top. */
export function newestFirst<T extends { createdAt: string }>(transactions: readonly T[]): T[] {
  return [...transactions]
    .reverse()
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || 0);
}

/**
 * Prefills the award dialog from an inline draft: a valid amount is normalized,
 * otherwise the raw text is kept so incomplete or invalid input can still show.
 */
export function prefillAwardAmountInput(raw: string): string {
  const parsed = parseAwardAmountInput(raw);
  return parsed.ok ? formatPoints(parsed.value) : raw;
}

export const MAX_AMOUNT_INTEGER_DIGITS = 4;
export const MAX_AMOUNT_FRACTION_DIGITS = 2;

/** Keeps an amount within ±MAX_AWARD_AMOUNT (the UI limit). */
export function clampAwardAmount(value: number): number {
  return Math.min(MAX_AWARD_AMOUNT, Math.max(-MAX_AWARD_AMOUNT, value));
}

/** Adds or subtracts one 0,5 step without floating-point drift, within the UI limit. */
export function addPointStep(value: number, direction: 1 | -1): number {
  const hundredths = Math.round(value * 100);
  const stepHundredths = Math.round(POINT_STEP * 100);
  return clampAwardAmount((hundredths + direction * stepHundredths) / 100);
}

/** Amount the API accepts: non-zero, below the limit, at most two decimal places. */
export function isAwardableAmount(value: number): boolean {
  if (!Number.isFinite(value) || Math.abs(value) > MAX_AWARD_AMOUNT) return false;
  const cents = Math.round(value * 100);
  return cents !== 0 && cents / 100 === value;
}

export type AwardAmountParseFailure =
  'empty' | 'incomplete' | 'invalid' | 'zero' | 'decimals' | 'range';

export type AwardAmountParseResult =
  { ok: true; value: number } | { ok: false; reason: AwardAmountParseFailure };

/** Parses a typed amount: integers, negatives, and ',' or '.' as the decimal separator. */
export function parseAwardAmountInput(raw: string): AwardAmountParseResult {
  const trimmed = raw.trim().replace(/[\s\u00A0\u202F]/g, '');
  if (trimmed === '') return { ok: false, reason: 'empty' };
  if (INCOMPLETE_AMOUNT.has(trimmed)) return { ok: false, reason: 'incomplete' };

  if (!/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(trimmed)) {
    return { ok: false, reason: 'invalid' };
  }
  if (/[.,]$/.test(trimmed)) return { ok: false, reason: 'incomplete' };

  const separators = trimmed.match(/[.,]/g) ?? [];
  if (separators.length > 1) return { ok: false, reason: 'invalid' };

  const decimalPart = separators.length === 1 ? trimmed.split(/[.,]/, 2)[1] : '';
  if (decimalPart.length > 2) return { ok: false, reason: 'decimals' };

  const value = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(value)) return { ok: false, reason: 'invalid' };
  if (Math.abs(value) > MAX_AWARD_AMOUNT) return { ok: false, reason: 'range' };

  const cents = Math.round(value * 100);
  if (cents === 0) return { ok: false, reason: 'zero' };

  return { ok: true, value: cents / 100 };
}

const AMOUNT_INPUT_CHARS = /^[+-]?[\d\s\u00A0\u202F]*([.,][\d\s\u00A0\u202F]*)?$/;

/**
 * Whether the field may show this text: empty or in-progress values, digits, one leading
 * plus or minus, one decimal separator, and spaces, within 4 integer and 2 fraction digits,
 * and |amount| ≤ 9999,99.
 */
export function isAllowedAwardAmountInput(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed === '') return true;
  if (!AMOUNT_INPUT_CHARS.test(trimmed)) return false;

  const compact = trimmed.replace(/[\s\u00A0\u202F]/g, '');
  if (INCOMPLETE_AMOUNT.has(compact)) return true;

  const signless = compact.startsWith('+') || compact.startsWith('-') ? compact.slice(1) : compact;
  const separator = signless.search(/[.,]/);
  const integerPart = separator === -1 ? signless : signless.slice(0, separator);
  const fractionPart = separator === -1 ? '' : signless.slice(separator + 1);
  if (
    integerPart.length > MAX_AMOUNT_INTEGER_DIGITS ||
    fractionPart.length > MAX_AMOUNT_FRACTION_DIGITS
  ) {
    return false;
  }
  if (/[.,]$/.test(compact)) return true;
  const value = Number(compact.replace(',', '.'));
  return Number.isFinite(value) && Math.abs(value) <= MAX_AWARD_AMOUNT;
}

export type AwardAmountInputRejection = 'decimals' | 'range' | 'invalid';

export const AWARD_AMOUNT_LIMIT_HINT = 'Maksymalnie 9999,99 pkt.';
export const AWARD_AMOUNT_DECIMALS_HINT = 'Maksymalnie dwa miejsca po przecinku.';
export const AWARD_AMOUNT_INVALID_HINT = 'Podaj prawidłową liczbę punktów.';

/** Why a typed or pasted string was rejected, or null if it is allowed. */
export function awardAmountInputRejection(raw: string): AwardAmountInputRejection | null {
  if (isAllowedAwardAmountInput(raw)) return null;
  const trimmed = raw.trim();
  if (!AMOUNT_INPUT_CHARS.test(trimmed)) return 'invalid';

  const compact = trimmed.replace(/[\s\u00A0\u202F]/g, '');
  const signless = compact.startsWith('+') || compact.startsWith('-') ? compact.slice(1) : compact;
  const separator = signless.search(/[.,]/);
  const fractionPart = separator === -1 ? '' : signless.slice(separator + 1);
  if (fractionPart.length > MAX_AMOUNT_FRACTION_DIGITS) return 'decimals';
  return 'range';
}

export function awardAmountLimitMessage(reason: AwardAmountInputRejection): string {
  if (reason === 'decimals') return AWARD_AMOUNT_DECIMALS_HINT;
  if (reason === 'invalid') return AWARD_AMOUNT_INVALID_HINT;
  return AWARD_AMOUNT_LIMIT_HINT;
}

/** Inline message for a typed amount; only zero still surfaces as a persistent error. */
export function awardAmountFieldError(raw: string): string | null {
  const result = parseAwardAmountInput(raw);
  return !result.ok && result.reason === 'zero' ? 'Wartość nie może być zerowa.' : null;
}

/** Number the +/- stepper starts from for the current field text. */
export function awardAmountStepperBase(raw: string): number {
  const parsed = parseAwardAmountInput(raw);
  if (parsed.ok) return parsed.value;
  if (parsed.reason === 'empty' || parsed.reason === 'zero') return 0;
  const loose = Number(
    raw
      .trim()
      .replace(/[\s\u00A0\u202F]/g, '')
      .replace(',', '.'),
  );
  return Number.isFinite(loose) ? loose : 0;
}

/** Toast after a successful award, e.g. "Przyznano 1,5 pkt studentowi s512345". */
export function awardSuccessToast(amount: number, login: string): string {
  return `Przyznano ${formatPoints(amount)} pkt studentowi ${login}`;
}
