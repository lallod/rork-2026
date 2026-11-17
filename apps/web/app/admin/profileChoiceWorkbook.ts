import ExcelJS from "exceljs";
import { checkedProfileChoiceSource, createProfileChoiceCatalog, previewProfileChoiceProposal,
  PROFILE_CHOICE_FORMAT, type ProfileChoiceProposal } from "../../../../packages/shared/src/profileChoiceReview";
import { languageTemplateIssue } from "../../../../packages/shared/src/languageTemplateRules";
import { languageWorkbookColumn as col, languageWorkbookTable as table } from "./languageWorkbook";
import { plainWorkbookCell as plain, validateWorkbookArchive, WorkbookRejected } from "./languageImport";
import { IMPORT_LIMITS as limits, PROFILE_CHOICE_SHEETS, workbookFileError, type WorkbookIssue } from "./languageImportTypes";

export const PROFILE_CHOICE_WORKBOOK_FORMAT = "kurdlove.profile-choice-workbook.v1";
export const PROFILE_CHOICE_SOURCE_MAX_BYTES = 5 * 1024 * 1024;
type Locale = "en-US" | "ckb-IQ";
export type ProfileChoiceSourceReview = Awaited<ReturnType<typeof readProfileChoiceSourceFile>>;

export async function readProfileChoiceSourceFile(buffer: ArrayBuffer, filename: string, locale: Locale) {
  if (!/\.json$/i.test(filename) || buffer.byteLength === 0 || buffer.byteLength > PROFILE_CHOICE_SOURCE_MAX_BYTES) {
    throw new WorkbookRejected("Choose a non-empty profile-choice JSON snapshot, at most 5 MB.");
  }
  let input: unknown;
  try { input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer)); }
  catch { throw new WorkbookRejected("The profile-choice source is not valid UTF-8 JSON."); }
  const source = checkedProfileChoiceSource(input);
  const catalog = await createProfileChoiceCatalog(source, locale);
  if (catalog.rows.length + 1 > limits.rows) throw new WorkbookRejected("The profile-choice snapshot exceeds the workbook row limit.");
  return { source, catalog };
}
export type ProfileChoiceWorkbookReview = {
  valid: boolean; locale: Locale; sourceFingerprint: string; fingerprint: string;
  issues: WorkbookIssue[]; issueCount: number;
  proposal: ProfileChoiceProposal | null;
  preview: Awaited<ReturnType<typeof previewProfileChoiceProposal>> | null;
  comments: Array<{ id: string; text: string }>;
};

export async function createProfileChoiceWorkbook(input: unknown, locale: Locale) {
  const catalog = await createProfileChoiceCatalog(input, locale);
  if (catalog.rows.length + 1 > limits.rows) throw new WorkbookRejected("The profile-choice snapshot exceeds the workbook row limit.");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "KurdLove";
  workbook.title = `Profile choice translation review - ${locale}`;
  workbook.subject = PROFILE_CHOICE_WORKBOOK_FORMAT;
  const rtl = catalog.direction === "rtl";
  await table(workbook, "Guide", [col("Field", 28), col("Value / instructions", 100)], [
    ["Format", PROFILE_CHOICE_WORKBOOK_FORMAT], ["Adapter format", PROFILE_CHOICE_FORMAT],
    ["Locale", locale], ["Direction", catalog.direction], ["Source fingerprint", catalog.sourceFingerprint],
    ["Environment", catalog.sourceScope.environment], ["Project", catalog.sourceScope.project],
    ["Source locale", catalog.sourceScope.sourceLocale], ["Captured at (UTC)", catalog.capturedAt],
    ["Review fields", catalog.rows.length],
    ["Editable cells", "Only Proposed translation and Translator comment. Keep protected source, IDs, hashes, state and locale unchanged. Blank proposals remain missing, not approved."],
    ["Stored selections", "Translation is display-only. Original option values and original labels used by legacy selection modes must stay unchanged."],
    ["Keywords", "Each original array position is retained, including repeated words. Localized aliases supplement original search aliases; they do not replace them."],
    ["Descriptions", "Review-only. The current app fetch does not request group descriptions. Empty/null descriptions have no translation row and retain their original meaning."],
    ["Inactive records", "Retained for review and marked inactive. Import cannot change activation or ordering."],
    ["Missing translations", "Import can preview an incomplete proposal. Missing rows retain explicit source fallback; no completeness or language approval is inferred."],
    ["Source authority", "This file is bound to the supplied snapshot, not proof of current live rows, authorization or completeness. No live rows were fetched by the exporter."],
    ["Import boundary", "Local review only. No database save, language approval, publication or runtime activation. Formula-like text stays literal; formulas, hyperlinks and hidden content are rejected."],
  ]);
  await table(workbook, "Profile choices", [col("Source text", 45), col("Proposed translation", 45, true, rtl),
    col("Translator comment", 38, true), col("Text ID", 32), col("Source hash", 32), col("Locale", 14),
    col("Table", 26), col("Record ID", 32), col("Column", 18), col("Keyword index", 16), col("Group", 26),
    col("State", 14), col("Use / delivery", 48)],
  catalog.rows.map(row => [row.source, "", "", row.id, row.sourceHash, locale, row.table, row.recordId, row.column,
    row.index === null ? "" : String(row.index), row.groupSlug, row.active ? "active" : "inactive", `${row.use}; ${row.delivery}`]));
  workbook.getWorksheet("Profile choices")!.views = [{ state: "frozen", ySplit: 1, xSplit: 1, showGridLines: false }];
  return { workbook, catalog, filename: `kurdlove-profile-choices-${locale}-v1-${catalog.sourceFingerprint.slice(0, 12)}.xlsx` };
}

