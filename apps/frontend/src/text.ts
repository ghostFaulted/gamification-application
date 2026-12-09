/**
 * Text for case- and diacritic-insensitive search: "Łódź " -> "lodz".
 * NFD splits most Polish letters (ą -> a + ogonek); "ł" has no decomposition, so it is mapped.
 */
export function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .toLowerCase()
    .trim();
}
