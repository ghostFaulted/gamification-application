import {
  compareLeaderboardMembers,
  resolveRankProgress,
  studentDisplayName,
} from './rank-progress';

const RANKS = [
  { name: 'Mistrz', minPoints: 50, didacticDescription: 'Szczyt' },
  { name: 'Start', minPoints: 0, didacticDescription: null },
  { name: 'Adept', minPoints: 20, didacticDescription: 'Środek' },
];

describe('rank-progress', () => {
  it('picks the current and next rank from pointsTotal', () => {
    expect(resolveRankProgress(0, RANKS)).toEqual({
      currentRank: RANKS[1],
      nextRank: RANKS[2],
      pointsToNextRank: 20,
    });
    expect(resolveRankProgress(20, RANKS)).toEqual({
      currentRank: RANKS[2],
      nextRank: RANKS[0],
      pointsToNextRank: 30,
    });
    expect(resolveRankProgress(50, RANKS)).toEqual({
      currentRank: RANKS[0],
      nextRank: null,
      pointsToNextRank: null,
    });
  });

  it('returns no current rank when the student is below every threshold', () => {
    expect(
      resolveRankProgress(4, [{ name: 'Adept', minPoints: 10, didacticDescription: null }]),
    ).toEqual({
      currentRank: null,
      nextRank: { name: 'Adept', minPoints: 10, didacticDescription: null },
      pointsToNextRank: 6,
    });
  });

  it('masks a missing nickname as Student #N', () => {
    expect(studentDisplayName('AlaKot', 2)).toBe('AlaKot');
    expect(studentDisplayName(null, 3)).toBe('Student #3');
    expect(studentDisplayName('   ', 1)).toBe('Student #1');
  });

  it('orders the leaderboard by points, then by assignment order', () => {
    const early = {
      studentId: 'a',
      assignedAt: new Date('2026-01-01T00:00:00.000Z'),
      displayNumber: 1,
      nickname: null,
      avatarId: null,
      pointsTotal: 10,
    };
    const late = {
      ...early,
      studentId: 'b',
      assignedAt: new Date('2026-01-02T00:00:00.000Z'),
      displayNumber: 2,
    };
    const leader = { ...late, studentId: 'c', pointsTotal: 12 };

    expect(
      [early, late, leader].sort(compareLeaderboardMembers).map((row) => row.studentId),
    ).toEqual(['c', 'a', 'b']);
  });

  it('keeps assignment order when tied timestamps differ only below one millisecond', () => {
    const sameMillisecond = new Date('2026-01-01T00:00:00.123Z');
    const earlierDespiteLargerId = {
      studentId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      assignedAt: sameMillisecond,
      displayNumber: 1,
      nickname: null,
      avatarId: null,
      pointsTotal: 10,
    };
    const laterDespiteSmallerId = {
      studentId: '00000000-0000-4000-8000-000000000000',
      assignedAt: sameMillisecond,
      displayNumber: 2,
      nickname: null,
      avatarId: null,
      pointsTotal: 10,
    };

    expect(
      [laterDespiteSmallerId, earlierDespiteLargerId]
        .sort(compareLeaderboardMembers)
        .map((row) => row.studentId),
    ).toEqual([earlierDespiteLargerId.studentId, laterDespiteSmallerId.studentId]);
  });
});
