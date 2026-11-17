import { readAssuranceScope, type AssuranceScope } from "./integrationAssurance";

export const accountProviders = {
  supabase: "Supabase", cloudflare: "Cloudflare", expo: "Expo / EAS", github: "GitHub",
  google: "Google Cloud", firebase: "Firebase", apple: "Apple Developer", appstore: "App Store Connect",
  play: "Google Play", revenuecat: "RevenueCat", sentry: "Sentry", email: "Email / SMTP",
  maps: "Maps / city lookup", translation: "Translation", render: "Render", drive: "Google Drive",
  microsoft: "Microsoft / Excel", font: "Font source",
} as const;
export type AccountProvider = keyof typeof accountProviders;
export const accountStatuses = ["unknown", "configured", "active", "suspended", "evaluated", "retired"] as const;
export const loginMethods = ["unknown", "email", "google", "github", "apple", "sso", "service_account", "no_account"] as const;
export const linkKinds = ["portal", "project", "api", "public", "callback", "webhook", "docs", "local"] as const;
export type AccountLink = { kind: typeof linkKinds[number]; url: string };
export type IntegrationAccount = {
  id: string; provider: AccountProvider; name: string; status: typeof accountStatuses[number];
  project: string | null; accountEmail: string | null; username: string | null;
  loginMethod: typeof loginMethods[number]; role: string | null; ownerName: string | null;
  purpose: string | null; secretStoreRef: string | null; verifiedOn: string | null; evidencePath: string | null;
  expiryState: "unknown" | "not_applicable" | "date"; expiresOn: string | null; links: AccountLink[];
};
export type AccountCommand = { operationId: string; expectedRevision: number; record: IntegrationAccount };
export type AccountReceipt = { schemaVersion: 1; scope: AssuranceScope; operationId: string; recordId: string; revision: number; recordedAt: string };
export type AccountEvent = { revision: number; record: IntegrationAccount; recordedAt: string; recordedBy: string };
export type AccountSnapshot = { schemaVersion: 1; scope: AssuranceScope; revision: number; records: IntegrationAccount[];
  history: AccountEvent[]; nextBeforeRevision: number | null };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const actorUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const secret = /(?:-----BEGIN|\bBearer\s|\b(?:sk_|sb_secret_|ghp_|gho_|sntrys_|sbp_)|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.)/i;
