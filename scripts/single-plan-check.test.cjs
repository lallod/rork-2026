const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const { lockedScope, validatePlan, checkRepository, planName, hash } = require("./single-plan-check.cjs");

const root = path.resolve(__dirname, "..");
const content = fs.readFileSync(path.join(root, "PLAN.md"), "utf8");
const lock = JSON.parse(fs.readFileSync(path.join(root, "docs/plan-lock.json"), "utf8"));
const check = (overrides = {}) => validatePlan({ content, lock, ...overrides });
const errorIncludes = (errors, expected) => assert.ok(errors.some((error) => error.includes(expected)), errors.join("\n"));
const setStatus = (text, id, status) => {
  const pattern = new RegExp(`^\\| ${id} \\| [^|]+ \\|`, "m");
  assert.ok(pattern.test(text), `Missing status row: ${id}`);
  return text.replace(pattern, `| ${id} | ${status} |`);
};

test("current plan and repository pass", () => {
  assert.deepEqual(check(), []);
  assert.deepEqual(checkRepository(root).errors, []);
});

test("line endings do not change scope identity", () => {
  assert.equal(hash(lockedScope(content.replace(/\r?\n/g, "\r\n"))), lock.scopeSha256);
});

test("status and evidence updates remain possible without scope change", () => {
  const edited = setStatus(content, "A01", "PAAGAR");
  assert.notEqual(edited, content);
  assert.deepEqual(check({ content: edited }), []);
});

test("delivered portions retain evidence without changing the locked scope", () => {
  const edited = content.replace(/^\| A01 \|.*$/m, "| A01 | DELLEVERT | [Existing report](docs/verification/consolidation-2026-09-27.md) | Only the missing candidate identity remains |");
  assert.deepEqual(check({ content: edited }), []);
  assert.equal(hash(lockedScope(edited)), lock.scopeSha256);
});

test("delivered portions need an evidence link and explicit next action", () => {
  for (const row of [
    "| A01 | DELLEVERT | Previously done | Remaining candidate identity |",
    "| A01 | DELLEVERT | [Report](docs/verification/consolidation-2026-09-27.md) |  |",
  ]) {
    const edited = content.replace(/^\| A01 \|.*$/m, row);
    assert.ok(check({ content: edited }).length > 0);
  }
});

test("a changed acceptance criterion fails the scope lock", () => {
  const edited = content.replace("Ingen falsk suksess", "Tillat falsk suksess");
  assert.notEqual(edited, content);
  errorIncludes(check({ content: edited }), "Locked scope changed");
});

test("missing scope marker fails", () => {
  errorIncludes(check({ content: content.replace("<!-- LOCKED-SCOPE:START -->", "") }), "exactly one");
});

test("duplicate scope marker fails", () => {
  errorIncludes(check({ content: content + "\n<!-- LOCKED-SCOPE:END -->" }), "exactly one");
});

test("reversed scope markers fail", () => {
  assert.throws(() => lockedScope("<!-- LOCKED-SCOPE:END -->\nx\n<!-- LOCKED-SCOPE:START -->"), /out of order/);
});

test("version mismatch fails", () => {
  errorIncludes(check({ lock: { ...lock, version: "9.0" } }), "version differs");
});

test("an empty task inventory cannot pass", () => {
  errorIncludes(check({ lock: { ...lock, taskIds: [] } }), "task definitions");
});

test("a deleted status row fails", () => {
  for (const ending of ["\n", "\r\n"]) {
    const original = content.replace(/\r?\n/g, ending);
    const edited = original.replace(/^\| A01 \|[^\r\n]*\r?\n/m, "");
    assert.ok(edited !== original, "The missing-row test must actually remove a row");
    errorIncludes(check({ content: edited }), "every fixed task");
  }
});

test("a duplicate status row fails", () => {
  const row = content.match(/^\| A01 \|.*$/m)[0];
  errorIncludes(check({ content: content.replace(row, row + "\n" + row) }), "every fixed task");
});

test("an invented status fails", () => {
  errorIncludes(check({ content: setStatus(content, "A01", "ALMOST_DONE") }), "Unknown status");
});

