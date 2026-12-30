import type { GroupRankProgressDto, StudentGroupProgressDto } from '@gamification/shared';

export type RankStatus = 'reached' | 'current' | 'next' | 'locked';

/** Status of one rank for the student; minPoints is unique within a group, so it identifies it. */
export function rankStatus(
  rank: GroupRankProgressDto,
  progress: Pick<StudentGroupProgressDto, 'pointsTotal' | 'currentRank' | 'nextRank'>,
): RankStatus {
  if (rank.minPoints === progress.currentRank?.minPoints) return 'current';
  if (rank.minPoints === progress.nextRank?.minPoints) return 'next';
  return rank.minPoints <= progress.pointsTotal ? 'reached' : 'locked';
}

/** The stretch of points the progress bar covers, and how much of it is done (0–100). */
export interface RankProgressRange {
  from: number;
  to: number;
  percent: number;
}

/**
 * Progress from the current rank's threshold (0 without a rank) to the next one; null when there
 * is no next rank. The points total can be negative, which counts as 0%.
 */
export function rankProgressRange(
  progress: Pick<StudentGroupProgressDto, 'pointsTotal' | 'currentRank' | 'nextRank'>,
): RankProgressRange | null {
  if (!progress.nextRank) return null;
  const from = progress.currentRank?.minPoints ?? 0;
  const to = progress.nextRank.minPoints;
  // A first rank at 0 pkt is still ahead of a student with a negative total: from equals to.
  // Whole hundredths keep float errors out: 29 of 100 pkt is 29%, not 28.999…%.
  const done = toHundredths(progress.pointsTotal) - toHundredths(from);
  const percent = to > from ? (done * 100) / (toHundredths(to) - toHundredths(from)) : 0;
  return { from, to, percent: Math.min(100, Math.max(0, percent)) };
}

/** Points have at most two decimal places. */
function toHundredths(points: number): number {
  return Math.round(points * 100);
}
