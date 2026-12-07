export const IMPORT_LIMITS = { compressed: 5 * 1024 * 1024, expanded: 32 * 1024 * 1024,
  part: 16 * 1024 * 1024, entries: 64, rows: 10000, columns: 13, cells: 180000,
  nodes: 700000, issues: 100, comment: 2000, text: 32767 } as const;
export const PROFILE_CHOICE_SHEETS = ["Guide", "Profile choices"] as const;
export const APP_CONTENT_SHEETS = ["Guide", "Content text", "Content source"] as const;

export type WorkbookIssue = { sheet: string; row: number; field: string; message: string };
export type WorkbookChange = { sheet: string; row: number; id: string; field: string; source: string;
  before: string; after: string; reviewOnly: boolean };
export type WorkbookReview = { locale: string; valid: boolean; changes: WorkbookChange[];
  issues: WorkbookIssue[]; issueCount: number; fingerprint: string };

export function workbookFileError(name: string, size: number) {
  if (!/\.xlsx$/i.test(name)) return "Choose an .xlsx workbook exported from this language center.";
  if (size < 22 || size > IMPORT_LIMITS.compressed) return "The workbook must be between 22 bytes and 5 MB.";
  return null;
}
