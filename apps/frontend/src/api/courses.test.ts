// @vitest-environment jsdom
import type { CourseDto } from '@gamification/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, mockApi } from '../test/api';
import { ApiError } from './client';
import {
  courseSaveError,
  coursesLoadErrorMessage,
  createCourse,
  deleteCourse,
  deleteCourseErrorMessage,
  fetchCourseGroups,
  courseGroupsErrorMessage,
  updateCourse,
} from './courses';

const body = {
  name: 'Sieci komputerowe',
  code: 'SK',
  academicYear: '2026/27',
  semester: 'winter',
  degreeLevel: 'bachelor',
  studyForm: 'full_time',
  description: null,
} as const;

const saved: CourseDto = {
  ...body,
  id: 'c1',
  createdBy: 'u1',
  groupCount: 0,
  createdAt: '2026-12-08T10:00:00.000Z',
  updatedAt: '2026-12-08T10:00:00.000Z',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('courses API', () => {
  it('creates, updates and deletes a course', async () => {
    const fetchMock = mockApi({
      'POST /api/courses': [() => jsonResponse(201, saved)],
      'PATCH /api/courses/c1': [() => jsonResponse(200, { ...saved, name: 'SK 2' })],
      'DELETE /api/courses/c1': [() => new Response(null, { status: 204 })],
    });

    await expect(createCourse(body)).resolves.toEqual(saved);
    await expect(updateCourse('c1', { name: 'SK 2' })).resolves.toMatchObject({ name: 'SK 2' });
    await expect(deleteCourse('c1')).resolves.toBeUndefined();

    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual(body);
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({ name: 'SK 2' });
  });

  it('throws ApiError with the status for a conflict', async () => {
    mockApi({
      'POST /api/courses': [
        () =>
          jsonResponse(409, { statusCode: 409, message: 'A course with this code already exists' }),
      ],
    });
    await expect(createCourse(body)).rejects.toMatchObject({ status: 409 });
  });
});

describe('courseSaveError', () => {
  it('puts a 409 next to the code field', () => {
    expect(courseSaveError(new ApiError(409, 'A course with this code already exists'))).toEqual({
      field: 'code',
      message: 'Przedmiot o tym kodzie już istnieje.',
    });
  });

  it('maps backend validation messages to fields', () => {
    expect(
      courseSaveError(new ApiError(400, 'academicYear must match format YYYY/YY (e.g. 2026/27)')),
    ).toMatchObject({ field: 'academicYear' });
    expect(
      courseSaveError(new ApiError(400, 'studyForm must be one of: full_time, part_time')),
    ).toMatchObject({ field: 'studyForm' });
    expect(courseSaveError(new ApiError(400, 'name must not be empty'))).toMatchObject({
      field: 'name',
    });
    expect(courseSaveError(new ApiError(400, 'Request body must be a JSON object'))).toEqual({
      field: null,
      message: 'Sprawdź poprawność danych w formularzu.',
    });
  });

  it('maps 403, 404, a network error and a server error', () => {
    expect(courseSaveError(new ApiError(403, 'Forbidden resource')).message).toBe(
      'Nie masz uprawnień do zarządzania przedmiotami.',
    );
    expect(courseSaveError(new ApiError(404, 'Course not found')).message).toBe(
      'Przedmiot nie istnieje lub został usunięty. Odśwież listę.',
    );
    expect(courseSaveError(new ApiError(0, 'Brak połączenia z serwerem.')).message).toBe(
      'Brak połączenia z serwerem.',
    );
    expect(courseSaveError(new ApiError(500, 'Internal server error')).message).toBe(
      'Nie udało się zapisać przedmiotu. Spróbuj ponownie.',
    );
  });
});

describe('deleteCourseErrorMessage / coursesLoadErrorMessage', () => {
  it('explains why a lecturer cannot delete a course', () => {
    expect(
      deleteCourseErrorMessage(new ApiError(403, 'You can only delete courses you created')),
    ).toBe('Możesz usuwać tylko przedmioty utworzone przez siebie.');
    expect(
      deleteCourseErrorMessage(new ApiError(409, 'Cannot delete a course that still has groups')),
    ).toBe(
      'Nie można usunąć przedmiotu, do którego są przypisane grupy. Może to zrobić administrator.',
    );
    expect(deleteCourseErrorMessage(new ApiError(404, 'Course not found'))).toBe(
      'Przedmiot nie istnieje lub został już usunięty.',
    );
    expect(deleteCourseErrorMessage(new Error('boom'))).toBe(
      'Nie udało się usunąć przedmiotu. Spróbuj ponownie.',
    );
  });

  it('hides English server text when the list fails to load', () => {
    expect(coursesLoadErrorMessage(new ApiError(503, 'Service Unavailable'))).toBe(
      'Nie udało się pobrać listy przedmiotów. Spróbuj ponownie.',
    );
    expect(coursesLoadErrorMessage(new ApiError(403, 'Forbidden resource'))).toBe(
      'Nie masz dostępu do listy przedmiotów.',
    );
  });
});

describe('fetchCourseGroups', () => {
  it('asks the catalog for one course', async () => {
    const fetchMock = mockApi({
      'GET /api/groups/catalog?courseId=c%201': [() => jsonResponse(200, [])],
    });
    await expect(fetchCourseGroups('c 1')).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(courseGroupsErrorMessage(new ApiError(500, 'x'))).toBe(
      'Nie udało się pobrać grup tego przedmiotu.',
    );
  });
});
