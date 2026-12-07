#!/usr/bin/env node

const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const WORKLIST_PATH = path.join(ROOT, "docs", "i18n", "translation-review-worklist.csv");

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function review(worklist) {
  const [headers, ...rows] = parseCsv(worklist);
  const index = Object.fromEntries(headers.map((header, position) => [header, position]));
  const suspicious = new Map();

  for (const row of rows) {
    const file = row[index.file];
    const source = row[index.source_text];
    if (row[index.final_disposition] !== "review") continue;
    if (!/^rork-2026-main\/expo\/(?:app|components|contexts|constants|hooks|lib)\//.test(file)) continue;
    if (/\/(?:i18n|dev|__tests__)\//.test(file) || /\.(?:test|spec)\./.test(file)) continue;
    if (!/[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(source) || source.length >= 300) continue;
    suspicious.set(`${source}\n${file}`, {
      source,
      file,
      context: row[index.property_or_context],
      reason: row[index.reasons],
    });
  }

  if (suspicious.size) {
    console.error(`Active-app i18n review failed: ${suspicious.size} human-looking strings remain unclassified.`);
    for (const item of suspicious.values()) {
      console.error(`- ${item.source}\n  file: ${item.file}\n  context: ${item.context}\n  reason: ${item.reason}`);
    }
    throw new Error('Active-app review contains unclassified source text');
  }

  console.log("Active-app i18n review passed: no human-looking visitor/user strings remain unclassified.");
  return { unclassified: suspicious.size };
}

if (require.main === module) {
  const { createInMemoryInventory } = require('./lib/in-memory-i18n-inventory.cjs');
  const inventory = createInMemoryInventory({ root: ROOT, log() {} });
  inventory.run();
  review(inventory.read(path.basename(WORKLIST_PATH)));
}
module.exports = { review };
