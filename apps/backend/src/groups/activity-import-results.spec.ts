import {
  interpretActivityResults,
  interpretBadgeResult,
  interpretPointsResult,
} from './activity-import-results';

describe('activity import result rules (SCRUM-133)', () => {
  describe('points', () => {
    it.each(['', '-', '-0', '-0,00', '-0.0'])('skips %j', (value) => {
      expect(interpretPointsResult(value)).toEqual({ kind: 'skip' });
    });

    it.each([
      ['5', 5],
      ['2,5', 2.5],
      ['2.25', 2.25],
      [',5', 0.5],
      [' 10 ', 10],
      ['0', 0],
    ])('reads %j as %d', (value, expected) => {
      expect(interpretPointsResult(value)).toEqual({ kind: 'points', value: expected });
    });

    it.each([
      ['-3', 'Result is negative'],
      ['abc', 'Result is not a number of points'],
      ['1.234', 'Result has more than 2 decimal places'],
      ['1,2.3', 'Result is not a number of points'],
      ['100000000', 'Result exceeds'],
    ])('rejects %j', (value, reason) => {
      const parsed = interpretPointsResult(value);
      expect(parsed.kind).toBe('invalid');
      expect(parsed).toMatchObject({ reason: expect.stringContaining(reason) });
    });
  });

  describe('badge', () => {
    it.each(['1', 'tak', 'TAK', 'yes', 'true', 'x', 'X', '+', 'zal', 'ok', ' zal '])(
      'awards for %j',
      (value) => expect(interpretBadgeResult(value)).toBe('award'),
    );
    it.each(['', '-', '0', 'nie', 'NIE', 'false'])('skips %j', (value) =>
      expect(interpretBadgeResult(value)).toBe('skip'),
    );
    it.each(['2', 'może', 'tak!'])('rejects %j', (value) =>
      expect(interpretBadgeResult(value)).toBe('invalid'),
    );
  });

  it('keeps the first non-skipped row of a repeated student and reports later ones', () => {
    const result = interpretActivityResults(
      [
        { row: 2, login: 's1', result: '-' },
        { row: 3, login: 's1', result: '4' },
        { row: 4, login: 's2', result: 'x1' },
        { row: 5, login: 's1', result: '9' },
        { row: 6, login: 's3', result: '' },
      ],
      'points',
    );
    expect(result).toEqual({
      awards: [{ row: 3, login: 's1', points: 4 }],
      skipped: 2,
      errors: [
        { row: 4, login: 's2', reason: 'Result is not a number of points' },
        { row: 5, login: 's1', reason: 'Duplicate student in file (first in row 3)' },
      ],
    });
  });
});
