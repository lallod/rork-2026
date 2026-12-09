import { formatAppTime, type AppLanguage } from "@/lib/i18n";

function storedInstant(value: string): Date | null {
  // Only the exact UTC format written by new local messages is authoritative.
  // Never guess a date or time zone for an older display label.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value ? date : null;
}

export function formatStoredMessageTime(value: string, language: AppLanguage, timeZone?: string): string {
  const instant = storedInstant(value);
  return instant ? formatAppTime(instant, { hour: "numeric", minute: "2-digit", timeZone }, language) : value;
}

export function isSameMessageMinute(first: string, second: string): boolean {
  const a = storedInstant(first), b = storedInstant(second);
  if (a && b) return Math.floor(a.getTime() / 60_000) === Math.floor(b.getTime() / 60_000);
  return !a && !b && first === second;
}
