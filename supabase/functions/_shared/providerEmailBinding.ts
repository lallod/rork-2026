import { createHash } from "node:crypto";
import { selectProviderEmailTemplate, type ProviderEmailTemplateSelection } from "./providerEmailEvent.ts";
import type { EmailLocaleSettingsReader } from "./providerEmailLocale.ts";

type Draft = Readonly<{ json: string; sha256: string }>;
export type ProviderEmailBindingPolicy = Readonly<{
  projectOrigin: string;
  allowedRedirects: readonly string[];
  secureEmailChange: boolean;
  drafts: Readonly<{ en: Draft; ckb: Draft }>;
}>;
type Values = Partial<Record<"Email" | "NewEmail" | "OldEmail" | "Phone" | "OldPhone" | "Provider" | "FactorType" | "Token", string>>;
type Variant = { recipient: string; purpose: string; values: Values; link: string | null };
type Block = { tag: "h2" | "p" | "link" | "token"; text: string };
const controls = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
const placeholders = /\{\{ \.([A-Za-z]+) \}\}/g;
const sourceShape: Record<string, { tags: string; parameters: string[]; subjectParameters: string[] }> = {
  "confirm-sign-up": { tags: "h2,p,link", parameters: [], subjectParameters: [] },
  "invite-user": { tags: "h2,p,link", parameters: [], subjectParameters: [] },
  "magic-link-or-otp": { tags: "h2,p,link", parameters: [], subjectParameters: [] },
  "change-email-address": { tags: "h2,p,link,p", parameters: ["NewEmail"], subjectParameters: [] },
  "reset-password": { tags: "h2,p,link,p", parameters: [], subjectParameters: [] },
  reauthentication: { tags: "h2,p,token", parameters: ["Token"], subjectParameters: ["Token"] },
  "password-changed": { tags: "h2,p,p", parameters: [], subjectParameters: [] },
  "email-address-changed": { tags: "h2,p,p", parameters: ["Email", "OldEmail"], subjectParameters: [] },
  "phone-number-changed": { tags: "h2,p,p", parameters: ["OldPhone", "Phone"], subjectParameters: [] },
  "sign-in-method-linked": { tags: "h2,p,p", parameters: ["Email", "Provider"], subjectParameters: [] },
  "sign-in-method-removed": { tags: "h2,p,p", parameters: ["Email", "Provider"], subjectParameters: [] },
  "mfa-method-added": { tags: "h2,p,p", parameters: ["FactorType"], subjectParameters: [] },
  "mfa-method-removed": { tags: "h2,p,p", parameters: ["FactorType"], subjectParameters: [] },
};