test("two active code tasks fail", () => {
  const edited = setStatus(setStatus(content, "A01", "PAAGAR"), "A02", "PAAGAR");
  errorIncludes(check({ content: edited }), "Only one code task");
});

test("verified status needs an evidence link", () => {
  const edited = content.replace(/^\| A01 \|.*$/m, "| A01 | VERIFISERT | Unsupported completion | Continue |");
  errorIncludes(check({ content: edited }), "without an evidence link");
});

test("parallel plan files fail", () => {
  errorIncludes(check({ planFiles: ["PLAN.md", "docs/another-plan.md"] }), "Parallel plan files");
});

test("retired file reappearance fails even with a runbook name", () => {
  errorIncludes(check({ existingRetired: ["docs/launch-test-runbook.md"] }), "reappeared");
});

for (const [prefix, count] of [["O", 39], ["S", 22], ["T", 20]]) {
  test(`${prefix} coverage stays complete even if a hash is incorrectly refreshed`, () => {
    for (const ending of ["\n", "\r\n"]) {
      const original = content.replace(/\r?\n/g, ending);
      const edited = original.replace(new RegExp(`^\\| ${prefix}${count} \\|[^\\r\\n]*\\r?\\n`, "m"), "");
      assert.ok(edited !== original, "The missing-coverage test must actually remove a row");
      errorIncludes(check({ content: edited, lock: { ...lock, scopeSha256: hash(lockedScope(edited)) } }), `${prefix} matrix`);
    }
  });
}

test("plan-name detection covers prior naming conventions, not evidence data", () => {
  for (const name of ["PLAN.md", "roadmap.md", "new_plan.md", "release-checklist.md", "product-blueprint.md", "current-release-next-steps.md"]) {
    assert.ok(planName.test(name), name);
  }
  for (const name of ["consolidation-2026-09-27.md", "account-deletion-worker-runbook.md", "report.md"]) {
    assert.equal(planName.test(name), false, name);
  }
});

test("AI catalog generator emits data evidence without recreating a plan", () => {
  const writes = new Map();
  const source = fs.readFileSync(path.join(root, "scripts/disclosed-ai-profile-200-plan.cjs"), "utf8");
  vm.runInNewContext(source, {
    require(name) {
      if (name === "node:path") return path;
      if (name === "node:fs") return {
        mkdirSync() {},
        writeFileSync(file, data) { writes.set(path.basename(file), data); },
      };
      throw new Error("Unexpected dependency: " + name);
    },
    process: { cwd: () => path.join(root, "tmp", "catalog-fixture") },
    console: { log() {} },
  }, { timeout: 3000 });
  assert.equal(writes.size, 3);
  assert.equal([...writes.keys()].some((name) => /\.md$/i.test(name)), false);
  const summary = JSON.parse(writes.get("disclosed-ai-profile-200-catalog-summary.json"));
  assert.equal(summary.profiles, 200);
  assert.equal(summary.executionPlan, "../PLAN.md");
  assert.equal(summary.authorizesActivation, false);
  assert.equal(summary.changesLiveData, false);
});


test("the relocated app remains inside the single-plan guard", () => {
  const temporary = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "kurdlove-plan-path-"));
  try {
    fs.mkdirSync(path.join(temporary, "docs"));
    fs.mkdirSync(path.join(temporary, "kurdlove-app/docs"), { recursive: true });
    fs.writeFileSync(path.join(temporary, "PLAN.md"), content);
    fs.writeFileSync(path.join(temporary, "docs/plan-lock.json"), JSON.stringify(lock));
    fs.writeFileSync(path.join(temporary, "kurdlove-app/docs/another-plan.md"), "must be detected");
    errorIncludes(checkRepository(temporary).errors, "Parallel plan files");
  } finally {
    const resolved = path.resolve(temporary);
    assert.ok(resolved.startsWith(path.resolve(require("node:os").tmpdir()) + path.sep));
    assert.ok(path.basename(resolved).startsWith("kurdlove-plan-path-"));
    fs.rmSync(resolved, { recursive: true });
  }
});
