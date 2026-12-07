// Generated from packages/shared/src/languageTemplateRules.ts. Do not edit; run scripts/language-pack-build.cjs.
// The bundled app supports named interpolation, not ICU or executable expressions.
export const LANGUAGE_TEMPLATE_RULE_VERSION = "kurdlove.named-interpolation.v1";
export const LANGUAGE_TEMPLATE_TEXT_LIMIT = 32767;

export function languageTemplateParameters(value: string): string[] | null {
  if (typeof value !== "string" || value.length > LANGUAGE_TEMPLATE_TEXT_LIMIT) return null;
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/.test(value)) return null;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(++index);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return null;
    } else if (code >= 0xdc00 && code <= 0xdfff) return null;
  }
  const tokens: string[] = [];
  const remaining = value.replace(/\{\{[A-Za-z0-9_]+\}\}|\{[A-Za-z0-9_]+\}/g, token => {
    tokens.push(token);
    return "";
  });
  // Matching a valid substring inside malformed/nested braces must not make it valid.
  if (/[{}]/.test(remaining)) return null;
  return tokens.sort();
}

export function languageTemplateIssue(source: string, translation: string): string | null {
  const expected = languageTemplateParameters(source);
  if (!expected) return "The source template needs a supported rule before this translation can be reviewed.";
  const actual = languageTemplateParameters(translation);
  if (!actual) return "Use only the source's named parameters. Malformed braces, expressions and plural templates are not supported by the app.";
  if (expected.length !== actual.length || expected.some((token, index) => token !== actual[index])) {
    return "Keep every source parameter with the same spelling, braces and occurrence count.";
  }
  return null;
}
