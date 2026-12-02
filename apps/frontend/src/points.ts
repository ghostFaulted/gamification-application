/** Step, presets, limits and display format for manual point awards. */

export const POINT_STEP = 0.25;

export const POINT_PRESETS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5] as const;

export const COMMENT_MAX_LENGTH = 500;

/**
 * Same as MAX_POINTS_AMOUNT_ABS in the backend (apps/backend/src/groups/groups.validation.ts):
 * numeric(10, 2) allows up to 8 digits before the decimal point, and the API rejects
 * |amount| >= 100 000 000 (exclusive limit).
 */
export const MAX_POINTS_AMOUNT_ABS = 100_000_000;

/** Largest step-aligned amount the API accepts: 99 999 999,75 (or its negative). */
export const MAX_AWARD_AMOUNT = MAX_POINTS_AMOUNT_ABS - POINT_STEP;

const pointsFormat = new Intl.NumberFormat('pl-PL', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** 12 → "12", 12.5 → "12,5", 1.25 → "1,25". */
export function formatPoints(value: number): string {
  return pointsFormat.format(value);
}

/** Keeps an amount within ±MAX_AWARD_AMOUNT (the backend limit). */
export function clampAwardAmount(value: number): number {
  return Math.min(MAX_AWARD_AMOUNT, Math.max(-MAX_AWARD_AMOUNT, value));
}

/** Adds or subtracts one 0,25 step without floating-point drift, within the backend limit. */
export function addPointStep(value: number, direction: 1 | -1): number {
  return clampAwardAmount((Math.round(value / POINT_STEP) + direction) * POINT_STEP);
}

/** Amount the API accepts: non-zero, below the limit, at most two decimal places. */
export function isAwardableAmount(value: number): boolean {
  if (!Number.isFinite(value) || Math.abs(value) >= MAX_POINTS_AMOUNT_ABS) return false;
  const cents = Math.round(value * 100);
  return cents !== 0 && cents / 100 === value;
}

/** Toast after a successful award, e.g. "Przyznano 1,5 pkt studentowi s512345". */
export function awardSuccessToast(amount: number, login: string): string {
  return `Przyznano ${formatPoints(amount)} pkt studentowi ${login}`;
}
