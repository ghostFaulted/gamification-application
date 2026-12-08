import { describe, expect, it } from 'vitest';
import { hasGroupNamed, suggestGroupName } from './groupForm';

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
});
