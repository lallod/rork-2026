type RevenueRow = { status?: unknown; amount_cents?: unknown; currency?: unknown };

export function formatSuccessfulRevenue(rows: RevenueRow[]): string {
  const totals = new Map<string, number>();
  for (const row of rows) {
    if (row.status !== "succeeded") continue;
    const currency = typeof row.currency === "string" ? row.currency.trim().toUpperCase() : "";
    if (typeof row.amount_cents !== "number" || !Number.isSafeInteger(row.amount_cents) || !/^[A-Z]{3}$/.test(currency)) {
      return "Amount unavailable";
    }
    const total = (totals.get(currency) ?? 0) + row.amount_cents;
    if (!Number.isSafeInteger(total)) return "Amount unavailable";
    totals.set(currency, total);
  }
  if (!totals.size) return "0";
  const format = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return [...totals].sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, amount]) => `${format.format(amount / 100)} ${currency}`).join(" / ");
}
