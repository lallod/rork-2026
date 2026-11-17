import ExcelJS from "exceljs";
import catalog from "./language-catalog.generated.json";
import mapping from "./language-export.generated.json";
import reconciliation from "./language-source.generated.json";
import { languageReviewIndex } from "./languageReviewMetadata";
import { LANGUAGE_REVIEW_RULE_VERSION, lengthRuleLabel, pluralRuleLabel } from "./languageTextRules";
import { LANGUAGE_TEMPLATE_RULE_VERSION } from "../../../../packages/shared/src/languageTemplateRules";

export const WORKBOOK_FORMAT = "kurdlove.translation-review.v3";
export const SHEETS = ["Guide", "Translations", "Contexts", "Dynamic review", "Resources", "Glossary", "Field register", "Validation", "Current sources"];
const invalidXml = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/;

export function cellText(value: string | number): string {
  const text = String(value);
  if (text.length > 32767 || invalidXml.test(text)) throw new Error("Export contains unsupported cell text");
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(++index);
      if (!(next >= 0xdc00 && next <= 0xdfff)) throw new Error("Export contains invalid Unicode");
    } else if (code >= 0xdc00 && code <= 0xdfff) throw new Error("Export contains invalid Unicode");
  }
  return text;
}

type Column = { name: string; width: number; editable?: boolean; rtl?: boolean };
async function table(workbook: ExcelJS.Workbook, name: string, columns: Column[], rows: Array<Array<string | number>>) {
  const sheet = workbook.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1, xSplit: name === "Translations" ? 1 : 0, showGridLines: false }],
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  sheet.columns = columns.map(column => ({ header: column.name, width: column.width,
    style: { numFmt: "@", font: { name: "Arial", size: 11, color: { argb: column.editable ? "FF174E9B" : "FF24342C" } },
      alignment: { vertical: "top", wrapText: true, readingOrder: column.rtl ? "rtl" : "ltr", horizontal: column.rtl ? "right" : "left" },
      protection: { locked: !column.editable }, fill: { type: "pattern", pattern: "solid", fgColor: { argb: column.editable ? "FFF0F7FF" : "FFFFFFFF" } } } }));
  const header = sheet.getRow(1);
  header.height = 34;
  header.eachCell(cell => { cell.font = { name: "Arial", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF205C40" } };
    cell.protection = { locked: true }; cell.alignment = { vertical: "middle", wrapText: true }; });
  for (const values of rows) {
    if (values.length !== columns.length) throw new Error("Export column count mismatch");
    const strings = values.map(cellText);
    const row = sheet.addRow(strings.map(text => text === "" ? null : text));
    row.height = Math.min(409, Math.max(32, ...strings.map((text, index) =>
      (text.split('\n').reduce((lines, part) => lines + Math.max(1, Math.ceil(part.length / (columns[index].width - 2))), 0) * 15 + 12))));
  }
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: sheet.rowCount, column: columns.length } };
  sheet.pageSetup.printTitlesRow = "1:1";
  // Prevent accidental edits, not a trust boundary. Future import must revalidate every protected value.
  await sheet.protect("", { selectLockedCells: true, selectUnlockedCells: true, autoFilter: true });
  return sheet;
}
const col = (name: string, width = 24, editable = false, rtl = false): Column => ({ name, width, editable, rtl });
export { table as languageWorkbookTable, col as languageWorkbookColumn };

