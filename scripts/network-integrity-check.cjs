const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const ts = require("typescript");
const { spawnSync } = require("node:child_process");

const activeAppOnly = process.argv.includes("--active-app");
const roots = activeAppOnly ? ["apps/web", "rork-2026-main/expo"] : ["apps/mobile", "rork-2026-main/expo"];
const extensions = new Set([".ts", ".tsx"]);
const ignoredDirectories = new Set([".expo", ".next", ".next-admin-live", ".next-admin-smoke", "dist", "node_modules", "scripts"]);
const allowedFetchFiles = new Set([
  ...(!activeAppOnly ? [
    path.normalize("apps/mobile/services/api.ts"),
    path.normalize("apps/mobile/services/firebase/auth.ts"),
  ] : []),
  path.normalize("rork-2026-main/expo/lib/api/client.ts"),
  path.normalize("rork-2026-main/expo/lib/media/uploadMedia.ts"),
  path.normalize("apps/web/lib/network/staticJson.ts"),
]);
const allowedAuthorizationFiles = new Set([
  ...(!activeAppOnly ? [path.normalize("apps/mobile/services/api.ts")] : []),
  path.normalize("rork-2026-main/expo/lib/api/client.ts"),
  // Pins the initiating user's credential on Supabase RPCs; direct fetch stays forbidden.
  path.normalize("rork-2026-main/expo/lib/api/push.ts"),
  // Account deletion and auth.uid()-based privacy RPCs pin the initiating session.
  // These files still cannot call fetch directly.
  path.normalize("rork-2026-main/expo/lib/api/auth.ts"),
  path.normalize("rork-2026-main/expo/lib/api/profiles.ts"),
  path.normalize("rork-2026-main/expo/lib/api/profileVisibility.ts"),
  path.normalize("rork-2026-main/expo/lib/supabase/photoPrivacy.ts"),
  // Captures the initiating API session and verifies its owner via the approved client.
  path.normalize("rork-2026-main/expo/lib/messages/messageAccount.ts"),
  // Reviewed city gateway only: exact HTTPS endpoint/project binding; shared transport, no direct fetch.
  path.normalize("rork-2026-main/expo/lib/onboarding/cityLookup.ts"),
]);
const restrictedFetchFiles = new Map([
  [path.normalize("rork-2026-main/expo/lib/media/uploadMedia.ts"), /\bfetch\s*\(\s*uri\s*\)/],
]);

// Bind reviewed transports to their exact function bodies, not whole-file exceptions.
// A changed body requires another review; calls outside it remain prohibited.
const reviewedClients = new Map([
  [path.normalize("apps/web/app/admin/languageAdminClient.ts"), [{
    name: "createLanguageAdminClient", kind: "authorization",
    sha256: "7a6a5028354c02d8a7e654e455bd77246e260bbfd512427e7b609d757ee3b815",
  }]],
  [path.normalize("apps/web/app/admin/moderationClient.ts"), [{
    name: "createModerationClient", kind: "authorization",
    sha256: "5584c854019432eded8bf8c1ca5d1a179bd9e0127c5b2631d17e338e0524312d",
  }]],
  [path.normalize("rork-2026-main/expo/lib/supabase/client.ts"), [{
    name: "verifySupabaseAccessToken", kind: "fetch",
    sha256: "a080e242fcb5e532a7d371eb6ff659cb09b3f79d5d15bd338632344a4c92de3a",
  }, {
    name: "createAccountSupabaseClient", kind: "fetch",
    sha256: "7cbee46ff935239a466314ca68b97651cf7804e581263f2921f953ea82843e65",
    sourceSha256: "89866f0557d984863e868f1f275f7fd5f613428426e227e058c7f45ef151249e",
  }]],
  [path.normalize("apps/web/app/admin/dataEditClient.ts"), [{
    name: "createDataEditClient", kind: "authorization",
    sha256: "68f1bda0d83ecdb13c9bf3d1ad61f404d7c2e4085209e340c6d3fb09a5a88713",
    sourceSha256: "5b89d8ce65a9fc09cb470135a818a4e26059847247b62ff3dd79efedde9b8657",
  }]],
  [path.normalize("rork-2026-main/expo/lib/auth/googleWebOAuth.web.ts"), [{
    name: "client", kind: "fetch",
    sha256: "782c37b53adb1bc94b9ebaba84db25cb63022debd5564d35ed5541b5f66486ae",
    sourceSha256: "ce385f814889f0ece67ffe75a6d41967781a62059c04f9f9a1c3321b58ffe9d3",
  }]],
  [path.normalize("rork-2026-main/expo/lib/moderation/reportRecoveryPhotos.ts"), [{
    name: "readReportRecoveryPhoto", kind: "fetch",
    sha256: "aac629666d1846aa7ef05fb15f873fc4802513f9027b08021b329fea0a4cfad4",
    sourceSha256: "ba08a152c57a9cdb27a679578b4d82edd0d79ca4e81f089f4ee70a030f7dc136",
  }]],
  [path.normalize("rork-2026-main/expo/lib/translation/memberTranslationTransport.ts"), [{
    name: "createMemberTranslationTransport", kinds: ["fetch", "authorization"],
    sha256: "3cef3583ecc356908c0d2de4487d4104faacd2a9b03c0329846977edeb426e4b",
    sourceSha256: "8aa65a2ea0a652858199802678e2b747a3728584b4c8f12539235f422e0fefa2",
  }]],
]);

