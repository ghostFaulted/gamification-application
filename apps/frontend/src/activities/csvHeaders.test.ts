import { describe, expect, it } from 'vitest';
import { detectDelimiter, readCsvHeaders } from './csvHeaders';

describe('readCsvHeaders (SCRUM-148)', () => {
  it('reads comma-separated headers and counts data rows, ignoring blank lines', () => {
    const result = readCsvHeaders('login,wynik,uwagi\ns1,5,\n\ns2,3,x\n');
    expect(result).toEqual({
      ok: true,
      preview: {
        delimiter: ',',
        headers: ['login', 'wynik', 'uwagi'],
        dataRows: 2,
        duplicateIndexes: [],
      },
    });
  });

  it('detects the semicolon delimiter, strips BOM and handles CRLF', () => {
    const result = readCsvHeaders('\uFEFFE-mail;Ocena\r\na@x;4,5\r\n');
    expect(result).toMatchObject({
      ok: true,
      preview: { delimiter: ';', headers: ['E-mail', 'Ocena'], dataRows: 1 },
    });
    expect(detectDelimiter('login\n')).toBe(',');
  });

  it('keeps delimiters and quotes inside quoted headers', () => {
    const result = readCsvHeaders('"Nazwisko, imię";"Wynik ""A"""\n');
    expect(result).toMatchObject({
      ok: true,
      preview: { headers: ['Nazwisko, imię', 'Wynik "A"'], dataRows: 0 },
    });
  });

  it('marks duplicated headers case-insensitively', () => {
    const result = readCsvHeaders('login,Wynik,wynik\n');
    expect(result).toMatchObject({ ok: true, preview: { duplicateIndexes: [1, 2] } });
  });

  it.each([
    ['', 'Plik CSV jest pusty.'],
    ['\n\n', 'Plik CSV jest pusty.'],
    ['"a,b\n', 'niedomknięty cudzysłów'],
    ['a\0b', 'UTF-8'],
  ])('rejects %j', (text, message) => {
    const result = readCsvHeaders(text);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toContain(message);
  });
});

describe('detectDelimiter consistency with the backend (CodeRabbit review of SCRUM-147)', () => {
  it('detects ";" when a semicolon-separated header contains commas', () => {
    expect(detectDelimiter('login;Ocena (0,1,2)\ns1;5\n')).toBe(';');
    expect(detectDelimiter('login;"Ocena, pkt";uwagi\ns1;5;x\n')).toBe(';');
    expect(readCsvHeaders('login;Ocena (0,1,2)\ns1;5\n')).toMatchObject({
      ok: true,
      preview: { delimiter: ';', headers: ['login', 'Ocena (0,1,2)'] },
    });
  });

  it('keeps ordinary files and a malformed comma row', () => {
    expect(detectDelimiter('login,wynik\ns1,5\n')).toBe(',');
    expect(detectDelimiter('login;wynik\ns1;2,5\n')).toBe(';');
    expect(detectDelimiter('login,wynik\ns1,2,5\ns2,4\n')).toBe(',');
    expect(detectDelimiter('login;"Ocena, pkt"\n')).toBe(';');
    expect(detectDelimiter('login,"a;b"\n')).toBe(',');
  });
});
