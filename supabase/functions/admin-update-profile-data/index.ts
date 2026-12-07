import { adminDataEditHandler } from "../_shared/admin-data-edit.ts";

type FieldType = "text" | "integer" | "float" | "boolean" | "text_array" | "json" | "date";

type SectionConfig = {
  table: string;
  targetType: string;
  fields: Record<string, FieldType>;
  mode: "update" | "upsert";
};

const sectionConfigs: Record<string, SectionConfig> = {
  profile: {
    table: "profiles",
    targetType: "profile",
    mode: "update",
    fields: {
      display_name: "text",
      gender: "text",
      birthday: "date",
      bio: "text",
      about: "text",
      occupation: "text_array",
      education: "text",
      interests: "text_array",
      profile_visibility: "text",
      zodiac_sign: "text",
      personality_type: "text",
      onboarding_step: "text",
    },
  },
  location: {
    table: "user_locations",
    targetType: "user_location",
    mode: "upsert",
    fields: {
      city: "text",
      country: "text",
      latitude: "float",
      longitude: "float",
      source: "text",
    },
  },
  culture: {
    table: "kurdish_culture_info",
    targetType: "kurdish_culture_info",
    mode: "upsert",
    fields: {
      region: "text",
      hometown: "text",
      dialects: "text_array",
      culture_interests: "text_array",
      dialect: "text",
      tribe: "text",
      traditional_dance: "text_array",
      favorite_kurdish_food: "text_array",
      favorite_kurdish_music: "text_array",
      kurdish_values: "text_array",
      kurdish_heroes: "text_array",
      mother_tongue_level: "text",
      other_languages: "text_array",
      diaspora_generation: "text",
      newroz_celebration: "text",
      connection_to_homeland: "text",
    },
  },
  dating: {
    table: "dating_preferences",
    targetType: "dating_preferences",
    mode: "upsert",
    fields: {
      min_age: "integer",
      max_age: "integer",
      max_distance_km: "integer",
      gender_preferences: "text_array",
      region_preferences: "text_array",
      relationship_intent: "text",
      lifestyle_interests: "text_array",
      looking_for: "text",
      relationship_status: "text",
      height_cm: "integer",
      height_label: "text",
      body_type: "text",
      smoking: "text",
      drinking: "text",
      religion: "text",
      religious_level: "text",
      wants_children: "text",
      family_oriented: "boolean",
      love_language: "text",
      dealbreakers: "text_array",
      ideal_date: "text",
      green_flags: "text_array",
    },
  },
  settings: {
    table: "user_settings",
    targetType: "user_settings",
    mode: "upsert",
    fields: {
      app_language: "text",
      city: "text",
      country: "text",
      profile_visibility: "text",
      age_min: "integer",
      age_max: "integer",
      distance_km: "integer",
      gender_preference: "text",
      relationship_intent: "text",
      region_preference: "text",
      verified_only: "boolean",
      online_only: "boolean",
      with_photos_only: "boolean",
      notification_preferences: "json",
      privacy_preferences: "json",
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
  if (type === "float") {
    if (value === null || value === "") return null;
    const parsed = Number.parseFloat(String(value));
    if (!Number.isFinite(parsed)) throw new Error("Invalid numeric value");
    return parsed;
  }
  if (type === "text_array") return parseTextArray(value);
  if (type === "json") return parseJson(value);
  if (type === "date") {
    if (value == null || value === "") return null;
    const text = String(value).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new Error("Date values must use YYYY-MM-DD");
    return text;
  }
  if (value == null) return null;
  const text = String(value).trim();
  return text.length ? text : null;
}

function buildPayload(config: SectionConfig, values: Record<string, unknown>) {
  const payload: Record<string, unknown> = {};
  for (const [field, type] of Object.entries(config.fields)) {
    if (Object.prototype.hasOwnProperty.call(values, field)) {
      payload[field] = normalizeValue(type, values[field]);
    }
  }
  if ("updated_at" in values) delete payload.updated_at;
  return payload;
}

Deno.serve(adminDataEditHandler("profile", (body) => {
  const key = typeof body.section === "string" ? body.section : "";
  if (!Object.hasOwn(sectionConfigs, key) || typeof body.userId !== "string") throw new Error();
  return { key, targetId: body.userId, values: buildPayload(sectionConfigs[key], body.values as Record<string, unknown>) };
}));
