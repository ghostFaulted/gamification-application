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
    ['"a,b\n', 'błędne użycie cudzysłowu'],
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

describe('csv-parse quote rules and empty records (CodeRabbit review of SCRUM-148)', () => {
  it('rejects a quote inside an unquoted field for that delimiter', () => {
    // Backend: comma -> INVALID_OPENING_QUOTE, semicolon parses.
    expect(detectDelimiter('login;wynik\ns1;"a,b"\n')).toBe(';');
    expect(readCsvHeaders('login;wynik\ns1;"a,b"\n')).toMatchObject({
      ok: true,
      preview: { delimiter: ';', headers: ['login', 'wynik'], dataRows: 1 },
    });
  });

  it('treats a file invalid for both delimiters as malformed, like the backend', () => {
    for (const text of [
      'login,wynik\ns"1,5\n',
      'login,wynik\n"s1"x,5\n',
      'login;wynik\n"a"b;1\n',
      'a,b;c"\n1,2;3\n',
    ]) {
      expect(readCsvHeaders(text)).toEqual({
        ok: false,
        message: 'Nie można odczytać pliku CSV: błędne użycie cudzysłowu.',
      });
    }
  });

  it('accepts spaces after a closing quote and escaped quotes', () => {
    expect(readCsvHeaders('login,wynik\n"s1" ,5\n')).toMatchObject({
      ok: true,
      preview: { delimiter: ',', dataRows: 1 },
    });
    expect(readCsvHeaders('"a""b",c\n1,2\n')).toMatchObject({
      ok: true,
      preview: { headers: ['a"b', 'c'], dataRows: 1 },
    });
  });

  it('keeps delimiter-only records as the header or as data rows', () => {
    expect(readCsvHeaders(';;\ns1;5\n')).toEqual({
      ok: false,
      message: 'Plik CSV nie zawiera nagłówków kolumn.',
    });
    expect(readCsvHeaders('login;wynik\n;;\ns1;5\n')).toMatchObject({
      ok: true,
      preview: { delimiter: ';', headers: ['login', 'wynik'], dataRows: 2 },
    });
    expect(readCsvHeaders('login,wynik\n , \ns1,5\n')).toMatchObject({
      ok: true,
      preview: { headers: ['login', 'wynik'], dataRows: 2 },
    });
  });

  it('keeps a quoted empty record and still skips empty and whitespace-only lines', () => {
    expect(readCsvHeaders('""\nlogin,wynik\ns1,5\n')).toEqual({
      ok: false,
      message: 'Plik CSV nie zawiera nagłówków kolumn.',
    });
    expect(readCsvHeaders('login,wynik\n""\ns1,5\n')).toMatchObject({
      ok: true,
      preview: { dataRows: 2 },
    });
    expect(readCsvHeaders('\nlogin,wynik\n\t\n   \ns1,5\n\n')).toMatchObject({
      ok: true,
      preview: { headers: ['login', 'wynik'], dataRows: 1 },
    });
  });
});

describe('whitespace other than spaces and tabs (CodeRabbit review of SCRUM-148, form feed)', () => {
  it('accepts form feed and vertical tab after a closing quote, like the backend', () => {
    for (const ws of ['\f', '\v']) {
      expect(readCsvHeaders(`login,wynik\n"s1"${ws},5\n`)).toMatchObject({
        ok: true,
        preview: { delimiter: ',', headers: ['login', 'wynik'], dataRows: 1 },
      });
      expect(readCsvHeaders(`login;wynik\n"s1"${ws};5\ns2;4\n`)).toMatchObject({
        ok: true,
        preview: { delimiter: ';', headers: ['login', 'wynik'], dataRows: 2 },
      });
    }
  });

  it('skips whitespace before a quoted field, including a quoted header', () => {
    for (const ws of ['\f', '\v', '\u00a0', '\u3000']) {
      expect(readCsvHeaders(`login,wynik\n${ws}"s1",5\n`)).toMatchObject({
        ok: true,
        preview: { headers: ['login', 'wynik'], dataRows: 1 },
      });
      expect(readCsvHeaders(`${ws}"login",wynik\ns1,5\n`)).toMatchObject({
        ok: true,
        preview: { headers: ['login', 'wynik'], dataRows: 1 },
      });
    }
  });

  it('skips lines made only of form feed or other whitespace', () => {
    for (const ws of ['\f', '\v', '\u00a0', '\u2028']) {
      expect(readCsvHeaders(`login,wynik\n${ws}\ns1,5\n`)).toMatchObject({
        ok: true,
        preview: { headers: ['login', 'wynik'], dataRows: 1 },
      });
    }
  });

  it('still rejects multi-byte whitespace after a closing quote, like the backend', () => {
    for (const ws of ['\u00a0', '\u3000']) {
      expect(readCsvHeaders(`login,wynik\n"s1"${ws},5\n`).ok).toBe(false);
    }
  });
});

describe('line breaks, quote error message and quoted whitespace (review of SCRUM-148)', () => {
  it('rejects line breaks inside quoted fields, like the backend', () => {
    for (const text of [
      '"log\nin";wynik\ns1;5\n',
      'login,wynik\ns1,"a\nb"\n',
      'login,wynik\n"s1\r\nx",5\n',
    ]) {
      expect(readCsvHeaders(text)).toEqual({
        ok: false,
        message: 'Wartości w pliku CSV nie mogą zawierać znaków nowej linii.',
      });
    }
  });

  it('uses a neutral message for any misuse of quotes', () => {
    for (const text of ['a"b,c\n', 'login,wynik\n"s1"x,5\n', '"a,b\n']) {
      expect(readCsvHeaders(text)).toEqual({
        ok: false,
        message: 'Nie można odczytać pliku CSV: błędne użycie cudzysłowu.',
      });
    }
  });

  it('trims quoted header names, as the backend does when matching columns', () => {
    expect(readCsvHeaders('" login ",wynik\ns1,5\n')).toMatchObject({
      ok: true,
      preview: { headers: ['login', 'wynik'] },
    });
  });
});
