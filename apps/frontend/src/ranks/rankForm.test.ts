// @vitest-environment jsdom
import type { GroupRankDto } from '@gamification/shared';
import { describe, expect, it } from 'vitest';
import {
  changedRankFields,
  parseMinPoints,
  parseRankForm,
  rankFormValues,
  sortRanks,
} from './rankForm';

const rank: GroupRankDto = {
  id: 'r1',
  groupId: 'g1',
  name: 'Odkrywca',
  minPoints: 12.5,
  didacticDescription: null,
  createdAt: '2026-12-14T10:00:00.000Z',
  updatedAt: '2026-12-14T10:00:00.000Z',
};

describe('parseMinPoints', () => {
  it.each([
    ['0', 0],
    ['50', 50],
    [' 12,5 ', 12.5],
    ['1 000.25', 1000.25],
    ['99999999.99', 99_999_999.99],
  ])('accepts %j', (raw, value) => {
    expect(parseMinPoints(raw)).toEqual({ ok: true, value });
  });

  it.each([
    ['', 'Podaj próg'],
    ['abc', 'Podaj liczbę'],
    ['1e3', 'Podaj liczbę'],
    ['-1', 'ujemny'],
    ['1,234', '2 miejsca'],
    ['100000000', 'mniejszy niż'],
  ])('rejects %j', (raw, message) => {
    expect(parseMinPoints(raw)).toEqual({ ok: false, message: expect.stringContaining(message) });
  });
});

describe('parseRankForm', () => {
  it('trims texts and sends an empty description as null', () => {
    expect(
      parseRankForm({ name: ' Mistrz ', minPoints: '100', didacticDescription: '  ' }),
    ).toEqual({ ok: true, body: { name: 'Mistrz', minPoints: 100, didacticDescription: null } });
  });

  it('accepts the length limits and rejects longer texts', () => {
    const atLimit = {
      name: 'n'.repeat(120),
      minPoints: '0',
      didacticDescription: 'd'.repeat(1000),
    };
    expect(parseRankForm(atLimit).ok).toBe(true);
    expect(
      parseRankForm({
        ...atLimit,
        name: atLimit.name + 'n',
        didacticDescription: atLimit.didacticDescription + 'd',
      }),
    ).toEqual({
      ok: false,
      errors: {
        name: 'Nazwa może mieć maksymalnie 120 znaków.',
        didacticDescription: 'Opis może mieć maksymalnie 1000 znaków.',
      },
    });
  });
});

describe('changedRankFields', () => {
  it('is empty for an untouched form and contains only changed fields', () => {
    const parsed = parseRankForm(rankFormValues(rank));
    if (!parsed.ok) throw new Error('expected a valid form');
    expect(changedRankFields(parsed.body, rank)).toEqual({});
    expect(changedRankFields({ ...parsed.body, minPoints: 0 }, rank)).toEqual({ minPoints: 0 });
    expect(changedRankFields(parsed.body, { ...rank, didacticDescription: 'x' })).toEqual({
      didacticDescription: null,
    });
  });
});

it('sortRanks orders numerically by minPoints without changing the input', () => {
  const input = [100, 9, 20].map((minPoints) => ({ ...rank, minPoints }));
  expect(sortRanks(input).map((item) => item.minPoints)).toEqual([9, 20, 100]);
  expect(input[0].minPoints).toBe(100);
});
