const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const ts = require("typescript");
const assert = require("node:assert/strict");
const { evaluate } = require("./lib/isolated-source-test.cjs");
const { createInMemoryInventory, changedInventoryFiles, acceptedInventoryChanges } = require("./lib/in-memory-i18n-inventory.cjs");

const root = path.resolve(__dirname, "..");
const inventoryScript = path.join(root, "scripts", "i18n-source-inventory.cjs");
const inventory = createInMemoryInventory({ root });
const failures = [];

function fail(message) {
  failures.push(message);
}

function checkGeneratedWrites() {
  const source = ts.createSourceFile(inventoryScript, fs.readFileSync(inventoryScript, "utf8"), ts.ScriptTarget.Latest, true);
  const functions = ["csvCell", "writeCsv"].map(name => source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name));
  assert.ok(functions.every(Boolean));
  let stored = null, writes = 0, broken = false;
  const write = evaluate(functions.map(node => node.getText(source)).join("\n") + "\nmodule.exports = writeCsv;", "generated-write.js", { globals: { fs: {
    existsSync: () => stored !== null,
    readFileSync: () => stored,
    writeFileSync: (_path, content) => { if (broken) throw Error("disk"); writes++; stored = content; },
  } } });
  const rows = [{ text: 'Comma, quote " and\nnewline' }];
  write("fixture.csv", rows); assert.equal(writes, 1);
  const first = stored; broken = true;
  write("fixture.csv", rows); assert.equal(writes, 1); assert.equal(stored, first);
  assert.throws(() => write("fixture.csv", [{ text: "changed" }]), /disk/);
  broken = false; write("fixture.csv", [{ text: "changed" }]); assert.equal(writes, 2);
  write("fixture.csv", []); assert.equal(writes, 2);
}

checkGeneratedWrites();

