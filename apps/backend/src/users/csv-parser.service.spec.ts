import { BadRequestException } from '@nestjs/common';
import { CsvParserService, type UploadedCsvFile } from './csv-parser.service';

function makeCsvFile(
  content: string | Buffer,
  originalname = 'students.csv',
  mimetype = 'text/csv',
): UploadedCsvFile {
  return {
    originalname,
    mimetype,
    buffer: typeof content === 'string' ? Buffer.from(content, 'utf-8') : content,
  };
}

describe('CsvParserService', () => {
  let service: CsvParserService;

  beforeEach(() => {
    service = new CsvParserService();
  });

  it('parses valid logins, normalizes case, and preserves duplicates for DB deduplication', () => {
    const csv = 'login,name\ns123456,Jan\n S123456 ,Anna\nstudent.2,Piotr\n';
    const result = service.parseUsersCsv(makeCsvFile(csv));

    expect(result).toEqual({
      validLogins: ['s123456', 's123456', 'student.2'],
      invalidRowsCount: 0,
      errors: [],
    });
  });

  it('supports UTF-8 BOM, semicolon delimiter, and case-insensitive header', () => {
    const csv = '\uFEFFName;LOGIN;Group\nJan;s111111;G1\nAnna;lecturer_2;G1\n';
    const result = service.parseUsersCsv(
      makeCsvFile(csv, 'export.CSV', 'application/vnd.ms-excel'),
    );

    expect(result).toEqual({
      validLogins: ['s111111', 'lecturer_2'],
      invalidRowsCount: 0,
      errors: [],
    });
  });

  it('reports invalid rows with row numbers and reasons while keeping valid logins', () => {
    const longLogin = 'a'.repeat(65);
    const csv = [
      'login,email',
      's100001,ok@amu.edu.pl',
      ',missing@amu.edu.pl',
      'bad login,space@amu.edu.pl',
      `${longLogin},toolong@amu.edu.pl`,
      'bad@email,at@amu.edu.pl',
      's100002,ok2@amu.edu.pl',
    ].join('\n');

    const result = service.parseUsersCsv(makeCsvFile(csv));

    expect(result.validLogins).toEqual(['s100001', 's100002']);
    expect(result.invalidRowsCount).toBe(4);
    expect(result.errors).toEqual([
      { row: 3, value: '', reason: 'Login is empty' },
      { row: 4, value: 'bad login', reason: 'Login contains invalid characters' },
      { row: 5, value: longLogin, reason: 'Login exceeds 64 characters' },
      { row: 6, value: 'bad@email', reason: 'Login contains invalid characters' },
    ]);
  });

  it('reports source line numbers when blank lines are skipped', () => {
    const csv = ['login', '', 's100001', '', '', 'bad login', '  ', 's100002', ''].join('\n');

    const result = service.parseUsersCsv(makeCsvFile(csv));

    expect(result.validLogins).toEqual(['s100001', 's100002']);
    expect(result.errors).toEqual([
      { row: 6, value: 'bad login', reason: 'Login contains invalid characters' },
    ]);
  });

  it('reports source line numbers for CRLF files', () => {
    const csv = ['login', 's100001', '', 'bad login', 's100002'].join('\r\n');

    const result = service.parseUsersCsv(makeCsvFile(csv));

    expect(result.errors).toEqual([
      { row: 4, value: 'bad login', reason: 'Login contains invalid characters' },
    ]);
  });

  it('does not merge rows when a CRLF file contains a stray LF or CR', () => {
    const result = service.parseUsersCsv(
      makeCsvFile('login,name\r\ns1,\ns2,John\r\ns3,\rbad login,\r\n'),
    );

    expect(result.validLogins).toEqual(['s1', 's2', 's3']);
    expect(result.errors).toEqual([
      { row: 5, value: 'bad login', reason: 'Login contains invalid characters' },
    ]);
  });

  it('rejects quoted line breaks in CRLF files', () => {
    expect(() => service.parseUsersCsv(makeCsvFile('login\r\n"bad\r\nlogin"\r\ns1\r\n'))).toThrow(
      'CSV values must not contain line breaks',
    );
  });

  it('rejects values that span several lines', () => {
    const csv = ['login', '"bad', 'login"', 's100001'].join('\n');

    expect(() => service.parseUsersCsv(makeCsvFile(csv))).toThrow(
      'CSV values must not contain line breaks',
    );
  });

  it('rejects missing file', () => {
    expect(() => service.parseUsersCsv(undefined)).toThrow(BadRequestException);
  });

  it('rejects non-csv extension', () => {
    expect(() =>
      service.parseUsersCsv(makeCsvFile('login\ns123456\n', 'students.xlsx', 'text/csv')),
    ).toThrow('Invalid file extension. Only .csv files are allowed');
  });

  it('rejects disallowed MIME type', () => {
    expect(() =>
      service.parseUsersCsv(makeCsvFile('login\ns123456\n', 'students.csv', 'application/pdf')),
    ).toThrow('Invalid file MIME type. Expected a CSV file');
  });

  it('rejects empty file and whitespace-only file', () => {
    expect(() => service.parseUsersCsv(makeCsvFile(''))).toThrow('CSV file is empty');
    expect(() => service.parseUsersCsv(makeCsvFile('   \n  \r\n'))).toThrow('CSV file is empty');
  });

  it('rejects invalid UTF-8 and binary buffers', () => {
    expect(() => service.parseUsersCsv(makeCsvFile(Buffer.from([0x6c, 0x6f, 0x00, 0x67])))).toThrow(
      'Invalid file content. Expected a UTF-8 CSV file',
    );

    expect(() => service.parseUsersCsv(makeCsvFile(Buffer.from([0xff, 0xfe, 0xfd])))).toThrow(
      'CSV file must be encoded in valid UTF-8',
    );
  });

  it('rejects CSV without "login" header or with duplicate "login" headers', () => {
    expect(() => service.parseUsersCsv(makeCsvFile('email,name\na@b.pl,Jan\n'))).toThrow(
      'CSV file is missing required "login" header (or the Moodle export columns "Numer ID" and "E-mail")',
    );

    expect(() => service.parseUsersCsv(makeCsvFile('login,LOGIN\ns1,s2\n'))).toThrow(
      'CSV file contains duplicate "login" header columns',
    );
  });

  it('rejects malformed CSV with unclosed quotes', () => {
    expect(() => service.parseUsersCsv(makeCsvFile('login\n"unclosed\n'))).toThrow(
      BadRequestException,
    );
  });

  it('treats semicolons as literal characters in comma-separated CSVs', () => {
    const csv = ['"notes;meta",login', 'Doe;John,s123456', '"Smith;Jane",s654321'].join('\n');

    const result = service.parseUsersCsv(makeCsvFile(csv));

    expect(result).toEqual({
      validLogins: ['s123456', 's654321'],
      invalidRowsCount: 0,
      errors: [],
    });
  });

  it('treats commas as literal characters in semicolon-separated CSVs', () => {
    const csv = ['"notes, meta";login', 'Doe, John;s123456', '"Smith, Jane";s654321'].join('\n');

    const result = service.parseUsersCsv(makeCsvFile(csv));

    expect(result).toEqual({
      validLogins: ['s123456', 's654321'],
      invalidRowsCount: 0,
      errors: [],
    });
  });

  describe('Moodle grade export', () => {
    const MOODLE_HEADER =
      '"Imię","Nazwisko","Numer ID","Instytucja","Wydział","E-mail",' +
      '"Zadanie: Lab 1 (Punkty)","Suma ocen w kursie (Punkty)","Ostatnio pobrane z tego kursu"';

    it('reads logins from the e-mail local part and ignores points and download columns', () => {
      const csv = [
        `\uFEFF${MOODLE_HEADER}`,
        '"Jan","Kowalski","s500001","UAM","WMiI","s500001@st.amu.edu.pl","4,50","10,00","1795871103"',
        '"Anna Maria","Nowak, ur. 2004","s500002","UAM","WMiI"," Student2@ST.AMU.EDU.PL ","-","-","-"',
      ].join('\r\n');

      const result = service.parseUsersCsv(makeCsvFile(csv, 'Oceny.csv'));

      expect(result).toEqual({
        validLogins: ['s500001', 'student2'],
        invalidRowsCount: 0,
        errors: [],
      });
    });

    it('reports rows with a missing or unusable e-mail and keeps the valid ones', () => {
      const csv = [
        'Imię,Nazwisko,Numer ID,E-mail',
        'Jan,Kowalski,s500001,s500001@st.amu.edu.pl',
        'Ola,Brak,s500002,',
        'Piotr,Bez,s500003,s500003',
        'Ewa,Zła,s500004,ewa kowalska@st.amu.edu.pl',
        'Adam,Pusty,s500005,@st.amu.edu.pl',
      ].join('\n');

      const result = service.parseUsersCsv(makeCsvFile(csv));

      expect(result.validLogins).toEqual(['s500001']);
      expect(result.errors).toEqual([
        { row: 3, value: '', reason: 'E-mail is empty' },
        { row: 4, value: 's500003', reason: 'E-mail is not a valid address' },
        {
          row: 5,
          value: 'ewa kowalska@st.amu.edu.pl',
          reason: 'Login contains invalid characters',
        },
        { row: 6, value: '@st.amu.edu.pl', reason: 'E-mail is not a valid address' },
      ]);
    });

    it('matches headers regardless of case, extra spaces and non-breaking spaces', () => {
      const csv =
        'imię,NAZWISKO, numer\u00a0id ,e-MAIL\nJan,Kowalski,s500001,s500001@st.amu.edu.pl\n';

      expect(service.parseUsersCsv(makeCsvFile(csv)).validLogins).toEqual(['s500001']);
    });

    it('uses the "login" column when a file has both formats', () => {
      const csv = 'login,Numer ID,E-mail\nlecturer1,s500001,s500001@st.amu.edu.pl\n';

      expect(service.parseUsersCsv(makeCsvFile(csv)).validLogins).toEqual(['lecturer1']);
    });

    it('rejects a file without "login" and without both "Numer ID" and "E-mail"', () => {
      const message =
        'CSV file is missing required "login" header (or the Moodle export columns "Numer ID" and "E-mail")';

      expect(() =>
        service.parseUsersCsv(makeCsvFile('Imię,Nazwisko,Numer ID\nJan,Kowalski,s500001\n')),
      ).toThrow(message);
      expect(() =>
        service.parseUsersCsv(makeCsvFile('Imię,Nazwisko,E-mail\nJan,Kowalski,a@amu.edu.pl\n')),
      ).toThrow(message);
    });

    it('rejects duplicate "E-mail" columns', () => {
      const csv = 'Numer ID,E-mail,E-mail\ns500001,a@amu.edu.pl,b@amu.edu.pl\n';

      expect(() => service.parseUsersCsv(makeCsvFile(csv))).toThrow(
        'CSV file contains duplicate "Numer ID" or "E-mail" header columns',
      );
    });

    it('parses full 24-column Moodle export matching reference dane.csv and rejects anonymised emails', () => {
      const fullHeader = [
        'Imię',
        'Nazwisko',
        'Numer ID',
        'Instytucja',
        'Wydział',
        'E-mail',
        'w całym kursie (Punkty)',
        'Ocena w I terminie (Punkty)',
        'Suma Wejściówki (Punkty)',
        'Wejściówka nr 1 (Punkty)',
        'Wejściówka nr 2 (Punkty)',
        'Wejściówka nr 3 (Punkty)',
        'Wejściówka nr 4 (Punkty)',
        'Wejściówka nr 5 (Punkty)',
        'Wejściówka nr 6 (Punkty)',
        'Wejściówka nr 7 (Punkty)',
        'Wejściówka nr 8 (Punkty)',
        'Wejściówka nr 9 (Punkty)',
        'Wejściówka nr 10 (Punkty)',
        'Wejściówka nr 11 (Punkty)',
        'Wejściówka nr 12 (Punkty)',
        'Wejściówka nr 13 (Punkty)',
        'KOLOKWIUM (Punkty)',
        'Ostatnio pobrane z tego kursu',
      ].join(',');

      const scores =
        '26.00,2.00,26.00,5.00,5.00,5.00,3.00,4.50,3.50,-0,-0,-0,-0,-0,-0,-0,-0,1795169168';
      const csv = [
        fullHeader,
        `Jan,Kowalski,123456,,,s123456@st.amu.edu.pl,${scores}`,
        `Jan,Kowalski,123456,,,S123456@st.amu.edu.pl,${scores}`,
        `Anna,Nowak,123457,,,s123457@st.amu.edu.pl,${scores}`,
        `anonymised,anonymised,123458,,,anonymised,${scores}`,
      ].join('\r\n');

      const result = service.parseUsersCsv(makeCsvFile(csv, 'dane.csv'));

      expect(result).toEqual({
        validLogins: ['s123456', 's123456', 's123457'],
        invalidRowsCount: 1,
        errors: [{ row: 5, value: 'anonymised', reason: 'E-mail is not a valid address' }],
      });
    });
  });

  it('prefers semicolon when comma parsing would invent duplicate login headers', () => {
    const csv = 'login,login,notes;login\nfoo,bar,baz;s123456\n';

    const result = service.parseUsersCsv(makeCsvFile(csv));

    expect(result).toEqual({
      validLogins: ['s123456'],
      invalidRowsCount: 0,
      errors: [],
    });
  });

  it('prefers a real "login" column over a Moodle-looking comma split of the same header', () => {
    // Comma parse looks like Moodle (Numer ID, E-mail, …); semicolon parse has one "login".
    const csv = ['Numer ID,E-mail,notes;login', 'ignored,s999@st.amu.edu.pl,meta;s1'].join('\n');

    expect(service.parseUsersCsv(makeCsvFile(csv)).validLogins).toEqual(['s1']);
  });

  it('keeps "login" ahead of Moodle even when the comma parse has many more columns', () => {
    const extra = Array.from({ length: 1001 }, (_, i) => `notes${i}`).join(',');
    const csv = [`Numer ID,E-mail,${extra};login`, `ignored,s999@st.amu.edu.pl,${extra};s1`].join(
      '\n',
    );

    expect(service.parseUsersCsv(makeCsvFile(csv)).validLogins).toEqual(['s1']);
  });
});
