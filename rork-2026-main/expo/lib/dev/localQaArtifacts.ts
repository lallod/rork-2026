const QA_TEXT_PATTERNS = [
  "QA ",
  "qa-",
  "qa_",
  "QAFlow",
  "frontend validation",
  "Runtime feedback QA",
  "Mobile QA report",
  "API chat smoke",
  "API message scan",
  "QA message smoke",
  "Smoke test",
  "Media contract",
];

function normalizeText(value: unknown) {
  return typeof value === "string" ? value.toLowerCase() : "";
}

export function isLocalQaArtifactText(...values: unknown[]) {
  if (typeof __DEV__ !== "undefined" && !__DEV__) {
    return false;
  }

  const combinedText = values.map(normalizeText).join(" ");
  return QA_TEXT_PATTERNS.some((pattern) => combinedText.includes(pattern.toLowerCase()));
}
