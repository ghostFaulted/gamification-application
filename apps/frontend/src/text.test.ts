import { describe, expect, it } from 'vitest';
import { normalizeSearchText } from './text';

describe('normalizeSearchText', () => {
  it('ignores case, Polish diacritics and surrounding spaces', () => {
    expect(normalizeSearchText('  Łódź ŻÓŁW ')).toBe('lodz zolw');
    expect(normalizeSearchText('Systemy Operacyjne')).toBe('systemy operacyjne');
  });
});
