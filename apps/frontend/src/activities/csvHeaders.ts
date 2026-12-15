export type CsvDelimiter = ',' | ';';

export interface CsvHeaderPreview {
  delimiter: CsvDelimiter;
  /** Header cells, trimmed, in file order. */
  headers: string[];
  /** Number of data rows (blank lines not counted). */
  dataRows: number;
  /** Header positions (0-based) whose name appears more than once (case-insensitive). */
  duplicateIndexes: number[];
}

export type CsvHeaderResult =
  { ok: true; preview: CsvHeaderPreview } | { ok: false; message: string };

/** Same limit as the backend upload (MAX_CSV_SIZE_BYTES). */
export const MAX_CSV_SIZE_BYTES = 5 * 1024 * 1024;

/** Case-, whitespace- and Unicode-form-insensitive header name, like the backend. */
export function normalizeHeader(header: string): string {
  return header.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

interface Record {
  cells: string[];
}

/**
 * Splits CSV text into records. Quoted fields may contain the delimiter, quotes ("") and
 * line breaks; CRLF, LF and CR end a record. Returns null for an unterminated quote.
 */
function splitRecords(text: string, delimiter: CsvDelimiter): Record[] | null {
  const records: Record[] = [];
  let cells: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const endRecord = () => {
    cells.push(field.trim());
    records.push({ cells });
    cells = [];
    field = '';
  };

  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else {
        field += ch;
      }
      i += 1;
      continue;
    }
    if (ch === '"' && field.trim() === '') {
      quoted = true;
      field = '';
      i += 1;
      continue;
    }
    if (ch === delimiter) {
      cells.push(field.trim());
      field = '';
      i += 1;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      endRecord();
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (quoted) return null;
  if (field !== '' || cells.length > 0) endRecord();
  return records;
}

const isBlank = (record: Record) => record.cells.every((cell) => cell === '');

/** The delimiter that splits the header into more columns wins; a tie means ",". */
export function detectDelimiter(text: string): CsvDelimiter {
  const columns = (delimiter: CsvDelimiter) => {
    const records = splitRecords(text, delimiter);
    const header = records?.find((record) => !isBlank(record));
    return header?.cells.length ?? 0;
  };
  return columns(';') > columns(',') ? ';' : ',';
}

/**
 * Reads the header row of an activity results CSV on the client (SCRUM-148), with the same
 * rules as the backend parser: UTF-8, "," or ";" delimiter, first non-empty record is the header.
 */
export function readCsvHeaders(text: string): CsvHeaderResult {
  const content = text.replace(/^\uFEFF/, '');
  if (content.includes('\0')) {
    return { ok: false, message: 'Plik nie jest poprawnym plikiem CSV w kodowaniu UTF-8.' };
  }
  const delimiter = detectDelimiter(content);
  const records = splitRecords(content, delimiter);
  if (!records) {
    return { ok: false, message: 'Nie można odczytać pliku CSV: niedomknięty cudzysłów.' };
  }
  const nonBlank = records.filter((record) => !isBlank(record));
  if (nonBlank.length === 0) {
    return { ok: false, message: 'Plik CSV jest pusty.' };
  }
  const headers = nonBlank[0].cells;
  if (headers.every((header) => header === '')) {
    return { ok: false, message: 'Plik CSV nie zawiera nagłówków kolumn.' };
  }
  const counts = new Map<string, number>();
  for (const header of headers) {
    const key = normalizeHeader(header);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const duplicateIndexes = headers.flatMap((header, index) =>
    (counts.get(normalizeHeader(header)) ?? 0) > 1 ? [index] : [],
  );
  return {
    ok: true,
    preview: { delimiter, headers, dataRows: nonBlank.length - 1, duplicateIndexes },
  };
}

/** Reads a File as UTF-8 text; rejects files that are not valid UTF-8. */
export async function readFileAsUtf8(file: File): Promise<string | null> {
  const buffer = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return null;
  }
}
