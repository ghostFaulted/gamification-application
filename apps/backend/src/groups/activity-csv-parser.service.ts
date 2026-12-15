import path from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import type { ActivityStudentIdentifier } from '@gamification/shared';
import { CsvError, parse } from 'csv-parse/sync';
import { MAX_CSV_SIZE_BYTES, type UploadedCsvFile } from '../users/csv-parser.service';

export type CsvDelimiter = ',' | ';';

export interface CsvTable {
  delimiter: CsvDelimiter;
  /** Header cells of the first record, trimmed, in file order (may contain duplicates or blanks). */
  headers: string[];
  rows: CsvDataRow[];
}

export interface CsvDataRow {
  /** 1-based line in the file where the record ends (blank lines included). */
  row: number;
  cells: string[];
}

/** Column mapping sent with the upload; columns are named by their header. */
export interface ActivityImportMapping {
  studentColumn: string;
  studentIdentifier: ActivityStudentIdentifier;
  resultColumn: string;
}

export interface ActivityImportRow {
  row: number;
  /** Login, lowercased (email mode: the part before "@"). */
  login: string;
  /** Trimmed value of the result column. */
  result: string;
}

export interface ActivityImportRowError {
  row: number;
  /** Value of the student column as written in the file. */
  value: string;
  reason: string;
}

export interface ParsedActivityCsv {
  rows: ActivityImportRow[];
  errors: ActivityImportRowError[];
}

interface CsvRecordWithInfo {
  record: string[];
  info: { lines: number };
}

// Same as CsvParserService: a stray LF in a CRLF file (or the reverse) ends a record.
const RECORD_DELIMITERS = ['\r\n', '\n', '\r'];
const MAX_LOGIN_LENGTH = 64;
const LOGIN_PATTERN = /^[a-z0-9._-]+$/;
const ALLOWED_MIME_TYPES = new Set([
  'text/csv',
  'application/csv',
  'text/plain',
  'application/vnd.ms-excel',
  'application/octet-stream',
]);

/** Case-, whitespace- and Unicode-form-insensitive header name ("E-\u00a0mail" -> "e-mail"). */
export function normalizeHeader(header: string): string {
  return header.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Picks "," or ";" for a CSV with arbitrary headers: the delimiter that splits the header
 * record into more columns wins; a tie means ",".
 */
export function detectDelimiter(text: string): CsvDelimiter {
  const count = (delimiter: CsvDelimiter): number => {
    try {
      const records = parse(text, {
        bom: true,
        delimiter,
        trim: true,
        skip_empty_lines: true,
        record_delimiter: RECORD_DELIMITERS,
        to: 1,
      }) as string[][];
      return records[0]?.length ?? 0;
    } catch (error) {
      if (error instanceof CsvError) return 0;
      throw error;
    }
  };
  return count(';') > count(',') ? ';' : ',';
}

/**
 * Reads an uploaded activity results CSV (SCRUM-147): the same file checks as the student
 * imports (extension, MIME type, size, UTF-8), "," or ";" as the delimiter, the first record
 * as the header. Column mapping is applied separately by parseRows.
 */
@Injectable()
export class ActivityCsvParserService {
  readTable(file: UploadedCsvFile | undefined): CsvTable {
    if (!file) {
      throw new BadRequestException('CSV file is required');
    }
    if (path.extname(file.originalname).toLowerCase() !== '.csv') {
      throw new BadRequestException('Invalid file extension. Only .csv files are allowed');
    }
    if (file.mimetype && !ALLOWED_MIME_TYPES.has(file.mimetype.toLowerCase())) {
      throw new BadRequestException('Invalid file MIME type. Expected a CSV file');
    }
    if (file.buffer.length === 0) {
      throw new BadRequestException('CSV file is empty');
    }
    if (file.buffer.length > MAX_CSV_SIZE_BYTES) {
      throw new BadRequestException('CSV file exceeds maximum allowed size of 5 MB');
    }
    if (file.buffer.includes(0)) {
      throw new BadRequestException('Invalid file content. Expected a UTF-8 CSV file');
    }

    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(file.buffer);
    } catch {
      throw new BadRequestException('CSV file must be encoded in valid UTF-8');
    }

    const delimiter = detectDelimiter(text);
    let records: CsvRecordWithInfo[];
    try {
      records = parse(text, {
        bom: true,
        delimiter,
        trim: true,
        skip_empty_lines: true,
        record_delimiter: RECORD_DELIMITERS,
        relax_column_count: true,
        info: true,
      }) as unknown as CsvRecordWithInfo[];
    } catch (error) {
      if (error instanceof CsvError) {
        throw new BadRequestException(`Malformed CSV file: ${error.message}`);
      }
      throw error;
    }

    if (records.length === 0) {
      throw new BadRequestException('CSV file is empty');
    }
    if (records.some(({ record }) => record.some((field) => /[\r\n]/.test(field)))) {
      throw new BadRequestException('CSV values must not contain line breaks');
    }

    const [header, ...rows] = records;
    return {
      delimiter,
      headers: header.record,
      rows: rows.map(({ record, info }) => ({ row: info.lines, cells: record })),
    };
  }

  /**
   * Resolves the mapped columns and extracts the student login and result of every data row.
   * Rows without a usable student identifier go to errors; the result value is interpreted
   * later, according to the activity type.
   */
  parseRows(table: CsvTable, mapping: ActivityImportMapping): ParsedActivityCsv {
    const studentIndex = this.resolveColumn(table.headers, mapping.studentColumn, 'studentColumn');
    const resultIndex = this.resolveColumn(table.headers, mapping.resultColumn, 'resultColumn');
    if (studentIndex === resultIndex) {
      throw new BadRequestException('studentColumn and resultColumn must be different columns');
    }

    const rows: ActivityImportRow[] = [];
    const errors: ActivityImportRowError[] = [];
    for (const { row, cells } of table.rows) {
      const rawStudent = cells[studentIndex] ?? '';
      const result = (cells[resultIndex] ?? '').trim();
      const login = this.toLogin(rawStudent, mapping.studentIdentifier);
      if (typeof login !== 'string') {
        errors.push({ row, value: rawStudent, reason: login.reason });
        continue;
      }
      rows.push({ row, login, result });
    }
    return { rows, errors };
  }

  private resolveColumn(headers: string[], name: string, field: string): number {
    const wanted = normalizeHeader(name);
    const matches = headers.flatMap((header, index) =>
      normalizeHeader(header) === wanted ? [index] : [],
    );
    if (matches.length === 0) {
      throw new BadRequestException(`${field} "${name}" is not a header of the CSV file`);
    }
    if (matches.length > 1) {
      throw new BadRequestException(
        `${field} "${name}" matches more than one header of the CSV file`,
      );
    }
    return matches[0];
  }

  private toLogin(raw: string, identifier: ActivityStudentIdentifier): string | { reason: string } {
    let value = raw.trim().toLowerCase();
    if (identifier === 'email') {
      if (value.length === 0) return { reason: 'E-mail is empty' };
      const at = value.lastIndexOf('@');
      if (at <= 0 || at === value.length - 1) return { reason: 'E-mail is not a valid address' };
      value = value.slice(0, at);
    }
    if (value.length === 0) return { reason: 'Login is empty' };
    if (value.length > MAX_LOGIN_LENGTH) {
      return { reason: `Login exceeds ${MAX_LOGIN_LENGTH} characters` };
    }
    if (!LOGIN_PATTERN.test(value)) return { reason: 'Login contains invalid characters' };
    return value;
  }
}
