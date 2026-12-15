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

/** Case-, whitespace- and Unicode-form-insensitive header name, like the backend. */
export function normalizeHeader(header: string): string {
  return header.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

interface Record {
  cells: string[];
}

const RECORD_DELIMITERS = ['\r', '\n'];
/**
 * Whitespace trimmed by csv-parse: the ECMAScript WhiteSpace + LineTerminator set, the same
 * as String.prototype.trim(). Line breaks never reach these checks; they end a record.
 */
const isTrimable = (ch: string) => ch.trim() === '';
/**
 * After a closing quote the backend accepts only space, tab, form feed and vertical tab
 * (multi-byte whitespace such as NBSP is rejected there), so the same set is used here.
 */
const isTrimableAfterQuote = (ch: string) =>
  ch === ' ' || ch === '\t' || ch === '\f' || ch === '\v';

/**
 * Splits CSV text into records the way the backend parser does (csv-parse 7.0.3 with
 * trim, skip_empty_lines and relax_column_count, without relax_quotes):
 * - quoted fields may contain the delimiter, quotes ("") and line breaks; CRLF, LF and CR end a record;
 * - a quote inside an unquoted field, or a character other than spaces/tabs after a closing
 *   quote (other than space, tab, form feed or vertical tab), makes the text invalid for this delimiter;
 * - records that are physically empty lines (or only whitespace) are skipped, while
 *   delimiter-only records such as ";;" and quoted empty fields such as `""` are kept.
 * Returns null when the text is invalid for the delimiter.
 */
function splitRecords(text: string, delimiter: CsvDelimiter): Record[] | null {
  const records: Record[] = [];
  let cells: string[] = [];
  let field = '';
  let quoting = false;
  let wasQuoting = false;
  let i = 0;

  const endField = () => {
    // Like csv-parse with trim: unquoted fields are trimmed, quoted fields keep their spaces.
    cells.push(wasQuoting ? field : field.trim());
    field = '';
    wasQuoting = false;
  };
  const endRecord = () => {
    // skip_empty_lines: a line without any field content, delimiter or quotes.
    const emptyLine = !wasQuoting && cells.length === 0 && field === '';
    endField();
    if (!emptyLine) records.push({ cells });
    cells = [];
  };

  while (i < text.length) {
    const ch = text[i];
    if (quoting) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoting = false;
        wasQuoting = true;
      } else {
        field += ch;
      }
      i += 1;
      continue;
    }
    if (ch === delimiter) {
      endField();
      i += 1;
      continue;
    }
    if (RECORD_DELIMITERS.includes(ch)) {
      endRecord();
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    if (ch === '"') {
      if (wasQuoting || field !== '') return null; // INVALID_OPENING_QUOTE
      quoting = true;
      i += 1;
      continue;
    }
    if (wasQuoting) {
      // After a closing quote only space/tab/form feed/vertical tab may follow.
      if (!isTrimableAfterQuote(ch)) return null; // CSV_INVALID_CLOSING_QUOTE
      i += 1;
      continue;
    }
    if (isTrimable(ch) && field === '') {
      i += 1; // leading whitespace of an unquoted field (ltrim)
      continue;
    }
    field += ch;
    i += 1;
  }
  if (quoting) return null;
  if (wasQuoting || cells.length > 0 || field !== '') endRecord();
  return records;
}

interface DelimiterScore {
  parsed: boolean;
  columns: number;
  consistentRows: number;
  dataRows: number;
}

function scoreDelimiter(text: string, delimiter: CsvDelimiter): DelimiterScore {
  const records = splitRecords(text, delimiter);
  if (!records) return { parsed: false, columns: 0, consistentRows: 0, dataRows: 0 };
  const [header, ...rows] = records;
  const columns = header?.cells.length ?? 0;
  return {
    parsed: true,
    columns,
    consistentRows: rows.filter((row) => row.cells.length === columns).length,
    dataRows: rows.length,
  };
}

/** First non-empty line of the text, as raw characters (quotes kept). */
function headerRecord(text: string): string {
  return text.split(/\r\n|\n|\r/).find((line) => line.trim() !== '') ?? '';
}

function countOutsideQuotes(record: string, delimiter: CsvDelimiter): number {
  let quoted = false;
  let count = 0;
  for (const ch of record) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === delimiter) count += 1;
  }
  return count;
}

/**
 * Picks "," or ";" like the backend parser (ActivityCsvParserService.detectDelimiter):
 * 1. a delimiter the file cannot be parsed with loses;
 * 2. only a delimiter that splits the header into several columns can be the real one;
 * 3. then the delimiter whose data rows match the header's column count more often wins;
 * 4. for a header-only file, the delimiter that occurs more often outside quotes wins;
 * 5. then more header columns; a tie means ",".
 */
export function detectDelimiter(text: string): CsvDelimiter {
  const comma = scoreDelimiter(text, ',');
  const semicolon = scoreDelimiter(text, ';');
  if (comma.parsed !== semicolon.parsed) return comma.parsed ? ',' : ';';

  if (comma.columns >= 2 && semicolon.columns < 2) return ',';
  if (semicolon.columns >= 2 && comma.columns < 2) return ';';

  if (comma.dataRows > 0 && semicolon.dataRows > 0) {
    const ratio = (score: DelimiterScore) => score.consistentRows / score.dataRows;
    if (ratio(semicolon) !== ratio(comma)) return ratio(semicolon) > ratio(comma) ? ';' : ',';
  } else if (semicolon.columns >= 2 && comma.columns >= 2) {
    const outside = (delimiter: CsvDelimiter) => countOutsideQuotes(headerRecord(text), delimiter);
    if (outside(';') !== outside(',')) return outside(';') > outside(',') ? ';' : ',';
  }
  return semicolon.columns > comma.columns ? ';' : ',';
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
    return { ok: false, message: 'Nie można odczytać pliku CSV: błędne użycie cudzysłowu.' };
  }
  if (records.length === 0) {
    return { ok: false, message: 'Plik CSV jest pusty.' };
  }
  if (records.some((record) => record.cells.some((cell) => /[\r\n]/.test(cell)))) {
    // Same check and outcome as the backend ("CSV values must not contain line breaks").
    return {
      ok: false,
      message: 'Wartości w pliku CSV nie mogą zawierać znaków nowej linii.',
    };
  }
  // The backend trims header names when matching columns, quoted ones included.
  const headers = records[0].cells.map((header) => header.trim());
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
    preview: { delimiter, headers, dataRows: records.length - 1, duplicateIndexes },
  };
}

/**
 * Reads a File as UTF-8 text; returns null for files that are not valid UTF-8 and throws
 * when the file cannot be read (e.g. it was moved or changed on disk).
 */
export async function readFileAsUtf8(file: File): Promise<string | null> {
  const buffer = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return null;
  }
}
