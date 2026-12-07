import catalog from "./language-catalog.generated.json";
import mapping from "./language-export.generated.json";
import reconciliation from "./language-source.generated.json";
import { textReviewRules, type RuleOccurrence, type TextReviewRules } from "./languageTextRules";
import { LANGUAGE_TEMPLATE_RULE_VERSION, LANGUAGE_TEMPLATE_TEXT_LIMIT, languageTemplateParameters } from "../../../../packages/shared/src/languageTemplateRules";

export type RecordedLanguageContext = {
  id: string; runtimeId: string; namespace: string; surface: string; file: string;
  lines: string; context: string; match: string; recordedSourceHash: string; status: string;
};
type TextSource = { id: string; source: string; sourceHash: string };
type SourceCatalog = { sourceHash: string; rows: TextSource[] };
type SourceMapping = { catalogHash: string; sourceHash: string; contexts: RecordedLanguageContext[];
  dynamic: Array<TextSource & { files: string; status: string }>;
  resources: Array<TextSource & { file: string; delivery: string; key: string }> };
type SourceCorrection = { id: string; entryId: string; file: string; recordedSourceHash: string;
  currentSource: string; currentSourceHash: string; reason: string };
type OccurrenceDetails = RuleOccurrence & { id: string; column: number; kind: string; match: string; literalHash: string; correctionId?: string; jsonPointer?: string };
type SourceOccurrence = OccurrenceDetails & { runtimeId: string };
type DynamicOccurrence = OccurrenceDetails & { entryId: string };
type SourceReconciliation = { schemaVersion: number; ruleVersion: string; catalogHash: string; mappingHash: string; sourceHash: string;
  sources: Array<{ file: string; status: string; sha256: string | null }>;
  occurrences: SourceOccurrence[]; dynamicOccurrences: DynamicOccurrence[]; corrections: SourceCorrection[];
  contexts: Array<{ id: string; status: string; occurrenceIds: string[] }> };
export type LanguageReviewMetadata = {
  id: string; kind: "runtime" | "dynamic" | "resource";
  source: string; sourceHash: string; mappingHash: string;
  contexts: readonly RecordedLanguageContext[]; sourceFiles: string[];
  parameters: string[] | null; templateRule: string | null; storageLimit: number;
  delivery: string; reviewReady: false; reviewClass: "unclassified";
  screenLimit: null; pluralRule: null;
  sourceCheckAvailable: boolean; sourceCheckHash: string | null;
  currentOccurrences: Array<OccurrenceDetails & { fileHash: string }>;
  sourceCorrection: SourceCorrection | null;
  recordedSourceStatus: Record<string, string>;
  rules: TextReviewRules;
};

