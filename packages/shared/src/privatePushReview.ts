import { languageTemplateIssue } from "./languageTemplateRules";

export const PRIVATE_PUSH_SOURCE_FILE = "supabase/functions/send-push-notification/index.ts";
export const PRIVATE_PUSH_FIELDS = [
  { key: "push.privateMessageTitle", field: "title", source: "New message", limit: 120 },
  { key: "push.privateMessageBody", field: "body", source: "You have a new message in KurdLove.", limit: 240 },
] as const;
export type PrivatePushText = { title: string; body: string };

// Local review bounds reuse the worker's public text bounds, not a provider/device fit guarantee.
export function privatePushTextIssue(field: "title" | "body", value: unknown): string | null {
  const spec = PRIVATE_PUSH_FIELDS.find(row => row.field === field);
  if (!spec || typeof value !== "string" || !value.trim()) return "Both private notification texts are required.";
  if (value.length > spec.limit) return `Private notification ${field} exceeds the ${spec.limit} UTF-16 unit review bound.`;
  if (/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/.test(value)) {
    return "Private notification text must be a single line without control or direction-override characters.";
  }
  return languageTemplateIssue(spec.source, value);
}

export function renderPrivatePushReview(value: unknown): PrivatePushText {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).sort().join(",") !== "body,title") throw new Error("Only title and body review text are accepted.");
  const pair = value as PrivatePushText;
  for (const spec of PRIVATE_PUSH_FIELDS) {
    const issue = privatePushTextIssue(spec.field, pair[spec.field]);
    if (issue) throw new Error(issue);
  }
  // No sender, message, token, routing data, recipient lookup or interpolation is accepted here.
  return { title: pair.title, body: pair.body };
}
