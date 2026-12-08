/** Pure helpers of the group form (SCRUM-118): the suggested name of a new group. */

const NUMBERED_NAME = /^(.*?)(\d+)$/;

function sameName(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase('pl') === b.trim().toLocaleLowerCase('pl');
}

/** True when `name` (trimmed, case-insensitive) is already used by a group of the course. */
export function hasGroupNamed(existingNames: readonly string[], name: string): boolean {
  return Boolean(name.trim()) && existingNames.some((existing) => sameName(existing, name));
}

/**
 * Suggested name for the next group of a course: the numbered names that share the most
 * common prefix ("Grupa 1", "Grupa 2") give the next number ("Grupa 3"); without numbered
 * names it is "Grupa 1" (or the first free "Grupa N"). The suggestion never blocks saving.
 */
export function suggestGroupName(existingNames: readonly string[]): string {
  const byPrefix = new Map<string, { prefix: string; count: number; max: number }>();
  for (const raw of existingNames) {
    const match = NUMBERED_NAME.exec(raw.trim());
    if (!match) continue;
    const [, prefix, digits] = match;
    const key = prefix.toLocaleLowerCase('pl');
    const entry = byPrefix.get(key) ?? { prefix, count: 0, max: 0 };
    entry.count += 1;
    entry.max = Math.max(entry.max, Number(digits));
    byPrefix.set(key, entry);
  }

  let best: { prefix: string; count: number; max: number } | null = null;
  for (const entry of byPrefix.values()) {
    if (!best || entry.count > best.count) best = entry;
  }

  const prefix = best ? best.prefix : 'Grupa ';
  let next = best ? best.max + 1 : 1;
  while (hasGroupNamed(existingNames, `${prefix}${next}`)) next += 1;
  return `${prefix}${next}`;
}
