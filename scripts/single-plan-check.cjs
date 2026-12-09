const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const START = "<!-- LOCKED-SCOPE:START -->";
const END = "<!-- LOCKED-SCOPE:END -->";
const normalize = (value) => value.replace(/\r\n/g, "\n");
const slash = (value) => value.replace(/\\/g, "/");
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
const planName = /(^|[-_])(plans?|roadmap|blueprint|checklist)([-_.]|$)|next-steps|execution-board/i;

function lockedScope(content) {
  const text = normalize(content);
  if (text.split(START).length !== 2 || text.split(END).length !== 2) {
    throw new Error("The plan must have exactly one locked scope block.");
  }
  const start = text.indexOf(START) + START.length;
  const end = text.indexOf(END);
  if (end <= start) throw new Error("The locked scope markers are out of order.");
  return text.slice(start, end).trim() + "\n";
}

function validatePlan({ content, lock, planFiles = ["PLAN.md"], existingRetired = [] }) {
  const errors = [];
  const text = normalize(content);
  let scope;
  try {
    scope = lockedScope(text);
  } catch (error) {
    return [error.message];
  }
  if (lock.schemaVersion !== 1 || lock.canonicalPath !== "PLAN.md") errors.push("Invalid plan lock schema/path.");
  if (!/^[a-f0-9]{64}$/.test(lock.scopeSha256 || "") || hash(scope) !== lock.scopeSha256) {
    errors.push("Locked scope changed. Owner approval and an explicit versioned lock update are required.");
  }
  if (!text.includes(`Versjon: **${lock.version},`)) errors.push("Plan version differs from the lock.");
  if (planFiles.length !== 1 || planFiles[0] !== "PLAN.md") {
    errors.push(`Parallel plan files found: ${planFiles.join(", ")}`);
  }
  if (existingRetired.length) errors.push(`Retired plan files reappeared: ${existingRetired.join(", ")}`);

  const tasks = [...scope.matchAll(/^### ([A-Z]\d{2})\./gm)].map((match) => match[1]);
  const expected = lock.taskIds || [];
  if (new Set(tasks).size !== tasks.length || JSON.stringify(tasks) !== JSON.stringify(expected)) {
    errors.push("Locked task definitions differ from the fixed task inventory.");
  }
  const rows = [...text.slice(0, text.indexOf(START)).matchAll(/^\| ([A-Z]\d{2}) \| ([^|]+) \| ([^|]*) \| ([^|]*) \|$/gm)]
    .map((match) => ({ id: match[1], status: match[2].trim(), evidence: match[3].trim(), next: match[4].trim() }));
  if (JSON.stringify(rows.map((row) => row.id)) !== JSON.stringify(expected)) {
    errors.push("Status register must contain every fixed task exactly once in order.");
  }
  const statuses = new Set(["PLANLAGT", "PAAGAR", "BLOKKERT", "DELLEVERT", "VERIFISERT", "SENERE"]);
  for (const row of rows) {
    if (!statuses.has(row.status)) errors.push(`Unknown status for ${row.id}: ${row.status}`);
    if (!row.evidence || !row.next) errors.push(`${row.id} needs evidence/blocker and next action.`);
    if (["VERIFISERT", "DELLEVERT"].includes(row.status) && !/\[[^\]]+\]\([^)]+\)/.test(row.evidence)) {
      errors.push(`${row.id} is marked ${row.status} without an evidence link.`);
    }
  }
  if (rows.filter((row) => /^[ABC]\d{2}$/.test(row.id) && row.status === "PAAGAR").length > 1) {
    errors.push("Only one code task may be active at a time.");
  }
  for (const [prefix, count] of [["O", 39], ["S", 22], ["T", 20]]) {
    const ids = [...scope.matchAll(new RegExp(`^\\| (${prefix}\\d{2}) \\|`, "gm"))].map((match) => match[1]);
    const required = Array.from({ length: count }, (_, i) => prefix + String(i + 1).padStart(2, "0"));
    if (JSON.stringify(ids) !== JSON.stringify(required)) errors.push(`${prefix} matrix is incomplete or duplicated.`);
  }
  return errors;
}

