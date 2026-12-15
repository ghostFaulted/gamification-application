import { BadRequestException } from '@nestjs/common';
import type { UploadedCsvFile } from '../users/csv-parser.service';
import {
  ActivityCsvParserService,
  detectDelimiter,
  normalizeHeader,
} from './activity-csv-parser.service';

function csvFile(
  content: string | Buffer,
  originalname = 'wyniki.csv',
  mimetype = 'text/csv',
): UploadedCsvFile {
  return {
    originalname,
    mimetype,
    buffer: typeof content === 'string' ? Buffer.from(content, 'utf-8') : content,
  };
}

describe('ActivityCsvParserService', () => {
  let service: ActivityCsvParserService;

  beforeEach(() => {
    service = new ActivityCsvParserService();
  });

  describe('readTable', () => {
    it('reads headers and rows with comma delimiter and line numbers', () => {
      const table = service.readTable(csvFile('login,wynik\ns1,5\n\ns2,3\n'));
      expect(table.delimiter).toBe(',');
      expect(table.headers).toEqual(['login', 'wynik']);
      expect(table.rows).toEqual([
        { row: 2, cells: ['s1', '5'] },
        { row: 4, cells: ['s2', '3'] },
      ]);
    });

    it('detects the semicolon delimiter, strips BOM and accepts CRLF', () => {
      const table = service.readTable(
        csvFile('\uFEFFE-mail;Ocena;Uwagi\r\na@st.amu.edu.pl;4,5;\r\n'),
      );
      expect(table.delimiter).toBe(';');
      expect(table.headers).toEqual(['E-mail', 'Ocena', 'Uwagi']);
      expect(table.rows).toEqual([{ row: 2, cells: ['a@st.amu.edu.pl', '4,5', ''] }]);
    });

    it.each([
      ['missing file', undefined, 'CSV file is required'],
      ['wrong extension', csvFile('a,b', 'wyniki.txt'), 'Invalid file extension'],
      ['empty file', csvFile(''), 'CSV file is empty'],
      ['binary content', csvFile(Buffer.from([0x61, 0x00, 0x62])), 'Invalid file content'],
      ['invalid UTF-8', csvFile(Buffer.from([0xff, 0xfe, 0x61])), 'valid UTF-8'],
      ['line break in a value', csvFile('login,wynik\n"a\nb",1\n'), 'line breaks'],
    ])('rejects %s', (_name, file, message) => {
      expect(() => service.readTable(file)).toThrow(BadRequestException);
      expect(() => service.readTable(file)).toThrow(message);
    });
  });

  describe('delimiter detection', () => {
    it('prefers the delimiter that gives more header columns and "," on a tie', () => {
      expect(detectDelimiter('a;b;c\n')).toBe(';');
      expect(detectDelimiter('a,b,c\n')).toBe(',');
      expect(detectDelimiter('login\n')).toBe(',');
    });

    it('normalizes header names', () => {
      expect(normalizeHeader('  E-\u00a0mail ')).toBe('e- mail');
      expect(normalizeHeader(' Numer   ID ')).toBe('numer id');
    });
  });

  describe('parseRows', () => {
    const mapping = {
      studentColumn: 'LOGIN',
      studentIdentifier: 'login' as const,
      resultColumn: 'wynik',
    };

    it('maps columns by header name, case-insensitively', () => {
      const table = service.readTable(csvFile('Wynik,Login\n5, S1 \n,s2\n'));
      expect(service.parseRows(table, mapping)).toEqual({
        rows: [
          { row: 2, login: 's1', result: '5' },
          { row: 3, login: 's2', result: '' },
        ],
        errors: [],
      });
    });

    it('takes the login from the local part of an e-mail and reports bad identifiers', () => {
      const table = service.readTable(
        csvFile('mail,wynik\nS1@st.amu.edu.pl,5\n,3\nbez-malpy,3\ns 2@x.pl,1\n'),
      );
      const parsed = service.parseRows(table, {
        studentColumn: 'mail',
        studentIdentifier: 'email',
        resultColumn: 'wynik',
      });
      expect(parsed.rows).toEqual([{ row: 2, login: 's1', result: '5' }]);
      expect(parsed.errors).toEqual([
        { row: 3, value: '', reason: 'E-mail is empty' },
        { row: 4, value: 'bez-malpy', reason: 'E-mail is not a valid address' },
        { row: 5, value: 's 2@x.pl', reason: 'Login contains invalid characters' },
      ]);
    });

    it('reports empty and invalid logins in login mode', () => {
      const table = service.readTable(csvFile('login,wynik\n,5\ns 1,5\n'));
      expect(service.parseRows(table, mapping).errors.map((e) => e.reason)).toEqual([
        'Login is empty',
        'Login contains invalid characters',
      ]);
    });

    it.each([
      [{ ...mapping, studentColumn: 'brak' }, 'studentColumn "brak" is not a header'],
      [{ ...mapping, resultColumn: 'brak' }, 'resultColumn "brak" is not a header'],
      [{ ...mapping, resultColumn: 'login' }, 'must be different columns'],
    ])('rejects a bad mapping %o', (bad, message) => {
      const table = service.readTable(csvFile('login,wynik\ns1,5\n'));
      expect(() => service.parseRows(table, bad)).toThrow(message);
    });

    it('rejects a mapped header that appears twice', () => {
      const table = service.readTable(csvFile('login,wynik,Wynik\ns1,5,6\n'));
      expect(() => service.parseRows(table, mapping)).toThrow('matches more than one header');
    });
  });
});

describe('ActivityCsvParserService review fixes', () => {
  let service: ActivityCsvParserService;

  beforeEach(() => {
    service = new ActivityCsvParserService();
  });

  it('detects ";" when a semicolon-separated header contains commas', () => {
    expect(detectDelimiter('login;Ocena (0,1,2)\ns1;5\n')).toBe(';');
    expect(detectDelimiter('login;"Ocena, pkt";uwagi\ns1;5;x\n')).toBe(';');
    const table = service.readTable(csvFile('login;Ocena (0,1,2)\ns1;5\n'));
    expect(table.headers).toEqual(['login', 'Ocena (0,1,2)']);
  });

  it('keeps ordinary comma and semicolon files and a malformed comma row', () => {
    expect(detectDelimiter('login,wynik\ns1,5\n')).toBe(',');
    expect(detectDelimiter('login,wynik,uwagi\ns1,5,x\n')).toBe(',');
    expect(detectDelimiter('login;wynik\ns1;2,5\n')).toBe(';');
    // A decimal comma written without quotes makes one row longer; the file is still comma-separated.
    expect(detectDelimiter('login,wynik\ns1,2,5\ns2,4\n')).toBe(',');
  });

  it('detects the delimiter of a header-only file with commas inside a header', () => {
    expect(detectDelimiter('login;"Ocena, pkt"\n')).toBe(';');
    expect(detectDelimiter('login,"a;b"\n')).toBe(',');
  });

  it('reports rows with fewer or more fields than the header', () => {
    const table = service.readTable(csvFile('login,wynik,uwagi\ns1,5\ns2,5,x,y\ns3,4,ok\n'));
    const parsed = service.parseRows(table, {
      studentColumn: 'login',
      studentIdentifier: 'login',
      resultColumn: 'wynik',
    });
    expect(parsed.rows).toEqual([{ row: 4, login: 's3', result: '4' }]);
    expect(parsed.errors).toEqual([
      { row: 2, value: 's1', reason: 'Row has 2 fields, expected 3' },
      { row: 3, value: 's2', reason: 'Row has 4 fields, expected 3' },
    ]);
  });
});
