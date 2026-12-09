import { describe, expect, it } from 'vitest';
import { MAX_GROUP_NAME_LENGTH, hasGroupNamed, suggestGroupName } from './groupForm';

describe('suggestGroupName', () => {
  it('proposes "Grupa 1" for a course without groups', () => {
    expect(suggestGroupName([])).toBe('Grupa 1');
  });

  it('continues the numbering of the existing groups', () => {
    expect(suggestGroupName(['Grupa 1', 'Grupa 2'])).toBe('Grupa 3');
    expect(suggestGroupName(['Grupa 1', 'Grupa 4'])).toBe('Grupa 5');
    expect(suggestGroupName(['PO gr. 2', 'PO gr. 1'])).toBe('PO gr. 3');
  });

  it('follows the most common prefix', () => {
    expect(suggestGroupName(['Lab 7', 'Grupa 1', 'Grupa 2'])).toBe('Grupa 3');
  });

  it('falls back to the first free "Grupa N" when no names are numbered', () => {
    expect(suggestGroupName(['Wykład', 'Ćwiczenia'])).toBe('Grupa 1');
    expect(suggestGroupName(['Wykład', 'grupa 1', 'Grupa1x'])).toBe('grupa 2');
  });
});

describe('hasGroupNamed', () => {
  it('compares trimmed names case-insensitively', () => {
    expect(hasGroupNamed(['Grupa 1'], ' grupa 1 ')).toBe(true);
    expect(hasGroupNamed(['Grupa 1'], 'Grupa 2')).toBe(false);
    expect(hasGroupNamed(['Grupa 1'], '  ')).toBe(false);
  });

  it('numbers exactly beyond Number.MAX_SAFE_INTEGER instead of stalling', () => {
    expect(suggestGroupName(['Grupa 9007199254740993'])).toBe('Grupa 9007199254740994');
    expect(suggestGroupName(['Grupa 99999999999999999999'])).toBe('Grupa 100000000000000000000');
  });

  it('keeps the suggestion within 120 characters by shortening a long prefix', () => {
    const prefix = 'A'.repeat(MAX_GROUP_NAME_LENGTH - 1);
    const suggestion = suggestGroupName([`${prefix}9`]);

    expect(suggestion).toBe(`${'A'.repeat(MAX_GROUP_NAME_LENGTH - 2)}10`);
    expect(suggestion.length).toBe(MAX_GROUP_NAME_LENGTH);
  });

  it('checks collisions against the shortened name', () => {
    // Prefix of 119 chars + "9": the next number needs two digits, so the prefix loses one char.
    const prefix = 'B'.repeat(MAX_GROUP_NAME_LENGTH - 1);
    const shortenedNext = `${'B'.repeat(MAX_GROUP_NAME_LENGTH - 2)}10`;

    expect(suggestGroupName([`${prefix}9`, shortenedNext])).toBe(
      `${'B'.repeat(MAX_GROUP_NAME_LENGTH - 2)}11`,
    );
  });

  it('falls back to "Grupa N" when even the number alone does not fit', () => {
    const digitsOnly = '9'.repeat(MAX_GROUP_NAME_LENGTH);

    const suggestion = suggestGroupName([digitsOnly]);

    expect(suggestion).toBe('Grupa 1');
    expect(suggestion.length).toBeLessThanOrEqual(MAX_GROUP_NAME_LENGTH);
  });
});