export class ProviderEmailBindingError extends Error {
  constructor(public readonly code: "INVALID_POLICY" | "INVALID_DRAFT" | "INVALID_VALUE" | "UNSAFE_REDIRECT" | "INVALID_TOKEN_PAIR" | "RECIPIENT_UNRESOLVED" | "CANCELLED") {
    super(code); this.name = "ProviderEmailBindingError";
  }
}
function fail(code: ProviderEmailBindingError["code"]): never { throw new ProviderEmailBindingError(code); }
function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function scalar(value: unknown, max = 320, empty = false): string {
  if (typeof value !== "string" || (!empty && !value.trim()) || value.length > max || controls.test(value) ||
    new TextDecoder().decode(new TextEncoder().encode(value)) !== value) fail("INVALID_VALUE");
  return value;
}
function address(value: unknown): string {
  const text = scalar(value);
  if (!/^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]+$/u.test(text)) fail("INVALID_VALUE");
  return text;
}
function otp(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9]{6,10}$/.test(value)) fail("INVALID_VALUE");
  return value;
}
function publicUrl(value: unknown): URL {
  try {
    const raw = scalar(value, 2048), url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash || url.href !== raw ||
      !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) || /\.(localhost|local|internal)$/.test(url.hostname)) fail("UNSAFE_REDIRECT");
    return url;
  } catch { return fail("UNSAFE_REDIRECT"); }
}
function snapshotPolicy(policy: ProviderEmailBindingPolicy): ProviderEmailBindingPolicy {
  try {
    const origin = publicUrl(policy.projectOrigin + "/");
    if (origin.origin !== policy.projectOrigin || typeof policy.secureEmailChange !== "boolean" ||
      !Array.isArray(policy.allowedRedirects) || policy.allowedRedirects.length < 1 || policy.allowedRedirects.length > 32) fail("INVALID_POLICY");
    const allowedRedirects = policy.allowedRedirects.map(value => publicUrl(value).href);
    const copy = (draft: Draft): Draft => {
      if (typeof draft?.json !== "string" || draft.json.length > 262144 || !/^[a-f0-9]{64}$/.test(draft.sha256)) fail("INVALID_POLICY");
      return { json: draft.json, sha256: draft.sha256 };
    };
    return { projectOrigin: origin.origin, allowedRedirects, secureEmailChange: policy.secureEmailChange,
      drafts: { en: copy(policy.drafts.en), ckb: copy(policy.drafts.ckb) } };
  } catch { return fail("INVALID_POLICY"); }
}
function escaped(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function copyParameters(text: unknown): string[] {
  try {
    const value = scalar(text, 4000), names = Array.from(value.matchAll(placeholders), match => match[1]);
    if (/[{}<>]/.test(value.replace(placeholders, ""))) fail("INVALID_DRAFT");
    return names.sort();
  } catch { return fail("INVALID_DRAFT"); }
}
function template(policy: ProviderEmailBindingPolicy, selected: ProviderEmailTemplateSelection) {
  const draft = policy.drafts[selected.language.code];
  if (createHash("sha256").update(draft.json).digest("hex") !== draft.sha256) fail("INVALID_DRAFT");
  try {
    const doc = record(JSON.parse(draft.json));
    if (!doc || doc.format !== "kurdlove.provider-email-review.v1" || doc.status !== "review-only-not-connected" ||
      doc.locale !== selected.language.locale || doc.direction !== selected.language.direction || doc.approval !== "not-granted" ||
      doc.activation !== "not-requested" || doc.delivery !== "not-requested" || doc.runtimeReady !== false || doc.configurationVerified !== false ||
      !Array.isArray(doc.templates) || doc.templates.length !== 13) fail("INVALID_DRAFT");
    const rows = doc.templates.map(record);
    if (rows.some(row => !row || typeof row.id !== "string" || !Object.hasOwn(sourceShape, row.id)) ||
      new Set(rows.map(row => row!.id)).size !== 13) fail("INVALID_DRAFT");
    const row = rows.find(row => row!.id === selected.templateId)!;
    const shape = sourceShape[selected.templateId];
    if (!row || !Array.isArray(row.blocks) || row.blocks.length > 8 || (row.noticeEnabled !== null && row.noticeEnabled !== false)) fail("INVALID_DRAFT");
    const blocks = row.blocks.map(value => {
      const block = record(value);
      if (!block || typeof block.text !== "string" || !["h2", "p", "link", "token"].includes(String(block.tag))) fail("INVALID_DRAFT");
      copyParameters(block.text);
      return { tag: block.tag, text: block.text } as Block;
    });
    if (blocks.map(block => block.tag).join(",") !== shape.tags ||
      JSON.stringify(blocks.flatMap(block => copyParameters(block.text)).sort()) !== JSON.stringify(shape.parameters) ||
      (row.subject !== null && JSON.stringify(copyParameters(row.subject)) !== JSON.stringify(shape.subjectParameters))) fail("INVALID_DRAFT");
    if (selected.templateId === "reauthentication" && (row.subject === null || blocks[2].text !== "{{ .Token }}")) fail("INVALID_DRAFT");
    return { subject: row.subject as string | null, blocks, noticeEnabled: row.noticeEnabled };
  } catch { return fail("INVALID_DRAFT"); }
}
function bindCopy(copy: string, values: Values, html: boolean): string {
  let result = "", offset = 0;
  for (const match of copy.matchAll(placeholders)) {
    const literal = copy.slice(offset, match.index), name = match[1] as keyof Values, value = values[name];
    if (value === undefined) fail("INVALID_VALUE");
    result += (html ? escaped(literal) : literal) + (html ? `<bdi dir="${name === "Provider" || name === "FactorType" ? "auto" : "ltr"}">${escaped(value)}</bdi>` : value);
    offset = match.index! + match[0].length;
  }
  return result + (html ? escaped(copy.slice(offset)) : copy.slice(offset));
}
function variants(user: Record<string, unknown>, email: Record<string, unknown>, selected: ProviderEmailTemplateSelection, policy: ProviderEmailBindingPolicy): Variant[] {
  const id = selected.templateId;
  // The current hook omits the removed identity's recipient; do not substitute the promoted address.
  if (id === "sign-in-method-removed") fail("RECIPIENT_UNRESOLVED");
  const link = (recipient: string, token: unknown, hash: unknown): string => {
    const code = otp(token);
    if (typeof hash !== "string" || !/^(pkce_)?[a-f0-9]{56}$/.test(hash) ||
      createHash("sha224").update(recipient + code).digest("hex") !== hash.replace(/^pkce_/, "")) fail("INVALID_TOKEN_PAIR");
    const redirect = publicUrl(email.redirect_to).href;
    if (!policy.allowedRedirects.includes(redirect)) fail("UNSAFE_REDIRECT");
    const url = new URL("/auth/v1/verify", policy.projectOrigin);
    url.searchParams.set("token", hash); url.searchParams.set("type", String(email.email_action_type));
    url.searchParams.set("redirect_to", redirect);
    return url.href;
  };
  if (id === "change-email-address") {
    const next = address(user.new_email), current = user.email === "" ? "" : address(user.email);
    if (next.toLowerCase() === current.toLowerCase()) fail("INVALID_VALUE");
    const values = { Email: current, NewEmail: next };
    if (policy.secureEmailChange && current) {
      return [{ recipient: current, purpose: "current-email", values: { ...values, Token: otp(email.token) }, link: link(current, email.token, email.token_hash_new) },
        { recipient: next, purpose: "new-email", values: { ...values, Token: otp(email.token_new) }, link: link(next, email.token_new, email.token_hash) }];
    }
    if (email.token_hash_new || (email.token && email.token_new && email.token !== email.token_new)) fail("INVALID_TOKEN_PAIR");
    const code = otp(email.token_new || email.token);
    return [{ recipient: next, purpose: "new-email", values: { ...values, Token: code }, link: link(next, code, email.token_hash) }];
  }
  const current = address(user.email), values: Values = { Email: current };
  let recipient = current, purpose = "account-email", confirmation: string | null = null;
  if (["confirm-sign-up", "invite-user", "magic-link-or-otp", "reset-password"].includes(id)) {
    confirmation = link(current, email.token, email.token_hash);
  } else if (id === "reauthentication") values.Token = otp(email.token);
  else if (id === "email-address-changed") { values.OldEmail = address(email.old_email); recipient = values.OldEmail; purpose = "previous-email"; }
  else if (id === "phone-number-changed") { values.OldPhone = scalar(email.old_phone, 32, true); values.Phone = scalar(user.phone, 32, true); }
  else if (id === "sign-in-method-linked") values.Provider = scalar(email.provider, 128);
  else if (id === "mfa-method-added" || id === "mfa-method-removed") values.FactorType = scalar(email.factor_type, 128);
  return [{ recipient, purpose, values, link: confirmation }];
}

// Server-owned policy and independently pinned draft digests only; never take these
// from the event/client. Returned review content contains sensitive values: keep it
// in memory, never log it. No sender, HTTP acknowledgement or activation is provided.
export async function prepareProviderEmailBinding(
  rawBody: string, headers: Readonly<Record<string, string>>, hookSecret: string,
  readSettings: EmailLocaleSettingsReader, policyInput: ProviderEmailBindingPolicy, signal?: AbortSignal,
) {
  const policy = snapshotPolicy(policyInput);
  const selected = await selectProviderEmailTemplate(rawBody, headers, hookSecret, readSettings, signal);
  if (signal?.aborted) fail("CANCELLED");
  const copy = template(policy, selected);
  // rawBody is the same immutable string already authenticated by the selection adapter.
  const event = JSON.parse(rawBody) as { user: Record<string, unknown>; email_data: Record<string, unknown> };
  const messages = variants(event.user, event.email_data, selected, policy).map(variant => {
    const html = copy.blocks.map(block => {
      const text = bindCopy(block.text, variant.values, true);
      if (block.tag === "link") {
        if (!variant.link) fail("INVALID_VALUE");
        return `<p><a href="${escaped(variant.link)}">${text}</a></p>`;
      }
      return `<${block.tag === "token" ? "p" : block.tag}>${text}</${block.tag === "token" ? "p" : block.tag}>`;
    }).join("\n");
    return Object.freeze({ recipient: variant.recipient, purpose: variant.purpose,
      subject: copy.subject === null ? null : bindCopy(copy.subject, variant.values, false),
      html: `<div lang="${selected.language.locale}" dir="${selected.language.direction}">\n${html}\n</div>`,
      text: copy.blocks.map(block => bindCopy(block.text, variant.values, false) + (block.tag === "link" ? `\n${variant.link}` : "")).join("\n\n") });
  });
  return Object.freeze({ status: "bound-review-only-not-connected" as const, templateId: selected.templateId, language: selected.language,
    approval: "not-granted" as const, activation: "not-requested" as const, delivery: "not-requested" as const, runtimeReady: false as const,
    blockers: Object.freeze(["human-review-required", "provider-configuration-unverified", "sending-disabled",
      ...(copy.subject === null ? ["missing-subject"] : []), ...(copy.noticeEnabled === false ? ["notice-disabled"] : [])]),
    messages: Object.freeze(messages) });
}
