import path from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { CsvError, parse } from 'csv-parse/sync';

export interface UploadedCsvFile {
  originalname: string;
  mimetype?: string;
  buffer: Buffer;
}

export interface CsvRowError {
  row: number;
  value: string;
  reason: string;
}

export interface ParsedUsersCsvResult {
  validLogins: string[];
  invalidRowsCount: number;
  errors: CsvRowError[];
}

type CsvDelimiter = ',' | ';';

/**
 * Where a row's login comes from.
 * - "login" column (USOS-style), or
 * - Moodle grade export (no "login"): LDAP / users.login = local-part of "E-mail"
 *   (lowercase). "Numer ID" is required only to recognise the Moodle format; it is not
 *   used as the login (SCRUM-99). Points columns are ignored.
 */
type LoginSource = { kind: 'login'; index: number } | { kind: 'moodle-email'; index: number };

// A parsed record with `info.lines`: its line in the source file (blank lines included).
interface CsvRecordWithInfo {
  record: string[];
  info: { lines: number };
}

// Explicit, so a stray LF in a CRLF file (or the reverse) ends a record instead of being
// trimmed away and merging two rows. CRLF must come first.
const RECORD_DELIMITERS = ['\r\n', '\n', '\r'];

export const MAX_CSV_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_LOGIN_LENGTH = 64;
const LOGIN_PATTERN = /^[a-z0-9._-]+$/;
const LOGIN_HEADER = 'login';
const MOODLE_ID_HEADER = 'numer id';
const MOODLE_EMAIL_HEADER = 'e-mail';
const ALLOWED_MIME_TYPES = new Set([
  'text/csv',
  'application/csv',
  'text/plain',
  'application/vnd.ms-excel',
  'application/octet-stream',
]);

/** Case-, whitespace- and Unicode-form-insensitive header name ("Numer\u00a0ID" -> "numer id"). */
function normalizeHeader(header: string): string {
  return header.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

@Injectable()
export class CsvParserService {
  parseUsersCsv(file: UploadedCsvFile | undefined): ParsedUsersCsvResult {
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

    const delimiter = this.detectDelimiter(text);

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

    // info.lines is the last line of a record, so it is exact only for single-line values.
    if (records.some(({ record }) => record.some((field) => /[\r\n]/.test(field)))) {
      throw new BadRequestException('CSV values must not contain line breaks');
    }

    const source = this.resolveLoginSource(records[0].record);
    const validLogins: string[] = [];
    const errors: CsvRowError[] = [];

    for (let i = 1; i < records.length; i += 1) {
      const { record: row, info } = records[i];
      const rowNumber = info.lines;
      const rawValue = row[source.index] ?? '';
      let normalized = rawValue.trim().toLowerCase();

      if (source.kind === 'moodle-email') {
        if (normalized.length === 0) {
          errors.push({ row: rowNumber, value: rawValue, reason: 'E-mail is empty' });
          continue;
        }
        const at = normalized.lastIndexOf('@');
        if (at <= 0 || at === normalized.length - 1) {
          errors.push({ row: rowNumber, value: rawValue, reason: 'E-mail is not a valid address' });
          continue;
        }
        normalized = normalized.slice(0, at);
      }

      if (normalized.length === 0) {
        errors.push({ row: rowNumber, value: rawValue, reason: 'Login is empty' });
        continue;
      }

      if (normalized.length > MAX_LOGIN_LENGTH) {
        errors.push({
          row: rowNumber,
          value: rawValue,
          reason: `Login exceeds ${MAX_LOGIN_LENGTH} characters`,
        });
        continue;
      }

      if (!LOGIN_PATTERN.test(normalized)) {
        errors.push({
          row: rowNumber,
          value: rawValue,
          reason: 'Login contains invalid characters',
        });
        continue;
      }

      validLogins.push(normalized);
    }

    return {
      validLogins,
      invalidRowsCount: errors.length,
      errors,
    };
  }

  private resolveLoginSource(headerRow: string[]): LoginSource {
    const headers = headerRow.map(normalizeHeader);
    const columnsNamed = (name: string) =>
      headers.flatMap((header, index) => (header === name ? [index] : []));

    const loginIndices = columnsNamed(LOGIN_HEADER);
    if (loginIndices.length > 1) {
      throw new BadRequestException('CSV file contains duplicate "login" header columns');
    }
    if (loginIndices.length === 1) {
      return { kind: 'login', index: loginIndices[0] };
    }

    const idIndices = columnsNamed(MOODLE_ID_HEADER);
    const emailIndices = columnsNamed(MOODLE_EMAIL_HEADER);
    if (idIndices.length === 0 || emailIndices.length === 0) {
      throw new BadRequestException(
        'CSV file is missing required "login" header (or the Moodle export columns "Numer ID" and "E-mail")',
      );
    }
    if (idIndices.length > 1 || emailIndices.length > 1) {
      throw new BadRequestException(
        'CSV file contains duplicate "Numer ID" or "E-mail" header columns',
      );
    }
    return { kind: 'moodle-email', index: emailIndices[0] };
  }

  private detectDelimiter(text: string): CsvDelimiter {
    const candidates: CsvDelimiter[] = [',', ';'];
    let bestDelimiter: CsvDelimiter = ',';
    // Source rank first (login > Moodle > duplicate login > none), column count only ties.
    let bestSourceRank = -1;
    let bestColumnCount = -1;

    for (const delimiter of candidates) {
      const header = this.parseHeaderWithDelimiter(text, delimiter);
      if (!header) {
        continue;
      }

      const headers = header.map(normalizeHeader);
      const loginCount = headers.filter((h) => h === LOGIN_HEADER).length;
      const isMoodle = headers.includes(MOODLE_ID_HEADER) && headers.includes(MOODLE_EMAIL_HEADER);
      const sourceRank = loginCount === 1 ? 3 : isMoodle ? 2 : loginCount > 0 ? 1 : 0;

      if (
        sourceRank > bestSourceRank ||
        (sourceRank === bestSourceRank && header.length > bestColumnCount)
      ) {
        bestSourceRank = sourceRank;
        bestColumnCount = header.length;
        bestDelimiter = delimiter;
      }
    }

    return bestDelimiter;
  }

  private parseHeaderWithDelimiter(text: string, delimiter: CsvDelimiter): string[] | null {
    try {
      const records = parse(text, {
        bom: true,
        delimiter,
        trim: true,
        skip_empty_lines: true,
        record_delimiter: RECORD_DELIMITERS,
        to: 1,
      }) as string[][];

      return records[0] ?? null;
    } catch (error) {
      if (error instanceof CsvError) {
        return null;
      }
      throw error;
    }
  }
}
