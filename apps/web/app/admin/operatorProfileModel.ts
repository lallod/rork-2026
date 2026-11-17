export const operatorFields = [
  { key: "legal_entity_name", label: "Responsible person or registered company", group: "identity", max: 160 },
  { key: "legal_country", label: "Country of establishment", group: "identity", max: 80 },
  { key: "organization_type", label: "Operator type", group: "identity", max: 20 },
  { key: "registration_number", label: "Company registration number", group: "identity", max: 40 },
  { key: "address_line_1", label: "Public postal address", group: "identity", max: 160 },
  { key: "address_line_2", label: "Address line 2", group: "identity", max: 160 },
  { key: "postal_code", label: "Postal code", group: "identity", max: 20 },
  { key: "city", label: "City", group: "identity", max: 80 },
  { key: "address_country", label: "Postal address country", group: "identity", max: 80 },
  { key: "support_email", label: "Public support email", group: "contacts", max: 254, email: true },
  { key: "privacy_email", label: "Public privacy email", group: "contacts", max: 254, email: true },
  { key: "security_email", label: "Security contact email", group: "contacts", max: 254, email: true },
  { key: "support_owner", label: "Support contact person", group: "contacts", max: 120 },
  { key: "privacy_owner", label: "Privacy contact person", group: "contacts", max: 120 },
  { key: "security_owner", label: "Security contact person", group: "contacts", max: 120 },
  { key: "moderation_owner", label: "Moderation contact person", group: "contacts", max: 120 },
  { key: "child_safety_owner", label: "Child safety contact person", group: "contacts", max: 120 },
  { key: "support_hours", label: "Support hours and time zone", group: "contacts", max: 160 },
  { key: "launch_countries", label: "First launch countries (country codes)", group: "launch", max: 59 },
] as const;

export type OperatorField = typeof operatorFields[number]["key"];
export type OperatorDraft = Record<OperatorField, string>;
export type OperatorSnapshot = { draft: OperatorDraft; updatedAt: string; revision: number };
export type OperatorCommand = { operationId: string; expectedUpdatedAt: string; expectedRevision: number; values: OperatorDraft };
export type OperatorReceipt = { operationId: string; revision: number };
export const operatorColumns = "legal_entity_name,legal_country,support_email,operator_details,operator_revision,updated_at";
export const emptyOperatorDraft = (): OperatorDraft => Object.fromEntries(operatorFields.map(field => [field.key, ""])) as OperatorDraft;
const legacyKeys = new Set(["legal_entity_name", "legal_country", "support_email"]);
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const unsafeText = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069<>]/u;

export function normalizeOperatorDraft(input: OperatorDraft): OperatorDraft {
  return Object.fromEntries(operatorFields.map(({ key }) => [key, key === "launch_countries"
    ? input[key].trim().toUpperCase().replace(/\s*,\s*/g, ", ") : input[key].trim()])) as OperatorDraft;
}

export function operatorErrors(input: OperatorDraft): Partial<Record<OperatorField, string>> {
  const errors: Partial<Record<OperatorField, string>> = {};
  for (const field of operatorFields) {
    const value = input[field.key];
    if (typeof value !== "string" || Array.from(value).length > field.max || unsafeText.test(value)) {
      errors[field.key] = `Use plain text, up to ${field.max} characters.`;
    } else if ("email" in field && value.trim() && !emailPattern.test(value.trim())) {
      errors[field.key] = "Enter a valid email address.";
    }
  }
  if (!["", "individual", "company", "organization"].includes(input.organization_type)) errors.organization_type = "Select an operator type.";
  const countries = input.launch_countries.trim().toUpperCase().split(/\s*,\s*/);
  if (input.launch_countries.trim() && (!countries.every(code => /^[A-Z]{2}$/.test(code)) || new Set(countries).size !== countries.length || countries.length > 15)) {
    errors.launch_countries = "Use distinct two-letter country codes, for example NO, SE. Maximum 15.";
  }
  return errors;
}

export function parseOperatorSnapshot(value: unknown): OperatorSnapshot {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("OP_INVALID_RESPONSE");
  const row = value as Record<string, unknown>;
  if (!Number.isSafeInteger(row.operator_revision) || (row.operator_revision as number) < 0 ||
      typeof row.updated_at !== "string" || !Number.isFinite(Date.parse(row.updated_at)) ||
      !row.operator_details || typeof row.operator_details !== "object" || Array.isArray(row.operator_details)) throw new Error("OP_INVALID_RESPONSE");
  const details = row.operator_details as Record<string, unknown>;
  if (Object.keys(details).some(key => !operatorFields.some(field => field.key === key && !legacyKeys.has(key)))) throw new Error("OP_INVALID_RESPONSE");
  const draft = emptyOperatorDraft();
  for (const { key } of operatorFields) {
    const field = legacyKeys.has(key) ? row[key] : details[key];
    if (field !== undefined && field !== null && typeof field !== "string") throw new Error("OP_INVALID_RESPONSE");
    draft[key] = (field as string | null | undefined) ?? "";
  }
  if (Object.keys(operatorErrors(draft)).length) throw new Error("OP_INVALID_RESPONSE");
  return { draft, updatedAt: row.updated_at, revision: row.operator_revision as number };
}

export function parseOperatorReceipt(value: unknown, command: OperatorCommand): OperatorReceipt {
  const row = value as OperatorReceipt | null;
  if (!row || row.operationId !== command.operationId || row.revision !== command.expectedRevision + 1) throw new Error("OP_UNCONFIRMED");
  return row;
}

export function operatorErrorCode(error: unknown): string {
  const message = error && typeof error === "object" && "message" in error ? String(error.message) : "";
  return ["OP_DENIED", "OP_CONFLICT", "OP_INVALID", "OP_REQUIRED", "OP_REPLAY_CONFLICT", "OP_NOT_CONFIGURED"].find(code => message === code) ?? "OP_UNCONFIRMED";
}
