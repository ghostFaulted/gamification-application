import { BadRequestException } from '@nestjs/common';
import { ACTIVITY_STUDENT_IDENTIFIERS, type ActivityStudentIdentifier } from '@gamification/shared';
import type { ActivityImportMapping } from './activity-csv-parser.service';

export const MAX_IMPORT_COLUMN_NAME_LENGTH = 200;

function readText(body: Record<string, unknown>, field: string): string {
  const value = body[field];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new BadRequestException(`${field} is required`);
  }
  if (value.length > MAX_IMPORT_COLUMN_NAME_LENGTH) {
    throw new BadRequestException(
      `${field} must be at most ${MAX_IMPORT_COLUMN_NAME_LENGTH} characters`,
    );
  }
  return value.trim();
}

/** Validates the text fields of the multipart import request. */
export function parseActivityImportMapping(body: unknown): ActivityImportMapping {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new BadRequestException('studentColumn, studentIdentifier and resultColumn are required');
  }
  const fields = body as Record<string, unknown>;
  const studentColumn = readText(fields, 'studentColumn');
  const resultColumn = readText(fields, 'resultColumn');
  const identifier = fields.studentIdentifier;
  if (
    typeof identifier !== 'string' ||
    !(ACTIVITY_STUDENT_IDENTIFIERS as readonly string[]).includes(identifier.trim().toLowerCase())
  ) {
    throw new BadRequestException("studentIdentifier must be 'login' or 'email'");
  }
  return {
    studentColumn,
    studentIdentifier: identifier.trim().toLowerCase() as ActivityStudentIdentifier,
    resultColumn,
  };
}
