const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "kurdlove-runtime-policy-"));
const scanner = path.resolve(__dirname, "runtime-integrity-check.cjs");
function fixture(name, source) {
  const filename = path.join(root, name);
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  fs.writeFileSync(filename, source);
}
function scan() {
  return spawnSync(process.execPath, [scanner, "--active-app"], { cwd: root, encoding: "utf8", windowsHide: true });
}
try {
  fixture("apps/web/.tmp/build/types/validator.ts", "// @ts-ignore\nexport {};\n");
  fixture("apps/web/app/page.tsx", "export default function Page() { return null; }\n");
  assert.equal(scan().status, 0, "Generated Next.js test output is not runtime source");
  for (const file of ["apps/web/app/page.tsx", "rork-2026-main/expo/app/index.tsx", "apps/web/app/.tmp/active.ts"]) {
    fixture(file, "// @ts-ignore\nexport {};\n");
    const result = scan();
    assert.equal(result.status, 1, `Must still reject suppression in ${file}`);
    assert.match(result.stderr, /TypeScript ignore directive/);
    fixture(file, "export {};\n");
  }
  const networkScanner = path.resolve(__dirname, "network-integrity-check.cjs");
  for (const file of ["rork-2026-main/expo/lib/api/auth.ts", "rork-2026-main/expo/lib/api/profiles.ts", "rork-2026-main/expo/lib/api/profileVisibility.ts", "rork-2026-main/expo/lib/supabase/photoPrivacy.ts"]) {
    fixture(file, 'const headers = { Authorization: "Bearer fixture" };\n');
    const allowed = spawnSync(process.execPath, [networkScanner, "--active-app"], { cwd: root, encoding: "utf8", windowsHide: true });
    assert.equal(allowed.status, 0, "Pinned credentials are allowed only in approved API adapters");
    fixture(file, 'fetch("https://fixture.invalid");\n');
    const rejected = spawnSync(process.execPath, [networkScanner, "--active-app"], { cwd: root, encoding: "utf8", windowsHide: true });
    assert.equal(rejected.status, 1, "Pinned credentials must not grant direct fetch permission");
    fixture(file, "export {};\n");
  }
  console.log("PASS runtime scanner: generated output excluded; active sources and nested .tmp still checked");
} finally {
  assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
  assert.ok(path.basename(root).startsWith("kurdlove-runtime-policy-"));
  fs.rmSync(root, { recursive: true, force: true });
}