function reviewedRanges(file, source, failures) {
  const rules = reviewedClients.get(path.normalize(file));
  if (!rules) return [];
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const hash = value => crypto.createHash("sha256").update(value.replace(/\r\n/g, "\n")).digest("hex");
  const sourceHash = hash(source);
  const ranges = [];
  for (const rule of rules) {
    const functions = parsed.statements.filter(node => ts.isFunctionDeclaration(node) && node.name?.text === rule.name);
    const node = functions.length === 1 ? functions[0] : null;
    // Context binds endpoint maps, path validators and config helpers outside the body.
    if (parsed.parseDiagnostics.length || !node || hash(node.getText(parsed)) !== rule.sha256
      || (rule.sourceSha256 && sourceHash !== rule.sourceSha256)) {
      failures.push({ file, line: 1, reason: `Reviewed transport ${rule.name} changed or is missing` });
      continue;
    }
    ranges.push({ start: node.getStart(parsed), end: node.end, kinds: rule.kinds ?? [rule.kind] });
  }
  return ranges;
}

function walk(directory, files = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (ignoredDirectories.has(entry.name)) {
      continue;
    }

    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath, files);
    } else if (extensions.has(path.extname(entry.name))) {
      files.push(fullPath);
    }
  }
  return files;
}

function lineNumberForIndex(source, index) {
  return source.slice(0, index).split(/\r?\n/).length;
}

function inspectSource(file, source) {
  const failures = [];
  const normalizedFile = path.normalize(file);
  const reviewed = reviewedRanges(file, source, failures);
  const permitted = (kind, index) => reviewed.some(range => range.kinds.includes(kind) && index >= range.start && index < range.end);

  if (!allowedAuthorizationFiles.has(normalizedFile)) {
    const authorizationMatcher = /\bAuthorization\b|`Bearer\s+\$\{/g;
    let authorizationMatch;
    while ((authorizationMatch = authorizationMatcher.exec(source))) {
      if (permitted("authorization", authorizationMatch.index)) continue;
      failures.push({
        file,
        line: lineNumberForIndex(source, authorizationMatch.index),
      });
    }
  }

  if (restrictedFetchFiles.has(normalizedFile)) {
    const allowedPattern = restrictedFetchFiles.get(normalizedFile);
    const allFetchMatcher = /\bfetch\s*\(/g;
    let match;
    while ((match = allFetchMatcher.exec(source))) {
      const fetchExpression = source.slice(match.index, match.index + 80);
      if (!allowedPattern?.test(fetchExpression)) {
        failures.push({
          file,
          line: lineNumberForIndex(source, match.index),
        });
      }
    }
    return failures;
  }

  if (allowedFetchFiles.has(normalizedFile)) {
    return failures;
  }

  const matcher = /\bfetch\s*\(/g;
  let match;
  while ((match = matcher.exec(source))) {
    if (permitted("fetch", match.index)) continue;
    failures.push({
      file,
      line: lineNumberForIndex(source, match.index),
    });
  }
  return failures;
}

function main() {
  const failures = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const file of walk(root)) failures.push(...inspectSource(file, fs.readFileSync(file, "utf8")));
  }
  if (failures.length > 0) {
    console.error("Network integrity check failed: fetch or authorization header found outside approved clients.");
    for (const failure of failures) {
      console.error(`${failure.file}:${failure.line}${failure.reason ? `: ${failure.reason}` : ""}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log("Network integrity check passed: frontend fetch calls stay inside approved clients.");
  const regression = spawnSync(process.execPath, ["--test", path.join(__dirname, "network-integrity-check.test.cjs")], { stdio: "inherit" });
  if (regression.error || regression.status !== 0) {
    console.error("Network guard regression checks failed.");
    process.exitCode = 1;
  }
}

module.exports = { inspectSource };
if (require.main === module) main();
