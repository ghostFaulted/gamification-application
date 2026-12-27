import {
  MAX_ACTIVITY_AWARD_OVERRIDE_POINTS,
  type BulkActivityAwardReport,
  type GroupActivityDto,
} from '@gamification/shared';
import { formatActivityPoints } from './activityForm';

export type OverridePointsParseResult =
  { ok: true; value: number } | { ok: false; message: string };

/**
 * Parses typed award points (SCRUM-145/157) with the backend rules for overridePoints:
 * 0..MAX_ACTIVITY_AWARD_OVERRIDE_POINTS, at most 2 decimal places; ',' or '.' as separator.
 * Unlike base activity points, 0 is allowed.
 */
export function parseOverridePoints(raw: string): OverridePointsParseResult {
  const text = raw.trim().replace(/[\s\u00A0\u202F]/g, '');
  if (text === '') return { ok: false, message: 'Podaj liczbę punktów.' };
  if (!/^\d+(?:[.,]\d+)?$|^[.,]\d+$/.test(text)) {
    return { ok: false, message: 'Podaj liczbę punktów, np. 5 lub 2,5.' };
  }
  const decimals = text.split(/[.,]/)[1] ?? '';
  if (decimals.length > 2) {
    return { ok: false, message: 'Liczba punktów może mieć maksymalnie 2 miejsca po przecinku.' };
  }
  const value = Math.round(Number(text.replace(',', '.')) * 100) / 100;
  if (value > MAX_ACTIVITY_AWARD_OVERRIDE_POINTS) {
    return {
      ok: false,
      message:
        'Liczba punktów nie może być większa niż ' +
        MAX_ACTIVITY_AWARD_OVERRIDE_POINTS.toLocaleString('pl-PL') +
        '.',
    };
  }
  return { ok: true, value };
}

/** Value put into the grading field when the dialog opens: the base points, or '' for a badge. */
export function defaultAwardPointsText(activity: GroupActivityDto): string {
  return activity.rewardType === 'points' && activity.points !== null
    ? formatActivityPoints(activity.points)
    : '';
}

/**
 * overridePoints to send for a points activity: null when the typed value equals the base
 * points (the award keeps following the activity's points), otherwise the typed number.
 */
export function overridePointsToSend(value: number, activity: GroupActivityDto): number | null {
  return activity.points !== null && value === activity.points ? null : value;
}

/** "10 pkt" / "2,5 pkt" for points, "Odznaka: X" for badges. */
export function awardValueLabel(
  activity: Pick<GroupActivityDto, 'rewardType' | 'badgeName'>,
  effectivePoints: number | null,
): string {
  if (activity.rewardType === 'badge') return 'Odznaka: ' + (activity.badgeName ?? '');
  return formatActivityPoints(effectivePoints ?? 0) + ' pkt';
}

/** Polish summary of a bulk award response, one line per non-empty group of students. */
export function bulkAwardSummary(
  report: BulkActivityAwardReport,
  rewardType: GroupActivityDto['rewardType'],
): string[] {
  const lines: string[] = [];
  lines.push('Przyznano nagrodę: ' + report.awardedLogins.length + '.');
  if (report.updatedLogins.length > 0) {
    lines.push(
      'Nadpisano istniejące nagrody (' +
        report.updatedLogins.length +
        '): ' +
        report.updatedLogins.join(', ') +
        '.',
    );
  }
  if (report.alreadyAwardedLogins.length > 0) {
    lines.push(
      'Już mieli nagrodę, bez zmian (' +
        report.alreadyAwardedLogins.length +
        '): ' +
        report.alreadyAwardedLogins.join(', ') +
        '.' +
        (rewardType === 'points'
          ? ' Zaznacz „Nadpisz istniejące oceny”, aby zmienić ich ocenę.'
          : ''),
    );
  }
  if (report.notInGroupLogins.length > 0) {
    lines.push(
      'Nie należą już do grupy (' +
        report.notInGroupLogins.length +
        '): ' +
        report.notInGroupLogins.join(', ') +
        '.',
    );
  }
  return lines;
}

/** True when the bulk award skipped at least one student. */
export function bulkAwardSkipped(report: BulkActivityAwardReport): boolean {
  return report.alreadyAwardedLogins.length > 0 || report.notInGroupLogins.length > 0;
}
