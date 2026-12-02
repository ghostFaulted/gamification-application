import { describe, expect, it } from 'vitest';
import {
  MAX_AWARD_AMOUNT,
  MAX_POINTS_AMOUNT_ABS,
  addPointStep,
  awardSuccessToast,
  clampAwardAmount,
  formatPoints,
  isAwardableAmount,
} from './points';

describe('formatPoints', () => {
  it('uses a comma only when the value is fractional, with at most two decimals', () => {
    expect(formatPoints(12)).toBe('12');
    expect(formatPoints(12.5)).toBe('12,5');
    expect(formatPoints(1.25)).toBe('1,25');
    expect(formatPoints(0)).toBe('0');
    expect(formatPoints(-1.5)).toBe('-1,5');
  });
});

describe('addPointStep', () => {
  it('steps by 0,25 from 0, including below zero', () => {
    expect(addPointStep(0, 1)).toBe(0.25);
    expect(addPointStep(0.25, 1)).toBe(0.5);
    expect(addPointStep(0.75, 1)).toBe(1);
    expect(addPointStep(0, -1)).toBe(-0.25);
    expect(addPointStep(-0.25, -1)).toBe(-0.5);
    expect(addPointStep(-0.25, 1)).toBe(0);
  });
});

describe('isAwardableAmount', () => {
  it('rejects zero and values with more than two decimals', () => {
    expect(isAwardableAmount(0)).toBe(false);
    expect(isAwardableAmount(0.001)).toBe(false);
    expect(isAwardableAmount(1)).toBe(true);
    expect(isAwardableAmount(1.25)).toBe(true);
    expect(isAwardableAmount(-0.5)).toBe(true);
  });
});

describe('awardSuccessToast', () => {
  it('formats the awarded amount in Polish', () => {
    expect(awardSuccessToast(1.5, 's512345')).toBe('Przyznano 1,5 pkt studentowi s512345');
    expect(awardSuccessToast(1, 's500001')).toBe('Przyznano 1 pkt studentowi s500001');
  });
});

describe('backend amount limit', () => {
  it('matches the backend: |amount| must stay below 100 000 000', () => {
    expect(MAX_POINTS_AMOUNT_ABS).toBe(100_000_000);
    expect(MAX_AWARD_AMOUNT).toBe(99_999_999.75);
    expect(isAwardableAmount(MAX_AWARD_AMOUNT)).toBe(true);
    expect(isAwardableAmount(-MAX_AWARD_AMOUNT)).toBe(true);
    expect(isAwardableAmount(100_000_000)).toBe(false);
    expect(isAwardableAmount(-100_000_000)).toBe(false);
  });

  it('stops the stepper at ±max and clamps out-of-range values', () => {
    expect(addPointStep(MAX_AWARD_AMOUNT, 1)).toBe(MAX_AWARD_AMOUNT);
    expect(addPointStep(-MAX_AWARD_AMOUNT, -1)).toBe(-MAX_AWARD_AMOUNT);
    expect(addPointStep(MAX_AWARD_AMOUNT - 0.25, 1)).toBe(MAX_AWARD_AMOUNT);
    expect(clampAwardAmount(1e9)).toBe(MAX_AWARD_AMOUNT);
    expect(clampAwardAmount(-1e9)).toBe(-MAX_AWARD_AMOUNT);
    expect(clampAwardAmount(5)).toBe(5);
  });
});
