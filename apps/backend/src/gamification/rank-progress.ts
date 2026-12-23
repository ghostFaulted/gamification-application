export interface RankProgressInput {
  name: string;
  minPoints: number;
  didacticDescription: string | null;
}

export interface ResolvedRankProgress {
  currentRank: RankProgressInput | null;
  nextRank: RankProgressInput | null;
  pointsToNextRank: number | null;
}

export interface LeaderboardMemberInput {
  studentId: string;
  assignedAt: Date;
  displayNumber: number;
  nickname: string | null;
  avatarId: string | null;
  pointsTotal: number;
}

function byMinPoints(a: RankProgressInput, b: RankProgressInput): number {
  return a.minPoints - b.minPoints || a.name.localeCompare(b.name);
}

function roundPoints(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Highest rank whose threshold is already reached, and the following rank if any. */
export function resolveRankProgress(
  pointsTotal: number,
  ranks: readonly RankProgressInput[],
): ResolvedRankProgress {
  const sorted = [...ranks].sort(byMinPoints);
  let currentRank: RankProgressInput | null = null;
  let nextRank: RankProgressInput | null = null;

  for (const rank of sorted) {
    if (rank.minPoints <= pointsTotal) {
      currentRank = rank;
    } else {
      nextRank = rank;
      break;
    }
  }

  return {
    currentRank,
    nextRank,
    pointsToNextRank: nextRank ? roundPoints(nextRank.minPoints - pointsTotal) : null,
  };
}

export function studentDisplayName(nickname: string | null, displayNumber: number): string {
  const trimmed = nickname?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : `Student #${displayNumber}`;
}

/** pointsTotal desc; ties keep assignment order so the ranking stays deterministic. */
export function compareLeaderboardMembers(
  a: LeaderboardMemberInput,
  b: LeaderboardMemberInput,
): number {
  return (
    b.pointsTotal - a.pointsTotal ||
    a.assignedAt.getTime() - b.assignedAt.getTime() ||
    a.studentId.localeCompare(b.studentId)
  );
}
