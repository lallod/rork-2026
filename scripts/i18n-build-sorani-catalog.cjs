#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { randomUUID } = require("node:crypto");

const ROOT = path.resolve(__dirname, "..");
const LEGACY_CATALOG_PATH = path.join(ROOT, "docs", "i18n", "legacy-sorani-source-catalog.csv");
const WORKLIST_PATH = path.join(ROOT, "docs", "i18n", "translation-review-worklist.csv");
const OUTPUT_DIR = path.join(ROOT, "docs", "i18n");
const RUNTIME_OUTPUT_PATH = path.join(
  ROOT,
  "rork-2026-main",
  "expo",
  "lib",
  "i18n",
  "soraniLegacy.generated.ts",
);
const MANUAL_TRANSLATIONS_PATH = path.join(
  ROOT,
  "rork-2026-main",
  "expo",
  "lib",
  "i18n",
  "soraniManual.ts",
);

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
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  if (quoted) throw new Error("Unterminated quoted CSV field");
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function csvCell(value) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function writeIfChanged(filePath, content) {
  if (fs.existsSync(filePath) && fs.readFileSync(filePath, "utf8") === content) return;
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  try {
    // Keep the last complete report intact until its replacement is ready.
    fs.writeFileSync(temporary, content, { encoding: "utf8", flag: "wx" });
    fs.renameSync(temporary, filePath);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}

function writeCsv(filePath, headers, rows) {
  const content = [headers, ...rows]
    .map((row) => row.map(csvCell).join(","))
    .join("\n");
  writeIfChanged(filePath, `${content}\n`);
}

function normalizeSource(value) {
  return value.replace(/\s+/g, " ").trim();
}

function normalizeLookup(value) {
  return normalizeSource(value)
    .toLocaleLowerCase("en")
    .replace(/[’‘]/g, "'")
    .replace(/\.{3}|…/g, "")
    .replace(/[^\p{L}\p{N}{}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hasSoraniScript(value) {
  return /[\u0600-\u06ff\u0750-\u077f]/u.test(value);
}

const TECHNICAL_EXACT = new Set([
  "(tabs)", "admin", "aria-label", "audio", "auth", "automatic", "contain", "destructive",
  "answer", "apple", "auth-birthdate", "ckb", "comment", "content", "data-testid", "discover", "edit-profile", "en", "event-detail", "feed-post", "filters-saved", "google", "i", "image", "index", "legal-consent", "local-answer-", "lookingFor",
  "longpress", "modal", "moderation", "onboarding-profile", "photo-access", "portrait",
  "motherTongueLevel", "price", "relationshipStatus", "s", "service-profile", "settings-detail", "social-list", "story-viewer", "string", "swipe", "swipe-filters",
  "user-profile", "users", "value", "wantsChildren", "label", "subcategories",
  "connectionToHomeland", "favoriteKurdishMusic", "sharedProfileImage", "sharedServiceImage",
  "http:", "https:", "noopener noreferrer", "noopener,noreferrer",
]);

const PROTECTED_CONTENT = new Set(["EN", "KurdLove", "kurdlove", "lallo", "Lana Hair Studio", "کوردی", "Cloudflare Workers AI"]);

const TEST_ID_PREFIXES = [
  "auth-gender-", "bottom-nav-", "chat-", "comment-", "comments-", "conversation-", "create-",
  "edit-profile-", "event-", "events-", "like-", "message-", "my-event-", "my-service-",
  "notification-", "notifications-", "onboarding-", "photo-access-", "post-", "premium-plan-",
  "profile-", "question-", "questions-", "report-", "safety-checklist-", "save-", "search-",
  "service-", "settings-", "share-", "social-", "story-", "swipe-", "user-profile-",
  "welcome-read-more-",
];

const REVIEWED_TECHNICAL_CONTEXTS = [
  // Native cache policies, image fit, request identity and accessibility action IDs.
  ["memory", "rork-2026-main/expo/app/(tabs)/profile/index.tsx", "cachePolicy"],
  ["increment", "rork-2026-main/expo/app/swipe-filters.tsx", "name"],
  ["decrement", "rork-2026-main/expo/app/swipe-filters.tsx", "name"],
  ["memory-disk", "rork-2026-main/expo/components/AndroidServiceMap.tsx", "cachePolicy"],
  ["fill", "rork-2026-main/expo/components/AndroidServiceMap.tsx", "contentFit"],
  ["KurdLove/1.0 (com.kurdlove.app; https://kurdlove-public.pages.dev/support/)", "rork-2026-main/expo/components/AndroidServiceMap.tsx", "User-Agent"],
  ["AbortError", "rork-2026-main/expo/lib/api/profiles.ts", "name"],
  ["incoming-likes", "rork-2026-main/expo/app/_layout.tsx", "name"],
  ["privacyPreferences", "rork-2026-main/expo/app/(tabs)/swipe/index.tsx", "RESETTABLE_DATING_FILTERS"],
  ["dialect", "rork-2026-main/expo/app/swipe-filters.tsx", "options"],
  // The only caller displays the translated "Could not load incoming likes" instead.
  ["Incoming likes unavailable", "rork-2026-main/expo/lib/api/incomingLikes.ts", ""],
  // Report recovery maps this internal confirmation failure to translated guidance.
  ["Could not confirm report", "rork-2026-main/expo/lib/api/reports.ts", ""],
  // Native size token; the removal/list screens show their own translated errors.
  ["small", "rork-2026-main/expo/app/my-services.tsx", "size"],
  ["Could not confirm service removal", "rork-2026-main/expo/lib/api/serviceRemoval.ts", "invalid"],
  ["Could not confirm owned service profiles", "rork-2026-main/expo/lib/api/services.ts", ""],
  // Native direction token and the caught error mapped to translated update feedback.
  ["ltr", "rork-2026-main/expo/app/event-updates.tsx", "writingDirection"],
  ["Event update was not sent.", "rork-2026-main/expo/lib/api/eventUpdates.ts", "super"],
  // Camera callers catch this private guard and render their translated retry guidance.
  ["Camera interruption state unavailable", "rork-2026-main/expo/lib/media/cameraInterruption.ts", "failure"],
  // Post publication catches this transport signal and shows translated draft guidance.
  ["Request aborted", "rork-2026-main/expo/lib/supabase/client.ts", "error"],
];

function isTechnicalSource(row) {
  const source = row.source;
  // A visible occurrence anywhere must still require translation.
  if (row.files?.size === 1 && row.properties?.size === 1
      && row.kinds?.size === 1 && row.kinds.has("string-literal")
      && REVIEWED_TECHNICAL_CONTEXTS.some(([text, file, property]) =>
        source === text && row.files.has(file) && row.properties.has(property))) return true;
  // The events screen renders translated loading/retry copy, not raw query errors.
  if (["Event search cancelled", "Event search timed out"].includes(source)
      && row.files?.size === 1 && row.files.has("rork-2026-main/expo/lib/events/eventDiscoveryRead.ts")
      && row.kinds?.size === 1 && row.kinds.has("string-literal") && row.properties?.size > 0
      && [...row.properties].every(property => property === "reject" || (source === "Event search cancelled" && property === ""))) return true;
  // The sole unmatch caller catches these internal guards and shows translated copy.
  if (["Match service unavailable", "Match removal was not confirmed"].includes(source)
      && row.files?.size === 1 && row.files.has("rork-2026-main/expo/lib/messages/unmatchChat.ts")) return true;
  if (source === "detail" && row.files?.size === 1 && row.files.has("rork-2026-main/expo/lib/api/queryKeys.ts")) return true;
  if (source === "function" && row.files?.size === 1 && row.files.has("rork-2026-main/expo/lib/messages/chatDraft.ts")) return true;
  // Draft union discriminants choose translated labels; they are never rendered.
  if ((source === "kind" || source === "copies") && row.files?.size === 1 &&
      row.files.has("rork-2026-main/expo/components/ChatDraftLibrary.tsx") &&
      [...row.properties].every((property) => /^(readableText|recoveryLabel)$/.test(property))) return true;
  if (TECHNICAL_EXACT.has(source)) return true;
  if (/^android\.permission\./i.test(source) || /^expo-/i.test(source)) return true;
  if (/^\d+(?:[.,]\d+)?\s+NOK$/i.test(source)) return true;
  if (/^(?:app-language-|local-review-)\{/i.test(source)) return true;
  if (/^service:\{/i.test(source) || /^\{window\.location\./i.test(source)) return true;
  if (/testID|normalizeTestIdValue|normalizeFilterValue|normalizeServiceTagId|toSafeTestId/.test(source)) return true;
  if (TEST_ID_PREFIXES.some((prefix) => source.startsWith(prefix))) return true;
  if (/^\{(?:testIDPrefix|toggle\.testID)\}[-}]/.test(source)) return true;
  return false;
}

function isProtectedContent(row) {
  // Preserve the literal map attribution and the two already-localized Sorani zoom labels.
  if (row.files?.size === 1 && row.files.has("rork-2026-main/expo/components/AndroidServiceMap.tsx")
      && row.properties?.size === 1 && (
        (row.source === "© OpenStreetMap contributors" && row.properties.has(""))
        || (["نزیککردنەوە", "دوورکردنەوە"].includes(row.source) && row.properties.has("label"))
      )) return true;
  return PROTECTED_CONTENT.has(row.source);
}

function isUserAuthoredContent(row) {
  return /^\{tags\.map\(.+\{post\.content\.slice/.test(row.source);
}

function isDynamicCoveredSource(row) {
  const source = row.source;
  if (/^Could not save message (?:image|audio) metadata$/.test(source)) return true;
  // These conditional fragments are translated inside one tested map-count sentence.
  if (["provider remains", "providers remain"].includes(source)
      && row.files?.size === 1 && row.files.has("rork-2026-main/expo/app/service-map.tsx")
      && [...row.properties].every(property => property === "")) return true;
  if (/^\d+\s*(?:km|cm|min|minutes?|days?|[dh])$/i.test(source)) return true;
  if (/^\d+\/3 selected\.$/i.test(source)) return true;
  if (/^Invalid\s+.+/i.test(source)) return true;
  if (/^.+\s+is not available\.?$/i.test(source)) return true;
  if (/^.+\s+was not found or cannot be deleted\.$/i.test(source)) return true;
  if (/^You must be signed in to .+/i.test(source)) return true;
  if (!source.includes("{")) return false;
  return true;
}

function extractLegacyRows() {
  // This committed import is the source of truth; the retired SQL project is not a build dependency.
  const [headers, ...rows] = parseCsv(fs.readFileSync(LEGACY_CATALOG_PATH, "utf8"));
  const required = ["source_text", "sorani", "legacy_key", "legacy_files"];
  if (!headers || headers.length !== required.length || required.some((name, index) => headers[index] !== name)) {
    throw new Error("Invalid legacy Sorani catalog headers");
  }
  if (!rows.length) throw new Error("Legacy Sorani catalog has no entries");
  const seen = new Set();
  return rows.map((row, index) => {
    const [english, sorani, key, files] = row;
    if (row.length !== required.length || !normalizeSource(english) || !hasSoraniScript(sorani) || !key || !files) {
      throw new Error(`Invalid legacy Sorani translation at row ${index + 2}`);
    }
    const normalized = normalizeSource(english);
    if (seen.has(normalized)) throw new Error(`Duplicate legacy Sorani source at row ${index + 2}`);
    seen.add(normalized);
    return { english, sorani: sorani.replace(/\r\n/g, "\n"), key, files };
  });
}

function extractManualRows() {
  if (!fs.existsSync(MANUAL_TRANSLATIONS_PATH)) return [];
  const source = fs.readFileSync(MANUAL_TRANSLATIONS_PATH, "utf8");
  const pairPattern = /"((?:\\.|[^"\\])*)"\s*:\s*"((?:\\.|[^"\\])*)"\s*,?/g;
  const rows = [];
  let match;
  while ((match = pairPattern.exec(source)) !== null) {
    rows.push({
      key: "manual",
      english: JSON.parse(`"${match[1]}"`),
      sorani: JSON.parse(`"${match[2]}"`),
      files: path.relative(ROOT, MANUAL_TRANSLATIONS_PATH).replace(/\\/g, "/"),
    });
  }
  return rows;
}

function loadActiveSourceRows(worklist = fs.readFileSync(WORKLIST_PATH, "utf8")) {
  const [headers, ...rows] = parseCsv(worklist);
  const index = Object.fromEntries(headers.map((header, position) => [header, position]));
  const bySource = new Map();

  for (const row of rows) {
    if (row[index.final_disposition] !== "translate") continue;
    if (!row[index.file].startsWith("rork-2026-main/expo/") && !row[index.file].startsWith("supabase/functions/")) continue;
    if (row[index.file].startsWith("rork-2026-main/expo/lib/i18n/")) continue;
    const source = normalizeSource(row[index.source_text]);
    const current = bySource.get(source) ?? {
      source,
      occurrences: 0,
      files: new Set(),
      surfaces: new Set(),
      suggestedKeys: new Set(),
      kinds: new Set(),
      properties: new Set(),
    };
    current.occurrences += Number(row[index.occurrence_count] || 0);
    current.files.add(row[index.file]);
    current.surfaces.add(row[index.surface]);
    current.suggestedKeys.add(row[index.suggested_key]);
    current.kinds.add(row[index.kinds]);
    current.properties.add(row[index.property_or_context]);
    bySource.set(source, current);
  }

  return [...bySource.values()];
}

function main({ worklist, checkOnly = false } = {}) {
  if (!checkOnly) fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const legacyRows = extractLegacyRows();
  const pairedRows = legacyRows.filter((row) => row.english && row.sorani && hasSoraniScript(row.sorani));
  const legacySourceCatalog = new Map();

  for (const row of pairedRows) {
    const source = normalizeSource(row.english);
    if (!source) continue;
    legacySourceCatalog.set(source, row);
  }

  const manualRows = extractManualRows().filter((row) => row.english && row.sorani && hasSoraniScript(row.sorani));
  const sourceCatalog = new Map(legacySourceCatalog);
  for (const row of manualRows) sourceCatalog.set(normalizeSource(row.english), row);

  const activeRows = loadActiveSourceRows(worklist);
  const normalizedSourceCatalog = new Map(
    [...sourceCatalog.entries()].map(([source, value]) => [normalizeLookup(source), value]),
  );
  const coverageRows = activeRows.map((row) => {
    const exactLegacy = sourceCatalog.get(row.source);
    const legacy = exactLegacy ?? normalizedSourceCatalog.get(normalizeLookup(row.source));
    let status = "missing-translation";
    if (legacy) status = legacy.key === "manual" ? "translated-manual" : "reused-needs-review";
    else if (isTechnicalSource(row)) status = "excluded-technical";
    else if (isProtectedContent(row)) status = "protected-content";
    else if (isUserAuthoredContent(row)) status = "protected-user-content";
    else if (isDynamicCoveredSource(row)) status = "dynamic-runtime";
    return {
      ...row,
      sorani: legacy?.sorani ?? "",
      legacyKey: legacy?.key ?? "",
      legacyFiles: legacy?.files ?? "",
      status,
    };
  });

  if (!checkOnly) writeCsv(
    path.join(OUTPUT_DIR, "active-app-sorani-coverage.csv"),
    ["status", "source_text", "sorani", "occurrences", "surfaces", "files", "suggested_keys", "kinds", "property_or_context", "legacy_key", "legacy_files"],
    coverageRows
      .sort((left, right) => left.status.localeCompare(right.status) || left.source.localeCompare(right.source))
      .map((row) => [
        row.status,
        row.source,
        row.sorani,
        row.occurrences,
        [...row.surfaces].sort().join(" | "),
        [...row.files].sort().join(" | "),
        [...row.suggestedKeys].sort().join(" | "),
        [...row.kinds].sort().join(" | "),
        [...row.properties].sort().join(" | "),
        row.legacyKey,
        row.legacyFiles,
      ]),
  );

  const reused = coverageRows.filter((row) => row.status === "reused-needs-review").length;
  const translatedManual = coverageRows.filter((row) => row.status === "translated-manual").length;
  const dynamicRuntime = coverageRows.filter((row) => row.status === "dynamic-runtime").length;
  const excludedTechnical = coverageRows.filter((row) => row.status === "excluded-technical").length;
  const protectedContent = coverageRows.filter((row) => row.status === "protected-content").length;
  const protectedUserContent = coverageRows.filter((row) => row.status === "protected-user-content").length;
  const missing = coverageRows.filter((row) => row.status === "missing-translation").length;
  const userVisibleTotal = reused + translatedManual + dynamicRuntime + missing;
  const summary = {
    legacyCatalogEntries: legacyRows.length,
    legacyUniqueEnglishSourcesWithSorani: legacySourceCatalog.size,
    manualSoraniSources: manualRows.length,
    activeUniqueSources: coverageRows.length,
    activeSourcesReused: reused,
    activeSourcesTranslatedManually: translatedManual,
    activeSourcesTranslatedDynamically: dynamicRuntime,
    activeSourcesExcludedTechnical: excludedTechnical,
    activeSourcesProtectedContent: protectedContent,
    activeSourcesProtectedUserContent: protectedUserContent,
    activeSourcesMissing: missing,
    activeUserVisibleSources: userVisibleTotal,
    activeCoveragePercent: Number((((reused + translatedManual + dynamicRuntime) / Math.max(userVisibleTotal, 1)) * 100).toFixed(1)),
  };
  if (!checkOnly) writeIfChanged(path.join(OUTPUT_DIR, "active-app-sorani-coverage-summary.json"), `${JSON.stringify(summary, null, 2)}\n`);

  if (!checkOnly) fs.mkdirSync(path.dirname(RUNTIME_OUTPUT_PATH), { recursive: true });
  const runtimeEntries = [...legacySourceCatalog.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([source, row]) => `  ${JSON.stringify(source)}: ${JSON.stringify(row.sorani)},`)
    .join("\n");
  if (!checkOnly) writeIfChanged(
    RUNTIME_OUTPUT_PATH,
    `// Generated by scripts/i18n-build-sorani-catalog.cjs. Do not edit manually.\nexport const soraniLegacyTranslations: Record<string, string> = {\n${runtimeEntries}\n};\n`,
  );
  console.log(JSON.stringify(summary, null, 2));
  return { summary, missing: coverageRows.filter(row => row.status === 'missing-translation').map(row => ({ source: row.source, files: [...row.files], properties: [...row.properties] })) };
}

if (require.main === module) main();
module.exports = { main };
