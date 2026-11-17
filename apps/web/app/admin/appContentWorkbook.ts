import ExcelJS from "exceljs";
import { checkedAppContentSource, createAppContentCatalog, previewAppContentProposal,
  APP_CONTENT_FORMAT, type AppContentProposal } from "../../../../packages/shared/src/appContentReview";
import { languageTemplateIssue } from "../../../../packages/shared/src/languageTemplateRules";
import { languageWorkbookColumn as col, languageWorkbookTable as table } from "./languageWorkbook";
import { plainWorkbookCell as plain, validateWorkbookArchive, WorkbookRejected } from "./languageImport";
import { IMPORT_LIMITS as limits, APP_CONTENT_SHEETS, workbookFileError, type WorkbookIssue } from "./languageImportTypes";

export const APP_CONTENT_WORKBOOK_FORMAT = "kurdlove.app-content-workbook.v1";
export const APP_CONTENT_SOURCE_MAX_BYTES = 5 * 1024 * 1024;
type Locale = "en-US" | "ckb-IQ";
export type AppContentSourceReview = Awaited<ReturnType<typeof readAppContentSourceFile>>;
export type AppContentWorkbookReview = {
  valid: boolean; locale: Locale; sourceFingerprint: string; fingerprint: string;
  issues: WorkbookIssue[]; issueCount: number; proposal: AppContentProposal | null;
  preview: Awaited<ReturnType<typeof previewAppContentProposal>> | null;
  comments: Array<{ id: string; text: string }>;
};

export async function readAppContentSourceFile(buffer: ArrayBuffer, filename: string, locale: Locale) {
  if (!/\.json$/i.test(filename) || buffer.byteLength === 0 || buffer.byteLength > APP_CONTENT_SOURCE_MAX_BYTES) {
    throw new WorkbookRejected("Choose a non-empty app-content JSON snapshot, at most 5 MB.");
  }
  let input: unknown;
  try { input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer)); }
  catch { throw new WorkbookRejected("The app-content source is not valid UTF-8 JSON."); }
  const source = checkedAppContentSource(input);
  const catalog = await createAppContentCatalog(source, locale);
  return { source, catalog };
}

