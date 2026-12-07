import { describe, expect, it } from 'vitest';
import {
  MAX_AWARD_AMOUNT,
  MAX_POINTS_AMOUNT_ABS,
  addPointStep,
  AWARD_AMOUNT_DECIMALS_HINT,
  AWARD_AMOUNT_INVALID_HINT,
  AWARD_AMOUNT_LIMIT_HINT,
  awardAmountFieldError,
  awardAmountInputRejection,
  awardAmountLimitMessage,
  awardAmountStepperBase,
  awardSuccessToast,
  clampAwardAmount,
  formatAwardedPlaceholder,
  formatPoints,
  formatSignedPoints,
  formatTransactionDate,
  newestFirst,
  prefillAwardAmountInput,
  isAllowedAwardAmountInput,
  isAwardableAmount,
  parseAwardAmountInput,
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

describe('formatAwardedPlaceholder', () => {
  it('adds a plus to positive amounts and keeps the minus on negatives', () => {
    expect(formatAwardedPlaceholder(5)).toBe('+5');
    expect(formatAwardedPlaceholder(2.5)).toBe('+2,5');
    expect(formatAwardedPlaceholder(-3)).toBe('-3');
    expect(formatAwardedPlaceholder(-0.5)).toBe('-0,5');
  });
});

describe('prefillAwardAmountInput', () => {
  it('normalizes a valid amount and keeps incomplete or invalid text', () => {
    expect(prefillAwardAmountInput('')).toBe('');
    expect(prefillAwardAmountInput('1.5')).toBe('1,5');
    expect(prefillAwardAmountInput('2')).toBe('2');
    expect(prefillAwardAmountInput('-0,5')).toBe('-0,5');
    expect(prefillAwardAmountInput('-')).toBe('-');
    expect(prefillAwardAmountInput('1,')).toBe('1,');
    expect(prefillAwardAmountInput('0')).toBe('0');
  });
});

describe('addPointStep', () => {
  it('steps by 0,5 from 0, including below zero', () => {
    expect(addPointStep(0, 1)).toBe(0.5);
    expect(addPointStep(0.5, 1)).toBe(1);
    expect(addPointStep(1, 1)).toBe(1.5);
    expect(addPointStep(0, -1)).toBe(-0.5);
    expect(addPointStep(-0.5, -1)).toBe(-1);
    expect(addPointStep(-0.5, 1)).toBe(0);
  });

  it('adds or subtracts 0,5 without rounding the entered value to the step grid', () => {
    expect(addPointStep(1.25, 1)).toBe(1.75);
    expect(addPointStep(1.25, -1)).toBe(0.75);
    expect(addPointStep(0.25, -1)).toBe(-0.25);
    expect(addPointStep(-1.25, 1)).toBe(-0.75);
  });
});

describe('isAwardableAmount', () => {
  it('rejects zero and values with more than two decimals', () => {
    expect(isAwardableAmount(0)).toBe(false);
    expect(isAwardableAmount(0.001)).toBe(false);
    expect(isAwardableAmount(1)).toBe(true);
    expect(isAwardableAmount(1.25)).toBe(true);
    expect(isAwardableAmount(-0.5)).toBe(true);
    expect(isAwardableAmount(0.01)).toBe(true);
  });
});

describe('awardSuccessToast', () => {
  it('formats the awarded amount in Polish', () => {
    expect(awardSuccessToast(1.5, 's512345')).toBe('Przyznano 1,5 pkt studentowi s512345');
    expect(awardSuccessToast(1, 's500001')).toBe('Przyznano 1 pkt studentowi s500001');
  });
});

describe('parseAwardAmountInput', () => {
  it('accepts integers, negatives, and comma or dot decimals', () => {
    expect(parseAwardAmountInput('1')).toEqual({ ok: true, value: 1 });
    expect(parseAwardAmountInput('-3')).toEqual({ ok: true, value: -3 });
    expect(parseAwardAmountInput('+5')).toEqual({ ok: true, value: 5 });
    expect(parseAwardAmountInput('+1,5')).toEqual({ ok: true, value: 1.5 });
    expect(parseAwardAmountInput('1,5')).toEqual({ ok: true, value: 1.5 });
    expect(parseAwardAmountInput('1.5')).toEqual({ ok: true, value: 1.5 });
    expect(parseAwardAmountInput('0,01')).toEqual({ ok: true, value: 0.01 });
    expect(parseAwardAmountInput('-0.25')).toEqual({ ok: true, value: -0.25 });
    expect(parseAwardAmountInput(',5')).toEqual({ ok: true, value: 0.5 });
    expect(parseAwardAmountInput('-.5')).toEqual({ ok: true, value: -0.5 });
    expect(parseAwardAmountInput(' 1 000,5 ')).toEqual({ ok: true, value: 1000.5 });
    expect(parseAwardAmountInput('1,50')).toEqual({ ok: true, value: 1.5 });
  });

  it('treats empty and in-progress input as not yet valid', () => {
    expect(parseAwardAmountInput('')).toEqual({ ok: false, reason: 'empty' });
    expect(parseAwardAmountInput('   ')).toEqual({ ok: false, reason: 'empty' });
    expect(parseAwardAmountInput('-')).toEqual({ ok: false, reason: 'incomplete' });
    expect(parseAwardAmountInput('+')).toEqual({ ok: false, reason: 'incomplete' });
    expect(parseAwardAmountInput(',')).toEqual({ ok: false, reason: 'incomplete' });
    expect(parseAwardAmountInput('1,')).toEqual({ ok: false, reason: 'incomplete' });
    expect(parseAwardAmountInput('1.')).toEqual({ ok: false, reason: 'incomplete' });
  });

  it('rejects zero, more than two decimals, non-numeric text and values at the limit', () => {
    expect(parseAwardAmountInput('0')).toEqual({ ok: false, reason: 'zero' });
    expect(parseAwardAmountInput('0,00')).toEqual({ ok: false, reason: 'zero' });
    expect(parseAwardAmountInput('-0')).toEqual({ ok: false, reason: 'zero' });
    expect(parseAwardAmountInput('1,234')).toEqual({ ok: false, reason: 'decimals' });
    expect(parseAwardAmountInput('0.125')).toEqual({ ok: false, reason: 'decimals' });
    expect(parseAwardAmountInput('abc')).toEqual({ ok: false, reason: 'invalid' });
    expect(parseAwardAmountInput('1,2.3')).toEqual({ ok: false, reason: 'invalid' });
    expect(parseAwardAmountInput('1e2')).toEqual({ ok: false, reason: 'invalid' });
    expect(parseAwardAmountInput('10000')).toEqual({ ok: false, reason: 'range' });
    expect(parseAwardAmountInput('-10000')).toEqual({ ok: false, reason: 'range' });
    expect(parseAwardAmountInput('10000,01')).toEqual({ ok: false, reason: 'range' });
  });

  it('accepts the UI maximum, including 9999,99', () => {
    expect(parseAwardAmountInput('9999')).toEqual({ ok: true, value: 9999 });
    expect(parseAwardAmountInput('-9999')).toEqual({ ok: true, value: -9999 });
    expect(parseAwardAmountInput('9998,5')).toEqual({ ok: true, value: 9998.5 });
    expect(parseAwardAmountInput('9999,99')).toEqual({ ok: true, value: 9999.99 });
    expect(parseAwardAmountInput('-9999,99')).toEqual({ ok: true, value: -9999.99 });
    expect(parseAwardAmountInput('9999,5')).toEqual({ ok: true, value: 9999.5 });
  });
});

describe('isAllowedAwardAmountInput', () => {
  it('allows empty values, in-progress typing, digits, a leading minus and one separator', () => {
    expect(isAllowedAwardAmountInput('')).toBe(true);
    expect(isAllowedAwardAmountInput('-')).toBe(true);
    expect(isAllowedAwardAmountInput('+')).toBe(true);
    expect(isAllowedAwardAmountInput('+5')).toBe(true);
    expect(isAllowedAwardAmountInput('+1,5')).toBe(true);
    expect(isAllowedAwardAmountInput('1,')).toBe(true);
    expect(isAllowedAwardAmountInput('1.')).toBe(true);
    expect(isAllowedAwardAmountInput('1,5')).toBe(true);
    expect(isAllowedAwardAmountInput('1.25')).toBe(true);
    expect(isAllowedAwardAmountInput('-0,5')).toBe(true);
    expect(isAllowedAwardAmountInput(',5')).toBe(true);
    expect(isAllowedAwardAmountInput(' 1 000,5 ')).toBe(true);
    expect(isAllowedAwardAmountInput('9999')).toBe(true);
    expect(isAllowedAwardAmountInput('-9999')).toBe(true);
    expect(isAllowedAwardAmountInput('9998,5')).toBe(true);
    expect(isAllowedAwardAmountInput('9998,99')).toBe(true);
    expect(isAllowedAwardAmountInput('9999,')).toBe(true);
    expect(isAllowedAwardAmountInput('9999,99')).toBe(true);
    expect(isAllowedAwardAmountInput('-9999,99')).toBe(true);
    expect(isAllowedAwardAmountInput('9999,5')).toBe(true);
    expect(isAllowedAwardAmountInput('-9 998,99')).toBe(true);
  });

  it('rejects invalid characters, a 5th integer digit, a 3rd decimal and values above 9999,99', () => {
    expect(isAllowedAwardAmountInput('abc')).toBe(false);
    expect(isAllowedAwardAmountInput('1e2')).toBe(false);
    expect(isAllowedAwardAmountInput('1,2.3')).toBe(false);
    expect(isAllowedAwardAmountInput('1-')).toBe(false);
    expect(isAllowedAwardAmountInput('1,234')).toBe(false);
    expect(isAllowedAwardAmountInput('0.125')).toBe(false);
    expect(isAllowedAwardAmountInput('10000')).toBe(false);
    expect(isAllowedAwardAmountInput('10000,00')).toBe(false);
    expect(isAllowedAwardAmountInput('9999,999')).toBe(false);
  });
});

describe('awardAmountFieldError', () => {
  it('hides a message while the field is empty or still being typed', () => {
    expect(awardAmountFieldError('')).toBeNull();
    expect(awardAmountFieldError('-')).toBeNull();
    expect(awardAmountFieldError('+')).toBeNull();
    expect(awardAmountFieldError('1,')).toBeNull();
    expect(awardAmountFieldError('1,5')).toBeNull();
  });

  it('only surfaces the zero error; blocked limits have no message', () => {
    expect(awardAmountFieldError('0')).toBe('Wartość nie może być zerowa.');
    expect(awardAmountFieldError('abc')).toBeNull();
    expect(awardAmountFieldError('1,234')).toBeNull();
    expect(awardAmountFieldError('10000')).toBeNull();
    expect(awardAmountFieldError('9999,999')).toBeNull();
  });
});

describe('awardAmountStepperBase', () => {
  it('uses the parsed value, or 0 when the field is empty, a lone sign or zero', () => {
    expect(awardAmountStepperBase('1,5')).toBe(1.5);
    expect(awardAmountStepperBase('')).toBe(0);
    expect(awardAmountStepperBase('-')).toBe(0);
    expect(awardAmountStepperBase('0')).toBe(0);
    expect(awardAmountStepperBase('abc')).toBe(0);
  });

  it('keeps the typed number when the input is incomplete', () => {
    expect(addPointStep(awardAmountStepperBase('1,'), 1)).toBe(1.5);
    expect(addPointStep(awardAmountStepperBase('-2.'), -1)).toBe(-2.5);
    expect(addPointStep(awardAmountStepperBase('-'), 1)).toBe(0.5);
    expect(addPointStep(awardAmountStepperBase('+'), 1)).toBe(0.5);
    expect(addPointStep(awardAmountStepperBase('+,'), -1)).toBe(-0.5);
  });
});

describe('awardAmountInputRejection', () => {
  it('classifies blocked input as range, decimals or invalid', () => {
    expect(awardAmountInputRejection('9999,99')).toBeNull();
    expect(awardAmountInputRejection('10000')).toBe('range');
    expect(awardAmountInputRejection('1,234')).toBe('decimals');
    expect(awardAmountInputRejection('9999,999')).toBe('decimals');
    expect(awardAmountInputRejection('abc')).toBe('invalid');
    expect(awardAmountLimitMessage('range')).toBe(AWARD_AMOUNT_LIMIT_HINT);
    expect(awardAmountLimitMessage('decimals')).toBe(AWARD_AMOUNT_DECIMALS_HINT);
    expect(awardAmountLimitMessage('invalid')).toBe(AWARD_AMOUNT_INVALID_HINT);
  });
});

describe('award amount limit', () => {
  it('caps the UI at ±9999,99; the backend still allows up to numeric(10, 2)', () => {
    expect(MAX_POINTS_AMOUNT_ABS).toBe(100_000_000);
    expect(MAX_AWARD_AMOUNT).toBe(9999.99);
    expect(isAwardableAmount(9999)).toBe(true);
    expect(isAwardableAmount(-9999)).toBe(true);
    expect(isAwardableAmount(9999.99)).toBe(true);
    expect(isAwardableAmount(-9999.99)).toBe(true);
    expect(isAwardableAmount(9998.5)).toBe(true);
    expect(isAwardableAmount(9999.5)).toBe(true);
    expect(isAwardableAmount(10_000)).toBe(false);
  });

  it('stops the stepper at ±max and clamps out-of-range values', () => {
    expect(addPointStep(MAX_AWARD_AMOUNT, 1)).toBe(MAX_AWARD_AMOUNT);
    expect(addPointStep(-MAX_AWARD_AMOUNT, -1)).toBe(-MAX_AWARD_AMOUNT);
    expect(addPointStep(MAX_AWARD_AMOUNT - 0.5, 1)).toBe(MAX_AWARD_AMOUNT);
    expect(addPointStep(9999.74, 1)).toBe(MAX_AWARD_AMOUNT);
    expect(clampAwardAmount(1e9)).toBe(MAX_AWARD_AMOUNT);
    expect(clampAwardAmount(-1e9)).toBe(-MAX_AWARD_AMOUNT);
    expect(clampAwardAmount(5)).toBe(5);
  });
});

describe('formatSignedPoints', () => {
  it('adds a plus to positive amounts and uses comma decimals', () => {
    expect(formatSignedPoints(5)).toBe('+5');
    expect(formatSignedPoints(1.25)).toBe('+1,25');
    expect(formatSignedPoints(-0.5)).toBe('-0,5');
    expect(formatSignedPoints(0)).toBe('0');
  });
});

describe('formatTransactionDate', () => {
  it('formats an ISO timestamp as a Polish date with time', () => {
    expect(formatTransactionDate('2026-12-01T12:00:00.000Z')).toMatch(
      /^01\.12\.2026, \d{2}:\d{2}$/,
    );
  });

  it('returns an unparsable value unchanged', () => {
    expect(formatTransactionDate('not a date')).toBe('not a date');
  });
});

describe('newestFirst', () => {
  it('sorts by time descending without changing the input', () => {
    const input = [
      { id: 'a', createdAt: '2026-11-01T10:00:00.000Z' },
      { id: 'c', createdAt: '2026-11-03T10:00:00.000Z' },
      { id: 'b', createdAt: '2026-11-02T10:00:00.000Z' },
    ];
    expect(newestFirst(input).map((item) => item.id)).toEqual(['c', 'b', 'a']);
    expect(input.map((item) => item.id)).toEqual(['a', 'c', 'b']);
  });

  it('puts the later of two equal timestamps first', () => {
    const createdAt = '2026-11-01T10:00:00.000Z';
    const input = [
      { id: 'first', createdAt },
      { id: 'second', createdAt },
    ];
    expect(newestFirst(input).map((item) => item.id)).toEqual(['second', 'first']);
  });
});
