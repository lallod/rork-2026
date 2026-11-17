const fs = require("node:fs");

function parseCsvLine(line) {
  const values = [];
  let current = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];
    if (char === '"' && quoted && next === '"') {
      current += '"';
      index += 1;
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (char === "," && !quoted) {
      values.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }

  values.push(current.trim());
  return values;
}

function readCsv(filePath, label = "CSV") {
  if (!fs.existsSync(filePath)) {
    throw new Error(`${label} file not found: ${filePath}`);
  }

  const rows = fs.readFileSync(filePath, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map(parseCsvLine);

  return {
    header: rows[0]?.map((column) => column.toLowerCase()) ?? [],
    rawHeader: rows[0] ?? [],
    rows: rows.slice(1),
  };
}

function cell(row, header, column) {
  const index = header.indexOf(column);
  return index === -1 ? "" : String(row[index] ?? "").trim();
}

function csvString(value) {
  const raw = String(value ?? "");
  if (!/[",\r\n]/.test(raw)) return raw;
  return `"${raw.replace(/"/g, '""')}"`;
}

function isYes(value) {
  return ["yes", "y", "true", "1", "ok"].includes(String(value ?? "").trim().toLowerCase());
}

function isReservedOrPlaceholderEmail(email) {
  const value = String(email ?? "").trim().toLowerCase();
  const domain = value.split("@").pop() ?? "";
  return value.includes("replace-with-real-email")
    || domain === "localhost"
    || domain === "example.com"
    || domain === "example.net"
    || domain === "example.org"
    || domain.endsWith(".localhost")
    || domain.endsWith(".invalid")
    || domain.endsWith(".test")
    || domain.endsWith(".example");
}

module.exports = {
  cell,
  csvString,
  isReservedOrPlaceholderEmail,
  isYes,
  parseCsvLine,
  readCsv,
};