const invisible = /[\u0000-\u001f\u007f\u034f\u061c\u180e\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff]/u;
const hosts: Record<AccountProvider, string[]> = {
  supabase: ["supabase.com"], cloudflare: ["dash.cloudflare.com", "developers.cloudflare.com"],
  expo: ["expo.dev", "docs.expo.dev"], github: ["github.com", "docs.github.com"],
  google: ["console.cloud.google.com", "docs.cloud.google.com", "accounts.google.com"],
  firebase: ["console.firebase.google.com", "firebase.google.com", "console.cloud.google.com"],
  apple: ["developer.apple.com", "account.apple.com"], appstore: ["appstoreconnect.apple.com", "developer.apple.com"],
  play: ["play.google.com", "developer.android.com"], revenuecat: ["app.revenuecat.com", "www.revenuecat.com"],
  sentry: ["kurdlove.sentry.io", "sentry.io", "docs.sentry.io"], email: ["supabase.com", "app.brevo.com", "mail.google.com"],
  maps: ["www.openstreetmap.org", "nominatim.openstreetmap.org", "photon.komoot.io", "console.cloud.google.com"],
  translation: ["dash.cloudflare.com", "portal.azure.com", "api.cognitive.microsofttranslator.com"],
  render: ["dashboard.render.com", "render.com"], drive: ["drive.google.com"],
  microsoft: ["account.microsoft.com", "www.microsoft365.com", "excel.cloud.microsoft", "onedrive.live.com"],
  font: ["www.kurdfonts.com", "kurdfonts.com"],
};
const fail = (): never => { throw new Error("C01_INVALID"); };
function object(value: unknown, keys: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail();
  const row = value as Record<string, unknown>;
  if (Object.keys(row).length !== keys.length || keys.some(key => !Object.hasOwn(row, key))) return fail();
  return row;
}
function text(value: unknown, max: number, nullable = true): string | null {
  if (value === null && nullable) return null;
  if (typeof value !== "string" || !value || [...value].length > max || value !== value.trim() || invisible.test(value) || secret.test(value)) return fail();
  return value;
}
function choice<T extends string>(value: unknown, options: readonly T[]): T {
  if (!options.includes(value as T)) return fail();
  return value as T;
}
function day(value: unknown) {
  const s = text(value, 10);
  if (s === null) return null;
  if (!/^20\d\d-\d\d-\d\d$/.test(s)) return fail();
  const d = new Date(s);
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== s) return fail();
  return s;
}
function revision(value: unknown): number {
  if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 999999999) return fail();
  return value as number;
}
function stamp(value: unknown): string {
  if (typeof value !== "string" || !/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) return fail();
  const d = new Date(value);
  if (!Number.isFinite(d.getTime()) || d.toISOString() !== value) return fail();
  return value;
}
function matchingScope(value: unknown, target: AssuranceScope) {
  const scope = readAssuranceScope(value), expected = readAssuranceScope(target);
  if (scope.projectRef !== expected.projectRef || scope.environment !== expected.environment) return fail();
  return scope;
}
export function readAccountLink(value: unknown, provider: AccountProvider, target: AssuranceScope): AccountLink {
  const row = object(value, ["kind", "url"]), kind = choice(row.kind, linkKinds);
  const raw = text(row.url, 500, false)!;
  // No normalization of deceptive hosts, credentials, fragments or private URL parameters.
  if (!/^[\x21-\x7e]+$/.test(raw) || raw.includes("\\") || /%|@|#/.test(raw) || /\/\.{1,2}(\/|$)/.test(raw)) return fail();
  if (!(kind === "local" ? /^http:\/\/(localhost|127\.0\.0\.1)(:[0-9]{1,5})?(\/[^?#]*)?$/ : /^https:\/\/[a-z0-9.-]+(\/[^?#]*)?(\?project=[a-z0-9-]{1,100})?$/).test(raw)) return fail();
  let url: URL;
  try { url = new URL(raw); } catch { return fail(); }
  if (url.username || url.password || url.hash || /\/(?:object\/sign|auth\/v1\/verify)(?:\/|$)/i.test(url.pathname)) return fail();
  const keys = [...url.searchParams.keys()];
  if (keys.length && (keys.length !== 1 || keys[0] !== "project" || !/^[a-z0-9-]{1,100}$/.test(url.searchParams.get("project") || "") || !["console.cloud.google.com", "console.firebase.google.com"].includes(url.hostname))) return fail();
  if (kind === "local") {
    if (url.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(url.hostname) || url.search) return fail();
  } else {
    if (url.protocol !== "https:" || url.port) return fail();
    const expectedBackend = url.hostname === `${readAssuranceScope(target).projectRef}.supabase.co`;
    const appHost = /^kurdlove(?:-[a-z0-9-]+)?\.pages\.dev$/.test(url.hostname);
    const workerHost = /^kurdlove-[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(url.hostname);
    const sharedKind = ["api", "public", "callback", "webhook"].includes(kind);
    if (!hosts[provider]?.includes(url.hostname) && !(sharedKind && (expectedBackend || appHost || workerHost))) return fail();
  }
  return { kind, url: raw };
}
export const blankIntegrationAccount = (id: string): IntegrationAccount => ({ id, provider: "supabase", name: "", status: "unknown",
  project: null, accountEmail: null, username: null, loginMethod: "unknown", role: null, ownerName: null, purpose: null,
  secretStoreRef: null, verifiedOn: null, evidencePath: null, expiryState: "unknown", expiresOn: null, links: [] });
export function readIntegrationAccount(value: unknown, target: AssuranceScope): IntegrationAccount {
  const row = object(value, Object.keys(blankIntegrationAccount("")));
  const id = text(row.id, 36, false)!;
  if (!uuid.test(id)) return fail();
  const provider = choice(row.provider, Object.keys(accountProviders) as AccountProvider[]);
  const accountEmail = text(row.accountEmail, 254);
  if (accountEmail !== null && !/^[A-Za-z0-9.!#$&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,63}$/.test(accountEmail)) return fail();
  const expiryState = choice(row.expiryState, ["unknown", "not_applicable", "date"] as const), expiresOn = day(row.expiresOn);
  if ((expiryState === "date") !== (expiresOn !== null)) return fail();
  const loginMethod = choice(row.loginMethod, loginMethods), username = text(row.username, 100);
  if (loginMethod === "no_account" && (accountEmail !== null || username !== null)) return fail();
  const evidencePath = text(row.evidencePath, 240);
  if (evidencePath && !/^docs\/verification\/[a-z0-9][a-z0-9_/-]*\.(json|md|png|pdf|txt|log)$/.test(evidencePath)) return fail();
  if (evidencePath?.includes("//")) return fail();
  if (!Array.isArray(row.links) || row.links.length > 12) return fail();
  const links = row.links.map(link => readAccountLink(link, provider, target));
  if (new Set(links.map(link => link.url)).size !== links.length) return fail();
  return { id, provider, name: text(row.name, 100, false)!, status: choice(row.status, accountStatuses),
    project: text(row.project, 100), accountEmail, username, loginMethod, role: text(row.role, 80), ownerName: text(row.ownerName, 80),
    purpose: text(row.purpose, 240), secretStoreRef: text(row.secretStoreRef, 120), verifiedOn: day(row.verifiedOn), evidencePath,
    expiryState, expiresOn, links };
}
export function readAccountCommand(value: unknown, target: AssuranceScope): AccountCommand {
  const row = object(value, ["operationId", "expectedRevision", "record"]);
  if (typeof row.operationId !== "string" || !uuid.test(row.operationId)) return fail();
  return { operationId: row.operationId, expectedRevision: revision(row.expectedRevision), record: readIntegrationAccount(row.record, target) };
}
export function readAccountReceipt(value: unknown, target: AssuranceScope, command: AccountCommand): AccountReceipt {
  const row = object(value, ["schemaVersion", "scope", "operationId", "recordId", "revision", "recordedAt"]);
  if (row.schemaVersion !== 1 || row.operationId !== command.operationId || row.recordId !== command.record.id || revision(row.revision) !== command.expectedRevision + 1) return fail();
  return { schemaVersion: 1, scope: matchingScope(row.scope, target), operationId: command.operationId, recordId: command.record.id,
    revision: row.revision as number, recordedAt: stamp(row.recordedAt) };
}
export function readAccountSnapshot(value: unknown, target: AssuranceScope, before: number | null = null): AccountSnapshot {
  const row = object(value, ["schemaVersion", "scope", "revision", "records", "history", "nextBeforeRevision"]);
  if (row.schemaVersion !== 1 || !Array.isArray(row.records) || row.records.length > 100 || !Array.isArray(row.history)) return fail();
  const scope = matchingScope(row.scope, target), current = revision(row.revision);
  const records = row.records.map(record => readIntegrationAccount(record, target));
  if (new Set(records.map(record => record.id)).size !== records.length) return fail();
  let prior = before === null ? current + 1 : Math.min(revision(before), current + 1);
  if (prior < 1 || row.history.length !== Math.min(20, prior - 1)) return fail();
  const history = row.history.map(value => {
    const event = object(value, ["revision", "record", "recordedAt", "recordedBy"]);
    if (revision(event.revision) !== --prior || typeof event.recordedBy !== "string" || !actorUuid.test(event.recordedBy)) return fail();
    return { revision: event.revision as number, record: readIntegrationAccount(event.record, target), recordedAt: stamp(event.recordedAt), recordedBy: event.recordedBy };
  });
  const nextBeforeRevision = row.nextBeforeRevision === null ? null : revision(row.nextBeforeRevision);
  if (nextBeforeRevision !== (prior > 1 ? prior : null)) return fail();
  return { schemaVersion: 1, scope, revision: current, records, history, nextBeforeRevision };
}
