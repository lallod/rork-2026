export function discoveryPageBounds(params: { limit?: number; offset?: number }) {
  return {
    limit: Number.isFinite(params.limit) ? Math.min(100, Math.max(1, Math.floor(params.limit!))) : 25,
    offset: Number.isSafeInteger(params.offset) ? Math.max(0, params.offset!) : 0,
  };
}

// Visibility filtering happens after the raw query. Advance by scanned rows,
// but count only visible items when forming the combined discovery page.
export async function fetchVisiblePrefix<T>(
  end: number,
  fetchPage: (offset: number, limit: number) => Promise<{ items: T[]; scanned: number }>,
): Promise<T[]> {
  const items: T[] = [];
  let offset = 0;
  while (items.length < end) {
    const limit = Math.min(100, Math.max(25, end - items.length));
    const page = await fetchPage(offset, limit);
    items.push(...page.items);
    offset += page.scanned;
    if (page.scanned < limit) break;
  }
  return items.slice(0, end);
}