export async function createAppContentWorkbook(input: unknown, locale: Locale) {
  const source = checkedAppContentSource(input);
  const catalog = await createAppContentCatalog(source, locale);
  if (catalog.rows.length + 1 > limits.rows || source.blocks.length + 1 > limits.rows) {
    throw new WorkbookRejected("The app-content snapshot exceeds the workbook row limit.");
  }
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "KurdLove";
  workbook.title = `App content translation review - ${locale}`;
  workbook.subject = APP_CONTENT_WORKBOOK_FORMAT;
  await table(workbook, "Guide", [col("Field", 28), col("Value / instructions", 100)], [
    ["Format", APP_CONTENT_WORKBOOK_FORMAT], ["Adapter format", APP_CONTENT_FORMAT],
    ["Locale", locale], ["Direction", catalog.direction], ["Source fingerprint", catalog.sourceFingerprint],
    ["Environment", source.scope.environment], ["Project", source.scope.project],
    ["Source locale", source.scope.sourceLocale], ["Captured at (UTC)", source.capturedAt],
    ["Source table", "app_content_blocks"], ["Source blocks", source.blocks.length], ["Review fields", catalog.rows.length],
    ["Omitted blank/null fields", catalog.omittedFields.length],
    ["Editable cells", "Only Proposed translation and Translator comment in Content text. Keep all source text, IDs, hashes, scope, state and metadata unchanged."],
    ["Display and behavior", "Translations are display proposals only. Original titles choose welcome images/icons; original CTA labels choose settings actions. Never replace those behavior values with translations."],
    ["Links and images", "Content source retains opaque CTA targets and image keys as plain text evidence, not clickable links or approved actions. The current app does not fetch these fields."],
    ["Null and blank fields", "No translation row is invented for null, empty or whitespace-only fields. Their exact state is bound to the snapshot; Content source distinguishes null, blank and present."],
    ["Inactive records", "Retained for review. Import cannot change activation, ordering, area, source locale or globally unique slug. No per-language database row is created."],
    ["Missing translations", "Blank proposals remain missing with explicit source fallback. Comments are separate review notes, never translations or approval."],
    ["Human review", "Policy, legal and safety wording requires human review. A complete import is not language approval, verified action wiring, screen-fit or runtime readiness."],
    ["Source authority", "A supplied snapshot is not proof of current live rows, authorization or completeness. This exporter does not fetch database content."],
    ["Import boundary", "Local review only. No database save, approval, activation or publication. Formulas, hyperlinks, attachments and hidden content are rejected. Formula-like plain text stays literal."],
  ]);
  await table(workbook, "Content text", [col("Source text", 45), col("Proposed translation", 45, true, catalog.direction === "rtl"),
    col("Translator comment", 38, true), col("Text ID", 32), col("Source hash", 32), col("Locale", 14),
    col("Record ID", 32), col("Column", 18), col("Slug", 28), col("Area", 24), col("State", 14),
    col("Use", 45), col("Review", 24)],
  catalog.rows.map(row => [row.source, "", "", row.id, row.sourceHash, locale, row.recordId, row.column,
    row.slug, row.area, row.active ? "active" : "inactive", row.use, row.review]));
  const state = (value: string | null) => value === null ? "null" : value.trim() ? "present" : "blank";
  const opaque = (value: string | null) => value === null ? "null" : JSON.stringify(value);
  await table(workbook, "Content source", [col("Record ID", 32), col("Slug", 28), col("Area", 24), col("Source locale", 16),
    col("State", 14), col("Sort order", 14), col("Opaque CTA target (JSON)", 50), col("Image key (JSON)", 32),
    col("Title text", 16), col("Body text", 16), col("CTA label text", 18)],
  source.blocks.map(block => [block.id, block.slug, block.area, block.locale, block.active ? "active" : "inactive",
    String(block.sort_order), opaque(block.cta_target), opaque(block.image_key), state(block.title), state(block.body), state(block.cta_label)]));
  workbook.getWorksheet("Content text")!.views = [{ state: "frozen", ySplit: 1, xSplit: 1, showGridLines: false }];
  return { workbook, catalog, filename: `kurdlove-app-content-${locale}-v1-${catalog.sourceFingerprint.slice(0, 12)}.xlsx` };
}

export async function appContentWorkbookBytes(input: unknown, locale: Locale) {
  const { workbook, catalog, filename } = await createAppContentWorkbook(input, locale);
  // ExcelJS decodes OOXML escape sequences on read but does not encode literal
  // sequences on write. Escape underscores first, then preserve CR explicitly.
  for (const sheet of workbook.worksheets) sheet.eachRow(row => row.eachCell(cell => {
    if (typeof cell.value === "string") cell.value = cell.value
      .replace(/_(?=x[0-9a-f]{4}_)/gi, "_x005F_")
      .replace(/\r/g, "_x000D_");
  }));
  const buffer = new Uint8Array(await workbook.xlsx.writeBuffer()).buffer;
  await validateWorkbookArchive(new Uint8Array(buffer), "app-content");
  return { buffer, filename, sourceFingerprint: catalog.sourceFingerprint, fields: catalog.rows.length };
}

