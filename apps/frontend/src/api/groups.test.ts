// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ApiError } from './client';
import { groupErrorMessage } from './groups';

describe('groupErrorMessage', () => {
  it('treats a malformed group id as an invalid group address', () => {
    expect(groupErrorMessage(new ApiError(400, 'id must be a valid UUID'))).toBe(
      'Nieprawidłowy adres grupy.',
    );
  });

  it('does not treat a Moodle CSV validation error as a bad group id', () => {
    expect(
      groupErrorMessage(
        new ApiError(
          400,
          'CSV file is missing required "login" header (or the Moodle export columns "Numer ID" and "E-mail")',
        ),
      ),
    ).toBe(
      'Brak wymaganych kolumn. Plik musi mieć kolumnę „login” albo eksport Moodle z kolumnami „Numer ID” i „E-mail”.',
    );
  });

  it('maps 403 and 404 to the existing group messages', () => {
    expect(groupErrorMessage(new ApiError(403, 'Forbidden'))).toBe(
      'Nie masz dostępu do tej grupy.',
    );
    expect(groupErrorMessage(new ApiError(404, 'Not found'))).toBe(
      'Grupa nie istnieje lub została usunięta.',
    );
  });
});
