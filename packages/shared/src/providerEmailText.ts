import { languageTemplateIssue } from "./languageTemplateRules";

export function providerEmailTextIssue(source: string, text: string): string | null {
  if (!text.trim() || text.length > 4000 || /[<>\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(text)) {
    return "Email review copy must be plain text without markup, line breaks or direction overrides, at most 4000 UTF-16 units.";
  }
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(++index);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return "Invalid email Unicode.";
    } else if (code >= 0xdc00 && code <= 0xdfff) return "Invalid email Unicode.";
  }
  return languageTemplateIssue(source, text);
}

// Fixed placeholders only; never evaluate provider expressions or interpolate recipient data here.
export function providerEmailTextPreview(source: string, text: string, html = true) {
  const issue = providerEmailTextIssue(source, text);
  if (issue) throw new Error(issue);
  const escaped = html ? text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#39;") : text;
  return escaped.replace(/\{([A-Za-z]+)\}/g, (_, name: string) => {
    if (!["NewEmail", "OldEmail", "Email", "OldPhone", "Phone", "Provider", "FactorType", "Token"].includes(name)) throw new Error("Unknown email parameter");
    return `{{ .${name} }}`;
  });
}
