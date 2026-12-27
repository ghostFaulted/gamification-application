import { describe, expect, it } from 'vitest';
import { rankProgressRange, rankStatus } from './studentGroupProgress';

const rank = (minPoints: number) => ({
  name: `od ${minPoints}`,
  minPoints,
  didacticDescription: null,
});

describe('rankProgressRange', () => {
  it.each([
    ['between two ranks', 75, rank(50), rank(100), { from: 50, to: 100, percent: 50 }],
    ['without a rank yet, from 0', 5, null, rank(20), { from: 0, to: 20, percent: 25 }],
    ['right at a threshold', 50, rank(50), rank(100), { from: 50, to: 100, percent: 0 }],
    ['without a float error', 29, rank(0), rank(100), { from: 0, to: 100, percent: 29 }],
    ['with decimals', 0.15, rank(0.1), rank(0.2), { from: 0.1, to: 0.2, percent: 50 }],
    ['with a negative total', -5, null, rank(20), { from: 0, to: 20, percent: 0 }],
    ['below a first rank at 0', -5, null, rank(0), { from: 0, to: 0, percent: 0 }],
  ])('%s', (_case, pointsTotal, currentRank, nextRank, expected) => {
    expect(rankProgressRange({ pointsTotal, currentRank, nextRank })).toEqual(expected);
  });

  it('is null when there is no next rank', () => {
    expect(
      rankProgressRange({ pointsTotal: 120, currentRank: rank(100), nextRank: null }),
    ).toBeNull();
  });
});

describe('rankStatus', () => {
  it('tells reached, current, next and locked ranks apart', () => {
    const progress = { pointsTotal: 60, currentRank: rank(50), nextRank: rank(100) };
    expect([0, 50, 100, 200].map((points) => rankStatus(rank(points), progress))).toEqual([
      'reached',
      'current',
      'next',
      'locked',
    ]);
  });
});
