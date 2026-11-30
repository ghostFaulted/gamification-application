import type { GroupCatalogItemDto } from '@gamification/shared';
import { describe, expect, it } from 'vitest';
import { courseHeading, groupCatalogByCourse } from './studentGroups';

const poA: GroupCatalogItemDto = {
  id: 'group-a',
  courseId: 'course-po',
  courseName: 'Programowanie obiektowe',
  courseCode: 'PO',
  name: 'Programowanie obiektowe – gr. 1',
  semester: 'zimowy 2026/2027',
  lecturerLogin: 'lecturer1',
};

const poB: GroupCatalogItemDto = {
  ...poA,
  id: 'group-b',
  name: 'Programowanie obiektowe – gr. 2',
};

const bd: GroupCatalogItemDto = {
  id: 'group-c',
  courseId: 'course-bd',
  courseName: 'Bazy danych',
  courseCode: null,
  name: 'Bazy danych – gr. 1',
  semester: null,
  lecturerLogin: 'lecturer2',
};

describe('groupCatalogByCourse', () => {
  it('returns an empty list for an empty catalog', () => {
    expect(groupCatalogByCourse([])).toEqual([]);
  });

  it('keeps API order and collects groups of the same course under one heading', () => {
    const sections = groupCatalogByCourse([bd, poA, poB]);

    expect(sections).toEqual([
      {
        courseId: 'course-bd',
        courseName: 'Bazy danych',
        courseCode: null,
        groups: [bd],
      },
      {
        courseId: 'course-po',
        courseName: 'Programowanie obiektowe',
        courseCode: 'PO',
        groups: [poA, poB],
      },
    ]);
    expect(courseHeading(sections[0])).toBe('Bazy danych');
    expect(courseHeading(sections[1])).toBe('Programowanie obiektowe (PO)');
  });
});
