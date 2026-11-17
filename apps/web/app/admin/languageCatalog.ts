export type LanguageRow = { id: string; sourceHash: string; source: string; translation: string; origin: string; file: string; parameters: string[] };
export const LANGUAGE_PAGE_SIZE = 30;

export function selectLanguageRows(rows: LanguageRow[], search: string, origin: string, requestedPage: number) {
  const query = search.trim().toLocaleLowerCase('en');
  const filtered = rows.filter(row => (origin === 'all' || row.origin === origin)
    && (!query || `${row.id} ${row.source} ${row.translation} ${row.file}`.toLocaleLowerCase('en').includes(query)));
  const pages = Math.max(1, Math.ceil(filtered.length / LANGUAGE_PAGE_SIZE));
  const page = Math.min(pages - 1, Math.max(0, Number.isSafeInteger(requestedPage) ? requestedPage : 0));
  return { total: filtered.length, page, pages, rows: filtered.slice(page * LANGUAGE_PAGE_SIZE, (page + 1) * LANGUAGE_PAGE_SIZE) };
}
