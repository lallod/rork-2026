import { adminDataEditHandler } from "../_shared/admin-data-edit.ts";

type FieldType = "text" | "integer" | "float" | "boolean" | "text_array" | "date_time";

type ContentConfig = {
  table: string;
  targetType: string;
  fields: Record<string, FieldType>;
};

const contentConfigs: Record<string, ContentConfig> = {
  service_provider: {
    table: "service_providers",
    targetType: "service_provider",
    fields: {
      display_name: "text",
      business_name: "text",
      bio: "text",
      category: "text",
      subcategories: "text_array",
      location_label: "text",
      city: "text",
      country: "text",
      latitude: "float",
      longitude: "float",
      price_indication: "text",
      tags: "text_array",
    },
  },
  service: {
    table: "services",
    targetType: "service",
    fields: {
      title: "text",
      description: "text",
      price_label: "text",
      location_label: "text",
      duration_label: "text",
      tags: "text_array",
      sort_order: "integer",
    },
  },
  service_offering: {
    table: "service_offerings",
    targetType: "service_offering",
    fields: {
      name: "text",
      description: "text",
      price_label: "text",
      duration_label: "text",
      sort_order: "integer",
    },
  },
  event: {
    table: "events",
    targetType: "event",
    fields: {
      title: "text",
      description: "text",
      starts_at: "date_time",
      ends_at: "date_time",
      category: "text",
      language: "text",
      venue_name: "text",
      address: "text",
      city: "text",
      country: "text",
      latitude: "float",
      longitude: "float",
      capacity: "integer",
      ticket_url: "text",
      external_url: "text",
      visibility: "text",
      cover_image_url: "text",
    },
  },
  question: {
    table: "questions",
    targetType: "question",
    fields: {
      title: "text",
      body: "text",
      category: "text",
      city: "text",
      country: "text",
      language: "text",
      is_anonymous: "boolean",
      visibility: "text",
    },
  },
  answer: {
    table: "answers",
    targetType: "answer",
    fields: {
      body: "text",
      is_best_answer: "boolean",
    },
  },
  post: {
    table: "posts",
    targetType: "post",
    fields: {
      body: "text",
      hashtags: "text_array",
      visibility: "text",
      mood: "text",
      post_type: "text",
      city: "text",
      country: "text",
      language: "text",
      location_label: "text",
      latitude: "float",
      longitude: "float",
    },
  },
  post_comment: {
    table: "post_comments",
    targetType: "post_comment",
    fields: {
      body: "text",
    },
  },
  story: {
    table: "stories",
    targetType: "story",
    fields: {
      caption: "text",
      expires_at: "date_time",
    },
  },
  report: {
    table: "reports",
    targetType: "report",
    fields: {
      category: "text",
      severity: "text",
      resolution_note: "text",
    },
  },
  profile_photo: {
    table: "profile_photos",
    targetType: "profile_photo",
    fields: {
      sort_order: "integer",
      is_primary: "boolean",
      face_required: "boolean",
      rejection_reason: "text",
    },
  },
  profile_verification: {
    table: "profile_verifications",
    targetType: "profile_verification",
    fields: {
      rejection_reason: "text",
    },
  },
  service_review: {
    table: "service_reviews",
    targetType: "service_review",
    fields: {
      rating: "integer",
      body: "text",
    },
  },
};

function parseTextArray(value: unknown) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  if (typeof value === "string") return value.split(",").map((item) => item.trim()).filter(Boolean);
  return [];
}

function normalizeValue(type: FieldType, value: unknown) {
  if (type === "boolean") return value === true || value === "true";
  if (type === "integer") {
    if (value === null || value === "") return null;
    const parsed = Number.parseInt(String(value), 10);
    if (!Number.isFinite(parsed)) throw new Error("Invalid integer value");
    return parsed;
  }
  if (type === "float") {
    if (value === null || value === "") return null;
    const parsed = Number.parseFloat(String(value));
    if (!Number.isFinite(parsed)) throw new Error("Invalid numeric value");
    return parsed;
  }
  if (type === "text_array") return parseTextArray(value);
  if (type === "date_time") {
    if (value == null || value === "") return null;
    const text = String(value).trim();
    const parsed = Date.parse(text);
    if (Number.isNaN(parsed)) throw new Error("Date/time values must be ISO-compatible");
    return new Date(parsed).toISOString();
  }
  if (value == null) return null;
  const text = String(value).trim();
  return text.length ? text : null;
}

function buildPayload(config: ContentConfig, values: Record<string, unknown>) {
  const payload: Record<string, unknown> = {};
  for (const [field, type] of Object.entries(config.fields)) {
    if (Object.prototype.hasOwnProperty.call(values, field)) {
      payload[field] = normalizeValue(type, values[field]);
    }
  }
  return payload;
}

Deno.serve(adminDataEditHandler("content", (body) => {
  const key = typeof body.targetType === "string" ? body.targetType : "";
  if (!Object.hasOwn(contentConfigs, key) || typeof body.targetId !== "string") throw new Error();
  return { key, targetId: body.targetId, values: buildPayload(contentConfigs[key], body.values as Record<string, unknown>) };
}));
