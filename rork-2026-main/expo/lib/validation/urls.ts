export function isHttpUrl(value: string) {
  return /^https?:\/\/\S+$/i.test(value.trim());
}

export function splitUrlLines(value: string) {
  return value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
}

export function findInvalidHttpUrl(values: string[]) {
  return values.find((value) => !isHttpUrl(value));
}
