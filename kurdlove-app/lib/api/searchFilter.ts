export function containsTextFilter(columns: readonly string[], search: string): string {
  // PostgREST OR expressions need quoted values; URL encoding is handled by the SDK.
  const value = `"%${search.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}%"`;
  return columns.map((column) => `${column}.ilike.${value}`).join(",");
}
