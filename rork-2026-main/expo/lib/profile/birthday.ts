export const MIN_PROFILE_AGE = 18;
export const MAX_PROFILE_AGE = 100;

export function parseBirthDateParts(value?: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  if (!match) {
    return { year: 0, month: 0, day: 0 };
  }
  const parts = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
  return buildBirthDate(parts.year, parts.month, parts.day) === value
    ? parts
    : { year: 0, month: 0, day: 0 };
}

export function buildBirthDate(year: number, month: number, day: number) {
  if (!year || !month || !day) {
    return "";
  }
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0, 0));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return "";
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function calculateAgeFromBirthDate(value?: string, now = new Date()) {
  const { year, month, day } = parseBirthDateParts(value);
  if (!year || !month || !day) {
    return 0;
  }
  let age = now.getUTCFullYear() - year;
  const monthDelta = now.getUTCMonth() + 1 - month;
  if (monthDelta < 0 || (monthDelta === 0 && now.getUTCDate() < day)) {
    age -= 1;
  }
  return age;
}

export function isValidBirthDate(value?: string, now = new Date()) {
  const age = calculateAgeFromBirthDate(value, now);
  return age >= MIN_PROFILE_AGE && age <= MAX_PROFILE_AGE;
}

export function birthDateFromAge(age: number, now = new Date()) {
  if (!Number.isFinite(age) || age < MIN_PROFILE_AGE || age > MAX_PROFILE_AGE) {
    return "";
  }
  return buildBirthDate(now.getUTCFullYear() - Math.round(age), 1, 1);
}

export function formatBirthDate(value?: string) {
  const { year, month, day } = parseBirthDateParts(value);
  if (!year || !month || !day) {
    return "";
  }
  return `${String(day).padStart(2, "0")}.${String(month).padStart(2, "0")}.${year}`;
}
