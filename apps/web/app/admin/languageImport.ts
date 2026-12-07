import ExcelJS from "exceljs";
import { ZipReader, Uint8ArrayReader } from "@zip.js/zip.js";
import { SaxesParser } from "saxes";
import { cellText, createLanguageWorkbook, SHEETS, WORKBOOK_FORMAT } from "./languageWorkbook";
import { IMPORT_LIMITS as limits, PROFILE_CHOICE_SHEETS, APP_CONTENT_SHEETS, workbookFileError, type WorkbookReview, type WorkbookChange } from "./languageImportTypes";
import { languageTemplateIssue, LANGUAGE_TEMPLATE_RULE_VERSION } from "../../../../packages/shared/src/languageTemplateRules";
import { languageReviewIndex } from "./languageReviewMetadata";
import { LANGUAGE_REVIEW_RULE_VERSION, reviewLengthIssue } from "./languageTextRules";
import { providerEmailTextIssue } from "../../../../packages/shared/src/providerEmailText";

const mainNs = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const workbookPropsNs = "http://schemas.microsoft.com/office/spreadsheetml/2010/11/main";
const calcFeaturesNs = "http://schemas.microsoft.com/office/spreadsheetml/2018/calcfeatures";
const workbookPropsExtension = "{140A7094-0E35-4892-8432-C4D2E57EDEB5}";
const calcFeaturesExtension = "{B58B0392-4F1F-4190-BB64-5DF3571DCE5F}";
const relNs = "http://schemas.openxmlformats.org/package/2006/relationships";
const relTypes = new Set(["officeDocument", "metadata/core-properties", "extended-properties", "worksheet", "styles", "sharedStrings", "theme"]);
const folders = new Set(["_rels/", "xl/", "xl/_rels/", "xl/worksheets/", "xl/theme/", "docProps/"]);
const forbidden = new Set(["f", "formula", "formula1", "formula2", "hyperlink", "externalReference", "oleObject", "drawing",
  "legacyDrawing", "picture", "mergeCell", "dataValidation", "conditionalFormatting", "tablePart", "pivotTable"]);

export class WorkbookRejected extends Error {}
function reject(message: string): never { throw new WorkbookRejected(message); }
function coordinate(value: string) {
  const match = /^([A-M])([1-9][0-9]{0,4})$/.exec(value);
  if (!match || Number(match[2]) > limits.rows) reject("Worksheet coordinates exceed the review limits.");
  return Number(match[2]);
}

