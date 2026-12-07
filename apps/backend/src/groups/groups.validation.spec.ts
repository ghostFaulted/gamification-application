import { BadRequestException } from '@nestjs/common';
import {
  MAX_COURSE_CODE_LENGTH,
  MAX_COURSE_NAME_LENGTH,
  MAX_GROUP_NAME_LENGTH,
  MAX_GROUP_SEMESTER_LENGTH,
  MAX_POINTS_AMOUNT_ABS,
  MAX_POINTS_COMMENT_LENGTH,
  parseAwardPointsBody,
  parseCreateCourseBody,
  parseCreateGroupBody,
  parseUpdateCourseBody,
  parseUpdateGroupBody,
  parseUuid,
} from './groups.validation';

const VALID_UUID = '11111111-1111-4111-8111-111111111111';

const VALID_COURSE = {
  name: '  Inżynieria oprogramowania  ',
  code: '  06INFS  ',
  academicYear: ' 2026/27 ',
  semester: 'winter',
  degreeLevel: 'engineer',
  studyForm: 'full_time',
  description: '   ',
};

describe('groups.validation', () => {
  it('validates and normalizes UUIDs', () => {
    expect(parseUuid(`  ${VALID_UUID.toUpperCase()} `, 'id')).toBe(VALID_UUID);
    expect(() => parseUuid('not-a-uuid', 'id')).toThrow(BadRequestException);
    expect(() => parseUuid(123, 'id')).toThrow(BadRequestException);
  });

  it('parses valid create course payloads and turns blank optional fields into null', () => {
    expect(parseCreateCourseBody(VALID_COURSE)).toEqual({
      name: 'Inżynieria oprogramowania',
      code: '06INFS',
      academicYear: '2026/27',
      semester: 'winter',
      degreeLevel: 'engineer',
      studyForm: 'full_time',
      description: null,
    });

    expect(parseCreateCourseBody({ ...VALID_COURSE, academicYear: '1999/00' }).academicYear).toBe(
      '1999/00',
    );
  });

  it('rejects invalid course payloads', () => {
    expect(() => parseCreateCourseBody(null)).toThrow(BadRequestException);
    expect(() => parseCreateCourseBody({ ...VALID_COURSE, name: '   ' })).toThrow(
      BadRequestException,
    );
    expect(() =>
      parseCreateCourseBody({ ...VALID_COURSE, name: 'a'.repeat(MAX_COURSE_NAME_LENGTH + 1) }),
    ).toThrow(BadRequestException);
    expect(() =>
      parseCreateCourseBody({ ...VALID_COURSE, code: 'x'.repeat(MAX_COURSE_CODE_LENGTH + 1) }),
    ).toThrow(BadRequestException);
    expect(() => parseCreateCourseBody({ ...VALID_COURSE, academicYear: '2026/2027' })).toThrow(
      BadRequestException,
    );
    expect(() => parseCreateCourseBody({ ...VALID_COURSE, academicYear: '2026/28' })).toThrow(
      BadRequestException,
    );
    expect(() => parseCreateCourseBody({ ...VALID_COURSE, academicYear: '2026/26' })).toThrow(
      BadRequestException,
    );
    expect(() => parseCreateCourseBody({ ...VALID_COURSE, semester: 'autumn' })).toThrow(
      BadRequestException,
    );
    expect(() => parseCreateCourseBody({ ...VALID_COURSE, degreeLevel: 'phd' })).toThrow(
      BadRequestException,
    );
    expect(() => parseCreateCourseBody({ ...VALID_COURSE, studyForm: 'remote' })).toThrow(
      BadRequestException,
    );
  });

  it('parses partial course update payloads and rejects empty or invalid patches', () => {
    expect(
      parseUpdateCourseBody({
        name: '  Nowa nazwa ',
        code: '   ',
        academicYear: '2027/28',
        semester: 'summer',
        degreeLevel: 'master_post_eng',
        studyForm: 'part_time',
        description: null,
      }),
    ).toEqual({
      name: 'Nowa nazwa',
      code: null,
      academicYear: '2027/28',
      semester: 'summer',
      degreeLevel: 'master_post_eng',
      studyForm: 'part_time',
      description: null,
    });

    expect(() => parseUpdateCourseBody({})).toThrow(BadRequestException);
    expect(() => parseUpdateCourseBody({ unknown: 'field' })).toThrow(BadRequestException);
    expect(() => parseUpdateCourseBody({ academicYear: '2026/29' })).toThrow(BadRequestException);
    expect(() => parseUpdateCourseBody({ name: null })).toThrow(BadRequestException);
  });

  it('parses valid create group payloads', () => {
    expect(
      parseCreateGroupBody({
        courseId: VALID_UUID,
        name: '  Grupa 1 ',
        semester: ' 2026/27-Z ',
        description: 'Wtorek 10:15',
      }),
    ).toEqual({
      courseId: VALID_UUID,
      name: 'Grupa 1',
      semester: '2026/27-Z',
      description: 'Wtorek 10:15',
    });
  });

  it('rejects invalid create group payloads', () => {
    expect(() => parseCreateGroupBody({ courseId: 'bad', name: 'G1' })).toThrow(
      BadRequestException,
    );
    expect(() =>
      parseCreateGroupBody({ courseId: VALID_UUID, name: 'x'.repeat(MAX_GROUP_NAME_LENGTH + 1) }),
    ).toThrow(BadRequestException);
    expect(() =>
      parseCreateGroupBody({
        courseId: VALID_UUID,
        name: 'G1',
        semester: 'x'.repeat(MAX_GROUP_SEMESTER_LENGTH + 1),
      }),
    ).toThrow(BadRequestException);
  });

  it('parses partial update payloads and rejects empty patches', () => {
    expect(parseUpdateGroupBody({ name: '  Nowa nazwa ', semester: null })).toEqual({
      name: 'Nowa nazwa',
      semester: null,
    });
    expect(() => parseUpdateGroupBody({})).toThrow(BadRequestException);
    expect(() => parseUpdateGroupBody({ unknown: 'field' })).toThrow(BadRequestException);
  });

  it('parses award-points payloads and rejects invalid amounts', () => {
    expect(parseAwardPointsBody({ amount: 1.5, comment: '  OK ' })).toEqual({
      amount: 1.5,
      comment: 'OK',
    });
    expect(parseAwardPointsBody({ amount: -2 })).toEqual({ amount: -2, comment: null });
    expect(parseAwardPointsBody({ amount: 0.01 })).toEqual({ amount: 0.01, comment: null });
    expect(parseAwardPointsBody({ amount: -0.01 })).toEqual({ amount: -0.01, comment: null });
    // Large 2-dp amounts must not fail the float cent check (was broken with abs tolerance).
    expect(parseAwardPointsBody({ amount: 67_108_864.01 })).toEqual({
      amount: 67_108_864.01,
      comment: null,
    });

    expect(() => parseAwardPointsBody({ amount: 0 })).toThrow(BadRequestException);
    expect(() => parseAwardPointsBody({ amount: 1e-12 })).toThrow(BadRequestException);
    expect(() => parseAwardPointsBody({ amount: 1.234 })).toThrow(BadRequestException);
    expect(() => parseAwardPointsBody({ amount: 0.125 })).toThrow(BadRequestException);
    expect(() => parseAwardPointsBody({ amount: Number.NaN })).toThrow(BadRequestException);
    expect(() => parseAwardPointsBody({ amount: MAX_POINTS_AMOUNT_ABS })).toThrow(
      BadRequestException,
    );
    expect(() =>
      parseAwardPointsBody({ amount: 1, comment: 'x'.repeat(MAX_POINTS_COMMENT_LENGTH + 1) }),
    ).toThrow(BadRequestException);
  });
});
