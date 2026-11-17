// Operator-recorded assurance metadata, never credentials or automatic activation proof.
export const integrationIds = ["supabase", "email", "google", "apple", "payments", "push", "builds", "monitoring", "hosting"] as const;
export type IntegrationId = typeof integrationIds[number];
export type AssuranceScope = { projectRef: string; environment: "staging" | "production" };
export type AssuranceDetails = { ownerName: string | null; expiryState: "unknown" | "not_applicable" | "date"; expiresOn: string | null };
export type AssuranceTest = { kind: "connection" | "end_to_end"; outcome: "passed" | "failed" | "blocked";
  testedAt: string; candidateHash: string; evidencePath: string; evidenceHash: string };
export type AssuranceCommand = { integrationId: IntegrationId; operationId: string; expectedRevision: number } & (
  { action: "set_details"; data: AssuranceDetails } | { action: "record_test"; data: AssuranceTest });
export type AssuranceReceipt = { schemaVersion: 1; scope: AssuranceScope; integrationId: IntegrationId;
  operationId: string; revision: number; recordedAt: string };
export type AssuranceEvent = { revision: number; operationId: string; recordedAt: string; recordedBy: string } & (
  { action: "set_details"; data: AssuranceDetails } | { action: "record_test"; data: AssuranceTest });
export type AssuranceSnapshot = { schemaVersion: 1; scope: AssuranceScope; integrationId: IntegrationId;
  revision: number; details: AssuranceDetails; updatedAt: string | null; history: AssuranceEvent[]; nextBeforeRevision: number | null;
  evidenceVerification: "operator_reference_only" };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const accountUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const digest = /^[a-f0-9]{64}$/;
