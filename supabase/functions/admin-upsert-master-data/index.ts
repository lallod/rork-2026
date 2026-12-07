import { adminDataEditHandler } from "../_shared/admin-data-edit.ts";

type FieldType = "text" | "integer" | "boolean" | "text_array" | "json";

type TableConfig = {
  table: string;
  targetType: string;
  idField: string;
  fields: Record<string, FieldType>;
  adminRoles?: string[];
};

const tableConfigs: Record<string, TableConfig> = {
  profile_option_groups: {
    table: "profile_option_groups",
    targetType: "profile_option_group",
    idField: "id",
    fields: { slug: "text", label: "text", description: "text", sort_order: "integer", active: "boolean", metadata: "json" },
  },
  profile_options: {
    table: "profile_options",
    targetType: "profile_option",
    idField: "id",
    fields: { group_slug: "text", value: "text", label: "text", keywords: "text_array", sort_order: "integer", active: "boolean", metadata: "json" },
  },
  service_category_options: {
    table: "service_category_options",
    targetType: "service_category_option",
    idField: "id",
    fields: { parent_slug: "text", slug: "text", label: "text", audience: "text", icon: "text", sort_order: "integer", active: "boolean", metadata: "json" },
  },
  event_categories: {
    table: "event_categories",
    targetType: "event_category",
    idField: "id",
    fields: { slug: "text", label: "text", sort_order: "integer", active: "boolean", metadata: "json" },
  },
  question_categories: {
    table: "question_categories",
    targetType: "question_category",
    idField: "id",
    fields: { slug: "text", label: "text", sort_order: "integer", active: "boolean", metadata: "json" },
  },
  report_categories: {
    table: "report_categories",
    targetType: "report_category",
    idField: "id",
    fields: { slug: "text", label: "text", severity: "text", sort_order: "integer", active: "boolean", metadata: "json" },
  },
  safety_content_pages: {
    table: "safety_content_pages",
    targetType: "safety_content_page",
    idField: "id",
    fields: { slug: "text", title: "text", body: "text", locale: "text", active: "boolean", sort_order: "integer", metadata: "json" },
  },
  membership_plans: {
    table: "membership_plans",
    targetType: "membership_plan",
    idField: "id",
    adminRoles: ["super_admin"],
    fields: { slug: "text", name: "text", description: "text", price_label: "text", features: "text_array", limits: "json", active: "boolean", sort_order: "integer", metadata: "json" },
  },
  feature_flags: {
    table: "feature_flags",
    targetType: "feature_flag",
    idField: "id",
    adminRoles: ["super_admin"],
    fields: { key: "text", label: "text", description: "text", enabled: "boolean", audience: "text", metadata: "json" },
  },
  app_content_blocks: {
    table: "app_content_blocks",
    targetType: "app_content_block",
    idField: "id",
    fields: {
      slug: "text",
      area: "text",
      title: "text",
      body: "text",
      image_key: "text",
      cta_label: "text",
      cta_target: "text",
      locale: "text",
      active: "boolean",
      sort_order: "integer",
      metadata: "json",
    },
  },
};

function parseTextArray(value: unknown) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  if (typeof value === "string") return value.split(",").map((item) => item.trim()).filter(Boolean);
  return [];
}

function parseJson(value: unknown) {
  if (value == null || value === "") return {};
  if (typeof value === "object") return value;
  if (typeof value === "string") return JSON.parse(value);
  throw new Error("Invalid JSON value");
}

function normalizeValue(type: FieldType, value: unknown) {
  if (type === "boolean") return value === true || value === "true";
  if (type === "integer") {
    if (value === null || value === "") return null;
    const parsed = Number.parseInt(String(value), 10);
    if (!Number.isFinite(parsed)) throw new Error("Invalid integer value");
    return parsed;
  }
  if (type === "text_array") return parseTextArray(value);
  if (type === "json") return parseJson(value);
  if (value == null) return null;
  const text = String(value).trim();
  return text.length ? text : null;
}

function buildPayload(config: TableConfig, values: Record<string, unknown>) {
  const payload: Record<string, unknown> = {};
  for (const [field, type] of Object.entries(config.fields)) {
    if (Object.prototype.hasOwnProperty.call(values, field)) {
      payload[field] = normalizeValue(type, values[field]);
    }
  }
  return payload;
}

Deno.serve(adminDataEditHandler("master", (body) => {
  const key = typeof body.table === "string" ? body.table : "";
  if (!Object.hasOwn(tableConfigs, key)) throw new Error();
  if (body.id !== null && typeof body.id !== "string") throw new Error();
  return { key, targetId: body.id as string | null, values: buildPayload(tableConfigs[key], body.values as Record<string, unknown>) };
}));