// The bounded archive and XML pass runs before ExcelJS can allocate its workbook model.
export async function validateWorkbookArchive(bytes: Uint8Array, schema: "catalog" | "profile-choices" | "app-content" = "catalog") {
  if (schema !== "catalog" && schema !== "profile-choices" && schema !== "app-content") reject("Unsupported workbook schema.");
  const sheets: readonly string[] = schema === "catalog" ? SHEETS : schema === "profile-choices" ? PROFILE_CHOICE_SHEETS : APP_CONTENT_SHEETS;
  const parts = new Set(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/workbook.xml",
    "xl/sharedStrings.xml", "xl/styles.xml", "xl/theme/theme1.xml", "docProps/app.xml", "docProps/core.xml",
    ...sheets.map((_, index) => `xl/worksheets/sheet${index + 1}.xml`)]);
  if (bytes.byteLength < 22 || bytes.byteLength > limits.compressed || bytes[0] !== 80 || bytes[1] !== 75 || bytes[2] !== 3 || bytes[3] !== 4)
    reject("This is not a supported XLSX file.");
  const reader = new ZipReader(new Uint8ArrayReader(bytes), { strictness: "strict", useWebWorkers: false, checkSignature: true, checkOverlappingEntry: true });
  let total = 0, declared = 0, entries = 0, cells = 0, nodes = 0;
  const found = new Set<string>();
  try {
    for await (const entry of reader.getEntriesGenerator()) {
      if (++entries > limits.entries || found.has(entry.filename)) reject("The workbook contains too many or duplicate ZIP entries.");
      found.add(entry.filename);
      if (entry.encrypted || entry.diskNumberStart !== 0 || entry.executable || entry.symlink || ![0, 8].includes(entry.compressionMethod)) reject("Encrypted or unsupported ZIP entries are not accepted.");
      if (entry.directory) {
        if (!folders.has(entry.filename) || entry.uncompressedSize !== 0) reject("Unexpected workbook directory.");
      } else if (!parts.has(entry.filename)) reject("The workbook contains unsupported parts, attachments or active content.");
      declared += entry.uncompressedSize;
      if (!Number.isSafeInteger(entry.uncompressedSize) || entry.uncompressedSize < 0 || entry.uncompressedSize > limits.part || declared > limits.expanded)
        reject("The expanded workbook exceeds the review limits.");
      if (entry.directory) continue;
      let length = 0;
      const chunks: Uint8Array[] = [];
      await entry.getData(new WritableStream<Uint8Array>({ write(chunk) {
        length += chunk.byteLength; total += chunk.byteLength;
        if (length > limits.part || total > limits.expanded) reject("The expanded workbook exceeds the review limits.");
        chunks.push(chunk);
      } }));
      if (entry.warnings?.length || length !== entry.uncompressedSize) reject("The workbook ZIP metadata is inconsistent.");
      const data = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.byteLength; }
      const xml = new TextDecoder("utf-8", { fatal: true }).decode(data);
      const parser = new SaxesParser({ xmlns: true });
      let depth = 0, textLength = 0, stringDepth = 0, row = 0, definedName = "", nameDepth = 0;
      let workbookRoot = false, workbookExtensionList = false;
      let workbookExtension: { uri: string; rootSeen: boolean; features: Set<string> } | null = null;
      const workbookExtensions = new Set<string>();
      const addresses = new Set<string>(), rows = new Set<number>();
      parser.on("error", () => reject("The workbook contains invalid XML."));
      parser.on("doctype", () => reject("XML document types and entities are not accepted."));
      parser.on("processinginstruction", () => reject("XML processing instructions are not accepted."));
      parser.on("opentag", tag => {
        if (++depth > 64 || ++nodes > limits.nodes) reject("The workbook XML exceeds the review limits.");
        const attributes: Record<string, string> = {};
        for (const attribute of Object.values(tag.attributes)) {
          if (attribute.value.length > limits.text) reject("Workbook attribute text is too long.");
          attributes[attribute.name] = attribute.value;
        }
        if (forbidden.has(tag.local)) reject("Formulas, links, objects and hidden or merged content are not accepted.");
        if (entry.filename === "xl/workbook.xml") {
          if (depth === 1) workbookRoot = tag.local === "workbook" && tag.uri === mainNs;
          const plainAttributes = Object.values(tag.attributes).filter(attribute => attribute.uri !== "http://www.w3.org/2000/xmlns/");
          const hasOnly = (...names: string[]) => plainAttributes.every(attribute => !attribute.uri && names.includes(attribute.local));
          // Excel web adds passive engine-version/chart defaults. Accept their exact
          // structure only; formulas, links, extra parts and unknown extensions stay forbidden.
          if (tag.local === "extLst") {
            if (!workbookRoot || depth !== 2 || tag.uri !== mainNs || !hasOnly() || workbookExtensionList)
              reject("Unsupported workbook extension.");
            workbookExtensionList = true;
          } else if (tag.local === "ext") {
            if (!workbookExtensionList || depth !== 3 || tag.uri !== mainNs || !hasOnly("uri") ||
              ![workbookPropsExtension, calcFeaturesExtension].includes(attributes.uri) || workbookExtensions.has(attributes.uri))
              reject("Unsupported workbook extension.");
            workbookExtensions.add(attributes.uri);
            workbookExtension = { uri: attributes.uri, rootSeen: false, features: new Set() };
          } else if (workbookExtension) {
            if (depth === 4 && !workbookExtension.rootSeen) {
              if (workbookExtension.uri === workbookPropsExtension) {
                if (tag.local !== "workbookPr" || tag.uri !== workbookPropsNs || !hasOnly("chartTrackingRefBase") ||
                  attributes.chartTrackingRefBase !== undefined && !["0", "1", "false", "true"].includes(attributes.chartTrackingRefBase))
                  reject("Unsupported workbook extension.");
              } else if (tag.local !== "calcFeatures" || tag.uri !== calcFeaturesNs || !hasOnly()) reject("Unsupported workbook extension.");
              workbookExtension.rootSeen = true;
            } else if (depth === 5 && workbookExtension.uri === calcFeaturesExtension &&
              tag.local === "feature" && tag.uri === calcFeaturesNs && hasOnly("name") &&
              /^[A-Za-z0-9_.:-]{1,128}$/.test(attributes.name || "") && workbookExtension.features.size < 32 &&
              !workbookExtension.features.has(attributes.name)) {
              workbookExtension.features.add(attributes.name);
            } else reject("Unsupported workbook extension.");
          } else if (workbookExtensionList) reject("Unsupported workbook extension.");
        } else if ((tag.local === "extLst" && entry.filename !== "xl/styles.xml") ||
          (tag.local === "ext" && !["{EB79DEF2-80B8-43e5-95BD-54CBDDF9020C}", "{9260A510-F301-46a8-8635-F512D64BE5F5}"].includes(attributes.uri))) reject("Unsupported workbook extension.");
        if (attributes.codeName) reject("Macro workbook identifiers are not accepted.");
        if (attributes.hidden === "1" || attributes.hidden === "true" || (tag.local === "sheet" && attributes.state && attributes.state !== "visible"))
          reject("Hidden sheets, rows and columns are not accepted.");
        if (tag.local === "sheet" && (!/^[1-9][0-9]*$/.test(attributes.sheetId || "") || Number(attributes.sheetId) > sheets.length)) reject("Unsupported worksheet identifier.");
        if (tag.local === "Relationship") {
          if (tag.uri !== relNs || attributes.TargetMode || !attributes.Target || /[\\:%?#]/.test(attributes.Target)) reject("External or invalid workbook relationships are not accepted.");
          const type = attributes.Type?.replace(/^http:\/\/schemas\.(?:openxmlformats\.org|microsoft\.com)\/(?:officeDocument\/2006|package\/2006)\/relationships\//, "");
          if (!relTypes.has(type)) reject("Unsupported workbook relationship.");
          const base = entry.filename === "xl/_rels/workbook.xml.rels" ? "xl/" : "";
          const segments: string[] = [];
          for (const segment of (attributes.Target.startsWith("/") ? attributes.Target.slice(1) : base + attributes.Target).split("/")) {
            if (segment === "..") { if (!segments.length) reject("Invalid workbook relationship path."); segments.pop(); }
            else if (segment !== "." && segment !== "") segments.push(segment);
          }
          if (!parts.has(segments.join("/"))) reject("Unsupported workbook relationship target.");
        }
        if (tag.local === "Override" || tag.local === "Default") {
          const type = attributes.ContentType || "";
          const unusedVmlDefault = tag.local === "Default" && attributes.Extension === "vml" && type === "application/vnd.openxmlformats-officedocument.vmlDrawing";
          if (!unusedVmlDefault && !/^application\/vnd\.(openxmlformats-officedocument\.(spreadsheetml\.(sheet\.main|worksheet|styles|sharedStrings)|theme|extended-properties)|openxmlformats-package\.(relationships|core-properties))\+xml$/.test(type) && type !== "application/xml")
            reject("Unsupported workbook content type.");
        }
        if (tag.local === "definedName" && (attributes.name !== "_xlnm.Print_Titles" || !/^(?:0|[1-9][0-9]*)$/.test(attributes.localSheetId || "") || Number(attributes.localSheetId) >= sheets.length)) reject("Custom workbook names are not accepted.");
        if (tag.local === "definedName") { nameDepth = depth; definedName = ""; }
        if (entry.filename.startsWith("xl/worksheets/")) {
          if (tag.local === "col" && (!/^(?:[1-9]|1[0-3])$/.test(attributes.min || "") || !/^(?:[1-9]|1[0-3])$/.test(attributes.max || "") || Number(attributes.min) > Number(attributes.max)))
            reject("Worksheet column ranges exceed the review limits.");
          if (tag.local === "dimension") for (const ref of (attributes.ref || "").split(":")) coordinate(ref);
          if (tag.local === "row") {
            row = Number(attributes.r);
            if (!Number.isInteger(row) || row < 1 || row > limits.rows || rows.has(row)) reject("Invalid or duplicate worksheet row.");
            rows.add(row);
          }
          if (tag.local === "c") {
            if (tag.uri !== mainNs || coordinate(attributes.r || "") !== row || addresses.has(attributes.r) || ++cells > limits.cells)
              reject("Invalid, duplicate or excessive worksheet cells.");
            addresses.add(attributes.r);
          }
        }
        if (tag.local === "si" || tag.local === "is") { stringDepth = depth; textLength = 0; }
      });
      const text = (value: string) => {
        if (workbookExtensionList && /\S/.test(value)) reject("Unsupported workbook extension.");
        if (schema !== "catalog" && /[\u007f-\u009f]/.test(value)) reject("Unsupported control characters in source-bound workbook text.");
        if (nameDepth) definedName += value;
        if (stringDepth) { textLength += value.length; if (textLength > limits.text) reject("A workbook cell exceeds 32767 characters."); }
      };
      parser.on("text", text); parser.on("cdata", text);
      parser.on("closetag", () => {
        if (workbookExtension && depth === 3) {
          if (!workbookExtension.rootSeen || workbookExtension.uri === calcFeaturesExtension && !workbookExtension.features.size)
            reject("Unsupported workbook extension.");
          workbookExtension = null;
        }
        if (workbookExtensionList && depth === 2) workbookExtensionList = false;
        if (nameDepth === depth) {
          if (!sheets.some(sheet => definedName === `'${sheet}'!$1:$1` || definedName === `${sheet}!$1:$1`)) reject("Unsupported workbook print-name expression.");
          nameDepth = 0;
        }
        if (stringDepth === depth) stringDepth = 0;
        depth -= 1;
      });
      parser.write(xml).close();
    }
    if (reader.warnings?.length) reject("The workbook archive is ambiguous or damaged.");
    for (const part of ["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/workbook.xml", ...sheets.map((_, index) => `xl/worksheets/sheet${index + 1}.xml`)])
      if (!found.has(part)) reject("A required workbook part is missing.");
  } catch (error) {
    if (error instanceof WorkbookRejected) throw error;
    reject("The workbook is damaged or contains unsupported ZIP/XML data.");
  } finally { await reader.close(); }
}

function plain(cell: ExcelJS.Cell): string {
  if (cell.value === null || cell.value === undefined) return "";
  if (typeof cell.value === "string") return cellText(cell.value);
  if (cell.type === ExcelJS.ValueType.RichText && typeof cell.value === "object" && "richText" in cell.value)
    return cellText(cell.value.richText.map(run => { if (typeof run.text !== "string") reject("Invalid rich text cell."); return run.text; }).join(""));
  reject("Only plain text cells are accepted. Remove formulas, links, numbers and other cell objects.");
}
export { plain as plainWorkbookCell };
const editable = new Set(["Translations", "Dynamic review", "Resources"]);
function rowKey(sheet: string, values: string[]) {
  if (editable.has(sheet)) return values[3];
  return sheet === "Field register" ? JSON.stringify(values.slice(0, 2)) : values[0];
}

export async function reviewLanguageWorkbook(buffer: ArrayBuffer, filename: string, locale: string): Promise<WorkbookReview> {
  const fileError = workbookFileError(filename, buffer.byteLength);
  if (fileError) reject(fileError);
  const bytes = new Uint8Array(buffer);
  await validateWorkbookArchive(bytes);
  const { workbook: expected } = await createLanguageWorkbook(locale);
  const actual = new ExcelJS.Workbook();
  try { await actual.xlsx.load(buffer); } catch { reject("The workbook could not be read safely."); }
  if (actual.worksheets.length !== SHEETS.length || new Set(actual.worksheets.map(sheet => sheet.name)).size !== SHEETS.length || actual.worksheets.some(sheet => !SHEETS.includes(sheet.name) || sheet.state !== "visible"))
    reject(`Keep all ${SHEETS.length} exported sheets visible, with their original names.`);
  const result: WorkbookReview = { locale, valid: false, changes: [], issues: [], issueCount: 0, fingerprint: "" };
  function issue(sheet: string, row: number, field: string, message: string) {
    result.issueCount += 1;
    if (result.issues.length < limits.issues) result.issues.push({ sheet, row, field, message });
  }
  for (const baseline of expected.worksheets) {
    const sheet = actual.getWorksheet(baseline.name)!;
    if (sheet.rowCount !== baseline.rowCount || sheet.columnCount > baseline.columnCount) {
      issue(sheet.name, 0, "Structure", "Rows or columns were added or removed. Use the complete current export."); continue;
    }
    const width = baseline.columnCount;
    const headers = Array.from({ length: width }, (_, index) => plain(baseline.getRow(1).getCell(index + 1)));
    if (headers.some((header, index) => plain(sheet.getRow(1).getCell(index + 1)) !== header)) {
      issue(sheet.name, 1, "Headers", "Column names or order changed."); continue;
    }
    const originals = new Map<string, string[]>();
    baseline.eachRow((row, number) => { if (number > 1) {
      const values = Array.from({ length: width }, (_, index) => plain(row.getCell(index + 1)));
      originals.set(rowKey(sheet.name, values), values);
    } });
    const seen = new Set<string>();
    for (let number = 2; number <= sheet.rowCount; number += 1) {
      let values: string[];
      try { values = Array.from({ length: width }, (_, index) => plain(sheet.getRow(number).getCell(index + 1))); }
      catch { issue(sheet.name, number, "Cell", "Use valid plain text within 32767 characters; no formulas or cell objects."); continue; }
      const id = rowKey(sheet.name, values), original = originals.get(id);
      if (!original || seen.has(id)) { issue(sheet.name, number, "Text ID / key", "Unknown or duplicate row identity."); continue; }
      seen.add(id);
      for (let index = 0; index < width; index += 1) {
        const value = values[index], before = original[index];
        if (sheet.name === "Guide" && id === "Exported at (UTC)" && index === 1) {
          if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) || !Number.isFinite(Date.parse(value))) issue(sheet.name, number, headers[index], "Invalid export timestamp.");
          continue;
        }
        if (value === before) continue;
        if (!editable.has(sheet.name) || (index !== 1 && index !== 2)) {
          issue(sheet.name, number, headers[index], "Protected source, locale, hash or reference data changed. Download a fresh export."); continue;
        }
        if (index === 2 && value.length > limits.comment) issue(sheet.name, number, headers[index], "Translator comments must be at most 2000 characters.");
        if (index === 1 && !value.trim()) issue(sheet.name, number, headers[index], "A changed translation cannot be empty.");
        if (index === 1 && sheet.name === "Translations") {
          const templateIssue = languageTemplateIssue(original[0], value);
          if (templateIssue) issue(sheet.name, number, headers[index], templateIssue);
        }
        if (index === 1 && sheet.name === "Resources" && original[6].startsWith("email.")) {
          const emailIssue = providerEmailTextIssue(original[0], value);
          if (emailIssue) issue(sheet.name, number, headers[index], emailIssue);
          if (original[6].endsWith(".subject-candidate") && value.length > 200) issue(sheet.name, number, headers[index], "Email subject proposals must be at most 200 characters.");
        }
        if (index === 1) {
          const metadata = languageReviewIndex.get(id, original[0]);
          if (!metadata) issue(sheet.name, number, headers[index], "The source rule is unavailable. Download a fresh export.");
          else { const limitIssue = reviewLengthIssue(metadata.rules, value); if (limitIssue) issue(sheet.name, number, headers[index], limitIssue); }
        }
        const change: WorkbookChange = { sheet: sheet.name, row: number, id, field: headers[index], source: original[0], before, after: value, reviewOnly: sheet.name !== "Translations" };
        result.changes.push(change);
      }
    }
    if (seen.size !== originals.size) issue(sheet.name, 0, "Text ID / key", "One or more original rows are missing or invalid.");
  }
  result.valid = result.issueCount === 0;
  // A deterministic proposal identity is not a saved draft, signature or server authorization.
  if (result.valid) {
    const proposal = result.changes.map(({ sheet, id, field, after }) => ({ sheet, id, field, after })).sort((a, b) => `${a.sheet}:${a.id}:${a.field}`.localeCompare(`${b.sheet}:${b.id}:${b.field}`, "en"));
    const guide = expected.getWorksheet("Guide")!;
    const metadata = new Map<string, string>();
    guide.eachRow((row, number) => { if (number > 1) metadata.set(plain(row.getCell(1)), plain(row.getCell(2))); });
    const identity = [WORKBOOK_FORMAT, LANGUAGE_TEMPLATE_RULE_VERSION, LANGUAGE_REVIEW_RULE_VERSION, locale,
      metadata.get("Catalog hash"), metadata.get("Export mapping hash"), metadata.get("Current source hash"), proposal];
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(identity)));
    result.fingerprint = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
  }
  return result;
}
