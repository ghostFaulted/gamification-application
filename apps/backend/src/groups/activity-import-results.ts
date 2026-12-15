import type { ActivityRewardType } from '@gamification/shared';
import { MAX_ACTIVITY_AWARD_OVERRIDE_POINTS } from '@gamification/shared';
import type { ActivityImportRow } from './activity-csv-parser.service';

/** A row that should get an award. */
export interface ActivityImportAward {
  row: number;
  login: string;
  /**
   * Points written in the file for a 'points' activity (compared with the base points when
   * the award is stored); null for a badge.
   */
  points: number | null;
}

export interface ActivityImportResultError {
  row: number;
  login: string;
  reason: string;
}

export interface InterpretedActivityResults {
  awards: ActivityImportAward[];
  /** Rows without a result (e.g. empty, "-", "nie"): nothing is awarded, not an error. */
  skipped: number;
  errors: ActivityImportResultError[];
}

const POINTS_SKIPPED = new Set(['', '-', '-0', '-0.0', '-0.00', '-0,0', '-0,00']);
const BADGE_POSITIVE = new Set(['1', 'tak', 'yes', 'true', 'x', '+', 'zal', 'ok']);
const BADGE_SKIPPED = new Set(['', '-', '0', 'nie', 'false']);

/** Polish diacritics-insensitive, case-insensitive badge marker ("ZAL" -> "zal", "ZAL." stays). */
function normalizeMarker(value: string): string {
  return value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');
}

type PointsResult =
  { kind: 'skip' } | { kind: 'points'; value: number } | { kind: 'invalid'; reason: string };

/**
 * Points accept "," or "." as the decimal separator: 0..99 999 999,99, at most 2 decimals.
 * Empty, "-" and "-0" mean no result (skipped); other negative values are invalid.
 */
export function interpretPointsResult(raw: string): PointsResult {
  const text = raw.trim();
  if (POINTS_SKIPPED.has(text) || /^-0([.,]0{1,2})?$/.test(text)) return { kind: 'skip' };
  if (!/^\d+([.,]\d+)?$|^[.,]\d+$/.test(text)) {
    return {
      kind: 'invalid',
      reason: text.startsWith('-') ? 'Result is negative' : 'Result is not a number of points',
    };
  }
  const decimals = text.split(/[.,]/)[1] ?? '';
  if (decimals.length > 2) {
    return { kind: 'invalid', reason: 'Result has more than 2 decimal places' };
  }
  const value = Math.round(Number(text.replace(',', '.')) * 100) / 100;
  if (value > MAX_ACTIVITY_AWARD_OVERRIDE_POINTS) {
    return {
      kind: 'invalid',
      reason: `Result exceeds ${MAX_ACTIVITY_AWARD_OVERRIDE_POINTS}`,
    };
  }
  return { kind: 'points', value };
}

export type BadgeResult = 'award' | 'skip' | 'invalid';

export function interpretBadgeResult(raw: string): BadgeResult {
  const marker = normalizeMarker(raw);
  if (BADGE_POSITIVE.has(marker)) return 'award';
  if (BADGE_SKIPPED.has(marker)) return 'skip';
  return 'invalid';
}

/**
 * Applies the result rules of the activity type (SCRUM-133) to rows with a valid student.
 * A student listed more than once keeps the first row that is not skipped; later rows of the
 * same student are reported as duplicates.
 */
export function interpretActivityResults(
  rows: readonly ActivityImportRow[],
  rewardType: ActivityRewardType,
): InterpretedActivityResults {
  const awards: ActivityImportAward[] = [];
  const errors: ActivityImportResultError[] = [];
  const seen = new Map<string, number>();
  let skipped = 0;

  for (const { row, login, result } of rows) {
    let award: ActivityImportAward;
    if (rewardType === 'points') {
      const parsed = interpretPointsResult(result);
      if (parsed.kind === 'invalid') {
        errors.push({ row, login, reason: parsed.reason });
        continue;
      }
      if (parsed.kind === 'skip') {
        skipped += 1;
        continue;
      }
      award = { row, login, points: parsed.value };
    } else {
      const parsed = interpretBadgeResult(result);
      if (parsed === 'invalid') {
        errors.push({ row, login, reason: `Unknown badge result "${result}"` });
        continue;
      }
      if (parsed === 'skip') {
        skipped += 1;
        continue;
      }
      award = { row, login, points: null };
    }

    const firstRow = seen.get(login);
    if (firstRow !== undefined) {
      errors.push({ row, login, reason: `Duplicate student in file (first in row ${firstRow})` });
      continue;
    }
    seen.set(login, row);
    awards.push(award);
  }

  return { awards, skipped, errors };
}