export async function createLanguageWorkbook(locale: string) {
  const language = catalog.languages.find(item => item.code === locale);
  if (!language || mapping.catalogHash !== catalog.sourceHash || !languageReviewIndex.available || !languageReviewIndex.sourceAvailable) throw new Error("Export locale, catalog or rule identity mismatch");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "KurdLove";
  workbook.title = `KurdLove translation review - ${language.locale}`;
  workbook.subject = WORKBOOK_FORMAT;
  workbook.created = new Date();
  workbook.modified = workbook.created;
  const rtl = language.direction === "rtl";
  const contextCounts = new Map<string, number>();
  for (const context of mapping.contexts) contextCounts.set(context.runtimeId, (contextCounts.get(context.runtimeId) || 0) + 1);
  await table(workbook, "Guide", [col("Field", 30), col("Value / instructions", 105)], [
    ["Format", WORKBOOK_FORMAT], ["Target locale", language.locale], ["Language code", language.code], ["Direction", language.direction],
    ["Exported at (UTC)", workbook.created.toISOString()],
    ["Fallback", language.fallback || "Source language"], ["Source app version", catalog.sourceAppVersion],
    ["Catalog hash", catalog.sourceHash], ["Export mapping hash", mapping.sourceHash], ["Package version", "Unpublished review; no remote package version"],
    ["Editable cells", "Only Translation / Proposed translation and Translator comment columns are editable. Keep IDs, source, locale and hashes unchanged. Contexts and glossary are references, not independent override values."],
    ["Scope", "All bundled dictionary entries, not just the current search or page. Recorded context mappings, dynamic expressions, selected native/store/push/email resources and field definitions are separate."],
    ["Review state", "No human approval is inferred. Critical safety, account, payment and legal text requires explicit review before activation."],
    ["Context identity", "Existing context_id values are preserved. runtime.* identifies a shared exact dictionary key. Context locations come from the existing recorded inventory, not a fresh code scan."],
    ["Dynamic review", "The recorded dynamic registry includes expressions and plain values handled by runtime rules. Located syntax is labeled in Current sources. Proposals remain review-only until runtime mapping / adapter and parameter/plural review; do not translate variable names."],
    ["Historical corrections", "Original expressions and IDs are retained. Protected current-expression/correction columns record only explicit, exact source corrections; not executable templates or approval. Do not translate code or variable content."],
    ["Resources", "Native copy requires a new build; store copy requires portal work. Store copy is a draft and may contain unresolved H07 payment statements. Push copy requires a server adapter. Email rows distinguish captured previews from upstream subject candidates; neither proves effective sent templates. SMTP, trusted locale integration and human review remain separate."],
    ["Email placeholders", "Keep {Token}, {NewEmail}, {Email} and other named parameters unchanged. Provider Go expressions and link targets are protected, not editable copy. Blank provider subject inputs are unresolved, not invented or exported as translations."],
    ["Limits and plurals", "Named parameters must keep their exact spelling, braces and occurrence count. Malformed braces, expressions and ICU/plural templates are rejected. The 32767 UTF-16-unit cell limit is not a screen-fit guarantee; rendered limits and plural phrasing still need context review."],
    ["Data boundary", "No live database values, delivered emails, recipients, real tokens, private user text or credentials are exported. Only public-system provider preview copy is included. The field register is schema metadata only; preserve-user-content and technical-no-translate must stay untranslated."],
    ["Import / activation", "Local import preview validates changes but does not save, approve or activate them. Sheet protection only prevents accidental edits, not malicious tampering."],
    ["Template rule version", LANGUAGE_TEMPLATE_RULE_VERSION],
    ["Review rule version", LANGUAGE_REVIEW_RULE_VERSION], ["Current source hash", reconciliation.sourceHash],
    ["Current sources", "Build-bound TS/JS and named JSON configuration occurrences in the recorded file inventory, not proof of runtime execution, full translation coverage or human approval. JSON fields are configuration only; dictionary translations do not localize native system dialogs. Historical Contexts are preserved separately."],
    ["Specialist review", "Required review areas are conservative source-area requirements. Unclassified is not permission to skip critical review. All approvals remain blocked."],
    ["Length evidence", "Explicit rendered line counts are not character caps. Store limits mirror existing repository checks, not fresh portal validation. Input maxLength does not limit labels or placeholders."],
    ...mapping.sources.map(source => [`Source SHA-256: ${source.file}`, source.sha256]),
  ]);
  await table(workbook, "Translations", [col("Source text", 58), col("Translation", 58, true, rtl), col("Translator comment", 42, true),
    col("Text ID", 32), col("Source hash", 32), col("Locale", 14), col("Recorded contexts", 18), col("Parameters (JSON)", 28),
    col("Plural handling", 28), col("Length limit", 20), col("Delivery", 28), col("Review status", 25), col("Dictionary file", 48)],
  catalog.rows.map(row => { const rules = languageReviewIndex.get(row.id, row.source)!.rules;
    return [row.source, locale === "ckb" ? row.translation : row.source, "", row.id, row.sourceHash, language.locale,
      contextCounts.get(row.id) || 0, JSON.stringify(row.parameters), pluralRuleLabel(rules), lengthRuleLabel(rules), "Bundled; build required",
      `Required: ${rules.requiredReview.join(", ")}; human/context review pending; approval blocked`, row.file]; }));
  await table(workbook, "Contexts", [col("Existing context ID", 26), col("Text ID", 32), col("Namespace", 20), col("Surface", 22),
    col("File", 56), col("Recorded lines", 22), col("Property / context", 38), col("Match method", 32), col("Recorded source hash", 32), col("Evidence status", 42)],
  mapping.contexts.map(row => [row.id, row.runtimeId, row.namespace, row.surface, row.file, row.lines, row.context, row.match, row.recordedSourceHash, row.status]));
  await table(workbook, "Dynamic review", [col("Recorded expression", 65), col("Proposed translation", 60, true, rtl), col("Translator comment", 42, true),
    col("Text ID", 32), col("Source hash", 32), col("Locale", 14), col("Recorded files", 60), col("Recorded keys", 50), col("Activation status", 42),
    col("Current expression (documented correction)", 80), col("Source correction ID", 32)],
  mapping.dynamic.map(row => { const correction = languageReviewIndex.get(row.id)!.sourceCorrection;
    return [row.source, "", "", row.id, row.sourceHash, language.locale, row.files, row.keys, row.status,
      correction?.currentSource || "", correction?.id || ""]; }));
  await table(workbook, "Resources", [col("Source text", 90), col("Proposed translation", 90, true, rtl), col("Translator comment", 42, true),
    col("Text ID", 32), col("Source hash", 32), col("Locale", 14), col("Resource key", 48), col("Source file", 58), col("Delivery boundary", 48), col("Review status", 30), col("Length limit", 20)],
  mapping.resources.map(row => [row.source, locale === "ckb" ? row.translation : row.source, "", row.id, row.sourceHash, language.locale, row.key, row.file, row.delivery, row.status,
    row.key.endsWith(".subject-candidate") ? "200 UTF-16 code units" : lengthRuleLabel(languageReviewIndex.get(row.id, row.source)!.rules)]));
  await table(workbook, "Glossary", [col("Source term", 42), col("Existing Sorani term", 48, false, true), col("Status", 65)],
    mapping.glossary.map(row => [row.source, row.translation, row.status]));
  await table(workbook, "Field register", [col("Table", 40), col("Column", 35), col("Storage type", 20), col("Disposition", 34), col("Reason", 50)],
    mapping.fields.map(row => [row.table, row.column, row.type, row.disposition, row.reason]));
  await table(workbook, "Validation", [col("Check / surface", 38), col("Result", 22), col("Count", 14), col("Boundary", 105)], [
    ["Exact dictionary entries", "Exported", mapping.counts.dictionary, "Includes retained or unused entries; not a count of active screens."],
    ["Existing context links", "Mapped", mapping.counts.mappedContexts, "IDs preserved. Exact or unique whitespace-normalized text join; not current line verification."],
    ["Entries without selected context", "Needs mapping", mapping.counts.withoutContext, "Not silently removed. Some may be unused, legacy or absent from recorded inventory."],
    ["Dynamic expressions", "Review only", mapping.counts.dynamic, "Not converted into executable templates or activated translations."],
    ["Native / store / private push defaults", "Review only", mapping.resources.filter(row => !row.key.startsWith("email.")).length, "Source-controlled subset; native builds, store portals and server adapter required."],
    ["Glossary", "Reference only", mapping.counts.glossary, "Existing runtime terms are not a human-approved glossary."],
    ["Database fields", "Metadata only", mapping.counts.fieldDefinitions, "Actual category/content rows and localized backend templates are not exported."],
    ["Provider email templates", "Preview capture only", mapping.providerEmails.templates.length, `Captured ${mapping.providerEmails.capturedOn} in staging; not proof of stored/sent configuration. Seven security notices remain off. No emails sent or settings changed.`],
    ["Provider email text fields", "Review only", mapping.providerEmails.rows.length, "Text nodes and non-empty subject inputs; protected Go placeholders converted to named review parameters. Sorani drafts require human review."],
    ["Provider email missing subjects", "Unresolved", mapping.providerEmails.missingSubjects.length, mapping.providerEmails.missingSubjects.join(", ")],
    ["Provider email subject proposals", "Review only", mapping.providerEmailSubjects.rows.length, "Separate upstream-default candidates for the empty fields; no active provider value, approval or delivery proof. Subject and body proposals can be reviewed independently."],
    ["Categories / choices", "Bundled subset", "n.a.", "Exact dictionary labels are in Translations; live server labels/content require their own scoped adapter."],
    ["Import / activation / rollback", "Local preview only", "n.a.", "File and named-parameter validation are available. Saving, human approval, activation and rollback are separate unfinished steps."],
    ["Human review / native font license", "Not evidenced", "n.a.", "H05/T04 remain open; a workbook is not linguistic or native device approval."],
    ["Current source occurrences", "Located", reconciliation.counts.occurrences, "Static text values in inventoried TS/JS and named JSON configuration files; excludes unparsed SQL. Configuration occurrences do not prove native localization."],
    ["JSON configuration sources", "Located; review only", reconciliation.counts.jsonConfigOccurrences, "Exact JSON field pointers and current positions; build resources and device verification remain separate."],
    ["Current dynamic-review occurrences", "Located; review only", reconciliation.counts.dynamicOccurrences, "Recorded templates, JSX and exact plain values in their recorded files; no execution, adapter or plural approval."],
    ["Dynamic registry: plain values", "Located; review only", reconciliation.counts.registeredLiteralEntries, "Historical classification is retained. Literal syntax does not convert these rows to approved runtime overrides."],
    ["Documented source corrections", "Located; review only", reconciliation.counts.correctedDynamicEntries, "Original text/ID retained; exact current expression separately recorded. No fuzzy matching or approval."],
    ["Dynamic entries not located", "Unresolved", reconciliation.counts.notLocatedDynamicEntries, "Changed/incomplete records, aliases and unsupported syntax remain unresolved; not proof of unused text."],
    ["Not located in current inventory", "Unresolved", reconciliation.counts.notLocatedEntries, "Not proof of unused text. No deletion or general-text exemption is authorized."],
  ]);
  await table(workbook, "Current sources", [col("Occurrence ID", 32), col("Text ID", 32), col("File", 56), col("Current line / column", 22),
    col("Syntax / match", 34), col("File hash", 32), col("Render constraint", 40), col("Quantity branch (JSON)", 60)],
  [...catalog.rows, ...mapping.dynamic].flatMap(row => languageReviewIndex.get(row.id)!.currentOccurrences.map(value => [value.id, row.id, value.file, `${value.line}:${value.column}`,
    `${value.kind}; ${value.match}${value.jsonPointer !== undefined ? `; JSON field ${value.jsonPointer}` : ""}`, value.fileHash, value.render ? `${value.render.maxLines} lines; overflow ${value.render.ellipsizeMode || "unspecified"}; visual review required` : "No explicit line constraint captured",
    value.quantityBranch ? JSON.stringify(value.quantityBranch) : "No simple quantity branch captured; not plural approval"])));
  return { workbook, filename: `kurdlove-language-${locale}-v3-${reconciliation.sourceHash.slice(0, 12)}.xlsx` };
}

export async function languageWorkbookBytes(locale: string) {
  const { workbook, filename } = await createLanguageWorkbook(locale);
  const buffer = await workbook.xlsx.writeBuffer();
  return { buffer: new Uint8Array(buffer).buffer, filename };
}
