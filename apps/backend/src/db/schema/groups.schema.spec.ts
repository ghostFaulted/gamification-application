import { COURSE_SEMESTERS, DEGREE_LEVELS, STUDY_FORMS } from '@gamification/shared';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { courses, courseSemester, degreeLevel, studyForm } from './courses.js';
import { groupStudents } from './group-students.js';
import { groups } from './groups.js';

describe('courses, groups and group_students Drizzle schema', () => {
  it('defines courses table with syllabus metadata, partial unique code index and optional creator FK', () => {
    const config = getTableConfig(courses);

    expect(config.name).toBe('courses');
    expect(config.columns.map((c) => c.name)).toEqual([
      'id',
      'name',
      'code',
      'academicYear',
      'semester',
      'degreeLevel',
      'studyForm',
      'description',
      'createdBy',
      'createdAt',
      'updatedAt',
    ]);

    const byName = new Map(config.columns.map((c) => [c.name, c]));
    expect(byName.get('name')?.notNull).toBe(true);
    expect(byName.get('code')?.notNull).toBe(false);
    expect(byName.get('academicYear')?.notNull).toBe(true);
    expect(byName.get('academicYear')?.getSQLType()).toBe('varchar(7)');
    expect(byName.get('semester')?.notNull).toBe(true);
    expect(byName.get('semester')?.getSQLType()).toBe('course_semester');
    expect(byName.get('degreeLevel')?.notNull).toBe(true);
    expect(byName.get('degreeLevel')?.getSQLType()).toBe('degree_level');
    expect(byName.get('studyForm')?.notNull).toBe(true);
    expect(byName.get('studyForm')?.getSQLType()).toBe('study_form');

    expect(courseSemester.enumValues).toEqual([...COURSE_SEMESTERS]);
    expect(degreeLevel.enumValues).toEqual([...DEGREE_LEVELS]);
    expect(studyForm.enumValues).toEqual([...STUDY_FORMS]);

    expect(config.indexes.map((i) => ({ name: i.config.name, unique: i.config.unique }))).toEqual([
      { name: 'courses_code_unique', unique: true },
    ]);

    expect(config.foreignKeys).toHaveLength(1);
    expect(getTableConfig(config.foreignKeys[0].reference().foreignTable).name).toBe('users');
    expect(config.foreignKeys[0].onDelete).toBe('set null');
  });

  it('defines groups table with course and lecturer FKs and required indexes', () => {
    const config = getTableConfig(groups);

    expect(config.name).toBe('groups');
    expect(config.columns.map((c) => c.name)).toEqual([
      'id',
      'courseId',
      'lecturerId',
      'name',
      'semester',
      'description',
      'createdAt',
      'updatedAt',
    ]);

    const fks = config.foreignKeys.map((fk) => ({
      table: getTableConfig(fk.reference().foreignTable).name,
      onDelete: fk.onDelete,
    }));
    expect(fks).toEqual([
      { table: 'courses', onDelete: 'cascade' },
      { table: 'users', onDelete: 'restrict' },
    ]);

    expect(config.indexes.map((i) => ({ name: i.config.name, unique: i.config.unique }))).toEqual([
      { name: 'groups_course_id_idx', unique: false },
      { name: 'groups_lecturer_id_idx', unique: false },
      { name: 'groups_course_name_unique', unique: true },
    ]);
  });

  it('defines group_students join table with composite PK, cascade FKs and student index', () => {
    const config = getTableConfig(groupStudents);

    expect(config.name).toBe('group_students');
    expect(config.columns.map((c) => c.name)).toEqual(['groupId', 'studentId', 'assignedAt']);

    expect(config.primaryKeys).toHaveLength(1);
    expect(config.primaryKeys[0].name).toBe('group_students_pk');
    expect(config.primaryKeys[0].columns.map((c) => c.name)).toEqual(['groupId', 'studentId']);

    const fks = config.foreignKeys.map((fk) => ({
      table: getTableConfig(fk.reference().foreignTable).name,
      onDelete: fk.onDelete,
    }));
    expect(fks).toEqual([
      { table: 'groups', onDelete: 'cascade' },
      { table: 'users', onDelete: 'cascade' },
    ]);

    expect(config.indexes.map((i) => ({ name: i.config.name, unique: i.config.unique }))).toEqual([
      { name: 'group_students_student_id_idx', unique: false },
    ]);
  });
});