function checkMemberTranslationSyntax() {
  const source = ts.createSourceFile(inventoryScript, fs.readFileSync(inventoryScript, 'utf8'), ts.ScriptTarget.Latest, true);
  const node = source.statements.find(item => ts.isFunctionDeclaration(item) && item.name?.text === 'memberTranslationSyntax');
  assert.ok(node);
  const classify = evaluate(node.getText(source) + '\nmodule.exports = memberTranslationSyntax;', 'member-syntax.js', { globals: { ts } });
  const cases = [
    ['components/PostCard.tsx', '<MemberTranslationField field="body" />', 'body', 'member-translation-routing-prop'],
    ['components/PostCard.tsx', '<Text>{"body"}</Text>', 'body', ''],
    ['components/PostCard.tsx', '<Unrelated field="body" />', 'body', ''],
    ['app/(tabs)/messages/chat.tsx', '<SharedMemberTranslation previewMode="exact" />', 'exact', 'member-translation-routing-prop'],
    ['app/events.tsx', 'item.status === "published"', 'published', 'member-translation-state-comparison'],
    ['app/events.tsx', '<Text>{"published"}</Text>', 'published', ''],
    ['app/social-list.tsx', '"caption" in post', 'caption', 'member-translation-property-presence'],
    ['components/translation/MemberTranslationControls.tsx', 'state.phase === "unavailable"', 'unavailable', 'member-translation-state-comparison'],
    ['components/translation/MemberTranslationControls.tsx', '<Text>{"unavailable"}</Text>', 'unavailable', ''],
    ['components/translation/QuestionTextTranslation.tsx', 'props.kind === "synthetic-answer"', 'synthetic-answer', 'member-translation-state-comparison'],
    ['components/translation/SharedMemberTranslation.tsx', 'props.id.startsWith("ai:")', 'ai:', 'member-translation-id-prefix'],
    ['components/translation/SharedMemberTranslation.tsx', 'props.previewMode === "exact"', 'exact', 'member-translation-state-comparison'],
    ['lib/messages/attachmentLabel.ts', 'text === "Voice message"', 'Voice message', 'attachment-system-label-comparison'],
    ['lib/messages/attachmentLabel.ts', 't("Voice message")', 'Voice message', ''],
    ['lib/translation/memberTranslationField.ts', 'const fields = {message: ["body"]};', 'body', 'member-translation-field-allowlist'],
    ['lib/translation/memberTranslationText.ts', 'const fields = Object.freeze({message: ["body"]});', 'body', 'member-translation-field-allowlist'],
    ['lib/translation/memberTranslationText.ts', 'const visible = {message: ["body"]};', 'body', ''],
    ['app/unrelated.tsx', 'item.status === "published"', 'published', ''],
  ];
  for (const [file, input, value, expected] of cases) {
    const fixture = ts.createSourceFile(file, input, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let matches = 0;
    const visit = child => {
      if (ts.isStringLiteral(child) && child.text === value) {
        matches++;
        assert.equal(classify(child, `rork-2026-main/expo/${file}`, fixture, value), expected, input);
      }
      ts.forEachChild(child, visit);
    };
    visit(fixture); assert.equal(matches, 1, input);
  }
}
checkMemberTranslationSyntax();

function wait(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

function runInventory() {
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      inventory.run();
      return;
    } catch (error) {
      lastError = error;
      if (attempt < 3) wait(250 * attempt);
    }
  }
  fail(`Inventory generator failed: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

function parseCsv(source) {
  const { parse } = require('csv-parse/sync');
  let headers = null;
  // Parse one record at a time instead of retaining per-character string chains.
  return parse(source, {
    record_delimiter: ['\r\n', '\n'],
    relax_column_count: true,
    skip_empty_lines: true,
    on_record(row) {
      if (headers === null) {
        headers = row;
        return null;
      }
      return row.some(Boolean)
        ? Object.fromEntries(headers.map((header, index) => [header, row[index] ?? '']))
        : null;
    },
  });
}

assert.deepEqual(parseCsv(''), []);
assert.deepEqual(parseCsv('a,b\r\n\r\n,\r\n1,2\r\n3,\r\n'), [
  { a: '1', b: '2' }, { a: '3', b: '' },
]);
assert.deepEqual(parseCsv('a,b\n"line 1\nline 2","quote "" and, comma"'), [
  { a: 'line 1\nline 2', b: 'quote " and, comma' },
]);
assert.deepEqual(parseCsv('a,b\nonly\nextra,field,ignored\nlast,'), [
  { a: 'only', b: '' }, { a: 'extra', b: 'field' }, { a: 'last', b: '' },
]);
assert.deepEqual(parseCsv('a,a\nfirst,second\n'), [{ a: 'second' }]);
assert.deepEqual(parseCsv('a\n"\u0633\u06b5\u0627\u0648\r\ntext"'), [{ a: '\u0633\u06b5\u0627\u0648\r\ntext' }]);

function readCsv(name) {
  return parseCsv(inventory.read(name));
}

function sha256(name) {
  return crypto.createHash("sha256").update(inventory.read(name)).digest("hex");
}

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (["node_modules", ".next", ".expo", ".tmp", ".wrangler", "dist", "coverage", ".git"].includes(entry.name)) return [];
    const fullPath = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(fullPath) : [fullPath];
  });
}

runInventory();

const csvFiles = inventory.names()
  .filter((name) => name.endsWith(".csv"))
  .sort();
const firstHashes = new Map(csvFiles.map((name) => [name, sha256(name)]));
runInventory();
for (const name of csvFiles) {
  const secondHash = sha256(name);
  if (firstHashes.get(name) !== secondHash) fail(`${name} is not deterministic across identical runs.`);
}

const scannedRows = readCsv("translation-scanned-files.csv");
const scannedFiles = new Set(scannedRows.map((row) => row.file.replaceAll("\\", "/")));
const governedRoots = [
  "rork-2026-main/expo/app",
  "rork-2026-main/expo/components",
  "rork-2026-main/expo/contexts",
  "rork-2026-main/expo/constants",
  "rork-2026-main/expo/lib",
  "rork-2026-main/expo/mocks",
  "rork-2026-main/expo/types",
  "apps/web/app",
  "apps/web/components",
  "apps/web/lib",
  "apps/mobile/app",
  "apps/mobile/components",
  "apps/mobile/constants",
  "apps/mobile/hooks",
  "apps/mobile/lib",
  "apps/mobile/services",
  "apps/mobile/store",
  "apps/mobile/types",
  "packages/shared/src",
  "supabase/functions",
  "supabase/migrations",
  "apps/api/src",
  "apps/api/prisma",
  "docs/store-submission",
];
const scannedExtensions = new Set([".ts", ".tsx", ".js", ".jsx", ".cjs", ".mjs", ".json", ".webmanifest", ".sql", ".toml", ".css", ".html", ".md"]);
for (const governedRoot of governedRoots) {
  const absoluteRoot = path.join(root, governedRoot);
  for (const filePath of walk(absoluteRoot)) {
    if (!scannedExtensions.has(path.extname(filePath).toLowerCase())) continue;
    const relative = path.relative(root, filePath).replaceAll("\\", "/");
    if (!scannedFiles.has(relative)) fail(`Governed source file is missing from inventory: ${relative}`);
  }
}

const reviewRows = readCsv("translation-review-worklist.csv");
const exclusionRows = readCsv("translation-exclusion-review.csv");
const contextRows = readCsv("translation-context-catalog-draft.csv");
const occurrenceRows = readCsv("translation-source-occurrences.csv");
const memberActionRows = occurrenceRows.filter(row => row.file.endsWith('/translation/MemberTranslationControls.tsx')
  && ['Show original', 'Cancel translation', 'Translate text'].includes(row.source_text));
assert.equal(memberActionRows.length, 6);
assert.ok(memberActionRows.every(row => row.disposition === 'translate' && row.reason === 'member-translation-action-label'));
const attachmentComparisons = occurrenceRows.filter(row => row.file.endsWith('/lib/messages/attachmentLabel.ts')
  && row.reason === 'attachment-system-label-comparison');
assert.equal(attachmentComparisons.length, 2);
assert.ok(attachmentComparisons.every(row => row.disposition === 'exclude'));
const preservedBrand = occurrenceRows.filter(row => row.file.endsWith('/translation/MemberTranslationControls.tsx')
  && row.source_text === 'Cloudflare Workers AI');
assert.equal(preservedBrand.length, 1);
assert.equal(preservedBrand[0].disposition, 'translate', 'Visible provider name stays visible in the inventory; catalog protects its proper name');
const exportErrorRows = occurrenceRows.filter(row => row.file === 'rork-2026-main/expo/lib/api/dataExport.ts'
  && row.source_text.startsWith('Please wait 15 minutes before creating another export'));
assert.deepEqual(exportErrorRows.map(row => [row.source_text.endsWith('.'), row.disposition, row.reason]), [
  [false, 'exclude', 'backend-error-message-comparison'],
  [true, 'translate', 'user-facing-error-message'],
]);
const exportFilenameRows = occurrenceRows.filter(row => row.file.endsWith('/lib/messages/chatDraftCopyExport.ts') && row.property_or_context === 'fileName');
assert.equal(exportFilenameRows.length, 1);
assert.ok(exportFilenameRows.every(row => row.disposition === 'exclude' && row.reason === 'stable-draft-export-filename'));
const recoveryFilenameRows = occurrenceRows.filter(row => row.file.endsWith('/lib/messages/chatDraftDataExport.ts') && row.property_or_context === 'fileName');
assert.equal(recoveryFilenameRows.length, 1);
assert.ok(recoveryFilenameRows.every(row => row.disposition === 'exclude' && row.reason === 'stable-draft-export-filename'));
for (const label of ['Recovery file', 'Private recovery file', 'Save recovery file']) {
  assert.ok(occurrenceRows.some(row => row.file.endsWith('/components/ChatDraftLibrary.tsx') && row.source_text === label && row.disposition === 'translate'));
  assert.ok(occurrenceRows.some(row => row.file.endsWith('/components/UncertainMessageReview.tsx') && row.source_text === label && row.disposition === 'translate'));
}
for (const label of ['Unreadable draft', 'Recovery copies from another draft']) {
  assert.ok(occurrenceRows.some(row => row.file.endsWith('/components/ChatDraftRecovery.tsx') && row.source_text === label && row.disposition === 'translate'));
}
const keyboardTapEnums = occurrenceRows.filter(row => row.file.endsWith('/components/ChatDraftRecovery.tsx') && row.source_text === 'handled');
assert.ok(keyboardTapEnums.length > 0 && keyboardTapEnums.every(row => row.disposition === 'exclude' && row.reason === 'technical-property:keyboardShouldPersistTaps'));
const messageReceiptMetadata = occurrenceRows.filter(row => row.file.endsWith('/lib/api/social.ts')
  && row.property_or_context === 'sharedEntityMeta' && row.source_text === 'Disclosed AI test content');
assert.equal(messageReceiptMetadata.length, 1);
assert.ok(messageReceiptMetadata.every(row => row.disposition === 'exclude' && row.reason === 'server-message-acknowledgement-metadata'));
const historyFields = occurrenceRows.filter(row => row.file.endsWith('/lib/messages/messageHistory.ts') && /^shared\{kind\}(?:Id|Name|Image)$/.test(row.source_text));
assert.equal(historyFields.length, 3);
assert.ok(historyFields.every(row => row.disposition === 'exclude'));
assert.ok(occurrenceRows.some(row => row.file.endsWith('/lib/messages/messageHistory.ts') && row.source_text === 'Could not load messages. Try again.' && row.disposition === 'translate'));
const backendRows = readCsv("backend-text-field-register.csv");
const recoveryRows = occurrenceRows.filter(row => row.file.endsWith('/components/LocalEventRecoveryGate.tsx'));
const phaseComparisons = recoveryRows.filter(row => row.source_text === 'choice' && row.reason === 'internal-ui-phase-comparison');
if (phaseComparisons.length !== 2 || phaseComparisons.some(row => row.disposition !== 'exclude')
  || !recoveryRows.some(row => row.source_text === 'Continue saved draft' && row.disposition === 'translate')
  || !recoveryRows.some(row => row.source_text === 'Discard draft' && row.disposition === 'translate')) {
  fail('Recovery phase comparisons are internal; rendered recovery action text must remain translatable.');
}

const uploadCacheRows = occurrenceRows.filter(row => /\/app\/create-/.test(row.file)
  && /^(?:cover|gallery|logo|post|story):\{/.test(row.source_text));
const expectedUploadCacheKeys = {
  'create-event.tsx': ['cover:{uploadUri}'],
  'create-post.tsx': ['post:{uri}', 'post:{restrictedPostId}:{uri}'],
  'create-service-profile.tsx': ['logo:{normalizedProfileImageUrl}', 'cover:{normalizedCoverImageUrl}', 'gallery:{uri}'],
};
const actualUploadCacheKeys = uploadCacheRows.map(row => `${path.basename(row.file)}:${row.source_text}`).sort();
const expectedUploadCacheEntries = Object.entries(expectedUploadCacheKeys)
  .flatMap(([file, keys]) => keys.map(key => `${file}:${key}`)).sort();
if (JSON.stringify(actualUploadCacheKeys) !== JSON.stringify(expectedUploadCacheEntries)
  || uploadCacheRows.some(row => row.disposition !== "exclude" || row.reason !== "internal-draft-upload-cache-key")) {
  fail("Draft upload cache keys must remain audited technical arguments, not translated UI.");
}
const publicationMessages = occurrenceRows.filter(row => row.source_text.includes("may have been saved")
  && /\/app\/create-/.test(row.file));
const expectedPublicationWarnings = { "create-event.tsx": 4, "create-post.tsx": 3, "create-question.tsx": 2, "create-service-profile.tsx": 2 };
function publicationWarningIsTracked(row, sources) {
  if (row.disposition === "translate") return true;
  if (row.disposition !== "exclude" || row.reason !== "existing-translation-key-or-value" || row.property_or_context !== "t") return false;
  // Translated call sites remain audited references; their catalog sources must stay visible.
  return [
    ["apps/web/app/admin/language-catalog.generated.json", "source"],
    ["rork-2026-main/expo/lib/i18n/soraniManual.ts", row.source_text],
  ].every(([file, context]) => sources.some(source => source.file === file && source.property_or_context === context
    && source.source_text === row.source_text && ["translate", "review"].includes(source.disposition)));
}
const translatedWarning = publicationMessages.find(row => row.reason === "existing-translation-key-or-value");
assert.ok(translatedWarning, "Translated event warnings must remain in the occurrence inventory");
assert.ok(publicationWarningIsTracked(translatedWarning, occurrenceRows));
assert.equal(publicationWarningIsTracked(translatedWarning, []), false);
assert.equal(publicationWarningIsTracked({ ...translatedWarning, reason: "internal-draft-upload-cache-key" }, occurrenceRows), false);
assert.equal(publicationWarningIsTracked({ ...translatedWarning, property_or_context: "reuseDraftUpload" }, occurrenceRows), false);
for (const file of ["apps/web/app/admin/language-catalog.generated.json", "rork-2026-main/expo/lib/i18n/soraniManual.ts"]) {
  assert.equal(publicationWarningIsTracked(translatedWarning, occurrenceRows.filter(row => row.file !== file)), false);
  assert.equal(publicationWarningIsTracked(translatedWarning, occurrenceRows.map(row => row.file === file ? { ...row, disposition: "exclude" } : row)), false);
}
if (publicationMessages.length !== 11 || publicationMessages.some(row => !publicationWarningIsTracked(row, occurrenceRows))
  || Object.entries(expectedPublicationWarnings).some(([file, count]) => publicationMessages.filter(row => row.file.endsWith(`/app/${file}`)).length !== count)) {
  fail("Publication warnings must remain visible UI sources or audited translation references with visible catalog sources; cache exclusions cannot hide them.");
}
if (!occurrenceRows.some(row => row.file === "rork-2026-main/expo/lib/api/publicationResult.ts"
  && row.source_text === "Your content was saved, but its details could not be loaded."
  && row.disposition === "translate" && row.reason === "user-facing-error-message")) {
  fail("Error subclass constructor messages must remain in the translation inventory.");
}

const listingRows = occurrenceRows.filter(row => row.file === "rork-2026-main/expo/lib/services/listingState.ts");
for (const label of ["Active", "Scheduled", "Expired", "Payment pending", "Pending review", "Cancelled", "Not approved", "Draft", "Not active"]) {
  assert.ok(listingRows.some(row => row.source_text === label && row.disposition === "translate"
    && row.reason === "visible-service-listing-status-label"), label);
}
assert.ok(listingRows.some(row => row.source_text === "active"));
assert.ok(listingRows.filter(row => row.source_text === "active").every(row => row.reason !== "visible-service-listing-status-label"));
const mapRows = occurrenceRows.filter(row => row.file === "rork-2026-main/expo/lib/services/mapInfo.ts");
for (const name of ['KurdLoveMapCapabilities', 'KurdLoveStorageProcessGuard', 'KurdLovePrivateDeviceBackup']) {
  const rows = occurrenceRows.filter(row => row.source_text === name);
  assert.equal(rows.length, 1, name);
  assert.equal(rows[0].disposition, 'exclude', name);
  assert.equal(rows[0].reason, 'technical-call-argument:requireOptionalNativeModule', name);
}
for (const file of ['components/ServiceMapCanvas.tsx', 'app/service-map.tsx']) {
  assert.ok(occurrenceRows.some(row => row.file === `rork-2026-main/expo/${file}`
    && row.source_text === 'Map unavailable' && row.disposition === 'translate'));
}
for (const term of ["kurdistan region", "united kingdom"]) {
  if (!mapRows.some(row => row.source_text === term && row.property_or_context === "regions"
    && row.disposition === "exclude" && row.reason === "internal-place-matching-alias")) {
    fail(`Internal map matching alias was not classified: ${term}`);
  }
}
for (const property of ["area", "address"]) {
  if (!mapRows.some(row => row.property_or_context === property && row.disposition !== "exclude")) {
    fail(`Visible map ${property} labels must remain in translation review.`);
  }
}

if (reviewRows.length < 20_000) fail(`Translation decision worklist unexpectedly shrank to ${reviewRows.length} rows.`);
if (exclusionRows.length < 5_000) fail(`Exclusion audit unexpectedly shrank to ${exclusionRows.length} rows.`);
if (backendRows.length < 400) fail(`Backend text-field register unexpectedly shrank to ${backendRows.length} rows.`);

const occurrenceLocationCounts = new Map();
for (const row of occurrenceRows) {
  const key = `${row.file}:${row.line}:${row.kind}`;
  occurrenceLocationCounts.set(key, (occurrenceLocationCounts.get(key) || 0) + 1);
}
const expectedLocationCounts = new Map();
const codeExtensions = new Set([".ts", ".tsx", ".js", ".jsx", ".cjs", ".mjs"]);
for (const relative of scannedFiles) {
  const filePath = path.join(root, relative);
  const extension = path.extname(filePath).toLowerCase();
  if (!codeExtensions.has(extension) || !fs.existsSync(filePath)) continue;
  const source = fs.readFileSync(filePath, "utf8");
  const scriptKind = extension === ".tsx" ? ts.ScriptKind.TSX : extension === ".jsx" ? ts.ScriptKind.JSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, scriptKind);
  const visit = (node) => {
    let value = null;
    let kind = "";
    if (ts.isJsxText(node)) {
      value = node.getText(sourceFile);
      kind = "jsx-text";
    } else if (ts.isStringLiteral(node)) {
      value = node.text;
      kind = "string-literal";
    } else if (ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) {
      value = ts.isNoSubstitutionTemplateLiteral(node)
        ? node.text
        : `${node.head.text}${node.templateSpans.map((span) => `{${span.expression.getText()}}${span.literal.text}`).join("")}`;
      kind = "template-literal";
    }
    if (value !== null && /\p{L}/u.test(String(value))) {
      const start = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      const key = `${relative}:${start.line + 1}:${kind}`;
      expectedLocationCounts.set(key, (expectedLocationCounts.get(key) || 0) + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
}
for (const [key, expectedCount] of expectedLocationCounts) {
  const actualCount = occurrenceLocationCounts.get(key) || 0;
  if (actualCount < expectedCount) {
    fail(`AST text coverage is incomplete at ${key}: expected ${expectedCount}, found ${actualCount}.`);
  }
}

const requiredTerms = [
  "Save", "English", "Active", "Delete", "Next", "Back", "Comments", "Profile",
  "Available", "Verify", "Unavailable", "Rejected", "Cancelled", "Expired",
  "Push", "Email", "Sounds", "Read receipts", "Online status",
];
const liveRegionRows = occurrenceRows.filter(row => row.property_or_context === "accessibilityLiveRegion");
if (!liveRegionRows.length || liveRegionRows.some(row => row.disposition !== "exclude")) {
  fail("Accessibility live-region mode is an enum, not translated screen-reader text.");
}
for (const value of ['profile', 'cover', 'gallery']) {
  const states = occurrenceRows.filter(row => row.file === 'rork-2026-main/expo/app/create-service-profile.tsx'
    && row.property_or_context === 'busy' && row.source_text === value);
  if (states.length !== 1 || states.some(row => row.disposition !== 'exclude' || row.reason !== 'service-image-picker-state')) {
    fail(`Service picker busy comparison is an internal state, not translated copy: ${value}`);
  }
}
if (!occurrenceRows.some(row => row.file === 'rork-2026-main/expo/app/create-service-profile.tsx'
  && row.source_text === 'Gallery full' && row.disposition === 'translate')) {
  fail('The visible full-gallery label must remain translatable.');
}
for (const value of ["ltr", "rtl"]) {
  const rows = occurrenceRows.filter(row => row.file === "rork-2026-main/expo/app/(tabs)/messages/chat.tsx"
    && row.property_or_context === "direction" && row.source_text === value);
  if (!rows.length || rows.some(row => row.disposition !== "exclude" || row.reason !== "layout-direction-enum")) {
    fail(`Chat layout direction is a technical enum, not translatable copy: ${value}`);
  }
}
for (const [property, value] of [["day", "2-digit"], ["month", "2-digit"], ["year", "numeric"]]) {
  const options = occurrenceRows.filter(row => row.file === "rork-2026-main/expo/app/(tabs)/messages/chat.tsx"
    && row.property_or_context === property && row.source_text === value);
  if (!options.length || options.some(row => row.disposition !== "exclude" || row.reason !== "localized-date-format-option")) {
    fail(`Chat date formatter option must be audited as technical: ${property}=${value}`);
  }
}
for (const term of requiredTerms) {
  if (!reviewRows.some((row) => row.source_text.toLocaleLowerCase("en") === term.toLocaleLowerCase("en"))) {
    fail(`Required translation example is missing from the decision worklist: ${term}`);
  }
}

for (const term of ["Story recovery has expired", "Story is no longer available", "Story photo needs to be chosen again"]) {
  const candidates = occurrenceRows.filter((row) => row.source_text === term
    && row.file === "rork-2026-main/expo/lib/stories/useDirectStory.ts");
  if (!candidates.length || candidates.some((row) => row.disposition !== "translate")) {
    fail(`Runtime story error selected for display must stay translatable: ${term}`);
  }
}

for (const term of ["Push", "Email", "Sounds", "Read receipts", "Online status"]) {
  if (!occurrenceRows.some((row) => row.source_text === term && row.kind === "sql-embedded-json-display-key")) {
    fail(`Embedded backend JSON label is missing: ${term}`);
  }
}

for (const term of ["Available", "Verify", "Unavailable", "Rejected", "Cancelled", "Expired"]) {
  const candidates = occurrenceRows.filter((row) => row.source_text.toLocaleLowerCase("en") === term.toLocaleLowerCase("en"));
  if (!candidates.length || candidates.every((row) => row.disposition === "exclude")) {
    fail(`Potentially visible machine value is still fully excluded: ${term}`);
  }
}

const contextIds = new Set();
for (const row of contextRows) {
  if (!row.context_id) fail(`Context candidate is missing context_id at ${row.file}:${row.lines}`);
  else if (contextIds.has(row.context_id)) fail(`Duplicate context_id found: ${row.context_id}`);
  contextIds.add(row.context_id);
  if (!row.source_text) fail(`Context candidate has blank source text: ${row.context_id}`);
  if (!row.suggested_key) fail(`Context candidate has no suggested key: ${row.context_id}`);
}

if (!occurrenceRows.some((row) => row.surface === "legacy-mobile-review")) fail("Legacy mobile review surface is empty.");
if (!occurrenceRows.some((row) => row.surface === "shared-contract-review")) fail("Shared contract review surface is empty.");

const serializedOutputs = csvFiles.map((name) => inventory.read(name)).join("\n");
const secretPatterns = [
  /-----BEGIN (?:RSA |OPENSSH |EC |DSA |)?PRIVATE KEY-----/,
  /\b(?:sb_secret_|sbp_|sntrys_|gh[pousr]_|github_pat_|(?:sk|rk)_(?:test|live)_)[A-Za-z0-9_-]{12,}/,
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/,
  /\bpostgres(?:ql)?:\/\/[^\s"'<>]+:[^\s"'<>]+@/,
];
if (secretPatterns.some((pattern) => pattern.test(serializedOutputs))) fail("Generated translation artifacts contain a secret-like value.");

const acceptancePath = path.join(root, 'docs/i18n/current-inventory-acceptance.json');
const acceptance = fs.existsSync(acceptancePath) ? JSON.parse(fs.readFileSync(acceptancePath, 'utf8')) : null;
const historicalChanges = changedInventoryFiles(inventory, path.join(root, 'docs/i18n'));
for (const name of acceptedInventoryChanges(inventory, path.join(root, "docs", "i18n"), acceptance)) {
  fail(`Accepted inventory differs: ${name}. Review explicit inventory generation separately; validation did not overwrite it.`);
}

if (failures.length) {
  console.error("i18n source inventory test failed:");
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}

console.log(`i18n source inventory test passed: ${scannedFiles.size} files, ${occurrenceRows.length} occurrences, ${reviewRows.length} translation decisions, ${exclusionRows.length} exclusions audited.`);
if (historicalChanges.length) console.log(`Current inventory matches its reviewed fingerprint; ${historicalChanges.length} historical CSV inputs remain unchanged.`);
module.exports = { inventory };
