/** Pure helpers of the group form (SCRUM-118): the suggested name of a new group. */

/** Same as MAX_GROUP_NAME_LENGTH in the backend (apps/backend/src/groups/groups.validation.ts). */
export const MAX_GROUP_NAME_LENGTH = 120;

const DEFAULT_PREFIX = 'Grupa ';

const NUMBERED_NAME = /^(.*?)(\d+)$/;

function sameName(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase('pl') === b.trim().toLocaleLowerCase('pl');
}

/** True when `name` (trimmed, case-insensitive) is already used by a group of the course. */
export function hasGroupNamed(existingNames: readonly string[], name: string): boolean {
  return Boolean(name.trim()) && existingNames.some((existing) => sameName(existing, name));
}

/** Numeric value of a digit string without leading zeros ("007" → "7", "000" → "0"). */
function significantDigits(digits: string): string {
  return digits.replace(/^0+(?=\d)/, '');
}

/** Orders two non-negative integers given as digit strings without leading zeros. */
function compareDigits(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

/** Adds one to a non-negative integer given as a digit string without leading zeros. */
function incrementDigits(digits: string): string {
  const out = digits.split('');
  for (let i = out.length - 1; i >= 0; i -= 1) {
    if (out[i] !== '9') {
      out[i] = String(Number(out[i]) + 1);
      return out.join('');
    }
    out[i] = '0';
  }
  return `1${out.join('')}`;
}

interface PrefixStats {
  prefix: string;
  count: number;
  /** Largest number used with this prefix, as a digit string without leading zeros. */
  max: string;
}

/**
 * Candidate `prefix + number`, shortened to MAX_GROUP_NAME_LENGTH by cutting the end of the
 * prefix when needed. Null when the number alone does not fit.
 */
function buildName(prefix: string, number: string): string | null {
  if (number.length > MAX_GROUP_NAME_LENGTH) return null;
  return prefix.slice(0, MAX_GROUP_NAME_LENGTH - number.length) + number;
}

/**
 * First free `prefix + n` for n = start, start + 1, … within the length limit. Each step moves
 * to a new number, so after at most existingNames.length + 1 steps one candidate is free
 * (unless the numbers stop fitting, in which case null).
 */
function firstFreeNumbered(
  existingNames: readonly string[],
  prefix: string,
  start: string,
): string | null {
  let number = start;
  for (let step = 0; step <= existingNames.length; step += 1) {
    const candidate = buildName(prefix, number);
    if (candidate === null) return null;
    if (!hasGroupNamed(existingNames, candidate)) return candidate;
    number = incrementDigits(number);
  }
  return null;
}

/**
 * Suggested name for the next group of a course: the numbered names that share the most
 * common prefix ("Grupa 1", "Grupa 2") give the next number ("Grupa 3"); without numbered
 * names it is "Grupa 1" (or the first free "Grupa N"). Numbers are handled as digit strings,
 * so numbering stays exact beyond Number.MAX_SAFE_INTEGER. The result is never longer than
 * MAX_GROUP_NAME_LENGTH: a long prefix is shortened, or "Grupa N" is used instead. The
 * suggestion never blocks saving.
 */
export function suggestGroupName(existingNames: readonly string[]): string {
  const byPrefix = new Map<string, PrefixStats>();
  for (const raw of existingNames) {
    const match = NUMBERED_NAME.exec(raw.trim());
    if (!match) continue;
    const [, prefix, digits] = match;
    const number = significantDigits(digits);
    const key = prefix.toLocaleLowerCase('pl');
    const entry = byPrefix.get(key) ?? { prefix, count: 0, max: '0' };
    entry.count += 1;
    if (compareDigits(number, entry.max) > 0) entry.max = number;
    byPrefix.set(key, entry);
  }

  let best: PrefixStats | null = null;
  for (const entry of byPrefix.values()) {
    if (!best || entry.count > best.count) best = entry;
  }

  const prefix = best ? best.prefix : DEFAULT_PREFIX;
  const start = best ? incrementDigits(best.max) : '1';
  return (
    firstFreeNumbered(existingNames, prefix, start) ??
    firstFreeNumbered(existingNames, DEFAULT_PREFIX, '1') ??
    // Only reachable if the existing names filled every short "Grupa N"; keep a valid length.
    DEFAULT_PREFIX.trim().slice(0, MAX_GROUP_NAME_LENGTH)
  );
}
