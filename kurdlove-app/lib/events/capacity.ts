export function parseEventCapacity(value: string): number {
  const normalized = value.trim();
  if (!/^\d+$/.test(normalized)) return NaN;
  const capacity = Number(normalized);
  return Number.isSafeInteger(capacity) ? capacity : NaN;
}