export async function profileChoiceWorkbookBytes(input: unknown, locale: Locale) {
  const { workbook, catalog, filename } = await createProfileChoiceWorkbook(input, locale);
  const buffer = new Uint8Array(await workbook.xlsx.writeBuffer()).buffer;
  // The writer must satisfy the same archive limits as its reader.
  await validateWorkbookArchive(new Uint8Array(buffer), "profile-choices");
  return { buffer, filename, sourceFingerprint: catalog.sourceFingerprint, fields: catalog.rows.length };
}

export async function reviewProfileChoiceWorkbook(input: unknown, buffer: ArrayBuffer, filename: string, locale: Locale): Promise<ProfileChoiceWorkbookReview> {
  const source = checkedProfileChoiceSource(input);
  const fileError = workbookFileError(filename, buffer.byteLength);
  if (fileError) throw new WorkbookRejected(fileError);
  const captured = buffer.slice(0);
  await validateWorkbookArchive(new Uint8Array(captured), "profile-choices");
  const { workbook: expected, catalog } = await createProfileChoiceWorkbook(source, locale);
  const actual = new ExcelJS.Workbook();
  try { await actual.xlsx.load(captured); } catch { throw new WorkbookRejected("The profile-choice workbook could not be read safely."); }
  if (actual.worksheets.length !== PROFILE_CHOICE_SHEETS.length
    || new Set(actual.worksheets.map(sheet => sheet.name)).size !== PROFILE_CHOICE_SHEETS.length
    || actual.worksheets.some(sheet => !PROFILE_CHOICE_SHEETS.some(name => name === sheet.name) || sheet.state !== "visible")) {
    throw new WorkbookRejected("Keep both exported profile-choice sheets visible with their original names.");
  }
  const result: ProfileChoiceWorkbookReview = { valid: false, locale, sourceFingerprint: catalog.sourceFingerprint,
    fingerprint: "", issues: [], issueCount: 0, proposal: null, preview: null, comments: [] };
  const issue = (sheet: string, row: number, field: string, message: string) => {
    result.issueCount++;
    if (result.issues.length < limits.issues) result.issues.push({ sheet, row, field, message });
  };
  const changes: ProfileChoiceProposal["changes"] = [], comments: ProfileChoiceWorkbookReview["comments"] = [];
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
    const isChoices = sheet.name === "Profile choices", keyIndex = isChoices ? 3 : 0;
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
        if ((!isChoices || (index !== 1 && index !== 2)) && values[index] !== original[index]) {
          issue(sheet.name, number, headers[index], "Protected source metadata changed. Use a fresh export.");
        }
      }
      if (!isChoices) continue;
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
  if (proposalSize > 2_000_000 || commentSize > 1_000_000) issue("Profile choices", 0, "Size", "Combined proposal or comment text exceeds the local review bound.");
  if (result.issueCount) return result;
  changes.sort((a, b) => a.id.localeCompare(b.id, "en"));
  comments.sort((a, b) => a.id.localeCompare(b.id, "en"));
  const proposal: ProfileChoiceProposal = { format: PROFILE_CHOICE_FORMAT, sourceFingerprint: catalog.sourceFingerprint, locale, changes };
  const preview = await previewProfileChoiceProposal(source, proposal);
  const identity = JSON.stringify([PROFILE_CHOICE_WORKBOOK_FORMAT, proposal, comments]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity));
  return { ...result, valid: true, proposal, preview, comments,
    fingerprint: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("") };
}
