// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { translateImportMessage, validateCsvFile } from './users';

describe('translateImportMessage', () => {
  it('explains a file that has neither a login column nor Moodle headers', () => {
    expect(
      translateImportMessage(
        'CSV file is missing required "login" header (or the Moodle export columns "Numer ID" and "E-mail")',
      ),
    ).toBe(
      'Brak wymaganych kolumn. Plik musi mieć kolumnę „login” albo eksport Moodle z kolumnami „Numer ID” i „E-mail”.',
    );
  });

  it('keeps the shorter wording for a legacy missing-login message', () => {
    expect(translateImportMessage('CSV file is missing required "login" header')).toBe(
      'Brak nagłówka „login” w pierwszym wierszu pliku.',
    );
  });

  it('translates duplicate Moodle headers and invalid e-mail rows', () => {
    expect(
      translateImportMessage('CSV file contains duplicate "Numer ID" or "E-mail" header columns'),
    ).toBe('Plik zawiera więcej niż jedną kolumnę „Numer ID” lub „E-mail”.');
    expect(translateImportMessage('E-mail is empty')).toBe('Pusty adres e-mail.');
    expect(translateImportMessage('E-mail is not a valid address')).toBe(
      'E-mail nie jest poprawnym adresem.',
    );
  });
});

describe('validateCsvFile', () => {
  it('accepts a .csv file under the size limit', () => {
    expect(
      validateCsvFile(new File(['login\ns1\n'], 'studenci.csv', { type: 'text/csv' })),
    ).toBeNull();
  });
});