// Recorded locations guide a reviewer; they do not establish current call-site or review approval.
export function createLanguageReviewIndex(source: SourceCatalog, locations: SourceMapping, current?: SourceReconciliation) {
  const entries = new Map<string, LanguageReviewMetadata>();
  const contexts = new Map<string, RecordedLanguageContext[]>();
  let available = source.sourceHash === locations.catalogHash;
  const contextIds = new Set<string>();
  const runtimeIds = new Set(source.rows.map(row => row.id));
  if (runtimeIds.size !== source.rows.length) available = false;
  for (const context of locations.contexts) {
    if (contextIds.has(context.id) || !runtimeIds.has(context.runtimeId)) available = false;
    contextIds.add(context.id);
    const existing = contexts.get(context.runtimeId);
    if (existing) existing.push(context); else contexts.set(context.runtimeId, [context]);
  }
  const files = new Map(current?.sources.map(file => [file.file, file]) || []);
  const found = new Map<string, LanguageReviewMetadata["currentOccurrences"]>();
  const sourceStatus = new Map<string, Record<string, string>>();
  const occurrenceIds = new Set<string>();
  const currentContextIds = new Set<string>();
  const expectedCorrections = reconciliation.corrections.filter(correction => locations.dynamic.some(row =>
    row.id === correction.entryId && row.sourceHash === correction.recordedSourceHash && row.files.split(" | ").includes(correction.file)));
  const corrections = new Map<string, SourceCorrection>();
  let sourceAvailable = !!current && current.schemaVersion === 6 && current.ruleVersion === "kurdlove.source-occurrence.v6"
    && Array.isArray(current.dynamicOccurrences) && Array.isArray(current.corrections)
    && current.catalogHash === source.sourceHash && current.mappingHash === locations.sourceHash
    && /^[a-f0-9]{64}$/.test(current.sourceHash) && files.size === current.sources.length;
  // Corrections are explicit build-bound records, never supplied by an imported workbook.
  if (current?.corrections?.length !== expectedCorrections.length) sourceAvailable = false;
  for (const correction of current?.corrections || []) {
    const expected = expectedCorrections.find(row => row.id === correction.id);
    if (!expected || corrections.has(correction.id) || Object.keys(correction).length !== Object.keys(expected).length
      || (Object.keys(expected) as Array<keyof SourceCorrection>).some(key => correction[key] !== expected[key])) sourceAvailable = false;
    corrections.set(correction.id, correction);
  }
  for (const occurrence of current?.occurrences || []) {
    const file = files.get(occurrence.file);
    if (occurrenceIds.has(occurrence.id) || !/^[a-f0-9]{64}$/.test(occurrence.id) || !runtimeIds.has(occurrence.runtimeId)
      || file?.status !== "parsed" || !file.sha256 || !/^[a-f0-9]{64}$/.test(file.sha256)
      || !Number.isSafeInteger(occurrence.line) || occurrence.line < 1 || !Number.isSafeInteger(occurrence.column) || occurrence.column < 1
      || !/^[a-f0-9]{64}$/.test(occurrence.literalHash) || occurrence.correctionId !== undefined
      || !["exact", "unique-whitespace-normalized"].includes(occurrence.match) || !["jsx-text", "literal-value", "json-string-value"].includes(occurrence.kind)
      || (occurrence.kind === "json-string-value"
        ? !["rork-2026-main/expo/app.json", "rork-2026-main/expo/public/manifest.webmanifest"].includes(occurrence.file)
          || typeof occurrence.jsonPointer !== "string" || occurrence.jsonPointer.length > 4096
          || !/^\/(?:[^~]|~[01])*$/.test(occurrence.jsonPointer) || /[\u0000-\u001f\u007f]/.test(occurrence.jsonPointer)
          || occurrence.render !== null || occurrence.quantityBranch !== null
        : occurrence.jsonPointer !== undefined || /\.(?:json|webmanifest)$/.test(occurrence.file))
      || occurrence.render !== null && (!occurrence.render || !Number.isSafeInteger(occurrence.render.maxLines) || occurrence.render.maxLines < 1
        || ![null, "head", "middle", "tail", "clip"].includes(occurrence.render.ellipsizeMode))
      || occurrence.quantityBranch !== null && (!occurrence.quantityBranch || !Number.isSafeInteger(occurrence.quantityBranch.line) || occurrence.quantityBranch.line < 1
        || !/^[A-Za-z_][A-Za-z0-9_]*(?:\.length)?$/.test(occurrence.quantityBranch.selector)
        || occurrence.quantityBranch.peerId !== null && !runtimeIds.has(occurrence.quantityBranch.peerId))) sourceAvailable = false;
    occurrenceIds.add(occurrence.id);
    const list = found.get(occurrence.runtimeId) || [];
    list.push({ ...occurrence, fileHash: file?.sha256 || "" }); found.set(occurrence.runtimeId, list);
  }
  const dynamicById = new Map(locations.dynamic.map(row => [row.id, row]));
  for (const occurrence of current?.dynamicOccurrences || []) {
    const file = files.get(occurrence.file), row = dynamicById.get(occurrence.entryId);
    const correction = occurrence.correctionId ? corrections.get(occurrence.correctionId) : undefined;
    if (!row || !row.files.split(" | ").includes(occurrence.file) || occurrenceIds.has(occurrence.id)
      || !/^[a-f0-9]{64}$/.test(occurrence.id) || !/^[a-f0-9]{64}$/.test(occurrence.literalHash)
      || file?.status !== "parsed" || !file.sha256 || !/^[a-f0-9]{64}$/.test(file.sha256)
      || !Number.isSafeInteger(occurrence.line) || occurrence.line < 1 || !Number.isSafeInteger(occurrence.column) || occurrence.column < 1
      || !["exact", "literal-whitespace-normalized", "documented-source-correction"].includes(occurrence.match)
      || !["template-expression", "jsx-composite", "registered-literal", "registered-jsx-text"].includes(occurrence.kind)
      || occurrence.jsonPointer !== undefined
      || occurrence.kind.startsWith("registered-") && (occurrence.match !== "exact" || /[{}]/.test(row?.source || "") || occurrence.literalHash !== row?.sourceHash)
      || (occurrence.match === "documented-source-correction"
        ? !correction || correction.entryId !== occurrence.entryId || correction.file !== occurrence.file
          || correction.recordedSourceHash !== row?.sourceHash || correction.currentSourceHash !== occurrence.literalHash || occurrence.kind !== "template-expression"
        : occurrence.correctionId !== undefined)
      || occurrence.render !== null || occurrence.quantityBranch !== null) sourceAvailable = false;
    occurrenceIds.add(occurrence.id);
    const list = found.get(occurrence.entryId) || [];
    list.push({ ...occurrence, fileHash: file?.sha256 || "" }); found.set(occurrence.entryId, list);
  }
  const recordedById = new Map(locations.contexts.map(context => [context.id, context]));
  const occurrenceById = new Map(current?.occurrences.map(occurrence => [occurrence.id, occurrence]) || []);
  for (const context of current?.contexts || []) {
    const recorded = recordedById.get(context.id);
    if (!recorded || currentContextIds.has(context.id) || !["found-in-recorded-file", "not-found-in-recorded-file", "missing", "unsupported", "not-in-inventory"].includes(context.status)
      || (context.status === "found-in-recorded-file") !== (context.occurrenceIds.length > 0)
      || context.occurrenceIds.some(id => { const match = occurrenceById.get(id); return !match || match.file !== recorded?.file || match.runtimeId !== recorded.runtimeId; })) sourceAvailable = false;
    currentContextIds.add(context.id);
    if (recorded) { const statuses = sourceStatus.get(recorded.runtimeId) || {};
      statuses[context.id] = context.status; sourceStatus.set(recorded.runtimeId, statuses); }
  }
  if (currentContextIds.size !== contextIds.size) sourceAvailable = false;
  sourceAvailable = available && sourceAvailable;
  const add = (row: TextSource, kind: LanguageReviewMetadata["kind"], sourceFiles: string[], delivery: string, resourceKey?: string) => {
    if (entries.has(row.id)) available = false;
    entries.set(row.id, { id: row.id, kind, source: row.source, sourceHash: row.sourceHash,
      mappingHash: locations.sourceHash, contexts: contexts.get(row.id) || [], sourceFiles,
      parameters: kind === "runtime" ? languageTemplateParameters(row.source) : null,
      templateRule: kind === "runtime" ? LANGUAGE_TEMPLATE_RULE_VERSION : null,
      storageLimit: LANGUAGE_TEMPLATE_TEXT_LIMIT, delivery, reviewReady: false,
      reviewClass: "unclassified", screenLimit: null, pluralRule: null,
      sourceCheckAvailable: sourceAvailable && kind !== "resource", sourceCheckHash: sourceAvailable && kind !== "resource" ? current!.sourceHash : null,
      currentOccurrences: sourceAvailable && kind !== "resource" ? found.get(row.id) || [] : [],
      sourceCorrection: sourceAvailable && kind === "dynamic" && found.get(row.id)?.some(value => value.correctionId)
        ? [...corrections.values()].find(value => value.entryId === row.id) || null : null,
      recordedSourceStatus: sourceAvailable && kind === "runtime" ? sourceStatus.get(row.id) || {} : {},
      rules: textReviewRules(kind, row.source, sourceAvailable ? found.get(row.id) || [] : [], resourceKey) });
  };
  for (const row of source.rows) add(row, "runtime", [], "Bundled app; new build required");
  for (const row of locations.dynamic) add(row, "dynamic", row.files.split(" | "), "Dynamic-review record; runtime mapping / adapter review required");
  for (const row of locations.resources) add(row, "resource", [row.file], row.delivery, row.key);
  return {
    available,
    sourceAvailable,
    get(id: string, expectedSource?: string): LanguageReviewMetadata | null {
      const entry = entries.get(id);
      return available && entry && (expectedSource === undefined || expectedSource === entry.source) ? entry : null;
    },
    hasRecordedContext(id: string) { return available && (contexts.get(id)?.length || 0) > 0; },
    hasCurrentOccurrence(id: string) { return sourceAvailable && (found.get(id)?.length || 0) > 0; },
  };
}

export const languageReviewIndex = createLanguageReviewIndex(catalog, mapping, reconciliation);
