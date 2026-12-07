#!/usr/bin/env node

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const args = process.argv.slice(2);

function readArg(name) {
  const index = args.indexOf(name);
  return index === -1 ? "" : args[index + 1] || "";
}

function printHelp() {
  console.log(`Usage:
  pnpm launch:data-report
  pnpm launch:data-report -- --out docs/latest-launch-data-report.md

Runs the real Supabase production data readiness check and writes a Markdown blocker report.
It does not create users, invites, content, activity, or database rows.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

function parseBlockers(output) {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("- "))
    .map((line) => {
      const minimumMatch = line.match(/^- ([^ ]+) is ([^;]+); expected at least ([^.]+)\. (.+)$/);
      if (minimumMatch) {
        return {
          key: minimumMatch[1],
          current: minimumMatch[2],
          minimum: minimumMatch[3],
          action: minimumMatch[4],
        };
      }

      const exactMatch = line.match(/^- ([^ ]+) is ([^;]+); expected ([^.]+)\. (.+)$/);
      if (!exactMatch) return null;
      return {
        key: exactMatch[1],
        current: exactMatch[2],
        minimum: exactMatch[3],
        action: exactMatch[4],
      };
    })
    .filter(Boolean);
}

function categoryFor(key) {
  if (key.includes("beta") || key.includes("invite") || key.includes("profile") || key.includes("photo")) return "Real users";
  if (["dating_actions", "active_matches", "conversations", "messages", "pending_message_requests"].includes(key)) return "Dating and chat";
  if (key.includes("post") || key.includes("stories") || key.includes("questions") || key.includes("answers")) return "Community";
  if (key.includes("event") || key.includes("service")) return "Events and services";
  if (key.includes("notification") || key.includes("push")) return "Native and notifications";
  return "Configuration";
}

function markdownTable(rows) {
  if (!rows.length) return "_No blockers._";
  return [
    "| Area | Current | Minimum | Next action |",
    "| --- | ---: | ---: | --- |",
    ...rows.map((row) => `| \`${row.key}\` | ${row.current} | ${row.minimum} | ${row.action} |`),
  ].join("\n");
}

const outPath = path.resolve(process.cwd(), readArg("--out") || "docs/latest-launch-data-report.md");
const jsonResult = spawnSync("pnpm", ["supabase:data-readiness-check", "--", "--json"], {
  cwd: process.cwd(),
  encoding: "utf8",
  shell: true,
});
const jsonOutput = [jsonResult.stdout, jsonResult.stderr].filter(Boolean).join("\n");
const combinedOutput = jsonOutput;
const readiness = jsonOutput
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => line.startsWith("{") && line.endsWith("}"))
  .map((line) => {
    try { return JSON.parse(line); } catch { return null; }
  })
  .find((value) => value && typeof value === "object" && value.counts && Array.isArray(value.minimums));

const blockers = readiness
  ? [
      ...readiness.minimums
        .filter((requirement) => Number(readiness.counts[requirement.label] ?? 0) < Number(requirement.minimum))
        .map((requirement) => ({
          key: requirement.label,
          current: Number(readiness.counts[requirement.label] ?? 0),
          minimum: Number(requirement.minimum),
          action: requirement.action,
        })),
      ...readiness.zeroTolerance
        .filter((requirement) => Number(readiness.counts[requirement.label] ?? 0) !== 0)
        .map((requirement) => ({
          key: requirement.label,
          current: Number(readiness.counts[requirement.label] ?? 0),
          minimum: 0,
          action: requirement.action,
        })),
    ]
  : parseBlockers(combinedOutput);
if (jsonResult.status !== 0 && blockers.length === 0) {
  blockers.push({
    key: "readiness_check_failed",
    current: "failed",
    minimum: "pass",
    action: "Run `pnpm supabase:data-readiness-check` with linked Supabase access and fix the reported failure before launch.",
  });
}
const grouped = blockers.reduce((map, blocker) => {
  const category = categoryFor(blocker.key);
  map.set(category, [...(map.get(category) ?? []), blocker]);
  return map;
}, new Map());
const passedMinimums = readiness
  ? readiness.minimums
      .filter((requirement) => Number(readiness.counts[requirement.label] ?? 0) >= Number(requirement.minimum))
      .map((requirement) => ({
        key: requirement.label,
        current: Number(readiness.counts[requirement.label] ?? 0),
        minimum: Number(requirement.minimum),
      }))
  : [];
const passedIntegrityCount = readiness
  ? readiness.zeroTolerance.filter((requirement) => Number(readiness.counts[requirement.label] ?? 0) === 0).length
  : 0;

const now = new Date().toISOString();
const lines = [
  "# KurdLove Launch Data Report",
  "",
  `Generated: ${now}`,
  "",
  "This report is generated from the configured Supabase production data readiness check.",
  "It is only an action list; it does not create demo data, fake users, or synthetic public activity.",
  "",
  blockers.length
    ? `Status: BLOCKED by ${blockers.length} real-data requirement(s).`
    : "Status: PASS. No real-data blockers found.",
  "",
];

for (const [category, rows] of grouped.entries()) {
  lines.push(`## ${category}`, "", markdownTable(rows), "");
}

if (readiness) {
  lines.push(
    "## Passed Launch Requirements",
    "",
    passedMinimums.length
      ? [
          "| Area | Current | Minimum |",
          "| --- | ---: | ---: |",
          ...passedMinimums.map((row) => `| \`${row.key}\` | ${row.current} | ${row.minimum} |`),
        ].join("\n")
      : "_No launch minimum has passed yet._",
    "",
    "## Data Integrity",
    "",
    `${passedIntegrityCount} of ${readiness.zeroTolerance.length} zero-tolerance integrity checks pass. Any failure is listed above as a blocker.`,
    "",
  );
}

if (blockers.length) {
  const priorityBlocker = blockers[0];
  lines.push(
    "## Recommended Next Step",
    "",
    `Open admin Real Tester Round and clear \`${priorityBlocker.key}\` first (${priorityBlocker.current}/${priorityBlocker.minimum}). ${priorityBlocker.action}`,
    "Then regenerate this report and continue with the next remaining blocker.",
    "",
  );
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${lines.join("\n").trim()}\n`, "utf8");

console.log(`Wrote launch data report: ${outPath}`);

if (jsonResult.status !== 0) {
  process.exit(1);
}