export async function reviewAppContentWorkbook(input: unknown, buffer: ArrayBuffer, filename: string, locale: Locale): Promise<AppContentWorkbookReview> {
  const source = checkedAppContentSource(input);
  const fileError = workbookFileError(filename, buffer.byteLength);
  if (fileError) throw new WorkbookRejected(fileError);
  const captured = buffer.slice(0);
  await validateWorkbookArchive(new Uint8Array(captured), "app-content");
  const { workbook: expected, catalog } = await createAppContentWorkbook(source, locale);
  const actual = new ExcelJS.Workbook();
  try { await actual.xlsx.load(captured); } catch { throw new WorkbookRejected("The app-content workbook could not be read safely."); }
  if (actual.worksheets.length !== APP_CONTENT_SHEETS.length
    || new Set(actual.worksheets.map(sheet => sheet.name)).size !== APP_CONTENT_SHEETS.length
    || actual.worksheets.some(sheet => !APP_CONTENT_SHEETS.some(name => name === sheet.name) || sheet.state !== "visible")) {
    throw new WorkbookRejected("Keep all three exported app-content sheets visible with their original names.");
  }
  const result: AppContentWorkbookReview = { valid: false, locale, sourceFingerprint: catalog.sourceFingerprint,
    fingerprint: "", issues: [], issueCount: 0, proposal: null, preview: null, comments: [] };
  const issue = (sheet: string, row: number, field: string, message: string) => {
    result.issueCount++;
    if (result.issues.length < limits.issues) result.issues.push({ sheet, row, field, message });
  };
  const changes: AppContentProposal["changes"] = [], comments: AppContentWorkbookReview["comments"] = [];
  let proposalSize = 0, commentSize = 0;
  for (const baseline of expected.worksheets) {
    const sheet = actual.getWorksheet(baseline.name)!;
    if (sheet.rowCount !== baseline.rowCount || sheet.columnCount > baseline.columnCount) {
      issue(sheet.name, 0, "Structure", "Rows or columns were added or removed. Use a complete current export."); continue;
    }
    const width = baseline.columnCount;
    const cells = (row: ExcelJS.Row) => Array.from({ length: width }, (_, index) => plain(row.getCell(index + 1)));
    const headers = cells(baseline.getRow(1));
    if (JSON.stringify(cells(sheet.getRow(1))) !== JSON.stringify(headers)) {
      issue(sheet.name, 1, "Headers", "Column names or order changed."); continue;
    }
    const isText = sheet.name === "Content text", keyIndex = isText ? 3 : 0;
    const originals = new Map<string, string[]>(), seen = new Set<string>();
    baseline.eachRow((row, number) => { if (number > 1) { const values = cells(row); originals.set(values[keyIndex], values); } });
    for (let number = 2; number <= sheet.rowCount; number++) {
      let values: string[];
      try { values = cells(sheet.getRow(number)); }
      catch { issue(sheet.name, number, "Cell", "Only valid plain text cells are accepted."); continue; }
      const id = values[keyIndex], original = originals.get(id);
      if (!original || seen.has(id)) { issue(sheet.name, number, "Identity", "Unknown or duplicate row identity."); continue; }
      seen.add(id);
      for (let index = 0; index < width; index++) {
        if ((!isText || (index !== 1 && index !== 2)) && values[index] !== original[index]) {
          issue(sheet.name, number, headers[index], "Protected source metadata changed. Use a fresh export.");
        }
      }
      if (!isText) continue;
      const translation = values[1], comment = values[2];
      if (translation !== "") {
        proposalSize += translation.length;
        const problem = languageTemplateIssue(original[0], translation);
        if (!translation.trim() || problem || /[\u007f-\u009f]/.test(translation)) issue(sheet.name, number, headers[1], problem || "Invalid or blank translation.");
        changes.push({ id, sourceHash: original[4], translation });
      }
      if (comment !== "") {
        commentSize += comment.length;
        if (comment.length > limits.comment || /[\u007f-\u009f]/.test(comment)) issue(sheet.name, number, headers[2], "Comments must be plain text, at most 2000 characters.");
        comments.push({ id, text: comment });
      }
    }
    if (seen.size !== originals.size) issue(sheet.name, 0, "Identity", "One or more original rows are missing or invalid.");
  }
  if (proposalSize > 2_000_000 || commentSize > 1_000_000) issue("Content text", 0, "Size", "Combined proposal or comment text exceeds the local review bound.");
  if (result.issueCount) return result;
  changes.sort((a, b) => a.id.localeCompare(b.id, "en"));
  comments.sort((a, b) => a.id.localeCompare(b.id, "en"));
  const proposal: AppContentProposal = { format: APP_CONTENT_FORMAT, sourceFingerprint: catalog.sourceFingerprint, locale, changes };
  const preview = await previewAppContentProposal(source, proposal);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([APP_CONTENT_WORKBOOK_FORMAT, proposal, comments])));
  return { ...result, valid: true, proposal, preview, comments,
    fingerprint: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("") };
}