const privateMaterial = /(?:private[ _-]?key|password|secret|token|bearer|\b(?:sk|sb_secret|ghp|gho|sntrys)[_-])/i;
// A bounded display label, not identity verification. Keep Unicode independent of DB locale.
const invisibleName = /[\u034f\u061c\u1680\u180e\u2000-\u200f\u2028-\u202f\u205f\u2060-\u206f\u3000\ufeff\u{e0000}-\u{e007f}]/u;
const invalid = () => { throw new Error("C01_INVALID"); };
function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
  const row = value as Record<string, unknown>;
  if (Object.keys(row).length !== keys.length || keys.some(key => !Object.hasOwn(row, key))) return invalid();
  return row;
}
function text(value: unknown, pattern: RegExp): string {
  if (typeof value !== "string" || !pattern.test(value)) return invalid();
  return value;
}
function revision(value: unknown, minimum = 0): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < minimum || value > 999999999) return invalid();
  return value;
}
function timestamp(value: unknown, tested = false): string {
  const s = text(value, tested ? /^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\dZ$/ : /^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  const time = new Date(s);
  if (!Number.isFinite(time.getTime()) || time.toISOString() !== (tested ? s.replace("Z", ".000Z") : s)) return invalid();
  return s;
}
export function readAssuranceScope(value: unknown): AssuranceScope {
  const row = object(value, ["projectRef", "environment"]);
  const projectRef = text(row.projectRef, /^[a-z0-9]{20}$/);
  if (row.environment !== "staging" && row.environment !== "production") return invalid();
  return { projectRef, environment: row.environment };
}
export function readAssuranceDetails(value: unknown): AssuranceDetails {
  const row = object(value, ["ownerName", "expiryState", "expiresOn"]);
  let ownerName: string | null = null;
  if (row.ownerName !== null) {
    ownerName = text(row.ownerName, /^[A-Za-z\u00c0-\ud7ff\ue000-\u{10ffff}][A-Za-z .'\u00c0-\ud7ff\ue000-\u{10ffff}-]{1,79}$/u);
    if (ownerName.trim() !== ownerName || invisibleName.test(ownerName) || privateMaterial.test(ownerName)) return invalid();
  }
  if (!["unknown", "not_applicable", "date"].includes(row.expiryState as string)) return invalid();
  if (row.expiryState !== "date") {
    if (row.expiresOn !== null) return invalid();
    return { ownerName, expiryState: row.expiryState as "unknown" | "not_applicable", expiresOn: null };
  }
  const expiresOn = text(row.expiresOn, /^20\d\d-\d\d-\d\d$/);
  const date = new Date(expiresOn);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== expiresOn) return invalid();
  return { ownerName, expiryState: "date", expiresOn };
}
export function readAssuranceTest(value: unknown): AssuranceTest {
  const row = object(value, ["kind", "outcome", "testedAt", "candidateHash", "evidencePath", "evidenceHash"]);
  if (!["connection", "end_to_end"].includes(row.kind as string) || !["passed", "failed", "blocked"].includes(row.outcome as string)) return invalid();
  const evidencePath = text(row.evidencePath, /^docs\/verification\/[a-z0-9][a-z0-9_/-]*\.(?:json|md|png|pdf|txt|log)$/);
  if (evidencePath.length > 240 || evidencePath.includes("//") || privateMaterial.test(evidencePath)) return invalid();
  return { kind: row.kind as AssuranceTest["kind"], outcome: row.outcome as AssuranceTest["outcome"],
    testedAt: timestamp(row.testedAt, true), candidateHash: text(row.candidateHash, digest),
    evidencePath, evidenceHash: text(row.evidenceHash, digest) };
}
export function readAssuranceCommand(value: unknown): AssuranceCommand {
  const row = object(value, ["integrationId", "operationId", "expectedRevision", "action", "data"]);
  if (!integrationIds.includes(row.integrationId as IntegrationId)) return invalid();
  const base = { integrationId: row.integrationId as IntegrationId, operationId: text(row.operationId, uuid), expectedRevision: revision(row.expectedRevision) };
  if (row.action === "set_details") return { ...base, action: "set_details", data: readAssuranceDetails(row.data) };
  if (row.action === "record_test") return { ...base, action: "record_test", data: readAssuranceTest(row.data) };
  return invalid();
}
function scopeMatches(value: unknown, expected: AssuranceScope): AssuranceScope {
  const scope = readAssuranceScope(value), target = readAssuranceScope(expected);
  if (scope.projectRef !== target.projectRef || scope.environment !== target.environment) return invalid();
  return scope;
}
export function readAssuranceReceipt(value: unknown, scope: AssuranceScope, command: AssuranceCommand): AssuranceReceipt {
  const row = object(value, ["schemaVersion", "scope", "integrationId", "operationId", "revision", "recordedAt"]);
  const checked = readAssuranceCommand(command);
  if (row.schemaVersion !== 1 || row.integrationId !== checked.integrationId || row.operationId !== checked.operationId
    || revision(row.revision, 1) !== checked.expectedRevision + 1) return invalid();
  return { schemaVersion: 1, scope: scopeMatches(row.scope, scope), integrationId: checked.integrationId,
    operationId: checked.operationId, revision: row.revision as number, recordedAt: timestamp(row.recordedAt) };
}
export function readAssuranceSnapshot(value: unknown, scope: AssuranceScope, integrationId: IntegrationId, beforeRevision: number | null = null): AssuranceSnapshot {
  const row = object(value, ["schemaVersion", "scope", "integrationId", "revision", "details", "updatedAt", "history", "nextBeforeRevision", "evidenceVerification"]);
  if (!integrationIds.includes(integrationId) || row.schemaVersion !== 1 || row.integrationId !== integrationId || row.evidenceVerification !== "operator_reference_only") return invalid();
  const current = revision(row.revision);
  if (!Array.isArray(row.history) || row.history.length > 20) return invalid();
  let prior = beforeRevision === null ? current + 1 : Math.min(revision(beforeRevision, 1), current + 1);
  const expectedCount = Math.min(20, prior - 1);
  if (row.history.length !== expectedCount) return invalid();
  const history: AssuranceEvent[] = row.history.map(value => {
    const event = object(value, ["revision", "operationId", "recordedAt", "recordedBy", "action", "data"]);
    const r = revision(event.revision, 1);
    if (r !== prior - 1 || r > current) return invalid();
    prior = r;
    const parsed = readAssuranceCommand({ integrationId, operationId: event.operationId, expectedRevision: r - 1, action: event.action, data: event.data });
    return { revision: r, operationId: parsed.operationId, recordedAt: timestamp(event.recordedAt),
      recordedBy: text(event.recordedBy, accountUuid), action: parsed.action, data: parsed.data } as AssuranceEvent;
  });
  const updatedAt = row.updatedAt === null ? null : timestamp(row.updatedAt);
  if ((current === 0) !== (updatedAt === null)) return invalid();
  if (beforeRevision === null && (current === 0 ? history.length !== 0 : history[0]?.revision !== current)) return invalid();
  const nextBeforeRevision = row.nextBeforeRevision === null ? null : revision(row.nextBeforeRevision, 1);
  if (nextBeforeRevision !== null && (history.length !== 20 || nextBeforeRevision !== history[19].revision)) return invalid();
  if ((prior > 1) !== (nextBeforeRevision !== null)) return invalid();
  return { schemaVersion: 1, scope: scopeMatches(row.scope, scope), integrationId, revision: current,
    details: readAssuranceDetails(row.details), updatedAt, history, nextBeforeRevision, evidenceVerification: "operator_reference_only" };
}
