// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ApiError } from './client';
import {
  awardPointsErrorMessage,
  groupErrorMessage,
  pointsHistoryErrorMessage,
  isStudentNotInGroupError,
  removeStudentErrorMessage,
  studentPointsErrorMessage,
} from './groups';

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

describe('awardPointsErrorMessage', () => {
  it('maps 400, 403, 404 and a network error to Polish messages', () => {
    expect(awardPointsErrorMessage(new ApiError(400, 'amount must not be 0'))).toBe(
      'Nie udało się przyznać punktów. Sprawdź dane i spróbuj ponownie.',
    );
    expect(awardPointsErrorMessage(new ApiError(403, 'Forbidden'))).toBe(
      'Nie masz uprawnień, żeby przyznać punkty w tej grupie.',
    );
    expect(awardPointsErrorMessage(new ApiError(404, 'Not found'))).toBe(
      'Nie znaleziono grupy lub studenta.',
    );
    expect(
      awardPointsErrorMessage(
        new ApiError(0, 'Brak połączenia z serwerem. Spróbuj ponownie później.'),
      ),
    ).toBe('Brak połączenia z serwerem. Spróbuj ponownie później.');
    expect(awardPointsErrorMessage(new ApiError(500, 'Internal server error'))).toBe(
      'Nie udało się przyznać punktów. Spróbuj ponownie.',
    );
  });
});

describe('pointsHistoryErrorMessage', () => {
  it('maps 400, 403, 404 and a network error to Polish messages', () => {
    expect(pointsHistoryErrorMessage(new ApiError(400, 'id must be a valid UUID'))).toBe(
      'Nieprawidłowy adres grupy.',
    );
    expect(pointsHistoryErrorMessage(new ApiError(403, 'Forbidden'))).toBe(
      'Nie masz uprawnień do historii punktów w tej grupie.',
    );
    expect(pointsHistoryErrorMessage(new ApiError(404, 'Not found'))).toBe('Nie znaleziono grupy.');
    expect(
      pointsHistoryErrorMessage(
        new ApiError(0, 'Brak połączenia z serwerem. Spróbuj ponownie później.'),
      ),
    ).toBe('Brak połączenia z serwerem. Spróbuj ponownie później.');
    expect(pointsHistoryErrorMessage(new ApiError(500, 'Internal server error'))).toBe(
      'Nie udało się wczytać historii punktów. Spróbuj ponownie.',
    );
  });
});

describe('removeStudentErrorMessage', () => {
  it('maps 400, 403, 404 and a network error to Polish messages', () => {
    expect(removeStudentErrorMessage(new ApiError(400, 'studentId must be a valid UUID'))).toBe(
      'Nieprawidłowy adres grupy lub studenta.',
    );
    expect(removeStudentErrorMessage(new ApiError(403, 'Forbidden'))).toBe(
      'Nie masz dostępu do tej grupy.',
    );
    expect(
      removeStudentErrorMessage(new ApiError(404, 'Student is not a member of this group')),
    ).toBe('Student nie należy już do tej grupy.');
    expect(removeStudentErrorMessage(new ApiError(404, 'Group not found'))).toBe(
      'Grupa nie istnieje lub została usunięta.',
    );
    expect(removeStudentErrorMessage(new ApiError(404, 'Student not found'))).toBe(
      'Grupa nie istnieje lub została usunięta.',
    );
    expect(
      removeStudentErrorMessage(
        new ApiError(0, 'Brak połączenia z serwerem. Spróbuj ponownie później.'),
      ),
    ).toBe('Brak połączenia z serwerem. Spróbuj ponownie później.');
    expect(removeStudentErrorMessage(new ApiError(500, 'Internal server error'))).toBe(
      'Nie udało się wypisać studenta. Spróbuj ponownie.',
    );
  });
});

describe('isStudentNotInGroupError', () => {
  it('matches only the 404 for a student who is not in the group', () => {
    expect(
      isStudentNotInGroupError(new ApiError(404, 'Student is not a member of this group')),
    ).toBe(true);
    expect(isStudentNotInGroupError(new ApiError(404, 'Group not found'))).toBe(false);
    expect(
      isStudentNotInGroupError(new ApiError(403, 'Student is not a member of this group')),
    ).toBe(false);
    expect(isStudentNotInGroupError(new Error('Student is not a member of this group'))).toBe(
      false,
    );
  });
});

describe('studentPointsErrorMessage', () => {
  it('maps 403, 401, a network error and 5xx to Polish messages', () => {
    expect(studentPointsErrorMessage(new ApiError(403, 'Forbidden resource'))).toBe(
      'Nie masz uprawnień do podglądu swoich punktów.',
    );
    expect(
      studentPointsErrorMessage(new ApiError(401, 'Sesja wygasła. Zaloguj się ponownie.')),
    ).toBe('Sesja wygasła. Zaloguj się ponownie.');
    expect(
      studentPointsErrorMessage(
        new ApiError(0, 'Brak połączenia z serwerem. Spróbuj ponownie później.'),
      ),
    ).toBe('Brak połączenia z serwerem. Spróbuj ponownie później.');
    expect(studentPointsErrorMessage(new ApiError(500, 'Internal server error'))).toBe(
      'Nie udało się wczytać Twoich punktów. Spróbuj ponownie.',
    );
  });
});
