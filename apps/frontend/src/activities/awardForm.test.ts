// @vitest-environment jsdom
import type { GroupActivityDto } from '@gamification/shared';
import { describe, expect, it } from 'vitest';
import {
  awardValueLabel,
  bulkAwardSkipped,
  bulkAwardSummary,
  defaultAwardPointsText,
  overridePointsToSend,
  parseOverridePoints,
} from './awardForm';

const activity: GroupActivityDto = {
  id: 'a1',
  groupId: 'g1',
  name: 'Kolokwium',
  description: null,
  rewardType: 'points',
  points: 10,
  badgeName: null,
  awardCount: 0,
  createdAt: '2026-12-14T10:00:00.000Z',
  updatedAt: '2026-12-14T10:00:00.000Z',
};

const badge: GroupActivityDto = {
  ...activity,
  rewardType: 'badge',
  points: null,
  badgeName: 'Pionier',
};

describe('parseOverridePoints', () => {
  it('accepts integers, comma and dot decimals, and zero', () => {
    expect(parseOverridePoints('5')).toEqual({ ok: true, value: 5 });
    expect(parseOverridePoints('2,5')).toEqual({ ok: true, value: 2.5 });
    expect(parseOverridePoints('2.25')).toEqual({ ok: true, value: 2.25 });
    expect(parseOverridePoints(' 7 ')).toEqual({ ok: true, value: 7 });
    expect(parseOverridePoints(',5')).toEqual({ ok: true, value: 0.5 });
    expect(parseOverridePoints('0')).toEqual({ ok: true, value: 0 });
  });

  it('rejects empty, negative, non-numeric, too precise and too large values', () => {
    expect(parseOverridePoints('')).toEqual({ ok: false, message: 'Podaj liczbę punktów.' });
    for (const raw of ['-1', 'abc', '1e3', '1,2,3']) {
      expect(parseOverridePoints(raw).ok).toBe(false);
    }
    expect(parseOverridePoints('1,234')).toEqual({
      ok: false,
      message: 'Liczba punktów może mieć maksymalnie 2 miejsca po przecinku.',
    });
    expect(parseOverridePoints('100000000').ok).toBe(false);
    expect(parseOverridePoints('99999999,99')).toEqual({ ok: true, value: 99999999.99 });
  });
});

describe('defaultAwardPointsText and overridePointsToSend', () => {
  it('prefills the base points with a comma decimal, and nothing for a badge', () => {
    expect(defaultAwardPointsText(activity)).toBe('10');
    expect(defaultAwardPointsText({ ...activity, points: 2.5 })).toBe('2,5');
    expect(defaultAwardPointsText(badge)).toBe('');
  });

  it('sends null when the value equals the base points, otherwise the number', () => {
    expect(overridePointsToSend(10, activity)).toBeNull();
    expect(overridePointsToSend(2.5, activity)).toBe(2.5);
    expect(overridePointsToSend(0, activity)).toBe(0);
    const parsed = parseOverridePoints('10,0');
    expect(parsed.ok && overridePointsToSend(parsed.value, activity)).toBeNull();
  });
});

describe('awardValueLabel', () => {
  it('formats points with a comma and badges by name', () => {
    expect(awardValueLabel(activity, 7.5)).toBe('7,5 pkt');
    expect(awardValueLabel(activity, null)).toBe('0 pkt');
    expect(awardValueLabel(badge, null)).toBe('Odznaka: Pionier');
  });
});

describe('bulkAwardSummary', () => {
  it('lists only non-empty groups and detects skipped students', () => {
    const allOk = {
      awardedLogins: ['anna', 'celina'],
      updatedLogins: [],
      alreadyAwardedLogins: [],
      notInGroupLogins: [],
    };
    expect(bulkAwardSummary(allOk, 'points')).toEqual(['Przyznano nagrodę: 2.']);
    expect(bulkAwardSkipped(allOk)).toBe(false);

    const mixed = {
      awardedLogins: ['anna'],
      updatedLogins: ['ola'],
      alreadyAwardedLogins: ['bartek'],
      notInGroupLogins: ['celina'],
    };
    const lines = bulkAwardSummary(mixed, 'points');
    expect(lines).toHaveLength(4);
    expect(lines[1]).toBe('Nadpisano istniejące nagrody (1): ola.');
    expect(lines[2]).toContain('Już mieli nagrodę, bez zmian (1): bartek.');
    expect(lines[2]).toContain('Zaznacz „Nadpisz istniejące oceny”');
    expect(lines[3]).toBe('Nie należą już do grupy (1): celina.');
    expect(bulkAwardSkipped(mixed)).toBe(true);
  });

  it('reports existing badges without suggesting that they can be overwritten', () => {
    expect(
      bulkAwardSummary(
        {
          awardedLogins: [],
          updatedLogins: [],
          alreadyAwardedLogins: ['bartek'],
          notInGroupLogins: [],
        },
        'badge',
      ),
    ).toEqual(['Przyznano nagrodę: 0.', 'Już mieli nagrodę, bez zmian (1): bartek.']);
  });
});