function markdownFiles(root) {
  const files = [];
  const ignored = new Set(["node_modules", "tmp", "temp", "artifacts", "logs", "dist", "build", "coverage"]);
  function visit(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink() || entry.name.startsWith(".") || ignored.has(entry.name)) continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (/\.md$/i.test(entry.name)) files.push(file);
    }
  }
  // Adjacent imported projects have their own plans; they are not KurdLove scope.
  const projectDirectories = new Set(["docs", "rork-2026-main", "kurdlove-app", "apps", "packages", "scripts"]);
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const file = path.join(root, entry.name);
    if (entry.isDirectory() && projectDirectories.has(entry.name)) visit(file);
    else if (entry.isFile() && /\.md$/i.test(entry.name)) files.push(file);
  }
  return files;
}

function localMarkdownLinks(content) {
  return [...content.matchAll(/!?\[[^\]\r\n]*\]\((<[^>]+>|[^)\r\n]+)\)/g)]
    .map((match) => match[1].replace(/^<|>$/g, ""))
    .filter((target) => !/^(?:https?:|mailto:|data:|codex:|#)/i.test(target));
}

function checkRepository(root) {
  const content = fs.readFileSync(path.join(root, "PLAN.md"), "utf8");
  const lock = JSON.parse(fs.readFileSync(path.join(root, "docs", "plan-lock.json"), "utf8"));
  const files = markdownFiles(root);
  const planFiles = files.filter((file) => planName.test(path.basename(file)))
    .map((file) => slash(path.relative(root, file))).sort();
  const retired = new Set(lock.retiredPaths.map((file) => file.toLowerCase()));
  const existingRetired = lock.retiredPaths.filter((file) => fs.existsSync(path.join(root, file)));
  const errors = validatePlan({ content, lock, planFiles, existingRetired });
  const planAnchors = new Set([...content.matchAll(/<a id="([^"]+)"><\/a>/g)].map((match) => match[1]));
  let checkedLinks = 0;
  for (const file of files) {
    for (const link of localMarkdownLinks(fs.readFileSync(file, "utf8"))) {
      const [target, fragment] = link.split("#");
      const resolved = path.resolve(path.dirname(file), target);
      const relative = slash(path.relative(root, resolved));
      if (retired.has(relative.toLowerCase())) errors.push(`${slash(path.relative(root, file))} links to retired ${relative}`);
      const isPlanLink = relative === "PLAN.md";
      // Validate new canonical links and evidence, not unrelated old artifact links.
      if (file === path.join(root, "PLAN.md") || isPlanLink) {
        checkedLinks++;
        if (!fs.existsSync(resolved)) errors.push(`Broken plan/evidence link: ${link}`);
        if (isPlanLink && fragment && !planAnchors.has(fragment)) errors.push(`Unknown plan anchor: ${fragment}`);
      }
    }
  }
  return { errors, planFiles, tasks: lock.taskIds.length, retired: lock.retiredPaths.length, checkedLinks };
}

if (require.main === module) {
  try {
    const result = checkRepository(process.cwd());
    if (result.errors.length) {
      console.error("Single-plan check failed:\n" + result.errors.map((error) => `- ${error}`).join("\n"));
      process.exitCode = 1;
    } else {
      console.log(`Single-plan check passed: one locked plan, ${result.tasks} fixed tasks, 39 source mappings, 22 screen groups, 20 physical tests, ${result.retired} retired files absent, ${result.checkedLinks} plan/evidence links checked.`);
    }
  } catch (error) {
    console.error(`Single-plan check failed: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { lockedScope, validatePlan, checkRepository, planName, hash };
