import type { CourseDto } from '@gamification/shared';
import { describe, expect, it } from 'vitest';
import {
  academicYearError,
  courseCountLabel,
  courseDetails,
  courseMatchesQuery,
  courseFormValues,
  coursesWithCode,
  defaultAcademicYear,
  defaultSemester,
  groupCountAccusative,
  toCourseRequest,
  validateCourseValues,
} from './courses';

const course: CourseDto = {
  id: 'c1',
  name: 'Programowanie obiektowe',
  code: 'PO',
  academicYear: '2026/27',
  semester: 'winter',
  degreeLevel: 'bachelor',
  studyForm: 'full_time',
  description: null,
  createdBy: 'u1',
  groupCount: 2,
  createdAt: '2026-11-18T10:00:00.000Z',
  updatedAt: '2026-11-18T10:00:00.000Z',
};

describe('defaultAcademicYear / defaultSemester', () => {
  it('uses the year that starts in September', () => {
    expect(defaultAcademicYear(new Date(2026, 11, 8))).toBe('2026/27');
    expect(defaultAcademicYear(new Date(2027, 2, 1))).toBe('2026/27');
    expect(defaultAcademicYear(new Date(2099, 9, 1))).toBe('2099/00');
  });

  it('suggests the summer semester from February to June', () => {
    expect(defaultSemester(new Date(2026, 11, 8))).toBe('winter');
    expect(defaultSemester(new Date(2027, 1, 20))).toBe('summer');
    expect(defaultSemester(new Date(2027, 6, 1))).toBe('winter');
  });
});

describe('academicYearError', () => {
  it('accepts consecutive years in YYYY/YY format', () => {
    expect(academicYearError(' 2026/27 ')).toBeUndefined();
    expect(academicYearError('2099/00')).toBeUndefined();
  });

  it('rejects an empty value, a wrong format and non-consecutive years', () => {
    expect(academicYearError('')).toBe('Podaj rok akademicki, np. 2026/27.');
    expect(academicYearError('2026/2027')).toBe(
      'Rok akademicki musi mieć format RRRR/RR, np. 2026/27.',
    );
    expect(academicYearError('2026/28')).toBe(
      'Rok akademicki musi obejmować dwa kolejne lata, np. 2026/27.',
    );
  });
});

describe('validateCourseValues / toCourseRequest', () => {
  it('requires a name and checks the lengths', () => {
    const values = { ...courseFormValues(null, new Date(2026, 11, 8)), name: '  ' };
    expect(validateCourseValues(values)).toEqual({ name: 'Podaj nazwę przedmiotu.' });
    expect(
      validateCourseValues({ ...values, name: 'x'.repeat(161), code: 'k'.repeat(65) }),
    ).toEqual({
      name: 'Nazwa przedmiotu może mieć maksymalnie 160 znaków.',
      code: 'Kod może mieć maksymalnie 64 znaki.',
    });
  });

  it('trims texts and sends an empty code and description as null', () => {
    const values = {
      ...courseFormValues(null, new Date(2026, 11, 8)),
      name: '  Sieci komputerowe ',
      code: '   ',
    };
    expect(toCourseRequest(values)).toEqual({
      name: 'Sieci komputerowe',
      code: null,
      academicYear: '2026/27',
      semester: 'winter',
      degreeLevel: 'bachelor',
      studyForm: 'full_time',
      description: null,
    });
  });

  it('fills the form from an existing course', () => {
    expect(courseFormValues(course)).toMatchObject({
      name: course.name,
      code: 'PO',
      description: '',
    });
  });
});

describe('coursesWithCode', () => {
  const other = { ...course, id: 'c2', code: 'BD' };

  it('finds a code case-insensitively and ignores the edited course', () => {
    expect(coursesWithCode([course, other], ' po ')).toEqual([course]);
    expect(coursesWithCode([course, other], 'PO', 'c1')).toEqual([]);
    expect(coursesWithCode([course, { ...other, code: null }], '')).toEqual([]);
  });
});

describe('Polish plurals', () => {
  it('counts courses and groups', () => {
    expect([1, 3, 5, 12, 22].map(courseCountLabel)).toEqual([
      '1 przedmiot',
      '3 przedmioty',
      '5 przedmiotów',
      '12 przedmiotów',
      '22 przedmioty',
    ]);
    expect([1, 2, 5, 14, 24].map(groupCountAccusative)).toEqual([
      '1 grupę',
      '2 grupy',
      '5 grup',
      '14 grup',
      '24 grupy',
    ]);
  });
});

describe('courseMatchesQuery / courseDetails', () => {
  it('searches the name and the code without case or diacritics', () => {
    expect(courseMatchesQuery(course, 'obiekt')).toBe(true);
    expect(courseMatchesQuery(course, 'po')).toBe(true);
    expect(courseMatchesQuery({ name: 'Języki formalne', code: null }, 'jezyki')).toBe(true);
    expect(courseMatchesQuery({ name: 'Bazy danych', code: null }, 'po')).toBe(false);
    expect(courseMatchesQuery(course, '  ')).toBe(true);
  });

  it('describes a course option', () => {
    expect(courseDetails(course)).toBe('2026/27 · zimowy · I stopnia (licencjackie), stacjonarne');
  });
});
