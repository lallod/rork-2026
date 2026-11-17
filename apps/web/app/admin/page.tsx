"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Activity,
  BadgeCheck,
  Bell,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronDown,
  CircleDollarSign,
  ClipboardList,
  Command,
  Database,
  FileCheck2,
  Flag,
  Gauge,
  HeartHandshake,
  Images,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareWarning,
  MessagesSquare,
  Newspaper,
  PackageCheck,
  RefreshCw,
  Rocket,
  ScanFace,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Store,
  Sun,
  UserCheck,
  UserCog,
  Users,
  WalletCards,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { getSupabaseClient, hasSupabaseConfig } from "../../lib/supabase/client";
import { formatSuccessfulRevenue } from "../../lib/admin/revenue";
import {
  cleanAdminPasswordRecoveryRoute,
  adminPasswordRecoveryEntry,
  isAdminPasswordRecoveryUrl,
  resolveAdminPasswordRecoveryUrl,
  watchAdminPasswordRecovery,
} from "../../lib/admin-password-recovery.mjs";
import LaunchCenter from "./LaunchCenter";
import ReleaseSettings from "./ReleaseSettings";
import AdminRoles from "./AdminRoles";
import { useModerationActions } from "./useModerationActions";
import { useDataEdits } from "./useDataEdits";
import { useModerationConfirmation } from "./ModerationConfirmation";
import MediaPipelinePanel from "./MediaPipelinePanel";
import MasterDataWorkspace from "./MasterDataWorkspace";
import Workspace from "./overview/Workspace";
import Overview from "./overview/Overview";
import type { GeographyInput } from "./overview/geography";

type AdminSupabaseClient = ReturnType<typeof getSupabaseClient>;

type DataGovernanceOverview = {
  generatedAt?: string;
  worker?: {
    status?: "never_run" | "attention" | "failed" | "healthy";
    lastStartedAt?: string | null;
    lastSucceededAt?: string | null;
    lastFailedAt?: string | null;
    lastSummary?: Record<string, unknown>;
    lastErrorCode?: string | null;
    heartbeatStale?: boolean;
  };
  deletions?: {
    requested?: number;
    due?: number;
    processing?: number;
    staleProcessing?: number;
    failed?: number;
    legalHold?: number;
    completed30Days?: number;
    oldestDueAt?: string | null;
    lastCompletedAt?: string | null;
  };
  exports?: {
    completed24Hours?: number;
    failed24Hours?: number;
    lastCompletedAt?: string | null;
  };
  retention?: {
    draft?: number;
    active?: number;
    requiringLegalReview?: number;
  };
};

type AccountDeletionWorkerStatus = {
  deploymentVerified?: boolean;
  postActivationRunConfirmed?: boolean;
  heartbeatStale?: boolean;
  activation?: {
    status?: "started" | "passed" | "failed" | null;
    startedAt?: string | null;
    completedAt?: string | null;
    checks?: Record<string, unknown>;
    errorCode?: string | null;
  };
  schedule?: {
    configured?: boolean;
    active?: boolean;
    expression?: string | null;
    database?: string | null;
  };
};

type AdminProfile = {
  user_id: string;
  email: string | null;
  display_name: string | null;
  role: string;
  status: string;
  deleted_at: string | null;
  is_synthetic_user: boolean;
  is_internal_test_account: boolean;
};

type CountCard = {
  label: string;
  value: number | null;
  hint: string;
};

type ProductionReadinessCategory =
  | "Real users"
  | "Dating & chat"
  | "Community content"
  | "Events & services"
  | "Configuration"
  | "Native & audit";

type ProductionReadinessItem = {
  label: string;
  value: number | null;
  target: number;
  status: "ready" | "missing" | "verify";
  hint: string;
  nextAction: string;
  category: ProductionReadinessCategory;
  actionSection?: AdminSectionKey;
  actionLabel?: string;
};

type RealTesterRequirement = {
  requirement_key: string;
  label: string;
  current_count: number;
  target_count: number;
  next_action: string;
  action_section: AdminSectionKey;
  requires_physical_device: boolean;
  sort_order: number;
};

type SyntheticPhotoPoolStatus = {
  synthetic_profiles: number | null;
  photos_per_profile: number | null;
  required_assignments: number | null;
  available_pool_photos: number | null;
  total_pool_capacity: number | null;
  current_assignments: number | null;
  assigned_profiles: number | null;
  synthetic_external_profile_photo_rows: number | null;
  real_profile_photo_rows_using_legacy_synthetic: number | null;
  real_media_asset_rows_using_legacy_synthetic: number | null;
  old_synthetic_storage_files: number | null;
  old_synthetic_storage_bytes: number | null;
  ready_for_assign_sync: boolean | null;
  ready_for_legacy_cleanup: boolean | null;
  error?: string | null;
};

type BetaSyntheticPoolStatus = {
  enabled: boolean;
  max_profiles: number;
  disclosure: string;
  eligible_profiles: number;
  eligible_female_profiles: number;
  eligible_male_profiles: number;
  updated_at: string;
};

type BetaSyntheticActivityStatus = {
  enabled?: boolean;
  disclosure?: string;
  maxItemsPerSurface?: number;
  total?: number;
  publicTotal?: number;
  privateQaTotal?: number;
  byType?: Record<string, number>;
  updatedAt?: string;
};

type BetaSyntheticBatchStatus = {
  batch_key: string;
  profile_total: number;
  available_profiles: number;
  paused_profiles: number;
  female_profiles: number;
  male_profiles: number;
  complete_photo_profiles: number;
  available_activities: number;
  public_activities: number;
};

type SectionTotalSummary = {
  total: number | null;
  statusCounts?: Record<string, number | null>;
  hint?: string;
};

type AdminTheme = "clean-light";

type DashboardChartPoint = {
  label: string;
  value: number;
};

type DashboardDistributionPoint = {
  label: string;
  value: number;
  tone?: "purple" | "blue" | "cyan" | "green" | "amber" | "red" | "neutral";
};

type DashboardSummaryCard = {
  label: string;
  value: string;
  detail: string;
  tone?: "purple" | "blue" | "cyan" | "green" | "amber" | "red" | "neutral";
};

type AdminDashboardStats = {
  geography: GeographyInput;
  summary: DashboardSummaryCard[];
  userGrowth: DashboardChartPoint[];
  profileStatus: DashboardDistributionPoint[];
  syntheticStatus: DashboardDistributionPoint[];
  locationDistribution: DashboardDistributionPoint[];
  ageDistribution: DashboardDistributionPoint[];
  photoStatus: DashboardDistributionPoint[];
  reportStatus: DashboardDistributionPoint[];
  paymentStatus: DashboardDistributionPoint[];
  errors: string[];
};

type ReportRow = {
  id: string;
  reporter_id: string | null;
  target_user_id: string | null;
  status: string | null;
  category: string | null;
  severity: string | null;
  target_type: string | null;
  target_id: string | null;
  reason: string | null;
  details?: string | null;
  evidence_media_asset_ids?: string[] | null;
  evidence_count?: number;
  target_snapshot?: Record<string, unknown> | null;
  created_at: string | null;
  reporter_display_name?: string | null;
  reporter_email?: string | null;
  target_display_name?: string | null;
  target_email?: string | null;
  target_status?: string | null;
};

type VerificationRow = {
  id: string;
  user_id: string | null;
  selfie_media_asset_id: string | null;
  status: string | null;
  submitted_at: string | null;
  rejection_reason: string | null;
  user_display_name?: string | null;
  user_email?: string | null;
  user_status?: string | null;
  user_completion_score?: number | null;
  selfie_public_url?: string | null;
  selfie_status?: string | null;
};

type UserRow = {
  user_id: string;
  email: string | null;
  display_name: string | null;
  role: string | null;
  status: string | null;
  verification_status: string | null;
  completion_score: number | null;
  is_synthetic_user?: boolean | null;
  is_internal_test_account?: boolean | null;
  synthetic_source?: string | null;
  synthetic_batch_id?: string | null;
  created_at: string | null;
};

type SyntheticUserRow = UserRow & {
  is_profile_complete?: boolean | null;
  can_appear_publicly?: boolean | null;
  missing_required?: string[] | null;
  missing_recommended?: string[] | null;
  total_count?: number | null;
};

type ServiceProviderRow = {
  id: string;
  owner_id: string | null;
  display_name: string | null;
  business_name: string | null;
  status: string | null;
  category: string | null;
  city: string | null;
  country: string | null;
  created_at: string | null;
  owner_display_name?: string | null;
  owner_email?: string | null;
  listing_statuses?: string[];
  offering_count?: number;
};

type PaymentRow = {
  id: string;
  user_id: string | null;
  provider: string | null;
  provider_reference: string | null;
  purpose: string | null;
  status: string | null;
  amount_cents: number | null;
  currency: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string | null;
  updated_at: string | null;
};

type MembershipRow = {
  user_id: string;
  tier: string | null;
  status: string | null;
  provider: string | null;
  provider_customer_id: string | null;
  current_period_end: string | null;
  updated_at: string | null;
};

type MembershipPlanRow = {
  id: string;
  slug: string | null;
  name: string | null;
  description: string | null;
  price_label: string | null;
  features: string[] | null;
  limits: Record<string, unknown> | null;
  active: boolean | null;
  sort_order: number | null;
  updated_at: string | null;
};

type PaymentEventRow = {
  id: string;
  provider: string | null;
  provider_event_id: string | null;
  event_type: string | null;
  payload: AdminJsonRow | null;
  processed_at: string | null;
  created_at: string | null;
};

type ServiceListingPaymentRow = {
  id: string;
  provider_id: string | null;
  listing_period: string | null;
  status: string | null;
  payment_transaction_id: string | null;
  activated_at: string | null;
  expires_at: string | null;
  created_at: string | null;
  updated_at: string | null;
};

type PaidUserRow = MembershipRow & {
  display_name?: string | null;
  email?: string | null;
  profile_status?: string | null;
  verification_status?: string | null;
  completion_score?: number | null;
  latest_payment_id?: string | null;
  latest_payment_status?: string | null;
  latest_payment_amount?: string | null;
  succeeded_total_cents?: number;
  failed_payment_count?: number;
};

type PaymentHealthRow = {
  id: string;
  status: string | null;
  issue_type: string;
  severity: "info" | "warning" | "critical";
  detail: string;
  payment_id?: string | null;
  user_id?: string | null;
  listing_id?: string | null;
  created_at: string | null;
};

type CaseCenterRow = {
  id: string;
  case_type: "report" | "photo_verification" | "service_review" | "content_review" | "payment_health";
  source_section: Exclude<AdminSectionKey, "case-center" | "dashboard" | "launch-center" | "ops-status" | "audit">;
  source_id: string;
  title: string;
  detail: string;
  status: string | null;
  severity: "critical" | "high" | "medium" | "low" | "info";
  target_user_id?: string | null;
  created_at: string | null;
};

type SafetyRow = {
  id: string;
  safety_type: "block" | "profile_hide" | "post_hide";
  primary_user_id: string | null;
  secondary_user_id: string | null;
  content_id: string | null;
  reason: string | null;
  created_at: string | null;
  deleted_at: string | null;
  status: "active" | "deactivated";
  primary_display_name?: string | null;
  primary_email?: string | null;
  secondary_display_name?: string | null;
  secondary_email?: string | null;
};

type ReportCategoryRow = {
  slug: string;
  label: string | null;
  severity: string | null;
  active: boolean | null;
  sort_order: number | null;
};

type EventRow = {
  id: string;
  organizer_id: string | null;
  title: string | null;
  status: string | null;
  category: string | null;
  city: string | null;
  country: string | null;
  starts_at: string | null;
  visibility: string | null;
  cover_media_asset_id?: string | null;
  cover_image_url?: string | null;
  created_at: string | null;
  organizer_display_name?: string | null;
  organizer_email?: string | null;
  organizer_status?: string | null;
};

type QuestionRow = {
  id: string;
  author_id: string | null;
  title: string | null;
  status: string | null;
  category: string | null;
  city: string | null;
  country: string | null;
  visibility: string | null;
  is_anonymous: boolean | null;
  created_at: string | null;
  author_display_name?: string | null;
  author_email?: string | null;
  author_status?: string | null;
};

type PostRow = {
  id: string;
  author_id: string | null;
  body: string | null;
  hashtags: string[] | null;
  preview_url?: string | null;
  status: string | null;
  visibility: string | null;
  mood: string | null;
  post_type: string | null;
  city: string | null;
  country: string | null;
  created_at: string | null;
  author_display_name?: string | null;
  author_email?: string | null;
  author_status?: string | null;
};

type StoryRow = {
  id: string;
  author_id: string | null;
  media_asset_id: string | null;
  preview_url?: string | null;
  caption: string | null;
  expires_at: string | null;
  status: string | null;
  created_at: string | null;
  author_display_name?: string | null;
  author_email?: string | null;
  author_status?: string | null;
};

type AdminActionRow = {
  id: string;
  action: string | null;
  target_type: string | null;
  target_id: string | null;
  created_at: string | null;
};

type ModerationEventRow = {
  id: string;
  target_type: string | null;
  target_id: string | null;
  previous_status: string | null;
  next_status: string | null;
  actor_id: string | null;
  reason: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string | null;
};

type ContentModerationTarget =
  | "profile_verification"
  | "profile_photo"
  | "service_provider"
  | "service"
  | "service_offering"
  | "service_listing"
  | "service_review"
  | "event"
  | "question"
  | "answer"
  | "post"
  | "post_comment"
  | "story";

type ContentModerationStatus = "approved" | "rejected" | "hidden" | "active" | "cancelled" | "expired";
type ReportModerationStatus = "approved" | "rejected" | "hidden";

type SafetyAdminAction =
  | "deactivate_block"
  | "restore_block"
  | "deactivate_profile_hide"
  | "restore_profile_hide"
  | "deactivate_post_hide"
  | "restore_post_hide";

type SafetyAdminPayload = {
  action: SafetyAdminAction;
  blockId?: string;
  viewerId?: string;
  hiddenUserId?: string;
  userId?: string;
  postId?: string;
};

type OpsCheck = {
  title: string;
  status: "Available" | "Verify" | "Unavailable";
  detail: string;
};

type AdminJsonRow = Record<string, unknown>;

type ProfileDataSectionKey = "profile" | "location" | "culture" | "dating" | "settings";
type ContentDataTargetKey =
  | "service_provider"
  | "service"
  | "service_offering"
  | "event"
  | "question"
  | "answer"
  | "post"
  | "post_comment"
  | "story"
  | "report"
  | "profile_photo"
  | "profile_verification"
  | "service_review";

type EditableFieldKind = "boolean" | "date" | "number" | "textarea" | "array" | "choice" | "text";
type EditableChoiceOption = { value: string; label: string };
type EditableChoiceMap = Record<string, EditableChoiceOption[]>;

const profileDataSectionConfigs: Array<{
  key: ProfileDataSectionKey;
  label: string;
  source: keyof Pick<UserDetailData, "profile" | "location" | "culture" | "dating" | "settings">;
  fields: string[];
}> = [
  {
    key: "profile",
    label: "Profile",
    source: "profile",
    fields: ["display_name", "gender", "birthday", "bio", "about", "occupation", "education", "interests", "profile_visibility", "zodiac_sign", "personality_type", "onboarding_step"],
  },
  {
    key: "location",
    label: "Location",
    source: "location",
    fields: ["city", "country", "latitude", "longitude", "source"],
  },
  {
    key: "culture",
    label: "Kurdish culture",
    source: "culture",
    fields: ["region", "hometown", "dialects", "culture_interests", "dialect", "tribe", "traditional_dance", "favorite_kurdish_food", "favorite_kurdish_music", "kurdish_values", "kurdish_heroes", "mother_tongue_level", "other_languages", "diaspora_generation", "newroz_celebration", "connection_to_homeland"],
  },
  {
    key: "dating",
    label: "Dating",
    source: "dating",
    fields: ["min_age", "max_age", "max_distance_km", "gender_preferences", "region_preferences", "relationship_intent", "lifestyle_interests", "looking_for", "relationship_status", "height_cm", "height_label", "body_type", "smoking", "drinking", "religion", "religious_level", "wants_children", "family_oriented", "love_language", "dealbreakers", "ideal_date", "green_flags"],
  },
  {
    key: "settings",
    label: "Settings",
    source: "settings",
    fields: ["app_language", "city", "country", "profile_visibility", "age_min", "age_max", "distance_km", "gender_preference", "relationship_intent", "region_preference", "verified_only", "online_only", "with_photos_only", "notification_preferences", "privacy_preferences"],
  },
];

const contentDataTargetConfigs: Record<ContentDataTargetKey, { label: string; fields: string[] }> = {
  service_provider: {
    label: "Service provider",
    fields: ["display_name", "business_name", "bio", "category", "subcategories", "location_label", "city", "country", "latitude", "longitude", "price_indication", "tags"],
  },
  service: {
    label: "Service",
    fields: ["title", "description", "price_label", "location_label", "duration_label", "tags", "sort_order"],
  },
  service_offering: {
    label: "Service offering",
    fields: ["name", "description", "price_label", "duration_label", "sort_order"],
  },
  event: {
    label: "Event",
    fields: ["title", "description", "starts_at", "ends_at", "category", "language", "venue_name", "address", "city", "country", "latitude", "longitude", "capacity", "ticket_url", "external_url", "visibility", "cover_image_url"],
  },
  question: {
    label: "Question",
    fields: ["title", "body", "category", "city", "country", "language", "is_anonymous", "visibility"],
  },
  answer: {
    label: "Answer",
    fields: ["body", "is_best_answer"],
  },
  post: {
    label: "Post",
    fields: ["body", "hashtags", "visibility", "mood", "post_type", "city", "country", "language", "location_label", "latitude", "longitude"],
  },
  post_comment: {
    label: "Post comment",
    fields: ["body"],
  },
  story: {
    label: "Story",
    fields: ["caption", "expires_at"],
  },
  report: {
    label: "Report",
    fields: ["category", "severity", "resolution_note"],
  },
  profile_photo: {
    label: "Profile photo",
    fields: ["sort_order", "is_primary", "face_required", "rejection_reason"],
  },
  profile_verification: {
    label: "Profile verification",
    fields: ["rejection_reason"],
  },
  service_review: {
    label: "Service review",
    fields: ["rating", "body"],
  },
};

const editableFieldChoices: Record<string, string[]> = {
  app_language: ["en", "no", "ku", "tr", "ar"],
  body_type: ["slim", "average", "athletic", "curvy", "prefer_not_to_say"],
  category: ["dating", "culture", "service", "event", "safety", "other"],
  country: ["Norway", "Sweden", "Denmark", "Germany", "Netherlands", "United Kingdom", "United States", "Canada", "Iraq", "Turkey", "Iran", "Syria"],
  dialect: ["kurmanji", "sorani", "zazaki", "hewrami", "feyli", "laki", "other"],
  drinking: ["no", "socially", "sometimes", "prefer_not_to_say"],
  face_required: ["true", "false"],
  family_oriented: ["true", "false"],
  gender: ["man", "woman"],
  gender_preference: ["man", "woman"],
  is_anonymous: ["true", "false"],
  is_best_answer: ["true", "false"],
  is_primary: ["true", "false"],
  language: ["en", "no", "ku", "tr", "ar"],
  love_language: ["quality_time", "words_of_affirmation", "acts_of_service", "physical_touch", "receiving_gifts"],
  mother_tongue_level: ["native", "fluent", "conversational", "learning"],
  mood: ["happy", "thoughtful", "grateful", "excited", "calm", "proud"],
  post_type: ["status", "photo", "question", "event"],
  profile_visibility: ["public", "private", "hidden"],
  region: ["bakur", "bashur", "rojhalat", "rojava"],
  relationship_intent: ["long_term_relationship", "marriage", "friendship", "community", "not_sure"],
  relationship_status: ["single", "divorced", "widowed", "separated", "prefer_not_to_say"],
  religious_level: ["not_religious", "cultural", "moderate", "practicing", "prefer_not_to_say"],
  religion: ["muslim", "yezidi", "christian", "zoroastrian", "cultural", "other", "prefer_not_to_say"],
  smoking: ["no", "sometimes", "yes", "prefer_not_to_say"],
  source: ["device", "manual", "admin"],
  status: ["pending", "approved", "hidden", "rejected"],
  visibility: ["public", "private", "followers", "hidden"],
  wants_children: ["yes", "no", "maybe", "prefer_not_to_say"],
};

const editableFieldProfileOptionGroups: Record<string, string[]> = {
  body_type: ["body_type"],
  culture_interests: ["interest_kurdish_culture"],
  dealbreakers: ["dealbreakers"],
  dialect: ["dialect"],
  dialects: ["dialect"],
  drinking: ["drinking"],
  education: ["education"],
  favorite_kurdish_food: ["kurdish_food"],
  favorite_kurdish_music: ["kurdish_music"],
  gender_preferences: ["dating_filters"],
  green_flags: ["green_flags"],
  hometown: ["hometown"],
  interests: ["interests", "interest_dating_lifestyle", "interest_kurdish_culture", "interest_community_work"],
  kurdish_values: ["kurdish_values"],
  lifestyle_interests: ["interest_dating_lifestyle"],
  looking_for: ["looking_for"],
  love_language: ["love_language"],
  mother_tongue_level: ["mother_tongue_level"],
  occupation: ["occupation"],
  other_languages: ["language"],
  region: ["kurdish_region"],
  region_preferences: ["kurdish_region"],
  relationship_intent: ["relationship_intent", "looking_for"],
  relationship_status: ["relationship_status"],
  religion: ["religion"],
  religious_level: ["religious_level"],
  smoking: ["smoking"],
  traditional_dance: ["kurdish_dance"],
  tribe: ["tribe"],
  wants_children: ["wants_children"],
};

function toChoiceLabel(value: string) {
  return value.replace(/_/g, " ").replace(/\b\w/g, (match) => match.toUpperCase());
}

function getStaticEditableChoiceOptions(field: string): EditableChoiceOption[] {
  return (editableFieldChoices[field] ?? []).map((value) => ({ value, label: toChoiceLabel(value) }));
}

function buildEditableChoiceMap(masterData: MasterDataRows): EditableChoiceMap {
  const profileOptions = masterData.profile_options ?? [];
  const optionsByGroup = new Map<string, EditableChoiceOption[]>();

  for (const row of profileOptions) {
    if (row.active === false) continue;
    const groupSlug = stringValue(row.group_slug);
    const value = stringValue(row.value);
    if (!groupSlug || !value) continue;
    const label = stringValue(row.label) || toChoiceLabel(value);
    const current = optionsByGroup.get(groupSlug) ?? [];
    current.push({ value, label });
    optionsByGroup.set(groupSlug, current);
  }

  const choices: EditableChoiceMap = {};
  for (const [field, groupSlugs] of Object.entries(editableFieldProfileOptionGroups)) {
    const deduped = new Map<string, EditableChoiceOption>();
    for (const groupSlug of groupSlugs) {
      for (const option of optionsByGroup.get(groupSlug) ?? []) {
        deduped.set(option.value, option);
      }
    }
    const fieldChoices = Array.from(deduped.values());
    if (fieldChoices.length) choices[field] = fieldChoices;
  }

  for (const field of Object.keys(editableFieldChoices)) {
    if (!choices[field]?.length) choices[field] = getStaticEditableChoiceOptions(field);
  }

  return choices;
}

const editableArrayFields = new Set([
  "culture_interests",
  "dealbreakers",
  "dialects",
  "favorite_kurdish_food",
  "favorite_kurdish_music",
  "gender_preferences",
  "green_flags",
  "hashtags",
  "interests",
  "kurdish_heroes",
  "kurdish_values",
  "lifestyle_interests",
  "occupation",
  "other_languages",
  "region_preferences",
  "subcategories",
  "tags",
  "traditional_dance",
]);

const editableNumberFields = new Set([
  "age_max",
  "age_min",
  "capacity",
  "distance_km",
  "height_cm",
  "latitude",
  "longitude",
  "max_age",
  "max_distance_km",
  "min_age",
  "rating",
  "sort_order",
]);

const editableBooleanFields = new Set([
  "family_oriented",
  "face_required",
  "is_anonymous",
  "is_best_answer",
  "is_primary",
  "online_only",
  "verified_only",
  "with_photos_only",
]);

const editableTextareaFields = new Set([
  "about",
  "bio",
  "body",
  "connection_to_homeland",
  "description",
  "details",
  "privacy_preferences",
  "notification_preferences",
]);

const masterDataTableConfigs = [
  {
    table: "profile_option_groups",
    label: "Profile option groups",
    description: "Groups used to split interests, dating, culture, tribe, travel, work, and other onboarding/profile choices.",
    displayField: "label",
    orderBy: "sort_order",
    fields: ["slug", "label", "description", "sort_order", "active", "metadata"],
  },
  {
    table: "profile_options",
    label: "Profile options",
    description: "Selectable profile/onboarding values. Keep each value in the correct group_slug instead of mixing interests, dating filters, tribe, travel, and culture.",
    displayField: "label",
    orderBy: "sort_order",
    fields: ["group_slug", "value", "label", "keywords", "sort_order", "active", "metadata"],
  },
  {
    table: "service_category_options",
    label: "Service categories",
    description: "Marketplace service categories and subcategories used by service provider flows.",
    displayField: "label",
    orderBy: "sort_order",
    fields: ["parent_slug", "slug", "label", "audience", "icon", "sort_order", "active", "metadata"],
  },
  {
    table: "event_categories",
    label: "Event categories",
    description: "Kurdish event category choices used by event creation and moderation.",
    displayField: "label",
    orderBy: "sort_order",
    fields: ["slug", "label", "sort_order", "active", "metadata"],
  },
  {
    table: "question_categories",
    label: "Question categories",
    description: "Community question category choices.",
    displayField: "label",
    orderBy: "sort_order",
    fields: ["slug", "label", "sort_order", "active", "metadata"],
  },
  {
    table: "report_categories",
    label: "Report categories",
    description: "Safety report categories and default severity labels.",
    displayField: "label",
    orderBy: "sort_order",
    fields: ["slug", "label", "severity", "sort_order", "active", "metadata"],
  },
  {
    table: "safety_content_pages",
    label: "Safety content",
    description: "Safety center pages and guidance shown to users.",
    displayField: "title",
    orderBy: "sort_order",
    fields: ["slug", "title", "body", "locale", "active", "sort_order", "metadata"],
  },
  {
    table: "membership_plans",
    label: "Membership plans",
    description: "Membership plan copy, price labels, visible features, and limits. Payment provider wiring remains separate.",
    displayField: "name",
    orderBy: "sort_order",
    fields: ["slug", "name", "description", "price_label", "features", "limits", "active", "sort_order", "metadata"],
  },
  {
    table: "feature_flags",
    label: "Feature flags",
    description: "Operational feature flags visible to admin. Only enabled/audience/copy metadata is editable here.",
    displayField: "label",
    orderBy: "key",
    fields: ["key", "label", "description", "enabled", "audience", "metadata"],
  },
  {
    table: "app_content_blocks",
    label: "App content blocks",
    description: "Configurable product copy blocks for app surfaces.",
    displayField: "title",
    orderBy: "sort_order",
    fields: ["slug", "area", "title", "body", "image_key", "cta_label", "cta_target", "locale", "active", "sort_order", "metadata"],
  },
] as const;

type MasterDataTableKey = typeof masterDataTableConfigs[number]["table"];
type MasterDataRows = Record<MasterDataTableKey, AdminJsonRow[]>;
type MasterDataConfig = typeof masterDataTableConfigs[number];

const emptyMasterDataRows = Object.fromEntries(masterDataTableConfigs.map((config) => [config.table, []])) as unknown as MasterDataRows;

type SyntheticCleanupResult = {
  batch_id?: string;
  status?: string;
  created_count?: number;
  error_count?: number;
  hidden_count?: number;
  users?: Array<{ user_id: string; email: string; display_name: string }>;
  errors?: Array<{ index: number; message: string }>;
};

type PushHealthRow = AdminJsonRow & {
  id: string;
  notification_id: string | null;
  user_id: string | null;
  user_display_name: string | null;
  user_email: string | null;
  status: string | null;
  attempt_count: number | null;
  accepted_count: number | null;
  delivered_count: number | null;
  failed_count: number | null;
  pending_receipt_count: number | null;
  latest_error_code: string | null;
  latest_error_message: string | null;
  created_at: string | null;
  updated_at: string | null;
};

async function getAdminFunctionErrorMessage(error: unknown, fallback: string) {
  const context = (error as { context?: unknown } | null)?.context;
  const response = context && typeof context === "object" && "json" in context ? context as Response : null;

  if (response) {
    try {
      const body = await response.clone().json() as {
        message?: string;
        data?: { errors?: Array<{ index?: number; message?: string }> };
      };
      const details = body.data?.errors
        ?.map((item) => `#${typeof item.index === "number" ? item.index + 1 : "?"}: ${item.message}`)
        .filter(Boolean)
        .join(" | ");
      return [body.message, details].filter(Boolean).join(" ");
    } catch {
      // Keep the SDK-provided message below when the response body is not JSON.
    }
  }

  return error instanceof Error ? error.message : fallback;
}

type ProfilePhotoDetailRow = {
  id: string;
  storage_path: string | null;
  external_url?: string | null;
  sort_order: number | null;
  is_primary: boolean | null;
  status: string | null;
  created_at: string | null;
  public_url: string;
};

type VerificationDetailData = {
  verification: AdminJsonRow | null;
  user: AdminJsonRow | null;
  selfie: (AdminJsonRow & { public_url?: string | null }) | null;
  profilePhotos: ProfilePhotoDetailRow[];
  reports: AdminJsonRow[];
  blocks: AdminJsonRow[];
  moderationEvents: ModerationEventRow[];
  relatedActions: AdminActionRow[];
  errors: string[];
};

type UserDetailData = {
  profile: AdminJsonRow | null;
  completionReport: AdminJsonRow | null;
  location: AdminJsonRow | null;
  culture: AdminJsonRow | null;
  dating: AdminJsonRow | null;
  settings: AdminJsonRow | null;
  photos: ProfilePhotoDetailRow[];
  verifications: AdminJsonRow[];
  reports: AdminJsonRow[];
  blocks: AdminJsonRow[];
  memberships: AdminJsonRow[];
  payments: PaymentRow[];
  services: ServiceProviderRow[];
  actions: AdminActionRow[];
  posts: AdminJsonRow[];
  stories: AdminJsonRow[];
  datingActions: AdminJsonRow[];
  matches: AdminJsonRow[];
  messageRequests: AdminJsonRow[];
  sentMessages: AdminJsonRow[];
  savedItems: AdminJsonRow[];
  follows: AdminJsonRow[];
  connections: AdminJsonRow[];
  notifications: AdminJsonRow[];
  serviceContacts: AdminJsonRow[];
  deletionRequests: AdminJsonRow[];
  legalConsents: AdminJsonRow[];
  errors: string[];
};

type ReportDetailData = {
  report: AdminJsonRow | null;
  reporter: AdminJsonRow | null;
  targetUser: AdminJsonRow | null;
  targetSnapshot: AdminJsonRow | null;
  targetContext: AdminJsonRow | null;
  evidence: AdminJsonRow[];
  moderationEvents: ModerationEventRow[];
  relatedActions: AdminActionRow[];
  errors: string[];
};

type ServiceDetailData = {
  provider: AdminJsonRow | null;
  owner: AdminJsonRow | null;
  services: AdminJsonRow[];
  offerings: AdminJsonRow[];
  listings: AdminJsonRow[];
  gallery: AdminJsonRow[];
  reviews: AdminJsonRow[];
  contacts: AdminJsonRow[];
  payments: PaymentRow[];
  moderationEvents: ModerationEventRow[];
  relatedActions: AdminActionRow[];
  errors: string[];
};

type PaymentDetailData = {
  payment: AdminJsonRow | null;
  user: AdminJsonRow | null;
  membership: AdminJsonRow | null;
  entitlements: AdminJsonRow[];
  receipts: AdminJsonRow[];
  listings: AdminJsonRow[];
  events: AdminJsonRow[];
  relatedActions: AdminActionRow[];
  errors: string[];
};

type EventDetailData = {
  event: AdminJsonRow | null;
  organizer: AdminJsonRow | null;
  rsvps: AdminJsonRow[];
  reports: AdminJsonRow[];
  moderationEvents: ModerationEventRow[];
  relatedActions: AdminActionRow[];
  errors: string[];
};

type QuestionDetailData = {
  question: AdminJsonRow | null;
  author: AdminJsonRow | null;
  answers: AdminJsonRow[];
  reports: AdminJsonRow[];
  moderationEvents: ModerationEventRow[];
  relatedActions: AdminActionRow[];
  errors: string[];
};

type PostDetailData = {
  post: AdminJsonRow | null;
  author: AdminJsonRow | null;
  media: AdminJsonRow[];
  comments: AdminJsonRow[];
  reactions: AdminJsonRow[];
  commentReactions: AdminJsonRow[];
  reports: AdminJsonRow[];
  moderationEvents: ModerationEventRow[];
  relatedActions: AdminActionRow[];
  errors: string[];
};

type StoryDetailData = {
  story: AdminJsonRow | null;
  author: AdminJsonRow | null;
  media: AdminJsonRow | null;
  views: AdminJsonRow[];
  reactions: AdminJsonRow[];
  reports: AdminJsonRow[];
  moderationEvents: ModerationEventRow[];
  relatedActions: AdminActionRow[];
  errors: string[];
};

export type AdminData = {
  counts: CountCard[];
  productionReadiness: ProductionReadinessItem[];
  realTesterRequirements: RealTesterRequirement[];
  realTesterRequirementsError: string | null;
  syntheticPhotoPoolStatus: SyntheticPhotoPoolStatus | null;
  sectionTotals: Record<string, SectionTotalSummary | undefined>;
  dashboardStats: AdminDashboardStats;
  cases: CaseCenterRow[];
  safetyRows: SafetyRow[];
  reportCategories: ReportCategoryRow[];
  reports: ReportRow[];
  verifications: VerificationRow[];
  users: UserRow[];
  betaInvites: AdminJsonRow[];
  syntheticUsers: SyntheticUserRow[];
  serviceProviders: ServiceProviderRow[];
  payments: PaymentRow[];
  paidUsers: PaidUserRow[];
  membershipPlans: MembershipPlanRow[];
  paymentHealth: PaymentHealthRow[];
  pushHealth: PushHealthRow[];
  events: EventRow[];
  questions: QuestionRow[];
  posts: PostRow[];
  stories: StoryRow[];
  actions: AdminActionRow[];
  masterData: MasterDataRows;
  masterDataErrors: string[];
  opsChecks: OpsCheck[];
};

export type AdminSectionKey =
  | "dashboard"
  | "launch-center"
  | "release-settings"
  | "case-center"
  | "safety"
  | "reports"
  | "photo-verification"
  | "users"
  | "roles"
  | "beta-invites"
  | "synthetic-users"
  | "services"
  | "paid-users"
  | "membership-plans"
  | "payment-health"
  | "push-health"
  | "posts"
  | "stories"
  | "events"
  | "questions"
  | "payments"
  | "master-data"
  | "audit"
  | "ops-status";

type MenuGroup = {
  title: string;
  items: { key: AdminSectionKey; label: string }[];
};

const emptyAdminData: AdminData = {
  counts: [],
  productionReadiness: [],
  realTesterRequirements: [],
  realTesterRequirementsError: null,
  syntheticPhotoPoolStatus: null,
  sectionTotals: {},
  dashboardStats: {
    geography: { rows: [], sampledProfiles: 0, totalProfiles: null, limit: 500 },
    summary: [],
    userGrowth: [],
    profileStatus: [],
    syntheticStatus: [],
    locationDistribution: [],
    ageDistribution: [],
    photoStatus: [],
    reportStatus: [],
    paymentStatus: [],
    errors: [],
  },
  cases: [],
  safetyRows: [],
  reportCategories: [],
  reports: [],
  verifications: [],
  users: [],
  betaInvites: [],
  syntheticUsers: [],
  serviceProviders: [],
  payments: [],
  paidUsers: [],
  membershipPlans: [],
  paymentHealth: [],
  pushHealth: [],
  events: [],
  questions: [],
  posts: [],
  stories: [],
  actions: [],
  masterData: emptyMasterDataRows,
  masterDataErrors: [],
  opsChecks: [],
};

const menuGroups: MenuGroup[] = [
  { title: "Command", items: [{ key: "dashboard", label: "Action Center" }, { key: "launch-center", label: "Launch Center" }, { key: "release-settings", label: "Release Settings" }, { key: "case-center", label: "Case Center" }] },
  {
    title: "People",
    items: [
      { key: "users", label: "Users" },
      { key: "roles", label: "Roles & Access" },
      { key: "beta-invites", label: "Real Tester Round" },
      { key: "photo-verification", label: "Photo Verification" },
    ],
  },
  {
    title: "Content Moderation",
    items: [
      { key: "reports", label: "Report Queue" },
      { key: "safety", label: "Safety Enforcement" },
      { key: "posts", label: "Posts" },
      { key: "stories", label: "Stories" },
      { key: "events", label: "Events" },
      { key: "questions", label: "Questions" },
    ],
  },
  {
    title: "Marketplace",
    items: [
      { key: "services", label: "Service Review" },
      { key: "payments", label: "Payments" },
      { key: "paid-users", label: "Paid Users" },
      { key: "membership-plans", label: "Membership Plans" },
      { key: "payment-health", label: "Payment Health" },
    ],
  },
  {
    title: "System",
    items: [
      { key: "master-data", label: "Master Data" },
      { key: "push-health", label: "Push Health" },
      { key: "ops-status", label: "Ops Status" },
      { key: "audit", label: "Audit Log" },
    ],
  },
];

const sectionDescriptions: Record<AdminSectionKey, string> = {
  dashboard: "Daily command center for open reports, verification, users, services, payments, and system state.",
  "launch-center": "Prioritized now, next, and later launch plan with admin actions, guided steps, deadlines, completion criteria, and audited evidence.",
  "release-settings": "Release identity, integration metadata, public URLs, language scope and signed build references for the connected project.",
  "case-center": "Unified production inbox built only from real reports, verification, service, content, and payment-health rows.",
  safety: "Review safety enforcement rows. Blocks, profile hides, and post hides can be deactivated/restored when the soft-delete schema is available.",
  reports: "Moderate reported users and content with audited Edge Function actions.",
  posts: "Moderate public feed posts from the real posts table.",
  stories: "Moderate story uploads from the real stories table.",
  "photo-verification": "Review selfie/profile verification requests. Photo history is shown when schema/data is available.",
  users: "Inspect user state, profile completion, verification status, and safe account actions.",
  roles: "Review administrative access and securely assign member, provider, organizer, admin, or super-admin roles with an audit reason.",
  "beta-invites": "Guide registered real people through the final 10-person launch test and document genuine results.",
  "synthetic-users": "Inspect legacy synthetic user metadata for cleanup only. New synthetic creation is disabled in production.",
  services: "Review Kurdish service providers and marketplace approval state.",
  "paid-users": "Read real membership rows and their visible payment history. No auth-admin actions are exposed here.",
  "membership-plans": "View configured membership plans from Supabase. Plan editing is available through Master Data so all changes stay audited.",
  "payment-health": "Read-only production checks for visible payment rows, events, memberships, and service listing guards.",
  "push-health": "Read-only Expo queue, ticket, receipt, retry, invalid-device, and dead-letter state. Delivery activation remains outside this screen.",
  events: "Moderate Kurdish events from the real events table. Organizer details open from the user drawer.",
  questions: "Moderate community questions from the real questions table. Author details open from the user drawer.",
  payments: "Read payment and membership transaction status. Provider actions stay unavailable until audited Edge Functions are configured.",
  "master-data": "Edit whitelisted product configuration tables through the audited master-data Edge Function.",
  audit: "Admin action log from Supabase. Empty state means no audited actions are visible to this session.",
  "ops-status": "Schema-first production status for Supabase, RLS, storage, functions, and mobile dependencies.",
};

function formatDate(value: string | null) {
  if (!value) return "No date";
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function formatMoney(row: PaymentRow) {
  if (!row.amount_cents || !row.currency) return "No amount";
  return `${(row.amount_cents / 100).toFixed(2)} ${row.currency.toUpperCase()}`;
}

function getMasterDataConfig(table: MasterDataTableKey): MasterDataConfig {
  return masterDataTableConfigs.find((config) => config.table === table) ?? masterDataTableConfigs[0];
}

function isMasterDataTableKey(value: string): value is MasterDataTableKey {
  return masterDataTableConfigs.some((config) => config.table === value);
}

function buildMasterDataDraft(table: MasterDataTableKey, row?: AdminJsonRow) {
  const config = getMasterDataConfig(table);
  const draft = Object.fromEntries(config.fields.map((field) => [field, row ? row[field] ?? null : defaultMasterDataValue(field)]));
  return JSON.stringify(draft, null, 2);
}

function defaultMasterDataValue(field: string) {
  if (field === "active" || field === "enabled") return true;
  if (field === "sort_order") return 0;
  if (field === "features" || field === "keywords") return [];
  if (field === "metadata" || field === "limits") return {};
  return "";
}

const ADMIN_DASHBOARD_SAMPLE_LIMIT = 500;
const ADMIN_DASHBOARD_PHOTO_SAMPLE_LIMIT = 450;
const ADMIN_DASHBOARD_LOAD_TIMEOUT_MS = 25000;
const ADMIN_STORAGE_URL_TIMEOUT_MS = 3500;
const ADMIN_USER_LIST_LIMIT = 100;
const ADMIN_SECTION_PREVIEW_LIMIT = 5;
const ADMIN_USER_PAGE_SIZE = 100;

function currentAdminPasswordRecoveryUrl() {
  return resolveAdminPasswordRecoveryUrl(
    process.env.NEXT_PUBLIC_ADMIN_PASSWORD_RECOVERY_URL,
    window.location.origin,
  );
}

function replaceAdminRecoveryLocation(keepRecoveryMode = false) {
  if (!isAdminPasswordRecoveryUrl(window.location.href)) return;
  window.history.replaceState(
    window.history.state,
    "",
    cleanAdminPasswordRecoveryRoute(window.location.href, keepRecoveryMode),
  );
}

function withAdminLoadTimeout<T>(promise: Promise<T>): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error("Admin data request timed out. Refresh again; Supabase may be slow or unavailable."));
    }, ADMIN_DASHBOARD_LOAD_TIMEOUT_MS);
  });

  return Promise.race([promise, timeout]).finally(() => {
    if (timeoutId) clearTimeout(timeoutId);
  });
}

async function countRows(client: AdminSupabaseClient, table: string, countColumn: string, hint: string, filter?: (query: any) => any): Promise<CountCard> {
  let query = client.from(table).select(countColumn, { count: "exact", head: true });
  if (filter) query = filter(query);
  const { count, error } = await query;
  return { label: hint, value: error ? null : count ?? 0, hint: error ? error.message : "Live Supabase count" };
}

async function countProfiles(client: AdminSupabaseClient, filter?: (query: any) => any): Promise<{ count: number | null; error: string | null }> {
  let query = client.from("profiles").select("user_id", { count: "exact", head: true });
  if (filter) query = filter(query);
  const { count, error } = await query;
  return { count: error ? null : count ?? 0, error: error?.message ?? null };
}

async function fetchHumanLaunchProfileSummary(client: AdminSupabaseClient): Promise<{
  profiles: CountCard;
  photos: CountCard;
}> {
  const { data, error } = await client.rpc("admin_human_launch_profile_summary").maybeSingle();
  if (error) {
    return {
      profiles: { label: "Real active profiles", value: null, hint: error.message },
      photos: { label: "Approved profile photos", value: null, hint: error.message },
    };
  }
  const row = (data ?? {}) as Record<string, unknown>;
  return {
    profiles: {
      label: "Real active profiles",
      value: numberValue(row.launch_ready_profiles, 0),
      hint: "Live Supabase count",
    },
    photos: {
      label: "Approved profile photos",
      value: numberValue(row.launch_ready_profiles_with_approved_photo, 0),
      hint: "Live Supabase count",
    },
  };
}

function productionReadinessItem(count: CountCard, target: number, hint: string, actionSection?: AdminSectionKey, actionLabel?: string): ProductionReadinessItem {
  return {
    label: count.label,
    value: count.value,
    target,
    status: count.value === null ? "verify" : count.value >= target ? "ready" : "missing",
    hint: count.value === null ? count.hint : hint,
    nextAction: getProductionReadinessNextAction(count.label),
    category: getProductionReadinessCategory(count.label),
    actionSection,
    actionLabel,
  };
}

function getProductionReadinessCategory(label: string): ProductionReadinessCategory {
  if (["Beta invites", "Real active profiles", "Approved profile photos"].includes(label)) return "Real users";
  if (["Dating actions", "Active matches", "Conversations", "Messages", "Pending message requests", "Notifications"].includes(label)) return "Dating & chat";
  if (["Approved posts", "Approved comments", "Post reactions", "Active stories", "Approved questions", "Approved answers"].includes(label)) return "Community content";
  if (["Upcoming events", "Event RSVPs", "Approved service providers", "Approved services", "Live service listings", "Service contacts", "Approved service reviews"].includes(label)) return "Events & services";
  if (["Enabled push devices", "Admin audit actions"].includes(label)) return "Native & audit";
  return "Configuration";
}

const HUMAN_LAUNCH_READINESS_LABELS = new Set([
  "Real active profiles",
  "Approved profile photos",
  "Dating actions",
  "Active matches",
  "Conversations",
  "Messages",
  "Pending message requests",
  "Approved posts",
  "Approved comments",
  "Post reactions",
  "Active stories",
  "Approved questions",
  "Approved answers",
  "Upcoming events",
  "Event RSVPs",
  "Approved service providers",
  "Approved services",
  "Live service listings",
  "Service contacts",
  "Approved service reviews",
  "Notifications",
  "Enabled push devices",
]);

function getReadinessWorkType(item: ProductionReadinessItem) {
  if (item.status === "ready") return "complete";
  return HUMAN_LAUNCH_READINESS_LABELS.has(item.label) ? "real-user-flow" : "admin-config";
}

function getProductionReadinessNextAction(label: string) {
  const actions: Record<string, string> = {
    "Real active profiles": "Share the public registration link with consenting testers, have each complete onboarding to 70%+, then review profile status.",
    "Beta invites": "Historical closed-beta records only. Public registration no longer requires invitation codes.",
    "Approved profile photos": "Ask each tester to upload real device photos, then approve eligible photos in photo review.",
    "Dating actions": "Have testers swipe/like/pass from the app after their profiles are active and visible.",
    "Active matches": "Pair two consenting testers, have both like each other, then confirm the match appears.",
    "Conversations": "Open the matched conversation from the app after a real match exists.",
    "Messages": "Have a tester send one real QA message inside an approved test conversation.",
    "Pending message requests": "Have one tester message another eligible tester before they are matched.",
    "Approved posts": "Ask testers to create 5 real feed posts, then approve them through admin.",
    "Approved comments": "Have one tester comment on an approved post, then approve the comment.",
    "Post reactions": "Have a tester like/react to an approved post from the app.",
    "Active stories": "Have one tester publish a real story and approve it before it expires.",
    "Approved questions": "Have one tester ask a real community question, then approve it.",
    "Approved answers": "Have a second tester answer the approved question, then approve the answer.",
    "Upcoming events": "Create and approve one real future event with a real organizer account.",
    "Event RSVPs": "Have one tester RSVP to the approved event from the app.",
    "Approved service providers": "Have one real tester submit a service provider profile, then approve it.",
    "Approved services": "Publish one real service under the approved provider.",
    "Live service listings": "Activate the approved service listing so it is visible in the app.",
    "Service contacts": "Have one tester contact the real service provider from the service screen.",
    "Approved service reviews": "After a real service contact, have a tester leave a review and approve it.",
    "Notifications": "Trigger a real app event that creates a notification, such as match, message, RSVP, comment, or service contact.",
    "Enabled push devices": "Install the native app on one real device, log in, and allow push notifications.",
    "Service categories": "Add or reactivate service categories in master data.",
    "Active profile option groups": "Keep onboarding option groups active so profiles can be completed without free-text gaps.",
    "Active profile options": "Keep enough active onboarding options for identity, culture, dating, and interest fields.",
    "Active service category options": "Add active service category options for listings and service discovery.",
    "Active event categories": "Add active event categories before testers create launch events.",
    "Active question categories": "Add active question categories before testers create Q&A content.",
    "Active report categories": "Keep report categories active so moderation can classify safety reports.",
    "Active safety pages": "Publish safety pages before real testers are invited.",
    "Active membership plans": "Keep at least the free plan active so real accounts can enter the app.",
    "Active app content blocks": "Publish required app content blocks for visible production screens.",
    "Settings policy/help blocks": "Publish the five settings policy/help blocks used by the settings screens.",
    "Admin audit actions": "Perform one audited admin action from the dashboard and confirm it is logged.",
  };
  return actions[label] ?? "Open the related section, inspect the rows behind this gate, and complete the missing real-data step.";
}

async function fetchProductionReadiness(client: AdminSupabaseClient): Promise<ProductionReadinessItem[]> {
  const now = new Date().toISOString();
  const humanProfiles = await fetchHumanLaunchProfileSummary(client);

  const readinessDefinitions: Array<{ count: Promise<CountCard> | CountCard; target: number; hint: string; actionSection?: AdminSectionKey; actionLabel?: string }> = [
    { count: humanProfiles.profiles, target: 10, hint: "Complete more launch-ready human profiles. Internal QA and synthetic accounts are excluded.", actionSection: "users", actionLabel: "Open users" },
    { count: humanProfiles.photos, target: 10, hint: "Approve real profile photos for launch-ready users.", actionSection: "photo-verification", actionLabel: "Open photo review" },
    { count: countRows(client, "dating_actions", "id", "Dating actions"), target: 1, hint: "Real users need swipe/like/pass activity.", actionSection: "users", actionLabel: "Open users" },
    { count: countRows(client, "matches", "id", "Active matches", (query) => query.is("unmatched_at", null)), target: 1, hint: "At least one mutual match should exist.", actionSection: "users", actionLabel: "Open users" },
    { count: countRows(client, "conversations", "id", "Conversations", (query) => query.is("deleted_at", null)), target: 1, hint: "At least one real conversation should exist.", actionSection: "users", actionLabel: "Open users" },
    { count: countRows(client, "messages", "id", "Messages", (query) => query.is("deleted_at", null)), target: 1, hint: "At least one real message should exist.", actionSection: "users", actionLabel: "Open users" },
    { count: countRows(client, "message_requests", "id", "Pending message requests", (query) => query.eq("status", "pending")), target: 1, hint: "Create at least one real pending message request.", actionSection: "users", actionLabel: "Open users" },
    { count: countRows(client, "posts", "id", "Approved posts", (query) => query.eq("status", "approved").is("deleted_at", null)), target: 5, hint: "Publish more real feed posts.", actionSection: "posts", actionLabel: "Open posts" },
    { count: countRows(client, "post_comments", "id", "Approved comments", (query) => query.eq("status", "approved").is("deleted_at", null)), target: 1, hint: "Add real comments to approved posts.", actionSection: "posts", actionLabel: "Open posts" },
    { count: countRows(client, "post_reactions", "post_id", "Post reactions"), target: 1, hint: "Add real post likes/reactions.", actionSection: "posts", actionLabel: "Open posts" },
    { count: countRows(client, "stories", "id", "Active stories", (query) => query.eq("status", "approved").gt("expires_at", now).is("deleted_at", null)), target: 1, hint: "Add one unexpired approved story.", actionSection: "stories", actionLabel: "Open stories" },
    { count: countRows(client, "questions", "id", "Approved questions", (query) => query.eq("status", "approved").is("deleted_at", null)), target: 1, hint: "Publish one real question.", actionSection: "questions", actionLabel: "Open questions" },
    { count: countRows(client, "answers", "id", "Approved answers", (query) => query.eq("status", "approved").is("deleted_at", null)), target: 1, hint: "Publish one real answer.", actionSection: "questions", actionLabel: "Open questions" },
    { count: countRows(client, "events", "id", "Upcoming events", (query) => query.eq("status", "approved").gt("starts_at", now).is("deleted_at", null)), target: 1, hint: "Publish one future approved event.", actionSection: "events", actionLabel: "Open events" },
    { count: countRows(client, "event_rsvps", "event_id", "Event RSVPs"), target: 1, hint: "Add at least one real event RSVP.", actionSection: "events", actionLabel: "Open events" },
    { count: countRows(client, "service_providers", "id", "Approved service providers", (query) => query.eq("status", "approved").is("deleted_at", null)), target: 1, hint: "Approve one real service provider.", actionSection: "services", actionLabel: "Open services" },
    { count: countRows(client, "services", "id", "Approved services", (query) => query.eq("status", "approved").is("deleted_at", null)), target: 1, hint: "Publish one real service.", actionSection: "services", actionLabel: "Open services" },
    { count: countRows(client, "service_listings", "id", "Live service listings", (query) => query.eq("status", "active")), target: 1, hint: "Activate one service listing.", actionSection: "services", actionLabel: "Open services" },
    { count: countRows(client, "service_contacts", "id", "Service contacts"), target: 1, hint: "Create at least one real service contact request.", actionSection: "services", actionLabel: "Open services" },
    { count: countRows(client, "service_reviews", "id", "Approved service reviews", (query) => query.eq("status", "approved").is("deleted_at", null)), target: 1, hint: "Approve one real service review.", actionSection: "services", actionLabel: "Open services" },
    { count: countRows(client, "notifications", "id", "Notifications", (query) => query.is("deleted_at", null)), target: 1, hint: "Trigger at least one real notification event.", actionSection: "users", actionLabel: "Open users" },
    { count: countRows(client, "push_devices", "id", "Enabled push devices", (query) => query.is("disabled_at", null)), target: 1, hint: "Register one native push device.", actionSection: "ops-status", actionLabel: "Open ops" },
    { count: countRows(client, "service_categories", "id", "Service categories"), target: 1, hint: "Keep service categories populated.", actionSection: "master-data", actionLabel: "Open master data" },
    { count: countRows(client, "profile_option_groups", "slug", "Active profile option groups", (query) => query.eq("active", true)), target: 10, hint: "Keep real profile option groups populated.", actionSection: "master-data", actionLabel: "Open master data" },
    { count: countRows(client, "profile_options", "id", "Active profile options", (query) => query.eq("active", true)), target: 50, hint: "Keep real profile/onboarding options populated.", actionSection: "master-data", actionLabel: "Open master data" },
    { count: countRows(client, "service_category_options", "id", "Active service category options", (query) => query.eq("active", true)), target: 1, hint: "Keep active service category options populated.", actionSection: "master-data", actionLabel: "Open master data" },
    { count: countRows(client, "event_categories", "id", "Active event categories", (query) => query.eq("active", true)), target: 1, hint: "Keep active event categories populated.", actionSection: "master-data", actionLabel: "Open master data" },
    { count: countRows(client, "question_categories", "id", "Active question categories", (query) => query.eq("active", true)), target: 1, hint: "Keep active question categories populated.", actionSection: "master-data", actionLabel: "Open master data" },
    { count: countRows(client, "report_categories", "id", "Active report categories", (query) => query.eq("active", true)), target: 1, hint: "Keep active report categories populated.", actionSection: "safety", actionLabel: "Open safety" },
    { count: countRows(client, "safety_content_pages", "id", "Active safety pages", (query) => query.eq("active", true)), target: 1, hint: "Keep active safety content pages populated.", actionSection: "safety", actionLabel: "Open safety" },
    { count: countRows(client, "membership_plans", "id", "Active membership plans", (query) => query.eq("active", true)), target: 1, hint: "Keep at least the free membership plan active.", actionSection: "membership-plans", actionLabel: "Open plans" },
    { count: countRows(client, "app_content_blocks", "id", "Active app content blocks", (query) => query.eq("active", true)), target: 1, hint: "Keep app content blocks populated.", actionSection: "master-data", actionLabel: "Open master data" },
    { count: countRows(client, "app_content_blocks", "id", "Settings policy/help blocks", (query) => query.eq("active", true).in("area", ["settings-help", "settings-guidelines", "settings-privacy", "settings-terms", "settings-legal"])), target: 5, hint: "Publish settings-help, settings-guidelines, settings-privacy, settings-terms, and settings-legal content blocks.", actionSection: "master-data", actionLabel: "Open master data" },
    { count: countRows(client, "admin_actions", "id", "Admin audit actions"), target: 1, hint: "Keep admin audit logging populated.", actionSection: "audit", actionLabel: "Open audit" },
  ];

  const counts = await Promise.all(readinessDefinitions.map((item) => item.count));
  return readinessDefinitions.map((item, index) => productionReadinessItem(counts[index], item.target, item.hint, item.actionSection, item.actionLabel));
}

async function fetchSyntheticPhotoPoolStatus(client: AdminSupabaseClient): Promise<SyntheticPhotoPoolStatus | null> {
  const { data, error } = await client.rpc("admin_synthetic_photo_pool_status", {
    requested_photos_per_profile: 4,
  });
  if (error) {
    return {
      synthetic_profiles: null,
      photos_per_profile: 4,
      required_assignments: null,
      available_pool_photos: null,
      total_pool_capacity: null,
      current_assignments: null,
      assigned_profiles: null,
      synthetic_external_profile_photo_rows: null,
      real_profile_photo_rows_using_legacy_synthetic: null,
      real_media_asset_rows_using_legacy_synthetic: null,
      old_synthetic_storage_files: null,
      old_synthetic_storage_bytes: null,
      ready_for_assign_sync: null,
      ready_for_legacy_cleanup: null,
      error: error.message,
    };
  }
  const row = Array.isArray(data) ? data[0] : data;
  return row ? (row as SyntheticPhotoPoolStatus) : null;
}

async function fetchAdminUsersPage(client: AdminSupabaseClient, offset: number, limit = ADMIN_USER_PAGE_SIZE): Promise<UserRow[]> {
  const result = await searchAdminUsers(client, "", "all", "all", offset, limit);
  return result.rows;
}

function normalizeAdminProfileSearchTerm(value: string) {
  return value.trim().replace(/[%,()]/g, " ").replace(/\s+/g, " ").slice(0, 80);
}

async function searchAdminUsers(
  client: AdminSupabaseClient,
  search: string,
  statusFilter: string,
  typeFilter: string,
  offset: number,
  limit = ADMIN_USER_PAGE_SIZE,
): Promise<{ rows: UserRow[]; total: number | null }> {
  const term = normalizeAdminProfileSearchTerm(search);
  const { data, error } = await client.rpc("admin_search_profiles", {
    search_term: term.length >= 2 ? term : null,
    status_filter: statusFilter === "all" ? null : statusFilter,
    role_filter: typeFilter === "all" ? null : typeFilter,
    row_offset: offset,
    row_limit: limit,
  });
  if (error) throw error;
  if (!data || !Array.isArray(data.rows) || !Number.isSafeInteger(data.total) || data.total < 0) {
    throw new Error("Invalid admin profile search response.");
  }
  return { rows: data.rows as UserRow[], total: data.total };
}

async function fetchSyntheticUsersPage(
  client: AdminSupabaseClient,
  offset: number,
  limit = ADMIN_USER_PAGE_SIZE,
  search = "",
  statusFilter = "all",
  sourceFilter = "all",
): Promise<{ rows: SyntheticUserRow[]; total: number | null; error: string | null; usedFallback: boolean }> {
  const searchTerm = normalizeAdminProfileSearchTerm(search);
  const { data, error } = await client.rpc("synthetic_user_readiness_search", {
    search_term: searchTerm.length >= 2 ? searchTerm : null,
    status_filter: statusFilter === "all" ? null : statusFilter,
    source_filter: sourceFilter === "all" ? null : sourceFilter,
    page_offset: offset,
    page_limit: limit,
  });

  if (!error) {
    const rows = (data ?? []) as SyntheticUserRow[];
    return {
      rows,
      total: rows.length ? numberValue(rows[0]?.total_count, rows.length) : 0,
      error: null,
      usedFallback: false,
    };
  }

  const canUseFallback = offset === 0 && searchTerm.length < 2 && statusFilter === "all" && sourceFilter === "all";
  if (!canUseFallback) {
    return { rows: [], total: null, error: error.message, usedFallback: false };
  }

  const fallback = await client.rpc("synthetic_user_readiness_report");
  if (fallback.error) {
    return { rows: [], total: null, error: `${error.message} | fallback: ${fallback.error.message}`, usedFallback: true };
  }

  const fallbackRows = ((fallback.data ?? []) as SyntheticUserRow[]).slice(0, limit);
  return {
    rows: fallbackRows,
    total: ((fallback.data ?? []) as SyntheticUserRow[]).length,
    error: error.message,
    usedFallback: true,
  };
}

async function getAdminStorageUrl(client: AdminSupabaseClient, bucket: string, storagePath: string) {
  if (!bucket || !storagePath) return "";
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  try {
    const signed = await Promise.race([
      client.storage.from(bucket).createSignedUrl(storagePath, 60 * 60),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error("Storage preview timed out.")), ADMIN_STORAGE_URL_TIMEOUT_MS);
      }),
    ]);
    return signed.data?.signedUrl || "";
  } catch {
    return "";
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

function safeExternalMediaUrl(url: unknown) {
  return typeof url === "string" && /^https:\/\//i.test(url.trim()) ? url.trim() : "";
}

const syntheticAvatarColors = [
  ["#C9362B", "#F2C84B"],
  ["#1F6A46", "#F2B705"],
  ["#2D6A8A", "#2F7D57"],
  ["#A92E2E", "#F2994A"],
  ["#0E7490", "#D7A700"],
  ["#1F7A8C", "#C9362B"],
];

function hashSyntheticSeed(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function createSyntheticProfilePhotoDataUrl(storagePath: string) {
  const fileName = storagePath.split("/").pop() ?? "KurdLove";
  const withoutExtension = fileName.replace(/\.[a-z0-9]+$/i, "");
  const namePart = withoutExtension.length > 37 ? withoutExtension.slice(37) : withoutExtension;
  const label = namePart.replace(/[-_.]+/g, " ").replace(/[^\w\s]/g, "").trim() || "KurdLove";
  const initials = label.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "KL";
  const [from, to] = syntheticAvatarColors[hashSyntheticSeed(storagePath) % syntheticAvatarColors.length] ?? syntheticAvatarColors[0];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800"><defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="800" height="800" fill="url(#g)"/><circle cx="400" cy="310" r="132" fill="rgba(255,255,255,0.82)"/><path d="M170 720c35-150 145-232 230-232s195 82 230 232" fill="rgba(255,255,255,0.82)"/><text x="400" y="422" font-family="Arial, sans-serif" font-size="118" font-weight="800" text-anchor="middle" fill="#1F2937">${initials}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

async function getAdminStoragePreviewUrl(client: AdminSupabaseClient, bucket: string, storagePath: string, externalUrl?: unknown) {
  const safeExternal = safeExternalMediaUrl(externalUrl);
  if (safeExternal) return safeExternal;
  if (bucket === "profile-photos" && storagePath.startsWith("synthetic/")) {
    return createSyntheticProfilePhotoDataUrl(storagePath);
  }
  if (!bucket || !storagePath) return "";
  return getAdminStorageUrl(client, bucket, storagePath);
}

async function fetchMasterDataRows(client: AdminSupabaseClient): Promise<{ rows: MasterDataRows; errors: string[] }> {
  const entries = await Promise.all(
    masterDataTableConfigs.map(async (config) => {
      const query = client
        .from(config.table)
        .select("*")
        .order(config.orderBy, { ascending: true })
        .limit(1000);
      const { data, error } = await query;
      return [config.table, error ? [] : (data as AdminJsonRow[]), error ? `${config.table}: ${error.message}` : ""] as const;
    }),
  );

  return {
    rows: Object.fromEntries(entries.map(([table, rows]) => [table, rows])) as MasterDataRows,
    errors: entries.map(([, , error]) => error).filter(Boolean),
  };
}

async function fetchModerationEvents(client: AdminSupabaseClient, targetType: string, targetId: string) {
  if (!targetType || !targetId) return { data: [] as ModerationEventRow[], error: null };
  return client
    .from("moderation_status_events")
    .select("id,target_type,target_id,previous_status,next_status,actor_id,reason,metadata,created_at")
    .eq("target_type", targetType)
    .eq("target_id", targetId)
    .order("created_at", { ascending: false })
    .limit(20);
}

async function fetchAdminData(client: AdminSupabaseClient): Promise<AdminData> {
  const pushHealthResult = await client
    .rpc("admin_push_delivery_health_rows", { row_limit: 100 });
  const pushHealth = pushHealthResult.error ? [] : ((pushHealthResult.data ?? []) as PushHealthRow[]);
  const [
    pendingReports,
    pendingVerifications,
    incompleteProfiles,
    activeProfiles,
    syntheticProfiles,
    pendingServices,
    pendingPayments,
    pendingPosts,
    pendingStories,
    pendingEvents,
    pendingQuestions,
    pendingAnswers,
    pendingServiceOfferings,
    pendingServiceReviews,
    publicGateViolations,
    syntheticGateViolations,
    activeBlockRelations,
    blocks,
    profileHides,
    postHides,
    reportCategories,
    reports,
    verifications,
    users,
    betaInvites,
    syntheticUsers,
    serviceProviders,
    payments,
    memberships,
    membershipPlans,
    paymentEvents,
    paymentListings,
    posts,
    stories,
    events,
    questions,
    pendingAnswerRows,
    pendingServiceOfferingRows,
    pendingServiceReviewRows,
    moderationStatusEvents,
    actions,
  ] = await Promise.all([
    countRows(client, "reports", "id", "Pending reports", (query) => query.eq("status", "pending")),
    countRows(client, "profile_verifications", "id", "Selfie reviews", (query) => query.eq("status", "pending")),
    countRows(client, "profiles", "user_id", "Incomplete users", (query) => query.eq("status", "incomplete")),
    countRows(client, "profiles", "user_id", "Active users", (query) => query.eq("status", "active")),
    countRows(client, "profiles", "user_id", "Synthetic users", (query) => query.eq("is_synthetic_user", true).is("deleted_at", null)),
    countRows(client, "service_providers", "id", "Service review", (query) => query.eq("status", "pending")),
    countRows(client, "payment_transactions", "id", "Pending payments", (query) => query.eq("status", "pending")),
    countRows(client, "posts", "id", "Pending posts", (query) => query.eq("status", "pending")),
    countRows(client, "stories", "id", "Pending stories", (query) => query.eq("status", "pending")),
    countRows(client, "events", "id", "Pending events", (query) => query.eq("status", "pending")),
    countRows(client, "questions", "id", "Pending questions", (query) => query.eq("status", "pending")),
    countRows(client, "answers", "id", "Pending answers", (query) => query.eq("status", "pending")),
    countRows(client, "service_offerings", "id", "Pending service offerings", (query) => query.eq("status", "pending")),
    countRows(client, "service_reviews", "id", "Pending service reviews", (query) => query.eq("status", "pending")),
    client
      .from("profiles")
      .select("user_id", { count: "exact", head: true })
      .eq("status", "active")
      .is("deleted_at", null)
      .or("profile_completed_at.is.null,completion_score.lt.70"),
    client
      .from("profiles")
      .select("user_id", { count: "exact", head: true })
      .eq("is_synthetic_user", true)
      .eq("status", "active")
      .is("deleted_at", null)
      .or("profile_completed_at.is.null,completion_score.lt.70"),
    client
      .from("blocks")
      .select("id", { count: "exact", head: true })
      .is("deleted_at", null),
    client
      .from("blocks")
      .select("id,blocker_id,blocked_id,reason,created_at,deleted_at")
      .order("created_at", { ascending: false })
      .limit(30),
    client
      .from("profile_hides")
      .select("viewer_id,hidden_user_id,created_at,deleted_at")
      .order("created_at", { ascending: false })
      .limit(30),
    client
      .from("post_hides")
      .select("post_id,user_id,created_at,deleted_at")
      .order("created_at", { ascending: false })
      .limit(30),
    client.from("report_categories").select("slug,label,severity,active,sort_order").eq("active", true).order("sort_order"),
    client
      .from("reports")
      .select("id,reporter_id,target_user_id,status,category,severity,target_type,target_id,reason,details,evidence_media_asset_ids,target_snapshot,created_at")
      .order("created_at", { ascending: false })
      .limit(8),
    client
      .from("profile_verifications")
      .select("id,user_id,selfie_media_asset_id,status,submitted_at,rejection_reason")
      .order("submitted_at", { ascending: false })
      .limit(8),
    client.rpc("admin_search_profiles", { row_offset: 0, row_limit: ADMIN_USER_LIST_LIMIT })
      .then((result) => ({ ...result, data: result.data?.rows ?? null })),
    client.rpc("beta_launch_status"),
    fetchSyntheticUsersPage(client, 0),
    client
      .from("service_providers")
      .select("id,owner_id,display_name,business_name,status,category,city,country,created_at")
      .order("created_at", { ascending: false })
      .limit(8),
    client
      .from("payment_transactions")
      .select("id,user_id,provider,provider_reference,purpose,status,amount_cents,currency,metadata,created_at,updated_at")
      .order("created_at", { ascending: false })
      .limit(20),
    client
      .from("memberships")
      .select("user_id,tier,status,provider,provider_customer_id,current_period_end,updated_at")
      .or("tier.neq.free,status.neq.inactive")
      .order("updated_at", { ascending: false })
      .limit(30),
    client
      .from("membership_plans")
      .select("id,slug,name,description,price_label,features,limits,active,sort_order,updated_at")
      .order("sort_order", { ascending: true })
      .limit(20),
    client
      .from("payment_events")
      .select("id,provider,provider_event_id,event_type,payload,processed_at,created_at")
      .order("created_at", { ascending: false })
      .limit(30),
    client
      .from("service_listings")
      .select("id,provider_id,listing_period,status,payment_transaction_id,activated_at,expires_at,created_at,updated_at")
      .order("created_at", { ascending: false })
      .limit(30),
    client
      .from("posts")
      .select("id,author_id,body,hashtags,status,visibility,mood,post_type,city,country,created_at")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(8),
    client
      .from("stories")
      .select("id,author_id,media_asset_id,caption,expires_at,status,created_at")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(8),
    client
      .from("events")
      .select("id,organizer_id,title,status,category,city,country,starts_at,visibility,cover_media_asset_id,cover_image_url,created_at")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(8),
    client
      .from("questions")
      .select("id,author_id,title,status,category,city,country,visibility,is_anonymous,created_at")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(8),
    client
      .from("answers")
      .select("id,question_id,author_id,body,status,created_at,deleted_at")
      .eq("status", "pending")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(12),
    client
      .from("service_offerings")
      .select("id,provider_id,service_id,name,description,price_label,duration_label,status,created_at,deleted_at")
      .eq("status", "pending")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(12),
    client
      .from("service_reviews")
      .select("id,service_id,reviewer_id,rating,body,status,created_at,deleted_at")
      .eq("status", "pending")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(12),
    client
      .from("moderation_status_events")
      .select("id,target_type,target_id,previous_status,next_status,created_at")
      .order("created_at", { ascending: false })
      .limit(8),
    client
      .from("admin_actions")
      .select("id,action,target_type,target_id,created_at")
      .order("created_at", { ascending: false })
      .limit(8),
  ]);

  const rawReports = reports.error ? [] : (reports.data as ReportRow[]);
  const rawPayments = payments.error ? [] : (payments.data as PaymentRow[]);
  const rawMemberships = memberships.error ? [] : (memberships.data as MembershipRow[]);
  const rawMembershipPlans = membershipPlans.error ? [] : (membershipPlans.data as MembershipPlanRow[]);
  const rawPaymentEvents = paymentEvents.error ? [] : (paymentEvents.data as PaymentEventRow[]);
  const rawPaymentListings = paymentListings.error ? [] : (paymentListings.data as ServiceListingPaymentRow[]);
  const membershipUserIds = Array.from(new Set(rawMemberships.map((row) => row.user_id).filter(Boolean)));
  const paymentUserIds = Array.from(new Set(rawPayments.map((row) => row.user_id).filter((value): value is string => Boolean(value))));
  const reportUserIds = Array.from(new Set(rawReports.flatMap((row) => [row.reporter_id, row.target_user_id]).filter((value): value is string => Boolean(value))));
  const rawVerifications = verifications.error ? [] : (verifications.data as VerificationRow[]);
  const verificationUserIds = Array.from(new Set(rawVerifications.map((row) => row.user_id).filter((value): value is string => Boolean(value))));
  const verificationMediaIds = Array.from(new Set(rawVerifications.map((row) => row.selfie_media_asset_id).filter((value): value is string => Boolean(value))));
  const rawServiceProviders = serviceProviders.error ? [] : (serviceProviders.data as ServiceProviderRow[]);
  const serviceOwnerIds = Array.from(new Set(rawServiceProviders.map((row) => row.owner_id).filter((value): value is string => Boolean(value))));
  const serviceProviderIds = rawServiceProviders.map((row) => row.id).filter(Boolean);
  const rawEvents = events.error ? [] : (events.data as EventRow[]);
  const eventOrganizerIds = Array.from(new Set(rawEvents.map((row) => row.organizer_id).filter((value): value is string => Boolean(value))));
  const rawQuestions = questions.error ? [] : (questions.data as QuestionRow[]);
  const questionAuthorIds = Array.from(new Set(rawQuestions.map((row) => row.author_id).filter((value): value is string => Boolean(value))));
  const rawPendingAnswers = pendingAnswerRows.error ? [] : ((pendingAnswerRows.data ?? []) as AdminJsonRow[]);
  const rawPendingServiceOfferings = pendingServiceOfferingRows.error ? [] : ((pendingServiceOfferingRows.data ?? []) as AdminJsonRow[]);
  const rawPendingServiceReviews = pendingServiceReviewRows.error ? [] : ((pendingServiceReviewRows.data ?? []) as AdminJsonRow[]);
  const pendingAnswerQuestionIds = Array.from(new Set(rawPendingAnswers.map((row) => stringValue(row.question_id)).filter(Boolean)));
  const pendingServiceIds = Array.from(new Set([
    ...rawPendingServiceOfferings.map((row) => stringValue(row.service_id)),
    ...rawPendingServiceReviews.map((row) => stringValue(row.service_id)),
  ].filter(Boolean)));
  const rawPosts = posts.error ? [] : (posts.data as PostRow[]);
  const postIds = rawPosts.map((row) => row.id).filter(Boolean);
  const postAuthorIds = Array.from(new Set(rawPosts.map((row) => row.author_id).filter((value): value is string => Boolean(value))));
  const rawStories = stories.error ? [] : (stories.data as StoryRow[]);
  const storyMediaIds = Array.from(new Set(rawStories.map((row) => row.media_asset_id).filter((value): value is string => Boolean(value))));
  const storyAuthorIds = Array.from(new Set(rawStories.map((row) => row.author_id).filter((value): value is string => Boolean(value))));
  const eventCoverMediaIds = Array.from(new Set(rawEvents.map((row) => row.cover_media_asset_id).filter((value): value is string => Boolean(value))));
  const contentMediaIds = Array.from(new Set([...storyMediaIds, ...eventCoverMediaIds]));
  const contentOwnerIds = Array.from(new Set([...eventOrganizerIds, ...questionAuthorIds, ...postAuthorIds, ...storyAuthorIds]));
  const rawSafetyRows = buildSafetyRows(
    blocks.error ? [] : (blocks.data as AdminJsonRow[]),
    profileHides.error ? [] : (profileHides.data as AdminJsonRow[]),
    postHides.error ? [] : (postHides.data as AdminJsonRow[]),
  );
  const safetyUserIds = Array.from(new Set(rawSafetyRows.flatMap((row) => [row.primary_user_id, row.secondary_user_id]).filter((value): value is string => Boolean(value))));
  const [reportProfiles, verificationProfiles, verificationMedia, serviceOwnerProfiles, serviceListings, serviceOfferings, pendingAnswerQuestions, pendingServicesForReview, contentOwnerProfiles, postMediaRows, contentMediaRows, membershipProfiles, paymentProfiles, safetyProfiles] = await Promise.all([
    fetchAdminProfiles(client, reportUserIds),
    fetchAdminProfiles(client, verificationUserIds),
    verificationMediaIds.length
      ? client
        .from("media_assets")
        .select("id,bucket,storage_path,external_url,status")
        .in("id", verificationMediaIds)
      : Promise.resolve({ data: [], error: null }),
    fetchAdminProfiles(client, serviceOwnerIds),
    serviceProviderIds.length
      ? client
        .from("service_listings")
        .select("provider_id,status")
        .in("provider_id", serviceProviderIds)
      : Promise.resolve({ data: [], error: null }),
    serviceProviderIds.length
      ? client
        .from("service_offerings")
        .select("provider_id,id,status")
        .in("provider_id", serviceProviderIds)
        .is("deleted_at", null)
      : Promise.resolve({ data: [], error: null }),
    pendingAnswerQuestionIds.length
      ? client
        .from("questions")
        .select("id,title,author_id,status")
        .in("id", pendingAnswerQuestionIds)
      : Promise.resolve({ data: [], error: null }),
    pendingServiceIds.length
      ? client
        .from("services")
        .select("id,provider_id,title,status")
        .in("id", pendingServiceIds)
        .is("deleted_at", null)
      : Promise.resolve({ data: [], error: null }),
    fetchAdminProfiles(client, contentOwnerIds),
    postIds.length
      ? client
        .from("post_media")
        .select("post_id,media_asset_id,storage_path,media_url,media_type,sort_order")
        .in("post_id", postIds)
        .is("deleted_at", null)
        .order("sort_order")
      : Promise.resolve({ data: [], error: null }),
    contentMediaIds.length
      ? client
        .from("media_assets")
        .select("id,bucket,storage_path,external_url,status")
        .in("id", contentMediaIds)
      : Promise.resolve({ data: [], error: null }),
    fetchAdminProfiles(client, membershipUserIds),
    fetchAdminProfiles(client, paymentUserIds),
    fetchAdminProfiles(client, safetyUserIds),
  ]);
  const reportProfileByUserId = new Map(((reportProfiles.data ?? []) as AdminJsonRow[]).map((row) => [String(row.user_id), row]));
  const enrichedReports = rawReports.map((row) => {
    const reporter = row.reporter_id ? reportProfileByUserId.get(row.reporter_id) : null;
    const target = row.target_user_id ? reportProfileByUserId.get(row.target_user_id) : null;

    return {
      ...row,
      evidence_count: Array.isArray(row.evidence_media_asset_ids) ? row.evidence_media_asset_ids.length : 0,
      reporter_display_name: stringValue(reporter?.display_name) || null,
      reporter_email: stringValue(reporter?.email) || null,
      target_display_name: stringValue(target?.display_name) || null,
      target_email: stringValue(target?.email) || null,
      target_status: stringValue(target?.status) || null,
    };
  });
  const verificationProfileByUserId = new Map(((verificationProfiles.data ?? []) as AdminJsonRow[]).map((row) => [String(row.user_id), row]));
  const verificationMediaById = new Map(((verificationMedia.data ?? []) as AdminJsonRow[]).map((row) => [String(row.id), row]));
  const verificationUrlEntries = await Promise.all(rawVerifications.map(async (row) => {
      const media = row.selfie_media_asset_id ? verificationMediaById.get(row.selfie_media_asset_id) : null;
      const bucket = stringValue(media?.bucket);
      const storagePath = stringValue(media?.storage_path);
      return [row.id, await getAdminStoragePreviewUrl(client, bucket, storagePath, media?.external_url)] as const;
    }));
  const verificationUrlById = new Map(verificationUrlEntries);
  const enrichedVerifications = rawVerifications.map((row) => {
    const profile = row.user_id ? verificationProfileByUserId.get(row.user_id) : null;
    const media = row.selfie_media_asset_id ? verificationMediaById.get(row.selfie_media_asset_id) : null;

    return {
      ...row,
      user_display_name: stringValue(profile?.display_name) || null,
      user_email: stringValue(profile?.email) || null,
      user_status: stringValue(profile?.status) || null,
      user_completion_score: numberValue(profile?.completion_score, 0),
      selfie_public_url: verificationUrlById.get(row.id) || null,
      selfie_status: stringValue(media?.status) || null,
    };
  });
  const serviceOwnerById = new Map(((serviceOwnerProfiles.data ?? []) as AdminJsonRow[]).map((row) => [String(row.user_id), row]));
  const serviceListingRows = (serviceListings.data ?? []) as AdminJsonRow[];
  const serviceOfferingRows = (serviceOfferings.data ?? []) as AdminJsonRow[];
  const enrichedServiceProviders = rawServiceProviders.map((row) => {
    const owner = row.owner_id ? serviceOwnerById.get(row.owner_id) : null;
    const listingStatuses = serviceListingRows
      .filter((listing) => listing.provider_id === row.id)
      .map((listing) => stringValue(listing.status))
      .filter(Boolean);
    const offeringCount = serviceOfferingRows.filter((offering) => offering.provider_id === row.id).length;

    return {
      ...row,
      owner_display_name: stringValue(owner?.display_name) || null,
      owner_email: stringValue(owner?.email) || null,
      listing_statuses: Array.from(new Set(listingStatuses)),
      offering_count: offeringCount,
    };
  });
  const contentOwnerById = new Map(((contentOwnerProfiles.data ?? []) as AdminJsonRow[]).map((row) => [String(row.user_id), row]));
  const contentMediaById = new Map(((contentMediaRows.data ?? []) as AdminJsonRow[]).map((row) => [String(row.id), row]));
  const postMediaByPostId = new Map<string, AdminJsonRow>();
  ((postMediaRows.data ?? []) as AdminJsonRow[]).forEach((media) => {
    const postId = stringValue(media.post_id);
    if (postId && !postMediaByPostId.has(postId)) postMediaByPostId.set(postId, media);
  });
  const postPreviewEntries = await Promise.all(rawPosts.map(async (row) => {
    const media = postMediaByPostId.get(row.id);
    const directUrl = stringValue(media?.media_url);
    const mediaAsset = stringValue(media?.media_asset_id) ? contentMediaById.get(stringValue(media?.media_asset_id)) : null;
    const bucket = stringValue(mediaAsset?.bucket);
    const storagePath = stringValue(mediaAsset?.storage_path) || stringValue(media?.storage_path);
    return [row.id, await getAdminStoragePreviewUrl(client, bucket, storagePath, mediaAsset?.external_url || directUrl)] as const;
  }));
  const storyPreviewEntries = await Promise.all(rawStories.map(async (row) => {
    const mediaAsset = row.media_asset_id ? contentMediaById.get(row.media_asset_id) : null;
    const bucket = stringValue(mediaAsset?.bucket);
    const storagePath = stringValue(mediaAsset?.storage_path);
    return [row.id, await getAdminStoragePreviewUrl(client, bucket, storagePath, mediaAsset?.external_url)] as const;
  }));
  const eventCoverEntries = await Promise.all(rawEvents.map(async (row) => {
    const mediaAsset = row.cover_media_asset_id ? contentMediaById.get(row.cover_media_asset_id) : null;
    const bucket = stringValue(mediaAsset?.bucket);
    const storagePath = stringValue(mediaAsset?.storage_path);
    return [row.id, await getAdminStoragePreviewUrl(client, bucket, storagePath, mediaAsset?.external_url || row.cover_image_url)] as const;
  }));
  const postPreviewById = new Map(postPreviewEntries);
  const storyPreviewById = new Map(storyPreviewEntries);
  const eventCoverById = new Map(eventCoverEntries);
  const enrichedPosts = rawPosts.map((row) => {
    const author = row.author_id ? contentOwnerById.get(row.author_id) : null;
    return {
      ...row,
      preview_url: postPreviewById.get(row.id) || null,
      author_display_name: stringValue(author?.display_name) || null,
      author_email: stringValue(author?.email) || null,
      author_status: stringValue(author?.status) || null,
    };
  });
  const enrichedStories = rawStories.map((row) => {
    const author = row.author_id ? contentOwnerById.get(row.author_id) : null;
    return {
      ...row,
      preview_url: storyPreviewById.get(row.id) || null,
      author_display_name: stringValue(author?.display_name) || null,
      author_email: stringValue(author?.email) || null,
      author_status: stringValue(author?.status) || null,
    };
  });
  const enrichedEvents = rawEvents.map((row) => {
    const organizer = row.organizer_id ? contentOwnerById.get(row.organizer_id) : null;
    return {
      ...row,
      cover_image_url: eventCoverById.get(row.id) || row.cover_image_url || null,
      organizer_display_name: stringValue(organizer?.display_name) || null,
      organizer_email: stringValue(organizer?.email) || null,
      organizer_status: stringValue(organizer?.status) || null,
    };
  });
  const enrichedQuestions = rawQuestions.map((row) => {
    const author = row.author_id ? contentOwnerById.get(row.author_id) : null;
    return {
      ...row,
      author_display_name: stringValue(author?.display_name) || null,
      author_email: stringValue(author?.email) || null,
      author_status: stringValue(author?.status) || null,
    };
  });
  const pendingQuestionById = new Map(((pendingAnswerQuestions.data ?? []) as AdminJsonRow[]).map((row) => [String(row.id), row]));
  const pendingServiceById = new Map(((pendingServicesForReview.data ?? []) as AdminJsonRow[]).map((row) => [String(row.id), row]));
  const enrichedPendingAnswers = rawPendingAnswers.map((row) => {
    const question = pendingQuestionById.get(stringValue(row.question_id));
    return {
      ...row,
      source_question_id: stringValue(row.question_id) || null,
      source_question_title: stringValue(question?.title) || null,
      target_user_id: stringValue(row.author_id) || null,
    };
  });
  const enrichedPendingServiceOfferings = rawPendingServiceOfferings.map((row) => {
    const service = pendingServiceById.get(stringValue(row.service_id));
    return {
      ...row,
      source_provider_id: stringValue(row.provider_id) || stringValue(service?.provider_id) || null,
      source_service_title: stringValue(service?.title) || null,
    };
  });
  const enrichedPendingServiceReviews = rawPendingServiceReviews.map((row) => {
    const service = pendingServiceById.get(stringValue(row.service_id));
    return {
      ...row,
      source_provider_id: stringValue(service?.provider_id) || null,
      source_service_title: stringValue(service?.title) || null,
      target_user_id: stringValue(row.reviewer_id) || null,
    };
  });
  const membershipProfileByUserId = new Map(((membershipProfiles.data ?? []) as AdminJsonRow[]).map((row) => [String(row.user_id), row]));
  const membershipPaymentRows = membershipUserIds.length
    ? await client
      .from("payment_transactions")
      .select("id,user_id,provider,provider_reference,purpose,status,amount_cents,currency,metadata,created_at,updated_at")
      .in("user_id", membershipUserIds)
      .order("created_at", { ascending: false })
      .limit(120)
    : { data: [], error: null };
  const allPaymentRowsById = new Map<string, PaymentRow>();
  rawPayments.forEach((row) => allPaymentRowsById.set(row.id, row));
  ((membershipPaymentRows.data ?? []) as PaymentRow[]).forEach((row) => allPaymentRowsById.set(row.id, row));
  const paymentRowsForHealth = Array.from(allPaymentRowsById.values());
  const paymentsByUserId = new Map<string, PaymentRow[]>();
  paymentRowsForHealth.forEach((payment) => {
    if (!payment.user_id) return;
    const rows = paymentsByUserId.get(payment.user_id) ?? [];
    rows.push(payment);
    paymentsByUserId.set(payment.user_id, rows);
  });
  const enrichedPaidUsers = rawMemberships
    .filter((row) => row.tier !== "free" || row.status !== "inactive")
    .map((row) => {
      const profile = membershipProfileByUserId.get(row.user_id);
      const userPayments = paymentsByUserId.get(row.user_id) ?? [];
      const latestPayment = userPayments[0] ?? null;
      const succeededTotal = userPayments
        .filter((payment) => payment.status === "succeeded")
        .reduce((sum, payment) => sum + (payment.amount_cents ?? 0), 0);
      return {
        ...row,
        display_name: stringValue(profile?.display_name) || null,
        email: stringValue(profile?.email) || null,
        profile_status: stringValue(profile?.status) || null,
        verification_status: stringValue(profile?.verification_status) || null,
        completion_score: numberValue(profile?.completion_score, 0),
        latest_payment_id: latestPayment?.id ?? null,
        latest_payment_status: latestPayment?.status ?? null,
        latest_payment_amount: latestPayment ? formatMoney(latestPayment) : null,
        succeeded_total_cents: succeededTotal,
        failed_payment_count: userPayments.filter((payment) => payment.status === "failed").length,
      };
    });
  const paymentProfileByUserId = new Map(((paymentProfiles.data ?? []) as AdminJsonRow[]).map((row) => [String(row.user_id), row]));
  const enrichedPayments = rawPayments.map((row) => {
    const profile = row.user_id ? paymentProfileByUserId.get(row.user_id) : null;
    return {
      ...row,
      user_display_name: stringValue(profile?.display_name) || null,
      user_email: stringValue(profile?.email) || null,
      user_status: stringValue(profile?.status) || null,
    };
  });
  const paymentHealth = buildPaymentHealthRows(paymentRowsForHealth, rawMemberships, rawPaymentEvents, rawPaymentListings, rawMembershipPlans);
  const masterData = await fetchMasterDataRows(client);
  const safetyProfileById = new Map(((safetyProfiles.data ?? []) as AdminJsonRow[]).map((row) => [String(row.user_id), row]));
  const safetyRows = rawSafetyRows.map((row) => {
    const primary = row.primary_user_id ? safetyProfileById.get(row.primary_user_id) : null;
    const secondary = row.secondary_user_id ? safetyProfileById.get(row.secondary_user_id) : null;
    return {
      ...row,
      primary_display_name: stringValue(primary?.display_name) || null,
      primary_email: stringValue(primary?.email) || null,
      secondary_display_name: stringValue(secondary?.display_name) || null,
      secondary_email: stringValue(secondary?.email) || null,
    };
  });
  const storageBuckets = await client.storage.listBuckets();
  const requiredBuckets = ["profile-photos", "post-media", "story-media", "service-media", "event-media", "verification-media", "reports-media"];
  const visibleBucketIds = new Set((storageBuckets.data ?? []).map((bucket) => bucket.id));
  const missingBuckets = storageBuckets.error ? [] : requiredBuckets.filter((bucket) => !visibleBucketIds.has(bucket));
  const opsChecks: OpsCheck[] = [
    {
      title: "Admin Supabase session",
      status: "Available",
      detail: "Dashboard queries are executed with the signed-in admin Supabase session.",
    },
    {
      title: "Core moderation tables",
      status: [reports, verifications, users, serviceProviders, payments, memberships, membershipPlans, paymentEvents, paymentListings, membershipPaymentRows, posts, stories, events, questions, moderationStatusEvents, blocks, profileHides, postHides, reportCategories, postMediaRows, contentMediaRows, actions].some((result) => result.error) || syntheticUsers.error ? "Verify" : "Available",
      detail: [
        ...[reports, verifications, users, serviceProviders, payments, memberships, membershipPlans, paymentEvents, paymentListings, membershipPaymentRows, posts, stories, events, questions, moderationStatusEvents, blocks, profileHides, postHides, reportCategories, postMediaRows, contentMediaRows, actions]
        .map((result) => result.error?.message)
        .filter(Boolean),
        syntheticUsers.error ? `synthetic users: ${syntheticUsers.error}` : "",
      ].filter(Boolean)
        .join(" | ") || "Reports, verifications, users, services, payments, memberships, payment events, posts, stories, events, questions, moderation timeline, safety rows, and audit rows are queryable.",
    },
    {
      title: "Storage buckets",
      status: storageBuckets.error ? "Verify" : missingBuckets.length ? "Verify" : "Available",
      detail: storageBuckets.error
        ? `Private bucket inventory is not available to this browser session (${storageBuckets.error.message}). Verify it with the server-side production audit.`
        : missingBuckets.length
          ? `Not visible to this browser session: ${missingBuckets.join(", ")}. Private buckets must be verified by the server-side production audit before release.`
          : "Required media buckets are visible to this admin session.",
    },
    {
      title: "Edge Functions",
      status: "Verify",
      detail: "Function existence cannot be listed safely from the browser client. Report, user status, auth admin, verification, service, payment, and content actions call Edge Functions when used.",
    },
    {
      title: "Admin editing boundary",
      status: "Available",
      detail: "Available audited edits: profile data, user status, password reset email, report resolution, content moderation, service review, and master-data upsert. Direct email/password changes, synthetic-user creation, and refunds remain unavailable.",
    },
    {
      title: "Master data editing",
      status: masterData.errors.length ? "Verify" : "Available",
      detail: masterData.errors.length
        ? masterData.errors.join(" | ")
        : "Whitelisted profile options, service categories, event/question/report categories, safety content, plans, flags, and content blocks are queryable and editable only through admin-upsert-master-data.",
    },
    {
      title: "Synthetic creation/import",
      status: "Unavailable",
      detail: "Synthetic user generation and import are disabled for production. Use real user acquisition and real onboarding data only.",
    },
    {
      title: "Payments",
      status: paymentHealth.some((row) => row.severity === "critical") ? "Verify" : paymentHealth.some((row) => row.severity === "warning") ? "Verify" : "Available",
      detail: paymentHealth.length
        ? `${paymentHealth.length} visible payment health item(s). Checkout, webhook, and service-listing payment confirmation must be live before paid features can launch.`
        : "Payment rows, memberships, plans, events, and service listing payment guards are queryable.",
    },
    {
      title: "Public profile gate",
      status: publicGateViolations.error ? "Verify" : publicGateViolations.count ? "Verify" : "Available",
      detail: publicGateViolations.error
        ? publicGateViolations.error.message
        : publicGateViolations.count
          ? `${publicGateViolations.count} active profile(s) are missing completion timestamp or have completion below 70%. They should not be public until reviewed.`
          : "No active profile gate violations found in visible Supabase rows.",
    },
    {
      title: "Synthetic user gate",
      status: syntheticUsers.error || syntheticGateViolations.error ? "Verify" : syntheticGateViolations.count ? "Verify" : "Available",
      detail: syntheticUsers.error
        ? syntheticUsers.error
        : syntheticGateViolations.error
        ? syntheticGateViolations.error.message
        : syntheticGateViolations.count
          ? `${syntheticGateViolations.count} active synthetic profile(s) do not pass the same completion gate as real users. Keep synthetic users inactive until fixed.`
          : "Synthetic users use the real profile schema, readiness RPC is queryable, and no active synthetic gate violations are visible.",
    },
    {
      title: "Block enforcement data",
      status: activeBlockRelations.error ? "Verify" : "Available",
      detail: activeBlockRelations.error
        ? activeBlockRelations.error.message
        : `${activeBlockRelations.count ?? 0} active block relation(s) are queryable for admin safety review. Runtime enforcement stays in RLS/mobile queries.`,
    },
    {
      title: "Push notifications",
      status: pushHealthResult.error || pushHealth.some((row) => row.status === "dead_letter") ? "Verify" : "Unavailable",
      detail: pushHealthResult.error
        ? `Push operations view is unavailable: ${pushHealthResult.error.message}`
        : `${pushHealth.length} recent queue row(s) are visible. Delivery stays disabled until iOS/Android credentials, receipt processing, and physical-device routing pass.`,
    },
  ];

  const cases = buildCaseCenterRows({
    reports: enrichedReports,
    verifications: enrichedVerifications,
    serviceProviders: enrichedServiceProviders,
    serviceOfferings: enrichedPendingServiceOfferings,
    serviceReviews: enrichedPendingServiceReviews,
    posts: enrichedPosts,
    stories: enrichedStories,
    events: enrichedEvents,
    questions: enrichedQuestions,
    answers: enrichedPendingAnswers,
    payments: enrichedPayments,
    paymentHealth,
  });

  const [
    totalProfilesCount,
    hiddenProfilesCount,
    activeProfilesCount,
    suspendedProfilesCount,
    deletedProfilesCount,
    totalSyntheticProfilesCount,
    hiddenSyntheticProfilesCount,
    dashboardProfiles,
    dashboardLocations,
    dashboardPhotos,
    dashboardReports,
    dashboardPayments,
  ] = await Promise.all([
    countProfiles(client, (query) => query.is("deleted_at", null)),
    countProfiles(client, (query) => query.eq("status", "hidden").is("deleted_at", null)),
    countProfiles(client, (query) => query.eq("status", "active").is("deleted_at", null)),
    countProfiles(client, (query) => query.eq("status", "suspended").is("deleted_at", null)),
    countProfiles(client, (query) => query.not("deleted_at", "is", null)),
    countProfiles(client, (query) => query.eq("is_synthetic_user", true).is("deleted_at", null)),
    countProfiles(client, (query) => query.eq("is_synthetic_user", true).eq("status", "hidden").is("deleted_at", null)),
    client.rpc("admin_profiles", { target_user_id: null, row_limit: ADMIN_DASHBOARD_SAMPLE_LIMIT }),
    client
      .from("user_locations")
      .select("user_id,city,country,updated_at")
      .order("updated_at", { ascending: false })
      .limit(ADMIN_DASHBOARD_SAMPLE_LIMIT),
    client
      .from("profile_photos")
      .select("user_id,status,is_primary,deleted_at")
      .limit(ADMIN_DASHBOARD_PHOTO_SAMPLE_LIMIT),
    client
      .from("reports")
      .select("id,status,category,severity,created_at")
      .order("created_at", { ascending: false })
      .limit(ADMIN_DASHBOARD_SAMPLE_LIMIT),
    client
      .from("payment_transactions")
      .select("id,status,purpose,amount_cents,currency,created_at")
      .order("created_at", { ascending: false })
      .limit(ADMIN_DASHBOARD_SAMPLE_LIMIT),
  ]);
  const dashboardStats = buildDashboardStats({
    profiles: dashboardProfiles.error ? [] : ((dashboardProfiles.data ?? []) as AdminJsonRow[]),
    locations: dashboardLocations.error ? [] : ((dashboardLocations.data ?? []) as AdminJsonRow[]),
    photos: dashboardPhotos.error ? [] : ((dashboardPhotos.data ?? []) as AdminJsonRow[]),
    reports: dashboardReports.error ? [] : ((dashboardReports.data ?? []) as AdminJsonRow[]),
    payments: dashboardPayments.error ? [] : ((dashboardPayments.data ?? []) as AdminJsonRow[]),
    exactProfiles: totalProfilesCount.count,
    exactSynthetic: totalSyntheticProfilesCount.count,
    exactActive: activeProfilesCount.count,
    exactHidden: hiddenProfilesCount.count,
    errors: [
      dashboardProfiles.error ? `profiles: ${dashboardProfiles.error.message}` : "",
      dashboardLocations.error ? `user_locations: ${dashboardLocations.error.message}` : "",
      dashboardPhotos.error ? `profile_photos: ${dashboardPhotos.error.message}` : "",
      dashboardReports.error ? `reports: ${dashboardReports.error.message}` : "",
      dashboardPayments.error ? `payment_transactions: ${dashboardPayments.error.message}` : "",
    ].filter(Boolean),
  });
  const [productionReadiness, syntheticPhotoPoolStatus, realTesterRequirementsResult] = await Promise.all([
    fetchProductionReadiness(client),
    fetchSyntheticPhotoPoolStatus(client),
    client.rpc("admin_real_tester_launch_requirements"),
  ]);
  const realTesterRequirements = realTesterRequirementsResult.error
    ? []
    : ((realTesterRequirementsResult.data ?? []) as RealTesterRequirement[]);
  const realTesterRequirementsError = realTesterRequirementsResult.error?.message ?? null;
  const rawBetaLaunchRows = betaInvites.error ? [] : ((betaInvites.data ?? []) as AdminJsonRow[]);
  const betaInviteIds = rawBetaLaunchRows.map((row) => stringValue(row.id)).filter(Boolean);
  const betaInviteMetadataResult = betaInviteIds.length
    ? await client.from("beta_invites").select("id,metadata").in("id", betaInviteIds)
    : { data: [] as AdminJsonRow[], error: null };
  const betaInviteMetadataById = new Map(
    ((betaInviteMetadataResult.data ?? []) as AdminJsonRow[]).map((row) => [stringValue(row.id), row.metadata as AdminJsonRow]),
  );
  const enrichedBetaLaunchRows = rawBetaLaunchRows.map((row) => {
    const metadata = betaInviteMetadataById.get(stringValue(row.id)) ?? {};
    return {
      ...row,
      human_session_status: stringValue(metadata.human_session_status) || "not_started",
      human_session_device: stringValue(metadata.human_session_device),
      human_session_build: stringValue(metadata.human_session_build),
      human_session_evidence: stringValue(metadata.human_session_evidence),
      human_session_verified_at: stringValue(metadata.human_session_verified_at),
    };
  });

  return {
    counts: [pendingReports, pendingVerifications, incompleteProfiles, activeProfiles, syntheticProfiles, pendingServices, pendingServiceOfferings, pendingServiceReviews, pendingPayments, pendingPosts, pendingStories, pendingEvents, pendingQuestions, pendingAnswers],
    productionReadiness,
    realTesterRequirements,
    realTesterRequirementsError,
    syntheticPhotoPoolStatus,
    sectionTotals: {
      users: {
        total: totalProfilesCount.count,
        statusCounts: {
          hidden: hiddenProfilesCount.count,
          active: activeProfilesCount.count,
          suspended: suspendedProfilesCount.count,
          deleted: deletedProfilesCount.count,
        },
        hint: [totalProfilesCount.error, hiddenProfilesCount.error, activeProfilesCount.error, suspendedProfilesCount.error, deletedProfilesCount.error].filter(Boolean).join(" | ") || "Exact Supabase profile counts",
      },
      "synthetic-users": {
        total: totalSyntheticProfilesCount.count,
        statusCounts: {
          hidden: hiddenSyntheticProfilesCount.count,
        },
        hint: [totalSyntheticProfilesCount.error, hiddenSyntheticProfilesCount.error, syntheticUsers.usedFallback ? "Using full synthetic readiness fallback because paginated search failed." : ""].filter(Boolean).join(" | ") || "Exact Supabase synthetic profile counts",
      },
    },
    dashboardStats,
    cases,
    safetyRows,
    reportCategories: reportCategories.error ? [] : (reportCategories.data as ReportCategoryRow[]),
    reports: enrichedReports,
    verifications: enrichedVerifications,
    users: users.error ? [] : (users.data as UserRow[]),
    betaInvites: enrichedBetaLaunchRows,
    syntheticUsers: syntheticUsers.rows,
    serviceProviders: enrichedServiceProviders,
    payments: enrichedPayments,
    paidUsers: enrichedPaidUsers,
    membershipPlans: rawMembershipPlans,
    paymentHealth,
    pushHealth,
    posts: enrichedPosts,
    stories: enrichedStories,
    events: enrichedEvents,
    questions: enrichedQuestions,
    actions: actions.error ? [] : (actions.data as AdminActionRow[]),
    masterData: masterData.rows,
    masterDataErrors: masterData.errors,
    opsChecks,
  };
}

function buildDashboardStats({
  profiles,
  locations,
  photos,
  reports,
  payments,
  exactProfiles,
  exactSynthetic,
  exactActive,
  exactHidden,
  errors,
}: {
  profiles: AdminJsonRow[];
  locations: AdminJsonRow[];
  photos: AdminJsonRow[];
  reports: AdminJsonRow[];
  payments: AdminJsonRow[];
  exactProfiles: number | null;
  exactSynthetic: number | null;
  exactActive: number | null;
  exactHidden: number | null;
  errors: string[];
}): AdminDashboardStats {
  const visibleProfiles = profiles.filter((row) => !stringValue(row.deleted_at));
  const geographyProfileDates = new Map(visibleProfiles.map((row) => [stringValue(row.user_id), stringValue(row.created_at) || null]));
  const geographySeenUsers = new Set<string>();
  const geographyRows: GeographyInput["rows"] = [];
  for (const row of locations) {
    const userId = stringValue(row.user_id);
    if (!geographyProfileDates.has(userId) || geographySeenUsers.has(userId)) continue;
    geographySeenUsers.add(userId);
    const city = stringValue(row.city).trim();
    const country = stringValue(row.country).trim();
    if (city || country) geographyRows.push({ city, country, createdAt: geographyProfileDates.get(userId) ?? null });
  }
  const realProfiles = visibleProfiles.filter((row) => !Boolean(row.is_synthetic_user) && !Boolean(row.is_internal_test_account));
  const syntheticProfiles = visibleProfiles.filter((row) => Boolean(row.is_synthetic_user));
  const activeProfiles = typeof exactActive === "number" ? exactActive : visibleProfiles.filter((row) => stringValue(row.status) === "active").length;
  const hiddenProfiles = typeof exactHidden === "number" ? exactHidden : visibleProfiles.filter((row) => stringValue(row.status) === "hidden").length;
  const activePhotoRows = photos.filter((row) => !stringValue(row.deleted_at));
  const photoUserCount = new Set(activePhotoRows.map((row) => stringValue(row.user_id)).filter(Boolean)).size;

  return {
    summary: [
      {
        label: "Total profiles",
        value: formatCompactNumber(exactProfiles ?? visibleProfiles.length),
        detail: `${formatCompactNumber(activeProfiles)} active / ${formatCompactNumber(hiddenProfiles)} hidden`,
        tone: "purple",
      },
      {
        label: "Synthetic users",
        value: formatCompactNumber(exactSynthetic ?? syntheticProfiles.length),
        detail: "Same schema as real profiles",
        tone: "blue",
      },
      {
        label: "Profile photos",
        value: formatCompactNumber(activePhotoRows.length),
        detail: `${formatCompactNumber(photoUserCount)} users with visible photo rows`,
        tone: "cyan",
      },
      {
        label: "Payments",
        value: formatSuccessfulRevenue(payments),
        detail: `${formatCompactNumber(payments.length)} visible transaction rows`,
        tone: "green",
      },
    ],
    userGrowth: buildRecentDailySeries(visibleProfiles, "created_at", 8),
    profileStatus: distributionFromCounts(countBy(visibleProfiles, "status"), ["active", "hidden", "incomplete", "suspended", "deleted"]),
    syntheticStatus: distributionFromCounts(countBy(syntheticProfiles, "status"), ["active", "hidden", "incomplete", "suspended"]),
    geography: { rows: geographyRows, sampledProfiles: visibleProfiles.length, totalProfiles: exactProfiles, limit: ADMIN_DASHBOARD_SAMPLE_LIMIT },
    locationDistribution: topDistribution(locations, (row) => {
      const city = stringValue(row.city);
      const country = stringValue(row.country);
      return city && country ? `${city}, ${country}` : city || country || "Unresolved";
    }, 6),
    ageDistribution: distributionFromCounts(countAges(realProfiles.length ? realProfiles : visibleProfiles), ["18-24", "25-34", "35-44", "45+"]),
    photoStatus: distributionFromCounts(countBy(activePhotoRows, "status"), ["approved", "pending", "rejected", "hidden"]),
    reportStatus: distributionFromCounts(countBy(reports, "status"), ["pending", "approved", "rejected", "hidden"]),
    paymentStatus: distributionFromCounts(countBy(payments, "status"), ["succeeded", "pending", "failed", "cancelled"]),
    errors,
  };
}

function buildRecentDailySeries(rows: AdminJsonRow[], field: string, days: number): DashboardChartPoint[] {
  const now = new Date();
  now.setHours(12, 0, 0, 0);
  const localDayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  const buckets: DashboardChartPoint[] = Array.from({ length: days }).map((_, index) => {
    const date = new Date(now);
    date.setDate(now.getDate() - (days - 1 - index));
    return { label: date.toLocaleDateString("en-US", { month: "short", day: "numeric" }), value: 0 };
  });
  const dayKeys = buckets.map((_, index) => {
    const date = new Date(now);
    date.setDate(now.getDate() - (days - 1 - index));
    return localDayKey(date);
  });
  const indexByDay = new Map(dayKeys.map((key, index) => [key, index]));
  rows.forEach((row) => {
    const value = stringValue(row[field]);
    if (!value) return;
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return;
    const key = localDayKey(date);
    const index = indexByDay.get(key);
    if (typeof index === "number") buckets[index].value += 1;
  });
  return buckets;
}

function countBy(rows: AdminJsonRow[], field: string) {
  const counts = new Map<string, number>();
  rows.forEach((row) => {
    const key = stringValue(row[field]) || "unknown";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  });
  return counts;
}

function countAges(rows: AdminJsonRow[]) {
  const counts = new Map<string, number>();
  rows.forEach((row) => {
    const age = calculateAge(stringValue(row.birthday));
    if (age === null || age < 18) return;
    const bucket = age < 25 ? "18-24" : age < 35 ? "25-34" : age < 45 ? "35-44" : "45+";
    counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
  });
  return counts;
}

function calculateAge(birthday: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthday);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day, 12);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  const now = new Date();
  let age = now.getFullYear() - date.getFullYear();
  const monthDiff = now.getMonth() - date.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < date.getDate())) age -= 1;
  return age >= 0 ? age : null;
}

function distributionFromCounts(counts: Map<string, number>, preferredOrder: string[]): DashboardDistributionPoint[] {
  const ordered = preferredOrder
    .map((label, index) => ({ label, value: counts.get(label) ?? 0, tone: getDistributionTone(index) }))
    .filter((item) => item.value > 0);
  const rest = Array.from(counts.entries())
    .filter(([label, value]) => !preferredOrder.includes(label) && value > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([label, value], index) => ({ label, value, tone: getDistributionTone(index + ordered.length) }));
  return [...ordered, ...rest].slice(0, 8);
}

function topDistribution(rows: AdminJsonRow[], getKey: (row: AdminJsonRow) => string, limit: number): DashboardDistributionPoint[] {
  const counts = new Map<string, number>();
  rows.forEach((row) => {
    const key = getKey(row);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  });
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([label, value], index) => ({ label, value, tone: getDistributionTone(index) }));
}

function getDistributionTone(index: number): DashboardDistributionPoint["tone"] {
  return (["purple", "blue", "cyan", "green", "amber", "red", "neutral"] as const)[index % 7];
}

function formatCompactNumber(value: number) {
  return new Intl.NumberFormat("en-US", { notation: value >= 10000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value);
}

function formatBytes(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  return `${(value / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function buildSafetyRows(blocks: AdminJsonRow[], profileHides: AdminJsonRow[], postHides: AdminJsonRow[]): SafetyRow[] {
  const blockRows: SafetyRow[] = blocks.map((row) => ({
    id: stringValue(row.id),
    safety_type: "block",
    primary_user_id: stringValue(row.blocker_id) || null,
    secondary_user_id: stringValue(row.blocked_id) || null,
    content_id: null,
    reason: stringValue(row.reason) || null,
    created_at: stringValue(row.created_at) || null,
    deleted_at: stringValue(row.deleted_at) || null,
    status: stringValue(row.deleted_at) ? "deactivated" : "active",
  }));

  const profileHideRows: SafetyRow[] = profileHides.map((row) => ({
    id: `${stringValue(row.viewer_id)}-${stringValue(row.hidden_user_id)}`,
    safety_type: "profile_hide",
    primary_user_id: stringValue(row.viewer_id) || null,
    secondary_user_id: stringValue(row.hidden_user_id) || null,
    content_id: null,
    reason: null,
    created_at: stringValue(row.created_at) || null,
    deleted_at: stringValue(row.deleted_at) || null,
    status: stringValue(row.deleted_at) ? "deactivated" : "active",
  }));

  const postHideRows: SafetyRow[] = postHides.map((row) => ({
    id: `${stringValue(row.user_id)}-${stringValue(row.post_id)}`,
    safety_type: "post_hide",
    primary_user_id: stringValue(row.user_id) || null,
    secondary_user_id: null,
    content_id: stringValue(row.post_id) || null,
    reason: null,
    created_at: stringValue(row.created_at) || null,
    deleted_at: stringValue(row.deleted_at) || null,
    status: stringValue(row.deleted_at) ? "deactivated" : "active",
  }));

  return [...blockRows, ...profileHideRows, ...postHideRows]
    .filter((row) => row.id)
    .sort((a, b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime())
    .slice(0, 80);
}

function buildPaymentHealthRows(
  payments: PaymentRow[],
  memberships: MembershipRow[],
  events: PaymentEventRow[],
  listings: ServiceListingPaymentRow[],
  plans: MembershipPlanRow[],
): PaymentHealthRow[] {
  const rows: PaymentHealthRow[] = [];
  const now = Date.now();
  const paymentById = new Map(payments.map((row) => [row.id, row]));
  const succeededMembershipPayments = payments.filter((row) => row.status === "succeeded" && row.purpose?.includes("membership"));
  const membershipByUserId = new Map(memberships.map((row) => [row.user_id, row]));

  rows.push(
    {
      id: "edge-service-listing-payment-unavailable",
      issue_type: "Service listing payment confirmation unavailable",
      severity: "critical",
      status: "unavailable",
      detail: "service-listing-payment-confirmed currently returns 501, so service listing payment activation is not live yet.",
      created_at: null,
    },
  );

  events.filter((event) => event.payload?.ignored === true).forEach((event) => {
    rows.push({
      id: `payment-event-ignored-${event.id}`,
      issue_type: "Provider event ignored safely",
      severity: "info",
      status: stringValue(event.payload?.ignored_reason) || "ignored",
      detail: `Provider event ${event.provider_event_id ?? event.id} was recorded without changing entitlement state because a newer event already existed.`,
      created_at: event.created_at,
    });
  });

  payments.forEach((payment) => {
    const createdAtMs = payment.created_at ? new Date(payment.created_at).getTime() : now;
    const ageHours = Number.isFinite(createdAtMs) ? (now - createdAtMs) / 36e5 : 0;
    if (payment.status === "pending" && ageHours > 24) {
      rows.push({
        id: `payment-pending-${payment.id}`,
        issue_type: "Old pending payment",
        severity: "warning",
        status: payment.status,
        detail: "Payment has stayed pending for more than 24 hours in visible data.",
        payment_id: payment.id,
        user_id: payment.user_id,
        created_at: payment.created_at,
      });
    }
    if (payment.status === "failed") {
      rows.push({
        id: `payment-failed-${payment.id}`,
        issue_type: "Failed payment",
        severity: "info",
        status: payment.status,
        detail: "Failed payment is visible. Admin can inspect only; retry/refund actions are unavailable in this admin release.",
        payment_id: payment.id,
        user_id: payment.user_id,
        created_at: payment.created_at,
      });
    }
    const providerEventId = stringValue(payment.metadata?.revenuecat_event_id) || payment.provider_reference;
    if (payment.status === "succeeded" && providerEventId && !events.some((event) => event.provider === payment.provider && event.provider_event_id === providerEventId)) {
      rows.push({
        id: `payment-event-${payment.id}`,
        issue_type: "No visible provider event",
        severity: "warning",
        status: payment.status,
        detail: "Succeeded payment has no matching payment_events row visible to this admin session.",
        payment_id: payment.id,
        user_id: payment.user_id,
        created_at: payment.created_at,
      });
    }
  });

  succeededMembershipPayments.forEach((payment) => {
    if (payment.user_id && !membershipByUserId.has(payment.user_id)) {
      rows.push({
        id: `membership-missing-${payment.id}`,
        issue_type: "Membership row missing",
        severity: "critical",
        status: payment.status,
        detail: "Visible succeeded membership payment has no visible memberships row for the user.",
        payment_id: payment.id,
        user_id: payment.user_id,
        created_at: payment.created_at,
      });
    }
  });

  listings.forEach((listing) => {
    const linkedPayment = listing.payment_transaction_id ? paymentById.get(listing.payment_transaction_id) : null;
    if (listing.status === "active" && (!listing.payment_transaction_id || linkedPayment?.status !== "succeeded")) {
      rows.push({
        id: `listing-payment-${listing.id}`,
        issue_type: "Active listing payment guard",
        severity: "critical",
        status: listing.status,
        detail: "Active service listing is missing a visible succeeded payment transaction.",
        payment_id: listing.payment_transaction_id,
        listing_id: listing.id,
        created_at: listing.created_at,
      });
    }
  });

  events.filter((event) => !event.processed_at).forEach((event) => {
    rows.push({
      id: `event-unprocessed-${event.id}`,
      issue_type: "Unprocessed payment event",
      severity: "warning",
      status: "unprocessed",
      detail: `${event.event_type || "Payment event"} is visible without processed_at.`,
      created_at: event.created_at,
    });
  });

  if (!plans.some((plan) => plan.active)) {
    rows.push({
      id: "membership-plans-none-active",
      issue_type: "No active membership plan",
      severity: "warning",
      status: "inactive",
      detail: "No active membership_plans row is visible. Premium UI should stay disabled until plans are configured.",
      created_at: null,
    });
  }

  return rows.sort((a, b) => {
    const severityRank = { critical: 0, warning: 1, info: 2 };
    return severityRank[a.severity] - severityRank[b.severity];
  }).slice(0, 30);
}

function buildCaseCenterRows(input: {
  reports: ReportRow[];
  verifications: VerificationRow[];
  serviceProviders: ServiceProviderRow[];
  serviceOfferings: AdminJsonRow[];
  serviceReviews: AdminJsonRow[];
  posts: PostRow[];
  stories: StoryRow[];
  events: EventRow[];
  questions: QuestionRow[];
  answers: AdminJsonRow[];
  payments: PaymentRow[];
  paymentHealth: PaymentHealthRow[];
}): CaseCenterRow[] {
  const cases: CaseCenterRow[] = [];
  const severityRank: Record<CaseCenterRow["severity"], number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
  const normalizeReportSeverity = (value: string | null | undefined): CaseCenterRow["severity"] => {
    const normalized = String(value ?? "").toLowerCase();
    if (normalized === "critical") return "critical";
    if (normalized === "high") return "high";
    if (normalized === "low") return "low";
    return "medium";
  };

  input.paymentHealth
    .filter((row) => row.severity === "critical" || row.severity === "warning")
    .forEach((row) => {
      cases.push({
        id: `case-payment-health-${row.id}`,
        case_type: "payment_health",
        source_section: row.payment_id ? "payments" : "payment-health",
        source_id: row.payment_id ?? row.id,
        title: row.issue_type,
        detail: row.detail,
        status: row.status,
        severity: row.severity === "critical" ? "critical" : "high",
        target_user_id: row.user_id,
        created_at: row.created_at,
      });
    });

  input.reports
    .filter((row) => row.status === "pending")
    .forEach((row) => {
      cases.push({
        id: `case-report-${row.id}`,
        case_type: "report",
        source_section: "reports",
        source_id: row.id,
        title: row.category || row.reason || "Open report",
        detail: `${row.target_type || "target"} / reporter: ${row.reporter_display_name || row.reporter_email || "unavailable"}`,
        status: row.status,
        severity: normalizeReportSeverity(row.severity),
        target_user_id: row.target_user_id,
        created_at: row.created_at,
      });
    });

  input.verifications
    .filter((row) => row.status === "pending" || row.status === "submitted")
    .forEach((row) => {
      cases.push({
        id: `case-verification-${row.id}`,
        case_type: "photo_verification",
        source_section: "photo-verification",
        source_id: row.id,
        title: "Photo verification review",
        detail: `${row.user_display_name || row.user_email || row.user_id || "Unknown user"} / completion ${row.user_completion_score ?? 0}%`,
        status: row.status,
        severity: "medium",
        target_user_id: row.user_id,
        created_at: row.submitted_at,
      });
    });

  input.serviceProviders
    .filter((row) => row.status === "pending")
    .forEach((row) => {
      cases.push({
        id: `case-service-${row.id}`,
        case_type: "service_review",
        source_section: "services",
        source_id: row.id,
        title: row.business_name || row.display_name || "Service provider review",
        detail: `${row.category || "No category"} / owner: ${row.owner_display_name || row.owner_email || "unavailable"}`,
        status: row.status,
        severity: "medium",
        target_user_id: row.owner_id,
        created_at: row.created_at,
      });
    });

  input.serviceOfferings
    .filter((row) => stringValue(row.status) === "pending")
    .forEach((row) => {
      const providerId = stringValue(row.source_provider_id);
      if (!providerId) return;
      cases.push({
        id: `case-service-offering-${stringValue(row.id)}`,
        case_type: "service_review",
        source_section: "services",
        source_id: providerId,
        title: stringValue(row.name) || "Service offering review",
        detail: `${stringValue(row.source_service_title) || "Service"} / offering needs approval`,
        status: stringValue(row.status) || null,
        severity: "low",
        created_at: stringValue(row.created_at) || null,
      });
    });

  input.serviceReviews
    .filter((row) => stringValue(row.status) === "pending")
    .forEach((row) => {
      const providerId = stringValue(row.source_provider_id);
      if (!providerId) return;
      cases.push({
        id: `case-service-review-${stringValue(row.id)}`,
        case_type: "service_review",
        source_section: "services",
        source_id: providerId,
        title: `Service review ${stringValue(row.rating) || "rating"}`,
        detail: `${stringValue(row.source_service_title) || "Service"} / ${stringValue(row.body).slice(0, 90) || "review needs approval"}`,
        status: stringValue(row.status) || null,
        severity: "low",
        target_user_id: stringValue(row.target_user_id) || null,
        created_at: stringValue(row.created_at) || null,
      });
    });

  [
    ...input.posts.filter((row) => row.status === "pending").map((row) => ({
      id: row.id,
      section: "posts" as const,
      title: row.body?.slice(0, 70) || "Post review",
      detail: `${row.post_type || "post"} / author: ${row.author_display_name || row.author_email || "unavailable"}`,
      userId: row.author_id,
      createdAt: row.created_at,
      status: row.status,
    })),
    ...input.stories.filter((row) => row.status === "pending").map((row) => ({
      id: row.id,
      section: "stories" as const,
      title: row.caption || "Story review",
      detail: `author: ${row.author_display_name || row.author_email || "unavailable"}`,
      userId: row.author_id,
      createdAt: row.created_at,
      status: row.status,
    })),
    ...input.events.filter((row) => row.status === "pending").map((row) => ({
      id: row.id,
      section: "events" as const,
      title: row.title || "Event review",
      detail: `${row.category || "No category"} / organizer: ${row.organizer_display_name || row.organizer_email || "unavailable"}`,
      userId: row.organizer_id,
      createdAt: row.created_at,
      status: row.status,
    })),
    ...input.questions.filter((row) => row.status === "pending").map((row) => ({
      id: row.id,
      section: "questions" as const,
      title: row.title || "Question review",
      detail: `${row.category || "No category"} / ${row.is_anonymous ? "anonymous" : row.author_display_name || row.author_email || "author unavailable"}`,
      userId: row.author_id,
      createdAt: row.created_at,
      status: row.status,
    })),
    ...input.answers.filter((row) => stringValue(row.status) === "pending" && stringValue(row.source_question_id)).map((row) => ({
      id: stringValue(row.source_question_id),
      section: "questions" as const,
      title: stringValue(row.source_question_title) || "Answer review",
      detail: `answer: ${stringValue(row.body).slice(0, 90) || "needs approval"}`,
      userId: stringValue(row.target_user_id) || null,
      createdAt: stringValue(row.created_at) || null,
      status: stringValue(row.status) || null,
    })),
  ].forEach((row) => {
    cases.push({
      id: `case-content-${row.section}-${row.id}-${row.createdAt ?? "pending"}`,
      case_type: "content_review",
      source_section: row.section,
      source_id: row.id,
      title: row.title,
      detail: row.detail,
      status: row.status,
      severity: "low",
      target_user_id: row.userId,
      created_at: row.createdAt,
    });
  });

  input.payments
    .filter((row) => row.status === "failed")
    .forEach((row) => {
      cases.push({
        id: `case-payment-${row.id}`,
        case_type: "payment_health",
        source_section: "payments",
        source_id: row.id,
        title: row.purpose || "Failed payment",
        detail: `${row.provider || "provider unavailable"} / ${formatMoney(row)}`,
        status: row.status,
        severity: "info",
        target_user_id: row.user_id,
        created_at: row.created_at,
      });
    });

  return cases
    .sort((a, b) => {
      const severityDiff = severityRank[a.severity] - severityRank[b.severity];
      if (severityDiff !== 0) return severityDiff;
      return new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime();
    })
    .slice(0, 80);
}

async function fetchUserDetail(client: AdminSupabaseClient, userId: string): Promise<UserDetailData> {
  const [
    profile,
    completionReport,
    location,
    culture,
    dating,
    settings,
    photos,
    verifications,
    reports,
    blocks,
    memberships,
    payments,
    services,
    actions,
    posts,
    stories,
    datingActions,
    matches,
    messageRequests,
    sentMessages,
    savedItems,
    follows,
    connections,
    notifications,
    serviceContacts,
    deletionRequests,
    legalConsents,
  ] = await Promise.all([
    client.rpc("admin_profiles", { target_user_id: userId, row_limit: 1 }).maybeSingle(),
    client.rpc("profile_completion_report", { target_user_id: userId }).maybeSingle(),
    client.from("user_locations").select("city,country,latitude,longitude,source,updated_at").eq("user_id", userId).maybeSingle(),
    client.from("kurdish_culture_info").select("*").eq("user_id", userId).maybeSingle(),
    client.from("dating_preferences").select("*").eq("user_id", userId).maybeSingle(),
    client.from("user_settings").select("*").eq("user_id", userId).maybeSingle(),
    client.from("profile_photos").select("id,storage_path,external_url,sort_order,is_primary,status,created_at").eq("user_id", userId).is("deleted_at", null).order("sort_order"),
    client.from("profile_verifications").select("*").eq("user_id", userId).is("deleted_at", null).order("submitted_at", { ascending: false }),
    client.from("reports").select("*").or(`reporter_id.eq.${userId},target_user_id.eq.${userId}`).order("created_at", { ascending: false }).limit(20),
    client.from("blocks").select("*").or(`blocker_id.eq.${userId},blocked_id.eq.${userId}`).is("deleted_at", null).order("created_at", { ascending: false }).limit(20),
    client.from("memberships").select("*").eq("user_id", userId).order("updated_at", { ascending: false }).limit(10),
    client.from("payment_transactions").select("id,user_id,provider,provider_reference,purpose,status,amount_cents,currency,metadata,created_at,updated_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(10),
    client.from("service_providers").select("id,display_name,business_name,status,category,city,country,created_at").eq("owner_id", userId).order("created_at", { ascending: false }).limit(10),
    client.from("admin_actions").select("id,action,target_type,target_id,created_at").or(`admin_id.eq.${userId},target_id.eq.${userId}`).order("created_at", { ascending: false }).limit(20),
    client.from("posts").select("id,body,hashtags,status,visibility,mood,post_type,city,country,created_at,deleted_at").eq("author_id", userId).order("created_at", { ascending: false }).limit(12),
    client.from("stories").select("id,caption,status,media_asset_id,expires_at,created_at,deleted_at").eq("author_id", userId).order("created_at", { ascending: false }).limit(12),
    client.from("dating_actions").select("id,target_id,action,created_at").eq("actor_id", userId).order("created_at", { ascending: false }).limit(20),
    client.from("matches").select("id,user_a_id,user_b_id,created_at,unmatched_at").or(`user_a_id.eq.${userId},user_b_id.eq.${userId}`).order("created_at", { ascending: false }).limit(20),
    client.from("message_requests").select("id,sender_id,receiver_id,status,created_at,updated_at").or(`sender_id.eq.${userId},receiver_id.eq.${userId}`).order("updated_at", { ascending: false }).limit(20),
    client.from("messages").select("id,conversation_id,message_type,body,media_asset_id,media_uri,shared_entity_type,shared_entity_title,created_at,read_at,deleted_at").eq("sender_id", userId).order("created_at", { ascending: false }).limit(20),
    client.from("saved_items").select("item_type,item_id,created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(20),
    client.from("profile_follows").select("follower_id,followed_id,created_at,deleted_at").or(`follower_id.eq.${userId},followed_id.eq.${userId}`).order("created_at", { ascending: false }).limit(20),
    client.from("profile_connections").select("requester_id,receiver_id,status,created_at,updated_at,deleted_at").or(`requester_id.eq.${userId},receiver_id.eq.${userId}`).order("updated_at", { ascending: false }).limit(20),
    client.from("notifications").select("id,type,title,read_at,created_at,deleted_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(20),
    client.from("service_contacts").select("id,service_id,message,created_at").eq("requester_id", userId).order("created_at", { ascending: false }).limit(20),
    client.from("account_deletion_requests").select("id,user_id,status,requested_at,scheduled_for,completed_at,legal_hold_reason,failure_count,last_error,updated_at").eq("user_id", userId).order("requested_at", { ascending: false }).limit(5),
    client.from("user_legal_consents").select("policy_type,policy_version,policy_title,policy_checksum,accepted_at,locale,source,client_platform,client_app_version,revoked_at").eq("user_id", userId).order("accepted_at", { ascending: false }).limit(30),
  ]);

  const errors = [
    profile.error ? `profile: ${profile.error.message}` : "",
    completionReport.error ? `completion report: ${completionReport.error.message}` : "",
    location.error ? `location: ${location.error.message}` : "",
    culture.error ? `culture: ${culture.error.message}` : "",
    dating.error ? `dating: ${dating.error.message}` : "",
    settings.error ? `settings: ${settings.error.message}` : "",
    photos.error ? `photos: ${photos.error.message}` : "",
    verifications.error ? `verifications: ${verifications.error.message}` : "",
    reports.error ? `reports: ${reports.error.message}` : "",
    blocks.error ? `blocks: ${blocks.error.message}` : "",
    memberships.error ? `memberships: ${memberships.error.message}` : "",
    payments.error ? `payments: ${payments.error.message}` : "",
    services.error ? `services: ${services.error.message}` : "",
    actions.error ? `audit: ${actions.error.message}` : "",
    posts.error ? `posts: ${posts.error.message}` : "",
    stories.error ? `stories: ${stories.error.message}` : "",
    datingActions.error ? `dating actions: ${datingActions.error.message}` : "",
    matches.error ? `matches: ${matches.error.message}` : "",
    messageRequests.error ? `message requests: ${messageRequests.error.message}` : "",
    sentMessages.error ? `messages: ${sentMessages.error.message}` : "",
    savedItems.error ? `saved items: ${savedItems.error.message}` : "",
    follows.error ? `follows: ${follows.error.message}` : "",
    connections.error ? `connections: ${connections.error.message}` : "",
    notifications.error ? `notifications: ${notifications.error.message}` : "",
    serviceContacts.error ? `service contacts: ${serviceContacts.error.message}` : "",
    deletionRequests.error ? `account deletion: ${deletionRequests.error.message}` : "",
    legalConsents.error ? `legal consents: ${legalConsents.error.message}` : "",
  ].filter(Boolean);

  const photoRows = await Promise.all(
    ((photos.data ?? []) as Omit<ProfilePhotoDetailRow, "public_url">[]).map(async (photo) => ({
      ...photo,
      public_url: await getAdminStoragePreviewUrl(client, "profile-photos", stringValue(photo.storage_path), photo.external_url),
    })),
  );

  return {
    profile: (profile.data as AdminJsonRow | null) ?? null,
    completionReport: (completionReport.data as AdminJsonRow | null) ?? null,
    location: (location.data as AdminJsonRow | null) ?? null,
    culture: (culture.data as AdminJsonRow | null) ?? null,
    dating: (dating.data as AdminJsonRow | null) ?? null,
    settings: (settings.data as AdminJsonRow | null) ?? null,
    photos: photoRows,
    verifications: (verifications.data as AdminJsonRow[]) ?? [],
    reports: (reports.data as AdminJsonRow[]) ?? [],
    blocks: (blocks.data as AdminJsonRow[]) ?? [],
    memberships: (memberships.data as AdminJsonRow[]) ?? [],
    payments: (payments.data as PaymentRow[]) ?? [],
    services: (services.data as ServiceProviderRow[]) ?? [],
    actions: (actions.data as AdminActionRow[]) ?? [],
    posts: (posts.data as AdminJsonRow[]) ?? [],
    stories: (stories.data as AdminJsonRow[]) ?? [],
    datingActions: (datingActions.data as AdminJsonRow[]) ?? [],
    matches: (matches.data as AdminJsonRow[]) ?? [],
    messageRequests: (messageRequests.data as AdminJsonRow[]) ?? [],
    sentMessages: (sentMessages.data as AdminJsonRow[]) ?? [],
    savedItems: (savedItems.data as AdminJsonRow[]) ?? [],
    follows: (follows.data as AdminJsonRow[]) ?? [],
    connections: (connections.data as AdminJsonRow[]) ?? [],
    notifications: (notifications.data as AdminJsonRow[]) ?? [],
    serviceContacts: (serviceContacts.data as AdminJsonRow[]) ?? [],
    deletionRequests: (deletionRequests.data as AdminJsonRow[]) ?? [],
    legalConsents: (legalConsents.data as AdminJsonRow[]) ?? [],
    errors,
  };
}

async function fetchVerificationDetail(client: AdminSupabaseClient, verificationId: string): Promise<VerificationDetailData> {
  const verification = await client
    .from("profile_verifications")
    .select("*")
    .eq("id", verificationId)
    .is("deleted_at", null)
    .maybeSingle();

  const verificationRow = (verification.data as AdminJsonRow | null) ?? null;
  const userId = stringValue(verificationRow?.user_id);
  const selfieMediaAssetId = stringValue(verificationRow?.selfie_media_asset_id);

  const [
    user,
    selfie,
    photos,
    reports,
    blocks,
    moderationEvents,
    actions,
  ] = await Promise.all([
    userId
      ? fetchAdminProfile(client, userId)
      : Promise.resolve({ data: null, error: null }),
    selfieMediaAssetId
      ? client
        .from("media_assets")
        .select("id,owner_id,bucket,storage_path,external_url,mime_type,byte_size,status,created_at")
        .eq("id", selfieMediaAssetId)
        .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    userId
      ? client
        .from("profile_photos")
        .select("id,storage_path,external_url,sort_order,is_primary,status,created_at")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .order("sort_order")
      : Promise.resolve({ data: [], error: null }),
    userId
      ? client
        .from("reports")
        .select("id,reporter_id,target_user_id,status,category,severity,target_type,target_id,reason,created_at")
        .eq("target_user_id", userId)
        .order("created_at", { ascending: false })
        .limit(12)
      : Promise.resolve({ data: [], error: null }),
    userId
      ? client
        .from("blocks")
        .select("id,blocker_id,blocked_id,reason,created_at")
        .or(`blocker_id.eq.${userId},blocked_id.eq.${userId}`)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(12)
      : Promise.resolve({ data: [], error: null }),
    fetchModerationEvents(client, "profile_verification", verificationId),
    client
      .from("admin_actions")
      .select("id,action,target_type,target_id,created_at")
      .or(`target_id.eq.${verificationId}${userId ? `,target_id.eq.${userId}` : ""}`)
      .order("created_at", { ascending: false })
      .limit(12),
  ]);

  const selfieRow = (selfie.data as AdminJsonRow | null) ?? null;
  const selfieBucket = stringValue(selfieRow?.bucket);
  const selfiePath = stringValue(selfieRow?.storage_path);
  const selfieUrl = await getAdminStoragePreviewUrl(client, selfieBucket, selfiePath, selfieRow?.external_url);

  const profilePhotos = await Promise.all(
    ((photos.data ?? []) as Omit<ProfilePhotoDetailRow, "public_url">[]).map(async (photo) => ({
      ...photo,
      public_url: await getAdminStoragePreviewUrl(client, "profile-photos", stringValue(photo.storage_path), photo.external_url),
    })),
  );

  const errors = [
    verification.error ? `verification: ${verification.error.message}` : "",
    user.error ? `user: ${user.error.message}` : "",
    selfie.error ? `selfie: ${selfie.error.message}` : "",
    photos.error ? `profile photos: ${photos.error.message}` : "",
    reports.error ? `reports: ${reports.error.message}` : "",
    blocks.error ? `blocks: ${blocks.error.message}` : "",
    moderationEvents.error ? `moderation timeline: ${moderationEvents.error.message}` : "",
    actions.error ? `audit: ${actions.error.message}` : "",
  ].filter(Boolean);

  return {
    verification: verificationRow,
    user: (user.data as AdminJsonRow | null) ?? null,
    selfie: selfieRow ? { ...selfieRow, public_url: selfieUrl || null } : null,
    profilePhotos,
    reports: (reports.data as AdminJsonRow[]) ?? [],
    blocks: (blocks.data as AdminJsonRow[]) ?? [],
    moderationEvents: (moderationEvents.data as ModerationEventRow[]) ?? [],
    relatedActions: (actions.data as AdminActionRow[]) ?? [],
    errors,
  };
}

function fetchAdminProfile(client: AdminSupabaseClient, userId: string) {
  return client.rpc("admin_profiles", { target_user_id: userId, row_limit: 1 }).maybeSingle();
}

function fetchAdminProfiles(client: AdminSupabaseClient, userIds: string[]) {
  if (!userIds.length) return Promise.resolve({ data: [] as AdminJsonRow[], error: null });
  return client.rpc("admin_profiles", { target_user_id: null, row_limit: 1000 }).in("user_id", userIds);
}

async function fetchReportDetail(client: AdminSupabaseClient, reportId: string): Promise<ReportDetailData> {
  const report = await client
    .from("reports")
    .select("id,reporter_id,target_user_id,target_type,target_id,reason,details,status,category,severity,evidence_media_asset_ids,target_snapshot,resolution_note,resolved_by,created_at,resolved_at")
    .eq("id", reportId)
    .maybeSingle();
  const row = (report.data as AdminJsonRow | null) ?? null;
  const reporterId = stringValue(row?.reporter_id);
  const targetUserId = stringValue(row?.target_user_id);
  const evidenceIds = Array.isArray(row?.evidence_media_asset_ids) ? (row?.evidence_media_asset_ids as unknown[]).map((item) => String(item)).filter(Boolean) : [];
  const [reporter, targetUser, evidence, moderationEvents, actions] = await Promise.all([
    reporterId ? fetchAdminProfile(client, reporterId) : Promise.resolve({ data: null, error: null }),
    targetUserId ? fetchAdminProfile(client, targetUserId) : Promise.resolve({ data: null, error: null }),
    evidenceIds.length ? client.from("media_assets").select("id,owner_id,bucket,storage_path,external_url,mime_type,byte_size,status,created_at").in("id", evidenceIds) : Promise.resolve({ data: [], error: null }),
    fetchModerationEvents(client, "report", reportId),
    client.from("admin_actions").select("id,action,target_type,target_id,created_at").eq("target_id", reportId).order("created_at", { ascending: false }).limit(20),
  ]);
  const errors = [
    report.error ? `report: ${report.error.message}` : "",
    reporter.error ? `reporter: ${reporter.error.message}` : "",
    targetUser.error ? `target user: ${targetUser.error.message}` : "",
    evidence.error ? `evidence: ${evidence.error.message}` : "",
    moderationEvents.error ? `moderation timeline: ${moderationEvents.error.message}` : "",
    actions.error ? `audit: ${actions.error.message}` : "",
  ].filter(Boolean);
  const evidenceRows = await Promise.all(((evidence.data ?? []) as AdminJsonRow[]).map(async (item) => {
    const bucket = stringValue(item.bucket);
    const storagePath = stringValue(item.storage_path);
    return {
      ...item,
      preview_url: await getAdminStoragePreviewUrl(client, bucket, storagePath, item.external_url),
    };
  }));
  const targetContextResult = row
    ? await fetchReportTargetContext(client, stringValue(row.target_type), stringValue(row.target_id))
    : { row: null, errors: [] };

  return {
    report: row,
    reporter: (reporter.data as AdminJsonRow | null) ?? null,
    targetUser: (targetUser.data as AdminJsonRow | null) ?? null,
    targetSnapshot: (row?.target_snapshot as AdminJsonRow | null) ?? null,
    targetContext: targetContextResult.row,
    evidence: evidenceRows,
    moderationEvents: (moderationEvents.data as ModerationEventRow[]) ?? [],
    relatedActions: (actions.data as AdminActionRow[]) ?? [],
    errors: [...errors, ...targetContextResult.errors],
  };
}

async function fetchReportTargetContext(client: AdminSupabaseClient, targetType: string, targetId: string): Promise<{ row: AdminJsonRow | null; errors: string[] }> {
  if (!targetType || !targetId) return { row: null, errors: [] };

  if (targetType === "comment" || targetType === "post_comment") {
    const comment = await client.from("post_comments").select("id,post_id,author_id,body,status,created_at,deleted_at").eq("id", targetId).maybeSingle();
    return {
      row: comment.data ? { ...(comment.data as AdminJsonRow), context_type: "post_comment" } : null,
      errors: comment.error ? [`target comment: ${comment.error.message}`] : [],
    };
  }

  if (targetType === "answer") {
    const answer = await client.from("answers").select("id,question_id,author_id,body,status,created_at,deleted_at").eq("id", targetId).maybeSingle();
    return {
      row: answer.data ? { ...(answer.data as AdminJsonRow), context_type: "answer" } : null,
      errors: answer.error ? [`target answer: ${answer.error.message}`] : [],
    };
  }

  if (targetType === "service_review") {
    const review = await client.from("service_reviews").select("id,service_id,reviewer_id,rating,body,status,created_at,deleted_at").eq("id", targetId).maybeSingle();
    const reviewRow = (review.data as AdminJsonRow | null) ?? null;
    const serviceId = stringValue(reviewRow?.service_id);
    const service = serviceId
      ? await client.from("services").select("id,provider_id,title,status,created_at,deleted_at").eq("id", serviceId).maybeSingle()
      : { data: null, error: null };
    const serviceRow = (service.data as AdminJsonRow | null) ?? null;
    return {
      row: reviewRow ? {
        ...reviewRow,
        context_type: "service_review",
        provider_id: stringValue(serviceRow?.provider_id) || null,
        service_title: stringValue(serviceRow?.title) || null,
        service_status: stringValue(serviceRow?.status) || null,
      } : null,
      errors: [
        review.error ? `target service review: ${review.error.message}` : "",
        service.error ? `target service: ${service.error.message}` : "",
      ].filter(Boolean),
    };
  }

  if (targetType === "service") {
    const [provider, service] = await Promise.all([
      client.from("service_providers").select("id,owner_id,display_name,business_name,status,category,created_at,deleted_at").eq("id", targetId).maybeSingle(),
      client.from("services").select("id,provider_id,title,status,created_at,deleted_at").eq("id", targetId).maybeSingle(),
    ]);
    const providerRow = (provider.data as AdminJsonRow | null) ?? null;
    const serviceRow = (service.data as AdminJsonRow | null) ?? null;
    return {
      row: providerRow
        ? { ...providerRow, context_type: "service_provider", provider_id: targetId }
        : serviceRow
          ? { ...serviceRow, context_type: "service", provider_id: stringValue(serviceRow.provider_id) || null }
          : null,
      errors: [
        provider.error ? `target provider: ${provider.error.message}` : "",
        service.error ? `target service: ${service.error.message}` : "",
      ].filter(Boolean),
    };
  }

  if (targetType === "message") {
    const message = await client
      .from("messages")
      .select("id,conversation_id,sender_id,body,message_type,media_asset_id,media_uri,shared_entity_type,shared_entity_id,shared_entity_title,shared_entity_image,created_at,deleted_at")
      .eq("id", targetId)
      .maybeSingle();
    const attachments = await client
      .from("message_attachments")
      .select("id,message_id,media_asset_id,storage_path,media_url,media_type,duration_ms,created_at,deleted_at")
      .eq("message_id", targetId)
      .is("deleted_at", null)
      .order("created_at", { ascending: true });

    const messageRow = (message.data as AdminJsonRow | null) ?? null;
    const attachmentRows = ((attachments.data ?? []) as AdminJsonRow[]);
    const mediaAssetIds = Array.from(new Set([
      stringValue(messageRow?.media_asset_id),
      ...attachmentRows.map((item) => stringValue(item.media_asset_id)),
    ].filter(Boolean)));
    const mediaAssets = mediaAssetIds.length
      ? await client.from("media_assets").select("id,bucket,storage_path,external_url,mime_type,byte_size,status,created_at").in("id", mediaAssetIds)
      : { data: [] as AdminJsonRow[], error: null };
    const mediaAssetById = new Map(((mediaAssets.data ?? []) as AdminJsonRow[]).map((item) => [String(item.id), item]));

    const enrichedAttachments = await Promise.all(attachmentRows.map(async (item) => {
      const asset = mediaAssetById.get(stringValue(item.media_asset_id));
      const bucket = stringValue(asset?.bucket);
      const storagePath = stringValue(asset?.storage_path) || stringValue(item.storage_path);
      const directUrl = stringValue(item.media_url);
      return {
        ...item,
        preview_url: await getAdminStoragePreviewUrl(client, bucket, storagePath, asset?.external_url || directUrl),
      };
    }));

    const messageAsset = mediaAssetById.get(stringValue(messageRow?.media_asset_id));
    const messageBucket = stringValue(messageAsset?.bucket);
    const messageStoragePath = stringValue(messageAsset?.storage_path);
    const messagePreviewUrl = stringValue(messageRow?.media_uri)
      || await getAdminStoragePreviewUrl(client, messageBucket, messageStoragePath, messageAsset?.external_url);

    return {
      row: messageRow ? {
        ...messageRow,
        context_type: "message",
        attachment_count: enrichedAttachments.length,
        media_preview_url: messagePreviewUrl,
        attachments: enrichedAttachments,
      } : null,
      errors: [
        message.error ? `target message: ${message.error.message}` : "",
        attachments.error ? `target message attachments: ${attachments.error.message}` : "",
        mediaAssets.error ? `target message media assets: ${mediaAssets.error.message}` : "",
      ].filter(Boolean),
    };
  }

  if (targetType === "conversation") {
    const members = await client.from("conversation_members").select("conversation_id,user_id,created_at").eq("conversation_id", targetId).limit(10);
    return {
      row: { context_type: "conversation", conversation_id: targetId, member_ids: ((members.data ?? []) as AdminJsonRow[]).map((item) => stringValue(item.user_id)).filter(Boolean) },
      errors: members.error ? [`target conversation: ${members.error.message}`] : [],
    };
  }

  return { row: null, errors: [] };
}

async function fetchServiceDetail(client: AdminSupabaseClient, providerId: string): Promise<ServiceDetailData> {
  const provider = await client.from("service_providers").select("*").eq("id", providerId).maybeSingle();
  const providerRow = (provider.data as AdminJsonRow | null) ?? null;
  const ownerId = stringValue(providerRow?.owner_id);
  const [owner, services, offerings, listings, payments, moderationEvents, actions] = await Promise.all([
    ownerId ? fetchAdminProfile(client, ownerId) : Promise.resolve({ data: null, error: null }),
    client.from("services").select("id,title,description,price_label,location_label,status,duration_label,tags,sort_order,created_at,updated_at,deleted_at").eq("provider_id", providerId).order("sort_order").limit(20),
    client.from("service_offerings").select("id,service_id,name,description,price_label,duration_label,sort_order,status,created_at,updated_at,deleted_at").eq("provider_id", providerId).order("sort_order").limit(30),
    client.from("service_listings").select("id,listing_period,status,payment_transaction_id,starts_at,expires_at,activated_at,cancelled_at,metadata,created_at,updated_at").eq("provider_id", providerId).order("created_at", { ascending: false }).limit(20),
    ownerId ? client.from("payment_transactions").select("id,user_id,provider,provider_reference,purpose,status,amount_cents,currency,metadata,created_at,updated_at").eq("user_id", ownerId).order("created_at", { ascending: false }).limit(10) : Promise.resolve({ data: [], error: null }),
    fetchModerationEvents(client, "service_provider", providerId),
    client.from("admin_actions").select("id,action,target_type,target_id,created_at").eq("target_id", providerId).order("created_at", { ascending: false }).limit(20),
  ]);
  const serviceIds = ((services.data ?? []) as AdminJsonRow[]).map((service) => stringValue(service.id)).filter(Boolean);
  const [gallery, reviews, contacts] = await Promise.all([
    serviceIds.length ? client.from("service_gallery").select("id,service_id,media_asset_id,sort_order,created_at").in("service_id", serviceIds).order("sort_order").limit(40) : Promise.resolve({ data: [], error: null }),
    serviceIds.length ? client.from("service_reviews").select("id,service_id,reviewer_id,rating,body,status,created_at,deleted_at").in("service_id", serviceIds).limit(20) : Promise.resolve({ data: [], error: null }),
    serviceIds.length ? client.from("service_contacts").select("id,service_id,requester_id,message,created_at").in("service_id", serviceIds).limit(20) : Promise.resolve({ data: [], error: null }),
  ]);
  const galleryRows = (gallery.data ?? []) as AdminJsonRow[];
  const galleryAssetIds = galleryRows.map((item) => stringValue(item.media_asset_id)).filter(Boolean);
  const galleryAssets = galleryAssetIds.length
    ? await client.from("media_assets").select("id,bucket,storage_path,external_url,status,mime_type,byte_size,created_at").in("id", galleryAssetIds)
    : { data: [], error: null };
  const galleryAssetById = new Map(((galleryAssets.data ?? []) as AdminJsonRow[]).map((item) => [String(item.id), item]));
  const galleryWithUrls = await Promise.all(galleryRows.map(async (item) => {
    const asset = galleryAssetById.get(stringValue(item.media_asset_id));
    const bucket = stringValue(asset?.bucket);
    const storagePath = stringValue(asset?.storage_path);
    return {
      ...item,
      preview_url: await getAdminStoragePreviewUrl(client, bucket, storagePath, asset?.external_url),
      asset_status: stringValue(asset?.status) || null,
      asset_mime_type: stringValue(asset?.mime_type) || null,
    };
  }));
  const errors = [
    provider.error ? `provider: ${provider.error.message}` : "",
    owner.error ? `owner: ${owner.error.message}` : "",
    services.error ? `services: ${services.error.message}` : "",
    offerings.error ? `offerings: ${offerings.error.message}` : "",
    listings.error ? `listings: ${listings.error.message}` : "",
    gallery.error ? `gallery: ${gallery.error.message}` : "",
    galleryAssets.error ? `gallery media assets: ${galleryAssets.error.message}` : "",
    reviews.error ? `reviews: ${reviews.error.message}` : "",
    contacts.error ? `contacts: ${contacts.error.message}` : "",
    payments.error ? `payments: ${payments.error.message}` : "",
    moderationEvents.error ? `moderation timeline: ${moderationEvents.error.message}` : "",
    actions.error ? `audit: ${actions.error.message}` : "",
  ].filter(Boolean);

  return {
    provider: providerRow,
    owner: (owner.data as AdminJsonRow | null) ?? null,
    services: (services.data as AdminJsonRow[]) ?? [],
    offerings: (offerings.data as AdminJsonRow[]) ?? [],
    listings: (listings.data as AdminJsonRow[]) ?? [],
    gallery: galleryWithUrls,
    reviews: (reviews.data as AdminJsonRow[]) ?? [],
    contacts: (contacts.data as AdminJsonRow[]) ?? [],
    payments: (payments.data as PaymentRow[]) ?? [],
    moderationEvents: (moderationEvents.data as ModerationEventRow[]) ?? [],
    relatedActions: (actions.data as AdminActionRow[]) ?? [],
    errors,
  };
}

async function fetchPaymentDetail(client: AdminSupabaseClient, paymentId: string): Promise<PaymentDetailData> {
  const payment = await client.from("payment_transactions").select("*").eq("id", paymentId).maybeSingle();
  const paymentRow = (payment.data as AdminJsonRow | null) ?? null;
  const userId = stringValue(paymentRow?.user_id);
  const provider = stringValue(paymentRow?.provider);
  const providerReference = stringValue(paymentRow?.provider_reference);
  const paymentMetadata = paymentRow?.metadata && typeof paymentRow.metadata === "object" && !Array.isArray(paymentRow.metadata)
    ? paymentRow.metadata as AdminJsonRow
    : null;
  const providerEventId = stringValue(paymentMetadata?.revenuecat_event_id) || providerReference;
  const [user, membership, entitlements, receipts, listings, events, actions] = await Promise.all([
    userId ? fetchAdminProfile(client, userId) : Promise.resolve({ data: null, error: null }),
    userId ? client.from("memberships").select("*").eq("user_id", userId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    userId ? client.from("subscription_entitlements").select("id,user_id,provider,product_id,original_transaction_id,tier,status,starts_at,expires_at,auto_renews,environment,last_verified_at").eq("user_id", userId).order("last_verified_at", { ascending: false }).limit(20) : Promise.resolve({ data: [], error: null }),
    client.from("payment_receipts").select("id,user_id,transaction_id,receipt_number,document_type,provider,platform,provider_order_id,product_id,status,amount_cents,tax_cents,currency,issued_at").eq("transaction_id", paymentId).order("issued_at", { ascending: false }).limit(20),
    client.from("service_listings").select("id,provider_id,listing_period,status,payment_transaction_id,starts_at,expires_at,activated_at,cancelled_at,created_at,updated_at").eq("payment_transaction_id", paymentId).limit(20),
    provider && providerEventId
      ? client.from("payment_events").select("id,provider,provider_event_id,event_type,payload,processed_at,created_at").eq("provider", provider).eq("provider_event_id", providerEventId).limit(20)
      : Promise.resolve({ data: [], error: null }),
    client.from("admin_actions").select("id,action,target_type,target_id,created_at").eq("target_id", paymentId).order("created_at", { ascending: false }).limit(20),
  ]);
  const errors = [
    payment.error ? `payment: ${payment.error.message}` : "",
    user.error ? `user: ${user.error.message}` : "",
    membership.error ? `membership: ${membership.error.message}` : "",
    entitlements.error ? `entitlements: ${entitlements.error.message}` : "",
    receipts.error ? `receipts: ${receipts.error.message}` : "",
    listings.error ? `listings: ${listings.error.message}` : "",
    events.error ? `payment events: ${events.error.message}` : "",
    actions.error ? `audit: ${actions.error.message}` : "",
  ].filter(Boolean);

  return {
    payment: paymentRow,
    user: (user.data as AdminJsonRow | null) ?? null,
    membership: (membership.data as AdminJsonRow | null) ?? null,
    entitlements: (entitlements.data as AdminJsonRow[]) ?? [],
    receipts: (receipts.data as AdminJsonRow[]) ?? [],
    listings: (listings.data as AdminJsonRow[]) ?? [],
    events: (events.data as AdminJsonRow[]) ?? [],
    relatedActions: (actions.data as AdminActionRow[]) ?? [],
    errors,
  };
}

async function fetchEventDetail(client: AdminSupabaseClient, eventId: string): Promise<EventDetailData> {
  const event = await client.from("events").select("*").eq("id", eventId).maybeSingle();
  const eventRow = (event.data as AdminJsonRow | null) ?? null;
  const organizerId = stringValue(eventRow?.organizer_id);
  const [organizer, rsvps, reports, moderationEvents, actions] = await Promise.all([
    organizerId ? fetchAdminProfile(client, organizerId) : Promise.resolve({ data: null, error: null }),
    client.from("event_rsvps").select("event_id,user_id,status,created_at").eq("event_id", eventId).limit(40),
    client.from("reports").select("id,reporter_id,target_user_id,status,category,severity,reason,created_at").eq("target_type", "event").eq("target_id", eventId).order("created_at", { ascending: false }).limit(20),
    fetchModerationEvents(client, "event", eventId),
    client.from("admin_actions").select("id,action,target_type,target_id,created_at").eq("target_id", eventId).order("created_at", { ascending: false }).limit(20),
  ]);
  const errors = [
    event.error ? `event: ${event.error.message}` : "",
    organizer.error ? `organizer: ${organizer.error.message}` : "",
    rsvps.error ? `rsvps: ${rsvps.error.message}` : "",
    reports.error ? `reports: ${reports.error.message}` : "",
    moderationEvents.error ? `moderation timeline: ${moderationEvents.error.message}` : "",
    actions.error ? `audit: ${actions.error.message}` : "",
  ].filter(Boolean);
  const coverMediaId = stringValue(eventRow?.cover_media_asset_id);
  const coverImageUrl = stringValue(eventRow?.cover_image_url);
  const coverMedia = coverMediaId
    ? await client.from("media_assets").select("id,bucket,storage_path,external_url,status").eq("id", coverMediaId).maybeSingle()
    : { data: null, error: null };
  const coverMediaRow = (coverMedia.data as AdminJsonRow | null) ?? null;
  const coverUrl = await getAdminStoragePreviewUrl(client, stringValue(coverMediaRow?.bucket), stringValue(coverMediaRow?.storage_path), coverMediaRow?.external_url || coverImageUrl);
  if (coverMedia.error) errors.push(`cover media: ${coverMedia.error.message}`);

  return {
    event: eventRow ? { ...eventRow, cover_preview_url: coverUrl || null } : null,
    organizer: (organizer.data as AdminJsonRow | null) ?? null,
    rsvps: (rsvps.data as AdminJsonRow[]) ?? [],
    reports: (reports.data as AdminJsonRow[]) ?? [],
    moderationEvents: (moderationEvents.data as ModerationEventRow[]) ?? [],
    relatedActions: (actions.data as AdminActionRow[]) ?? [],
    errors,
  };
}

async function fetchQuestionDetail(client: AdminSupabaseClient, questionId: string): Promise<QuestionDetailData> {
  const question = await client.from("questions").select("*").eq("id", questionId).maybeSingle();
  const questionRow = (question.data as AdminJsonRow | null) ?? null;
  const authorId = stringValue(questionRow?.author_id);
  const [author, answers, reports, moderationEvents, actions] = await Promise.all([
    authorId ? fetchAdminProfile(client, authorId) : Promise.resolve({ data: null, error: null }),
    client.from("answers").select("id,question_id,author_id,body,status,is_best_answer,created_at,deleted_at").eq("question_id", questionId).order("created_at", { ascending: false }).limit(40),
    client.from("reports").select("id,reporter_id,target_user_id,status,category,severity,reason,created_at").eq("target_type", "question").eq("target_id", questionId).order("created_at", { ascending: false }).limit(20),
    fetchModerationEvents(client, "question", questionId),
    client.from("admin_actions").select("id,action,target_type,target_id,created_at").eq("target_id", questionId).order("created_at", { ascending: false }).limit(20),
  ]);
  const errors = [
    question.error ? `question: ${question.error.message}` : "",
    author.error ? `author: ${author.error.message}` : "",
    answers.error ? `answers: ${answers.error.message}` : "",
    reports.error ? `reports: ${reports.error.message}` : "",
    moderationEvents.error ? `moderation timeline: ${moderationEvents.error.message}` : "",
    actions.error ? `audit: ${actions.error.message}` : "",
  ].filter(Boolean);

  return {
    question: questionRow,
    author: (author.data as AdminJsonRow | null) ?? null,
    answers: (answers.data as AdminJsonRow[]) ?? [],
    reports: (reports.data as AdminJsonRow[]) ?? [],
    moderationEvents: (moderationEvents.data as ModerationEventRow[]) ?? [],
    relatedActions: (actions.data as AdminActionRow[]) ?? [],
    errors,
  };
}

async function fetchPostDetail(client: AdminSupabaseClient, postId: string): Promise<PostDetailData> {
  const post = await client.from("posts").select("*").eq("id", postId).maybeSingle();
  const postRow = (post.data as AdminJsonRow | null) ?? null;
  const authorId = stringValue(postRow?.author_id);
  const [author, media, comments, reactions, reports, moderationEvents, actions] = await Promise.all([
    authorId ? fetchAdminProfile(client, authorId) : Promise.resolve({ data: null, error: null }),
    client.from("post_media").select("id,post_id,media_asset_id,storage_path,media_url,media_type,sort_order,created_at,deleted_at").eq("post_id", postId).order("sort_order").limit(20),
    client.from("post_comments").select("id,post_id,author_id,body,status,created_at,deleted_at").eq("post_id", postId).order("created_at", { ascending: false }).limit(40),
    client.from("post_reactions").select("post_id,user_id,reaction,created_at").eq("post_id", postId).limit(80),
    client.from("reports").select("id,reporter_id,target_user_id,status,category,severity,reason,created_at").eq("target_type", "post").eq("target_id", postId).order("created_at", { ascending: false }).limit(20),
    fetchModerationEvents(client, "post", postId),
    client.from("admin_actions").select("id,action,target_type,target_id,created_at").eq("target_id", postId).order("created_at", { ascending: false }).limit(20),
  ]);
  const commentIds = ((comments.data ?? []) as AdminJsonRow[]).map((comment) => stringValue(comment.id)).filter(Boolean);
  const commentReactions = commentIds.length
    ? await client.from("post_comment_reactions").select("comment_id,user_id,reaction,created_at").in("comment_id", commentIds).limit(120)
    : { data: [], error: null };
  const mediaRows = (media.data ?? []) as AdminJsonRow[];
  const mediaAssetIds = mediaRows.map((item) => stringValue(item.media_asset_id)).filter(Boolean);
  const mediaAssets = mediaAssetIds.length
    ? await client.from("media_assets").select("id,bucket,storage_path,external_url,status,mime_type,byte_size,created_at").in("id", mediaAssetIds)
    : { data: [], error: null };
  const mediaAssetById = new Map(((mediaAssets.data ?? []) as AdminJsonRow[]).map((item) => [String(item.id), item]));
  const mediaWithUrls = await Promise.all(mediaRows.map(async (item) => {
    const directUrl = stringValue(item.media_url);
    const asset = mediaAssetById.get(stringValue(item.media_asset_id));
    const bucket = stringValue(asset?.bucket);
    const storagePath = stringValue(asset?.storage_path) || stringValue(item.storage_path);
    return {
      ...item,
      preview_url: await getAdminStoragePreviewUrl(client, bucket, storagePath, asset?.external_url || directUrl),
      asset_status: stringValue(asset?.status) || null,
      asset_mime_type: stringValue(asset?.mime_type) || null,
    };
  }));
  const errors = [
    post.error ? `post: ${post.error.message}` : "",
    author.error ? `author: ${author.error.message}` : "",
    media.error ? `media: ${media.error.message}` : "",
    mediaAssets.error ? `media assets: ${mediaAssets.error.message}` : "",
    comments.error ? `comments: ${comments.error.message}` : "",
    reactions.error ? `reactions: ${reactions.error.message}` : "",
    commentReactions.error ? `comment reactions: ${commentReactions.error.message}` : "",
    reports.error ? `reports: ${reports.error.message}` : "",
    moderationEvents.error ? `moderation timeline: ${moderationEvents.error.message}` : "",
    actions.error ? `audit: ${actions.error.message}` : "",
  ].filter(Boolean);

  return {
    post: postRow,
    author: (author.data as AdminJsonRow | null) ?? null,
    media: mediaWithUrls,
    comments: (comments.data as AdminJsonRow[]) ?? [],
    reactions: (reactions.data as AdminJsonRow[]) ?? [],
    commentReactions: (commentReactions.data as AdminJsonRow[]) ?? [],
    reports: (reports.data as AdminJsonRow[]) ?? [],
    moderationEvents: (moderationEvents.data as ModerationEventRow[]) ?? [],
    relatedActions: (actions.data as AdminActionRow[]) ?? [],
    errors,
  };
}

async function fetchStoryDetail(client: AdminSupabaseClient, storyId: string): Promise<StoryDetailData> {
  const story = await client.from("stories").select("*").eq("id", storyId).maybeSingle();
  const storyRow = (story.data as AdminJsonRow | null) ?? null;
  const authorId = stringValue(storyRow?.author_id);
  const mediaAssetId = stringValue(storyRow?.media_asset_id);
  const [author, media, views, reactions, reports, moderationEvents, actions] = await Promise.all([
    authorId ? fetchAdminProfile(client, authorId) : Promise.resolve({ data: null, error: null }),
    mediaAssetId ? client.from("media_assets").select("id,bucket,storage_path,external_url,status,mime_type,byte_size,created_at").eq("id", mediaAssetId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    client.from("story_views").select("story_id,viewer_id,viewed_at").eq("story_id", storyId).limit(120),
    client.from("story_reactions").select("story_id,user_id,reaction,created_at").eq("story_id", storyId).limit(120),
    client.from("reports").select("id,reporter_id,target_user_id,status,category,severity,reason,created_at").eq("target_type", "story").eq("target_id", storyId).order("created_at", { ascending: false }).limit(20),
    fetchModerationEvents(client, "story", storyId),
    client.from("admin_actions").select("id,action,target_type,target_id,created_at").eq("target_id", storyId).order("created_at", { ascending: false }).limit(20),
  ]);
  const mediaRow = (media.data as AdminJsonRow | null) ?? null;
  const bucket = stringValue(mediaRow?.bucket);
  const storagePath = stringValue(mediaRow?.storage_path);
  const errors = [
    story.error ? `story: ${story.error.message}` : "",
    author.error ? `author: ${author.error.message}` : "",
    media.error ? `media: ${media.error.message}` : "",
    views.error ? `views: ${views.error.message}` : "",
    reactions.error ? `reactions: ${reactions.error.message}` : "",
    reports.error ? `reports: ${reports.error.message}` : "",
    moderationEvents.error ? `moderation timeline: ${moderationEvents.error.message}` : "",
    actions.error ? `audit: ${actions.error.message}` : "",
  ].filter(Boolean);

  return {
    story: storyRow,
    author: (author.data as AdminJsonRow | null) ?? null,
    media: mediaRow ? { ...mediaRow, preview_url: await getAdminStoragePreviewUrl(client, bucket, storagePath, mediaRow.external_url) } : null,
    views: (views.data as AdminJsonRow[]) ?? [],
    reactions: (reactions.data as AdminJsonRow[]) ?? [],
    reports: (reports.data as AdminJsonRow[]) ?? [],
    moderationEvents: (moderationEvents.data as ModerationEventRow[]) ?? [],
    relatedActions: (actions.data as AdminActionRow[]) ?? [],
    errors,
  };
}

export default function AdminPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [recoveryState, setRecoveryState] = useState("idle");
  const isPasswordRecovery = recoveryState === "checking" || recoveryState === "ready";
  const initialRecoveryUrl = useRef(typeof window !== "undefined" ? window.location.href : "");
  const recoveryVerifiedRef = useRef(false);
  const stopRecoveryWatchRef = useRef<(() => void) | null>(null);
  const [profile, setProfile] = useState<AdminProfile | null>(null);
  const [data, setData] = useState<AdminData>(emptyAdminData);
  const [status, setStatus] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isPasswordResetBusy, setIsPasswordResetBusy] = useState(false);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [isLoadingMoreUsers, setIsLoadingMoreUsers] = useState(false);
  const [isLoadingMoreSyntheticUsers, setIsLoadingMoreSyntheticUsers] = useState(false);
  const [isUserSearchBusy, setIsUserSearchBusy] = useState(false);
  const [userSearchRows, setUserSearchRows] = useState<UserRow[]>([]);
  const [userSearchTotal, setUserSearchTotal] = useState<number | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [syntheticSearchRows, setSyntheticSearchRows] = useState<SyntheticUserRow[]>([]);
  const [syntheticSearchTotal, setSyntheticSearchTotal] = useState<number | null>(null);
  const [isSyntheticSearchBusy, setIsSyntheticSearchBusy] = useState(false);
  const [activeSection, setActiveSection] = useState<AdminSectionKey>("dashboard");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [adminTheme, setAdminTheme] = useState<AdminTheme>("clean-light");
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [userDetail, setUserDetail] = useState<UserDetailData | null>(null);
  const [isLoadingUserDetail, setIsLoadingUserDetail] = useState(false);
  const [authActionBusyId, setAuthActionBusyId] = useState<string | null>(null);
  const [profileEditBusyKey, setProfileEditBusyKey] = useState<ProfileDataSectionKey | null>(null);
  const [contentEditBusyKey, setContentEditBusyKey] = useState<string | null>(null);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [reportDetail, setReportDetail] = useState<ReportDetailData | null>(null);
  const [isLoadingReportDetail, setIsLoadingReportDetail] = useState(false);
  const [selectedVerificationId, setSelectedVerificationId] = useState<string | null>(null);
  const [verificationDetail, setVerificationDetail] = useState<VerificationDetailData | null>(null);
  const [isLoadingVerificationDetail, setIsLoadingVerificationDetail] = useState(false);
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null);
  const [serviceDetail, setServiceDetail] = useState<ServiceDetailData | null>(null);
  const [isLoadingServiceDetail, setIsLoadingServiceDetail] = useState(false);
  const [selectedPaymentId, setSelectedPaymentId] = useState<string | null>(null);
  const [paymentDetail, setPaymentDetail] = useState<PaymentDetailData | null>(null);
  const [isLoadingPaymentDetail, setIsLoadingPaymentDetail] = useState(false);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [eventDetail, setEventDetail] = useState<EventDetailData | null>(null);
  const [isLoadingEventDetail, setIsLoadingEventDetail] = useState(false);
  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(null);
  const [questionDetail, setQuestionDetail] = useState<QuestionDetailData | null>(null);
  const [isLoadingQuestionDetail, setIsLoadingQuestionDetail] = useState(false);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [postDetail, setPostDetail] = useState<PostDetailData | null>(null);
  const [isLoadingPostDetail, setIsLoadingPostDetail] = useState(false);
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(null);
  const [storyDetail, setStoryDetail] = useState<StoryDetailData | null>(null);
  const [isLoadingStoryDetail, setIsLoadingStoryDetail] = useState(false);
  const [syntheticCleanupResult, setSyntheticCleanupResult] = useState<SyntheticCleanupResult | null>(null);
  const [isSyntheticCleanupBusy, setIsSyntheticCleanupBusy] = useState(false);
  const [syntheticBatchToHide, setSyntheticBatchToHide] = useState("");
  const [masterDataTable, setMasterDataTable] = useState<MasterDataTableKey>("profile_options");
  const [masterDataEditingId, setMasterDataEditingId] = useState<string | null>(null);
  const [masterDataDraft, setMasterDataDraft] = useState(() => buildMasterDataDraft("profile_options"));
  const [isMasterDataBusy, setIsMasterDataBusy] = useState(false);
  const profileLoadVersionRef = useRef(0);
  const dashboardLoadVersionRef = useRef(0);
  const userSearchVersionRef = useRef(0);
  const syntheticSearchVersionRef = useRef(0);
  const detailLoadVersionRef = useRef(0);

  const adminSupabase = useMemo(() => {
    if (!hasSupabaseConfig()) return null;
    return getSupabaseClient();
  }, []);
  const isAdmin = Boolean(
    profile
    && (profile.role === "admin" || profile.role === "super_admin")
    && profile.status === "active"
    && !profile.deleted_at
    && profile.is_synthetic_user !== true
  );
  const adminName = useMemo(() => profile?.display_name || profile?.email || "Admin", [profile]);
  const { request: confirmAccountAction, dialog: accountActionDialog } = useModerationConfirmation(
    isAdmin ? `${profile?.user_id}:${profile?.role}:${activeSection}:${selectedUserId ?? "list"}` : null,
  );
  const { run: runModeration, dialog: moderationDialog, notice: moderationNotice } = useModerationActions(
    isAdmin ? `${profile?.user_id}:${profile?.role}:${activeSection}` : null,
    adminSupabase, profile?.user_id ?? null, async () => { await loadDashboard({ force: true }); },
    clearAdminDetailState,
  );
  const { run: runDataEdit, notice: dataEditNotice } = useDataEdits(
    isAdmin ? `${profile?.user_id}:${profile?.role}` : null,
    adminSupabase, profile?.user_id ?? null, async () => {
      clearAdminDetailState();
      setMasterDataEditingId(null);
      setMasterDataDraft(buildMasterDataDraft(masterDataTable));
      await loadDashboard({ force: true });
    },
  );
  const dataEditDrawerOpen = Boolean(selectedUserId || selectedReportId || selectedVerificationId || selectedServiceId ||
    selectedPaymentId || selectedEventId || selectedQuestionId || selectedPostId || selectedStoryId);
  const actionItems = useMemo(() => buildActionItems(data), [data]);
  const editableChoices = useMemo(() => buildEditableChoiceMap(data.masterData), [data.masterData]);
  const isUserServerSearch = activeSection === "users" && (search.trim().length >= 2 || statusFilter !== "all" || typeFilter !== "all");
  const isSyntheticServerSearch = activeSection === "synthetic-users" && (search.trim().length >= 2 || statusFilter !== "all" || typeFilter !== "all");
  const filteredRows = useMemo(() => (
    isUserServerSearch
      ? getFilteredSectionRows("users", userSearchRows, "", "all", "all")
      : isSyntheticServerSearch
        ? getFilteredSectionRows("synthetic-users", syntheticSearchRows, "", "all", "all")
      : getFilteredRows(activeSection, data, search, statusFilter, typeFilter)
  ), [activeSection, data, isSyntheticServerSearch, isUserServerSearch, search, statusFilter, syntheticSearchRows, typeFilter, userSearchRows]);
  const activeSectionTotal = useMemo<SectionTotalSummary | undefined>(() => {
    if (isSyntheticServerSearch) {
      return {
        total: syntheticSearchTotal,
        hint: isSyntheticSearchBusy ? "Searching synthetic profiles through Supabase readiness RPC..." : "Server-side synthetic readiness search.",
      };
    }
    if (!isUserServerSearch) return data.sectionTotals[activeSection];
    return {
      total: userSearchTotal,
      hint: isUserSearchBusy ? "Searching/filtering all Supabase profiles..." : "Server-side Supabase profile search/filter.",
    };
  }, [activeSection, data.sectionTotals, isSyntheticSearchBusy, isSyntheticServerSearch, isUserSearchBusy, isUserServerSearch, syntheticSearchTotal, userSearchTotal]);
  const statusFilterOptions = useMemo(() => getStatusFilterOptions(activeSection), [activeSection]);
  const typeFilterOptions = useMemo(() => getTypeFilterOptions(activeSection, data), [activeSection, data]);
  const globalSearchResults = useMemo(() => getGlobalSearchResults(data, search), [data, search]);

  function clearAdminDetailState() {
    detailLoadVersionRef.current += 1;
    setActionBusyId(null);
    setAuthActionBusyId(null);
    setProfileEditBusyKey(null);
    setContentEditBusyKey(null);
    setSelectedUserId(null);
    setUserDetail(null);
    setIsLoadingUserDetail(false);
    setSelectedReportId(null);
    setReportDetail(null);
    setIsLoadingReportDetail(false);
    setSelectedVerificationId(null);
    setVerificationDetail(null);
    setIsLoadingVerificationDetail(false);
    setSelectedServiceId(null);
    setServiceDetail(null);
    setIsLoadingServiceDetail(false);
    setSelectedPaymentId(null);
    setPaymentDetail(null);
    setIsLoadingPaymentDetail(false);
    setSelectedEventId(null);
    setEventDetail(null);
    setIsLoadingEventDetail(false);
    setSelectedQuestionId(null);
    setQuestionDetail(null);
    setIsLoadingQuestionDetail(false);
    setSelectedPostId(null);
    setPostDetail(null);
    setIsLoadingPostDetail(false);
    setSelectedStoryId(null);
    setStoryDetail(null);
    setIsLoadingStoryDetail(false);
  }

  function prepareAdminDetailOpen() {
    clearAdminDetailState();
    return detailLoadVersionRef.current;
  }

  async function loadProfile() {
    const loadVersion = ++profileLoadVersionRef.current;
    try {
      if (adminPasswordRecoveryEntry(initialRecoveryUrl.current) !== "idle" || isAdminPasswordRecoveryUrl(window.location.href)) {
        setProfile(null);
        return;
      }
      if (!hasSupabaseConfig()) {
        setStatus("Supabase admin env is not configured.");
        return;
      }
      if (!adminSupabase) {
        setStatus("Supabase admin env is not configured.");
        return;
      }

      const { data: userData } = await adminSupabase.auth.getUser();
      if (loadVersion !== profileLoadVersionRef.current) return;
      const user = userData.user;
      if (!user) {
        dashboardLoadVersionRef.current += 1;
        userSearchVersionRef.current += 1;
        syntheticSearchVersionRef.current += 1;
        setProfile(null);
        setData(emptyAdminData);
        setUserSearchRows([]);
        setUserSearchTotal(null);
        setSyntheticSearchRows([]);
        setSyntheticSearchTotal(null);
        setIsLoadingData(false);
        setIsLoadingMoreUsers(false);
        setIsUserSearchBusy(false);
        setIsSyntheticSearchBusy(false);
        setIsLoadingMoreSyntheticUsers(false);
        clearAdminDetailState();
        return;
      }

      const { data: profileRow, error } = await adminSupabase
        .rpc("admin_profiles", { target_user_id: user.id, row_limit: 1 })
        .maybeSingle();

      if (error) {
        if (loadVersion !== profileLoadVersionRef.current) return;
        setStatus(error.message);
        return;
      }

      if (loadVersion !== profileLoadVersionRef.current) return;
      const nextProfile = profileRow as AdminProfile | null;
      const isEligibleAdmin = Boolean(
        nextProfile
        && ["admin", "super_admin"].includes(nextProfile.role)
        && nextProfile.status === "active"
        && !nextProfile.deleted_at
        && !nextProfile.is_synthetic_user,
      );
      if (!isEligibleAdmin) {
        setProfile(null);
        setStatus("This account does not have active administrator access.");
        return;
      }
      setProfile(nextProfile);
    } catch (error) {
      if (loadVersion !== profileLoadVersionRef.current) return;
      setStatus(error instanceof Error ? error.message : "Could not load admin profile.");
    }
  }

  async function loadDashboard(options: { force?: boolean } = {}) {
    if (!isAdmin) return;
    if (isLoadingData && !options.force) return;
    if (!adminSupabase) {
      setStatus("Supabase admin env is not configured.");
      return;
    }
    const loadVersion = ++dashboardLoadVersionRef.current;
    setIsLoadingData(true);
    setStatus(null);
    try {
      const nextData = await withAdminLoadTimeout(fetchAdminData(adminSupabase));
      if (loadVersion !== dashboardLoadVersionRef.current) return;
      setData(nextData);
      setLastRefreshedAt(new Date().toISOString());
    } catch (error) {
      if (loadVersion !== dashboardLoadVersionRef.current) return;
      setStatus(error instanceof Error ? error.message : "Could not load admin dashboard.");
    } finally {
      if (loadVersion === dashboardLoadVersionRef.current) setIsLoadingData(false);
    }
  }

  async function loadUserSearch(offset = 0) {
    if (!isAdmin || !adminSupabase) return;
    const searchVersion = ++userSearchVersionRef.current;
    const term = search.trim();
    if (term.length < 2 && statusFilter === "all" && typeFilter === "all") {
      setUserSearchRows([]);
      setUserSearchTotal(null);
      setIsUserSearchBusy(false);
      return;
    }

    setIsUserSearchBusy(true);
    setStatus(null);
    try {
      const result = await withAdminLoadTimeout(searchAdminUsers(adminSupabase, term, statusFilter, typeFilter, offset));
      if (searchVersion !== userSearchVersionRef.current) return;
      setUserSearchTotal(result.total);
      setUserSearchRows((current) => {
        if (offset === 0) return result.rows;
        const existingIds = new Set(current.map((user) => user.user_id));
        return [
          ...current,
          ...result.rows.filter((user) => !existingIds.has(user.user_id)),
        ];
      });
    } catch (error) {
      if (searchVersion !== userSearchVersionRef.current) return;
      setStatus(error instanceof Error ? error.message : "Could not search users.");
    } finally {
      if (searchVersion === userSearchVersionRef.current) setIsUserSearchBusy(false);
    }
  }

  async function loadSyntheticSearch(offset = 0) {
    if (!isAdmin || !adminSupabase) return;
    if (!isSyntheticServerSearch) {
      setSyntheticSearchRows([]);
      setSyntheticSearchTotal(null);
      return;
    }

    const searchVersion = ++syntheticSearchVersionRef.current;
    setIsSyntheticSearchBusy(true);
    setStatus(null);
    try {
      const sourceFilter = typeFilter === "all" ? "all" : typeFilter;
      const result = await withAdminLoadTimeout(fetchSyntheticUsersPage(adminSupabase, offset, ADMIN_USER_PAGE_SIZE, search, statusFilter, sourceFilter));
      if (searchVersion !== syntheticSearchVersionRef.current) return;
      if (result.error) setStatus(result.error);
      setSyntheticSearchTotal(result.total);
      setSyntheticSearchRows((current) => {
        if (offset === 0) return result.rows;
        const existingIds = new Set(current.map((user) => user.user_id));
        return [
          ...current,
          ...result.rows.filter((user) => !existingIds.has(user.user_id)),
        ];
      });
    } catch (error) {
      if (searchVersion !== syntheticSearchVersionRef.current) return;
      setStatus(error instanceof Error ? error.message : "Could not search synthetic users.");
    } finally {
      if (searchVersion === syntheticSearchVersionRef.current) setIsSyntheticSearchBusy(false);
    }
  }

  async function loadMoreUsers() {
    if (!isAdmin || !adminSupabase || isLoadingMoreUsers) return;
    if (isUserServerSearch) {
      const loadedSearchCount = userSearchRows.length;
      if (typeof userSearchTotal === "number" && loadedSearchCount >= userSearchTotal) return;
      setIsLoadingMoreUsers(true);
      try {
        await loadUserSearch(loadedSearchCount);
      } finally {
        setIsLoadingMoreUsers(false);
      }
      return;
    }

    const loadedCount = data.users.length;
    const totalCount = data.sectionTotals.users?.total;
    if (typeof totalCount === "number" && loadedCount >= totalCount) return;

    setIsLoadingMoreUsers(true);
    setStatus(null);
    try {
      const nextUsers = await withAdminLoadTimeout(fetchAdminUsersPage(adminSupabase, loadedCount));
      setData((current) => {
        const existingIds = new Set(current.users.map((user) => user.user_id));
        return {
          ...current,
          users: [
            ...current.users,
            ...nextUsers.filter((user) => !existingIds.has(user.user_id)),
          ],
        };
      });
      setLastRefreshedAt(new Date().toISOString());
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not load more users.");
    } finally {
      setIsLoadingMoreUsers(false);
    }
  }

  async function loadMoreSyntheticUsers() {
    if (!isAdmin || !adminSupabase || isLoadingMoreSyntheticUsers) return;
    const loadedCount = isSyntheticServerSearch ? syntheticSearchRows.length : data.syntheticUsers.length;
    const totalCount = isSyntheticServerSearch ? syntheticSearchTotal : data.sectionTotals["synthetic-users"]?.total;
    if (typeof totalCount === "number" && loadedCount >= totalCount) return;

    setIsLoadingMoreSyntheticUsers(true);
    setStatus(null);
    try {
      if (isSyntheticServerSearch) {
        await loadSyntheticSearch(loadedCount);
        return;
      }
      const sourceFilter = typeFilter === "all" ? "all" : typeFilter;
      const nextPage = await withAdminLoadTimeout(fetchSyntheticUsersPage(adminSupabase, loadedCount, ADMIN_USER_PAGE_SIZE, "", "all", sourceFilter));
      if (nextPage.error) setStatus(nextPage.error);
      setData((current) => {
        const existingIds = new Set(current.syntheticUsers.map((user) => user.user_id));
        return {
          ...current,
          syntheticUsers: [
            ...current.syntheticUsers,
            ...nextPage.rows.filter((user) => !existingIds.has(user.user_id)),
          ],
        };
      });
      setLastRefreshedAt(new Date().toISOString());
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not load more synthetic users.");
    } finally {
      setIsLoadingMoreSyntheticUsers(false);
    }
  }

  async function refreshSyntheticServerSearchIfActive() {
    if (isSyntheticServerSearch) {
      await loadSyntheticSearch(0);
    }
  }

  useEffect(() => {
    void loadProfile();
  }, []);

  useEffect(() => {
    if (!isUserServerSearch) {
      setUserSearchRows([]);
      setUserSearchTotal(null);
      setIsUserSearchBusy(false);
      return;
    }

    const timeoutId = window.setTimeout(() => {
      void loadUserSearch(0);
    }, 350);

    return () => {
      window.clearTimeout(timeoutId);
      userSearchVersionRef.current += 1;
    };
  }, [isUserServerSearch, search, statusFilter, typeFilter, isAdmin]);

  useEffect(() => {
    if (!isSyntheticServerSearch) {
      setSyntheticSearchRows([]);
      setSyntheticSearchTotal(null);
      setIsSyntheticSearchBusy(false);
      return;
    }

    const timeoutId = window.setTimeout(() => {
      void loadSyntheticSearch(0);
    }, 350);

    return () => window.clearTimeout(timeoutId);
  }, [isSyntheticServerSearch, search, statusFilter, typeFilter, isAdmin]);

  useEffect(() => {
    window.localStorage.setItem("kurdlove-admin-theme", "clean-light");
    setAdminTheme("clean-light");
  }, []);

  useEffect(() => {
    window.localStorage.setItem("kurdlove-admin-theme", adminTheme);
  }, [adminTheme]);

  useEffect(() => {
    const stop = watchAdminPasswordRecovery(adminSupabase?.auth, initialRecoveryUrl.current, (next: string) => {
      recoveryVerifiedRef.current = next === "ready";
      setRecoveryState(next);
      setProfile(null);
      if (next === "invalid") {
        initialRecoveryUrl.current = "";
        setNewPassword("");
        setConfirmNewPassword("");
        replaceAdminRecoveryLocation(false);
        setStatus("This password reset link is invalid or has expired. Enter your admin email and choose Forgot password to request a new link.");
      } else if (next === "checking") {
        setStatus("Verifying the secure admin recovery link...");
      } else if (next === "ready") {
        dashboardLoadVersionRef.current += 1;
        userSearchVersionRef.current += 1;
        syntheticSearchVersionRef.current += 1;
        setProfile(null);
        setData(emptyAdminData);
        setSyntheticSearchRows([]);
        setSyntheticSearchTotal(null);
        setIsLoadingData(false);
        setIsLoadingMoreUsers(false);
        setIsUserSearchBusy(false);
        setIsSyntheticSearchBusy(false);
        setIsLoadingMoreSyntheticUsers(false);
        clearAdminDetailState();
        replaceAdminRecoveryLocation(true);
        setStatus("Create a new admin password to continue.");
      }
    });
    stopRecoveryWatchRef.current = stop;
    return stop;
  }, [adminSupabase]);

  useEffect(() => {
    if (isAdmin) void loadDashboard();
  }, [isAdmin]);

  async function signIn() {
    setIsBusy(true);
    setStatus(null);
    try {
      if (!adminSupabase) throw new Error("Supabase admin env is not configured.");
      const { error } = await adminSupabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      setPassword("");
      await loadProfile();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not sign in.");
    } finally {
      setIsBusy(false);
    }
  }

  async function requestAdminPasswordReset() {
    const resetEmail = email.trim();
    setStatus(null);
    if (!resetEmail) {
      setStatus("Enter your admin email first, then request a password reset.");
      return;
    }
    setIsPasswordResetBusy(true);
    try {
      if (!adminSupabase) throw new Error("Supabase admin env is not configured.");
      const { error } = await adminSupabase.auth.resetPasswordForEmail(resetEmail, {
        redirectTo: currentAdminPasswordRecoveryUrl(),
      });
      if (error) throw error;
      setStatus(`Password reset email sent to ${resetEmail}. The secure link opens Admin password recovery; return here after choosing the new password.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not send password reset email.");
    } finally {
      setIsPasswordResetBusy(false);
    }
  }

  async function updateAdminRecoveryPassword() {
    setStatus(null);
    if (!recoveryVerifiedRef.current) {
      setStatus("Open a valid password reset link from your email before updating your password.");
      return;
    }
    const nextPassword = newPassword.trim();
    if (nextPassword.length < 12) {
      setStatus("New password must be at least 12 characters.");
      return;
    }
    if (nextPassword !== confirmNewPassword.trim()) {
      setStatus("New passwords do not match.");
      return;
    }
    setIsPasswordResetBusy(true);
    try {
      if (!adminSupabase) throw new Error("Supabase admin env is not configured.");
      const { error } = await adminSupabase.auth.updateUser({ password: nextPassword });
      if (error) throw error;
      stopRecoveryWatchRef.current?.();
      await adminSupabase.auth.signOut();
      setPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      recoveryVerifiedRef.current = false;
      initialRecoveryUrl.current = "";
      setRecoveryState("idle");
      replaceAdminRecoveryLocation(false);
      setProfile(null);
      setStatus("Password updated. Sign in again with your new password.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not update password.");
    } finally {
      setIsPasswordResetBusy(false);
    }
  }

  async function signOut() {
    stopRecoveryWatchRef.current?.();
    recoveryVerifiedRef.current = false;
    profileLoadVersionRef.current += 1;
    dashboardLoadVersionRef.current += 1;
    userSearchVersionRef.current += 1;
    syntheticSearchVersionRef.current += 1;
    try {
      if (adminSupabase) await adminSupabase.auth.signOut();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not sign out from Supabase, but local admin state was cleared.");
    } finally {
      setProfile(null);
      setData(emptyAdminData);
      setUserSearchRows([]);
      setUserSearchTotal(null);
      setSyntheticSearchRows([]);
      setSyntheticSearchTotal(null);
      setIsLoadingData(false);
      setIsLoadingMoreUsers(false);
      setIsUserSearchBusy(false);
      setIsSyntheticSearchBusy(false);
      setIsLoadingMoreSyntheticUsers(false);
      recoveryVerifiedRef.current = false;
      initialRecoveryUrl.current = "";
      setRecoveryState("idle");
      replaceAdminRecoveryLocation(false);
      setStatus(null);
      clearAdminDetailState();
    }
  }

  async function moderateReport(reportId: string, nextStatus: ReportModerationStatus, resolutionNote?: string) {
    const detailVersion = detailLoadVersionRef.current;
    const refreshDetail = selectedReportId === reportId;
    if (!await runModeration("report", { reportId, status: nextStatus, resolutionNote: resolutionNote || `Admin set report status to ${nextStatus}.` }, {
      title: "Review report action",
      target: `Report ID: ${reportId}\nNew status: ${nextStatus}`,
      consequence: nextStatus === "hidden"
        ? "This also hides the reported target when supported. A reported conversation or message is soft deleted instead."
        : "This resolves the report with the selected status. It does not change the reported target's status.",
      confirmLabel: nextStatus === "hidden" ? "Hide reported target" : "Resolve report",
    })) return;
    setActionBusyId(reportId);
    setStatus(null);
    if (refreshDetail && detailVersion === detailLoadVersionRef.current) {
      setReportDetail(null);
      setIsLoadingReportDetail(true);
    }
    try {
      if (!adminSupabase) throw new Error("Supabase admin env is not configured.");
      await loadDashboard({ force: true });
      if (refreshDetail && detailVersion === detailLoadVersionRef.current) {
        const detail = await fetchReportDetail(adminSupabase, reportId);
        if (detailVersion === detailLoadVersionRef.current) setReportDetail(detail);
      }
    } catch (error) {
      setStatus("Report action confirmed, but the view could not be refreshed. Refresh the page to see the saved result.");
    } finally {
      if (refreshDetail && detailVersion === detailLoadVersionRef.current) setIsLoadingReportDetail(false);
      setActionBusyId(null);
    }
  }

  function describeUserActionTarget(userId: string) {
    const user = userSearchRows.find((row) => row.user_id === userId)
      ?? data.users.find((row) => row.user_id === userId)
      ?? (userDetail?.profile?.user_id === userId ? userDetail.profile : null);
    return `${user?.display_name || "Account"}\nID: ${userId}`;
  }

  async function updateUserStatus(userId: string, nextStatus: "active" | "hidden" | "suspended" | "deleted") {
    const confirmations = {
      active: "Activate or restore this profile? Its status will become active.",
      hidden: "Hide this profile? Its status will become hidden.",
      suspended: "Suspend this account? Its status will become suspended and its access will be restricted.",
      deleted: "Soft delete this profile? It can be restored by activating it. This does not permanently delete the account.",
    };
    if (!await confirmAccountAction({
      title: "Review account status",
      target: describeUserActionTarget(userId),
      consequence: confirmations[nextStatus],
      confirmLabel: { active: "Activate profile", hidden: "Hide profile", suspended: "Suspend account", deleted: "Soft delete profile" }[nextStatus],
    })) return;
    setActionBusyId(userId);
    setStatus(null);
    try {
      if (!adminSupabase) throw new Error("Supabase admin env is not configured.");
      const { error } = await adminSupabase.functions.invoke("admin-update-user-status", {
        body: { userId, status: nextStatus },
      });
      if (error) throw error;
      await loadDashboard({ force: true });
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not update user status.");
    } finally {
      setActionBusyId(null);
    }
  }

  async function moderateContent(targetType: ContentModerationTarget, targetId: string, nextStatus: ContentModerationStatus) {
    if (!await runModeration("content", { targetType, targetId, status: nextStatus }, {
      title: "Review content action",
      target: `Type: ${targetType.replaceAll("_", " ")}\nID: ${targetId}\nNew status: ${nextStatus}`,
      consequence: "This changes the selected item's moderation status and may change its visibility or availability in the app.",
      confirmLabel: "Change content status",
    })) return;
    setActionBusyId(targetId);
    setStatus(null);
    try {
      if (!adminSupabase) throw new Error("Supabase admin env is not configured.");
      if (targetType === "service_provider" && selectedServiceId === targetId) {
        setServiceDetail(await fetchServiceDetail(adminSupabase, targetId));
      }
      if ((targetType === "service" || targetType === "service_offering" || targetType === "service_listing" || targetType === "service_review") && selectedServiceId) {
        setServiceDetail(await fetchServiceDetail(adminSupabase, selectedServiceId));
      }
      if (targetType === "profile_verification" && selectedVerificationId === targetId) {
        setVerificationDetail(await fetchVerificationDetail(adminSupabase, targetId));
      }
      if (targetType === "profile_photo") {
        if (selectedUserId) setUserDetail(await fetchUserDetail(adminSupabase, selectedUserId));
        if (selectedVerificationId) setVerificationDetail(await fetchVerificationDetail(adminSupabase, selectedVerificationId));
      }
      if (targetType === "event" && selectedEventId === targetId) {
        setEventDetail(await fetchEventDetail(adminSupabase, targetId));
      }
      if (targetType === "question" && selectedQuestionId === targetId) {
        setQuestionDetail(await fetchQuestionDetail(adminSupabase, targetId));
      }
      if (targetType === "answer" && selectedQuestionId) {
        setQuestionDetail(await fetchQuestionDetail(adminSupabase, selectedQuestionId));
      }
      if (targetType === "post" && selectedPostId === targetId) {
        setPostDetail(await fetchPostDetail(adminSupabase, targetId));
      }
      if (targetType === "post_comment" && selectedPostId) {
        setPostDetail(await fetchPostDetail(adminSupabase, selectedPostId));
      }
      if (targetType === "story" && selectedStoryId === targetId) {
        setStoryDetail(await fetchStoryDetail(adminSupabase, targetId));
      }
      await loadDashboard({ force: true });
    } catch (error) {
      setStatus("Content action confirmed, but the view could not be refreshed. Refresh the page to see the saved result.");
    } finally {
      setActionBusyId(null);
    }
  }

  async function updateSafetyRow(payload: SafetyAdminPayload) {
    const consequences: Record<SafetyAdminAction, string> = {
      deactivate_block: "This removes a member's block. Contact between the affected accounts may become possible again.",
      restore_block: "This restores the member's block and restricts contact between the affected accounts.",
      deactivate_profile_hide: "This removes a member's profile hide. The hidden profile may appear to them again.",
      restore_profile_hide: "This restores the member's profile hide.",
      deactivate_post_hide: "This removes a member's post hide. The post may appear to them again.",
      restore_post_hide: "This restores the member's post hide.",
    };
    const target = payload.blockId ? `Block ID: ${payload.blockId}`
      : payload.viewerId ? `Viewer ID: ${payload.viewerId}\nHidden profile ID: ${payload.hiddenUserId}`
      : `Viewer ID: ${payload.userId}\nPost ID: ${payload.postId}`;
    if (!await runModeration("safety", payload, {
      title: "Review safety action", target,
      consequence: consequences[payload.action],
      confirmLabel: payload.action.startsWith("restore") ? "Restore protection" : "Remove protection",
    })) return;
    const busyId = payload.blockId ?? `${payload.viewerId ?? payload.userId ?? ""}-${payload.hiddenUserId ?? payload.postId ?? ""}`;
    setActionBusyId(busyId);
    setStatus(null);
    try {
      if (!adminSupabase) throw new Error("Supabase admin env is not configured.");
      setStatus(payload.action.includes("restore") ? "Safety row restored." : "Safety row deactivated.");
      await loadDashboard({ force: true });
    } catch (error) {
      setStatus("Safety action confirmed, but the view could not be refreshed. Refresh the page to see the saved result.");
    } finally {
      setActionBusyId(null);
    }
  }

  async function sendPasswordReset(userId: string, email: string | null | undefined) {
    if (!email) {
      setStatus("This user has no email address.");
      return;
    }
    if (!await confirmAccountAction({
      title: "Review password reset email",
      target: `${describeUserActionTarget(userId)}\nEmail: ${email}`,
      consequence: "The recipient will receive an account recovery link. This does not change their password.",
      confirmLabel: "Send password reset email",
    })) return;
    setAuthActionBusyId(userId);
    setStatus(null);
    try {
      if (!adminSupabase) throw new Error("Supabase admin env is not configured.");
      const { error } = await adminSupabase.functions.invoke("admin-auth-user-action", {
        body: { action: "send_password_reset", userId, email },
      });
      if (error) throw error;
      setStatus(`Password reset email requested for ${email}.`);
      if (selectedUserId === userId) {
        setUserDetail(await fetchUserDetail(adminSupabase, userId));
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not send password reset email.");
    } finally {
      setAuthActionBusyId(null);
    }
  }

  async function saveProfileData(userId: string, section: ProfileDataSectionKey, values: Record<string, unknown>) {
    if (!adminSupabase) { setStatus("Supabase admin env is not configured."); return; }
    setProfileEditBusyKey(section);
    setStatus(null);
    try {
      if (!await runDataEdit("profile", { userId, section, values })) return;
      setStatus(`${profileDataSectionConfigs.find((item) => item.key === section)?.label ?? section} updated.`);
      if (selectedUserId === userId) {
        setUserDetail(await fetchUserDetail(adminSupabase, userId));
      }
      await loadDashboard({ force: true });
    } catch (error) {
      setStatus("Save confirmed, but the view could not be refreshed. Refresh the page.");
    } finally {
      setProfileEditBusyKey(null);
    }
  }

  async function saveContentData(targetType: ContentDataTargetKey, targetId: string, values: Record<string, unknown>) {
    if (!adminSupabase) { setStatus("Supabase admin env is not configured."); return; }
    const busyKey = `${targetType}:${targetId}`;
    setContentEditBusyKey(busyKey);
    setStatus(null);
    try {
      if (!await runDataEdit("content", { targetType, targetId, values })) return;
      setStatus(`${contentDataTargetConfigs[targetType].label} updated.`);
      if (targetType === "service_provider" && selectedServiceId === targetId) {
        setServiceDetail(await fetchServiceDetail(adminSupabase, targetId));
      }
      if ((targetType === "service" || targetType === "service_offering" || targetType === "service_review") && selectedServiceId) {
        setServiceDetail(await fetchServiceDetail(adminSupabase, selectedServiceId));
      }
      if (targetType === "report" && selectedReportId === targetId) {
        setReportDetail(await fetchReportDetail(adminSupabase, targetId));
      }
      if (targetType === "profile_verification" && selectedVerificationId === targetId) {
        setVerificationDetail(await fetchVerificationDetail(adminSupabase, targetId));
      }
      if (targetType === "profile_photo") {
        if (selectedUserId) setUserDetail(await fetchUserDetail(adminSupabase, selectedUserId));
        if (selectedVerificationId) setVerificationDetail(await fetchVerificationDetail(adminSupabase, selectedVerificationId));
      }
      if (targetType === "event" && selectedEventId === targetId) {
        setEventDetail(await fetchEventDetail(adminSupabase, targetId));
      }
      if (targetType === "question" && selectedQuestionId === targetId) {
        setQuestionDetail(await fetchQuestionDetail(adminSupabase, targetId));
      }
      if (targetType === "post" && selectedPostId === targetId) {
        setPostDetail(await fetchPostDetail(adminSupabase, targetId));
      }
      if (targetType === "story" && selectedStoryId === targetId) {
        setStoryDetail(await fetchStoryDetail(adminSupabase, targetId));
      }
      await loadDashboard({ force: true });
    } catch (error) {
      setStatus("Save confirmed, but the view could not be refreshed. Refresh the page.");
    } finally {
      setContentEditBusyKey(null);
    }
  }

  async function hideSyntheticBatch() {
    const batchId = syntheticBatchToHide.trim();
    if (!batchId) {
      setStatus("Enter a synthetic batch id to hide.");
      return;
    }

    setIsSyntheticCleanupBusy(true);
    setStatus(null);
    try {
      if (!adminSupabase) throw new Error("Supabase admin env is not configured.");
      const { data: result, error } = await adminSupabase.functions.invoke("admin-create-synthetic-users", {
        body: { mode: "hide_batch", batch_id: batchId },
      });
      if (error) throw error;
      setSyntheticCleanupResult((result as { data?: SyntheticCleanupResult })?.data ?? null);
      setStatus("Synthetic batch hidden.");
      await loadDashboard({ force: true });
      await refreshSyntheticServerSearchIfActive();
    } catch (error) {
      setStatus(await getAdminFunctionErrorMessage(error, "Could not hide synthetic batch."));
    } finally {
      setIsSyntheticCleanupBusy(false);
    }
  }

  function selectMasterDataTable(table: MasterDataTableKey) {
    setMasterDataTable(table);
    setMasterDataEditingId(null);
    setMasterDataDraft(buildMasterDataDraft(table));
  }

  function editMasterDataRow(table: MasterDataTableKey, row: AdminJsonRow) {
    setMasterDataTable(table);
    setMasterDataEditingId(stringValue(row.id) || null);
    setMasterDataDraft(buildMasterDataDraft(table, row));
  }

  async function saveMasterData() {
    if (!adminSupabase) {
      setStatus("Supabase admin env is not configured.");
      return;
    }

    let values: Record<string, unknown>;
    try {
      values = JSON.parse(masterDataDraft) as Record<string, unknown>;
    } catch {
      setStatus("Master data JSON is invalid.");
      return;
    }

    setIsMasterDataBusy(true);
    setStatus(null);
    try {
      if (!await runDataEdit("master", { table: masterDataTable, id: masterDataEditingId, values })) return;
      setStatus(masterDataEditingId ? "Master data row updated." : "Master data row created.");
      setMasterDataEditingId(null);
      setMasterDataDraft(buildMasterDataDraft(masterDataTable));
      await loadDashboard({ force: true });
    } catch (error) {
      setStatus("Save confirmed, but the view could not be refreshed. Refresh the page.");
    } finally {
      setIsMasterDataBusy(false);
    }
  }

  async function openUserDetail(userId: string) {
    if (!userId) return;
    if (!adminSupabase) {
      setStatus("Supabase admin env is not configured.");
      return;
    }
    const detailVersion = prepareAdminDetailOpen();
    setSelectedUserId(userId);
    setUserDetail(null);
    setIsLoadingUserDetail(true);
    setStatus(null);
    try {
      const detail = await fetchUserDetail(adminSupabase, userId);
      if (detailVersion !== detailLoadVersionRef.current) return;
      setUserDetail(detail);
    } catch (error) {
      if (detailVersion !== detailLoadVersionRef.current) return;
      setStatus(error instanceof Error ? error.message : "Could not load user detail.");
    } finally {
      if (detailVersion === detailLoadVersionRef.current) setIsLoadingUserDetail(false);
    }
  }

  function closeUserDetail() {
    clearAdminDetailState();
  }

  async function openReportDetail(reportId: string) {
    if (!reportId) return;
    if (!adminSupabase) {
      setStatus("Supabase admin env is not configured.");
      return;
    }
    const detailVersion = prepareAdminDetailOpen();
    setSelectedReportId(reportId);
    setReportDetail(null);
    setIsLoadingReportDetail(true);
    setStatus(null);
    try {
      const detail = await fetchReportDetail(adminSupabase, reportId);
      if (detailVersion !== detailLoadVersionRef.current) return;
      setReportDetail(detail);
    } catch (error) {
      if (detailVersion !== detailLoadVersionRef.current) return;
      setStatus(error instanceof Error ? error.message : "Could not load report detail.");
    } finally {
      if (detailVersion === detailLoadVersionRef.current) setIsLoadingReportDetail(false);
    }
  }

  function closeReportDetail() {
    clearAdminDetailState();
  }

  async function openVerificationDetail(verificationId: string) {
    if (!verificationId) return;
    if (!adminSupabase) {
      setStatus("Supabase admin env is not configured.");
      return;
    }
    const detailVersion = prepareAdminDetailOpen();
    setSelectedVerificationId(verificationId);
    setVerificationDetail(null);
    setIsLoadingVerificationDetail(true);
    setStatus(null);
    try {
      const detail = await fetchVerificationDetail(adminSupabase, verificationId);
      if (detailVersion !== detailLoadVersionRef.current) return;
      setVerificationDetail(detail);
    } catch (error) {
      if (detailVersion !== detailLoadVersionRef.current) return;
      setStatus(error instanceof Error ? error.message : "Could not load photo verification detail.");
    } finally {
      if (detailVersion === detailLoadVersionRef.current) setIsLoadingVerificationDetail(false);
    }
  }

  function closeVerificationDetail() {
    clearAdminDetailState();
  }

  async function openServiceDetail(providerId: string) {
    if (!providerId) return;
    if (!adminSupabase) {
      setStatus("Supabase admin env is not configured.");
      return;
    }
    const detailVersion = prepareAdminDetailOpen();
    setSelectedServiceId(providerId);
    setServiceDetail(null);
    setIsLoadingServiceDetail(true);
    setStatus(null);
    try {
      const detail = await fetchServiceDetail(adminSupabase, providerId);
      if (detailVersion !== detailLoadVersionRef.current) return;
      setServiceDetail(detail);
    } catch (error) {
      if (detailVersion !== detailLoadVersionRef.current) return;
      setStatus(error instanceof Error ? error.message : "Could not load service detail.");
    } finally {
      if (detailVersion === detailLoadVersionRef.current) setIsLoadingServiceDetail(false);
    }
  }

  function closeServiceDetail() {
    clearAdminDetailState();
  }

  async function openPaymentDetail(paymentId: string) {
    if (!paymentId) return;
    if (!adminSupabase) {
      setStatus("Supabase admin env is not configured.");
      return;
    }
    const detailVersion = prepareAdminDetailOpen();
    setSelectedPaymentId(paymentId);
    setPaymentDetail(null);
    setIsLoadingPaymentDetail(true);
    setStatus(null);
    try {
      const detail = await fetchPaymentDetail(adminSupabase, paymentId);
      if (detailVersion !== detailLoadVersionRef.current) return;
      setPaymentDetail(detail);
    } catch (error) {
      if (detailVersion !== detailLoadVersionRef.current) return;
      setStatus(error instanceof Error ? error.message : "Could not load payment detail.");
    } finally {
      if (detailVersion === detailLoadVersionRef.current) setIsLoadingPaymentDetail(false);
    }
  }

  function closePaymentDetail() {
    clearAdminDetailState();
  }

  async function openEventDetail(eventId: string) {
    if (!eventId) return;
    if (!adminSupabase) {
      setStatus("Supabase admin env is not configured.");
      return;
    }
    const detailVersion = prepareAdminDetailOpen();
    setSelectedEventId(eventId);
    setEventDetail(null);
    setIsLoadingEventDetail(true);
    setStatus(null);
    try {
      const detail = await fetchEventDetail(adminSupabase, eventId);
      if (detailVersion !== detailLoadVersionRef.current) return;
      setEventDetail(detail);
    } catch (error) {
      if (detailVersion !== detailLoadVersionRef.current) return;
      setStatus(error instanceof Error ? error.message : "Could not load event detail.");
    } finally {
      if (detailVersion === detailLoadVersionRef.current) setIsLoadingEventDetail(false);
    }
  }

  function closeEventDetail() {
    clearAdminDetailState();
  }

  async function openQuestionDetail(questionId: string) {
    if (!questionId) return;
    if (!adminSupabase) {
      setStatus("Supabase admin env is not configured.");
      return;
    }
    const detailVersion = prepareAdminDetailOpen();
    setSelectedQuestionId(questionId);
    setQuestionDetail(null);
    setIsLoadingQuestionDetail(true);
    setStatus(null);
    try {
      const detail = await fetchQuestionDetail(adminSupabase, questionId);
      if (detailVersion !== detailLoadVersionRef.current) return;
      setQuestionDetail(detail);
    } catch (error) {
      if (detailVersion !== detailLoadVersionRef.current) return;
      setStatus(error instanceof Error ? error.message : "Could not load question detail.");
    } finally {
      if (detailVersion === detailLoadVersionRef.current) setIsLoadingQuestionDetail(false);
    }
  }

  function closeQuestionDetail() {
    clearAdminDetailState();
  }

  async function openPostDetail(postId: string) {
    if (!postId) return;
    if (!adminSupabase) {
      setStatus("Supabase admin env is not configured.");
      return;
    }
    const detailVersion = prepareAdminDetailOpen();
    setSelectedPostId(postId);
    setPostDetail(null);
    setIsLoadingPostDetail(true);
    setStatus(null);
    try {
      const detail = await fetchPostDetail(adminSupabase, postId);
      if (detailVersion !== detailLoadVersionRef.current) return;
      setPostDetail(detail);
    } catch (error) {
      if (detailVersion !== detailLoadVersionRef.current) return;
      setStatus(error instanceof Error ? error.message : "Could not load post detail.");
    } finally {
      if (detailVersion === detailLoadVersionRef.current) setIsLoadingPostDetail(false);
    }
  }

  function closePostDetail() {
    clearAdminDetailState();
  }

  async function openStoryDetail(storyId: string) {
    if (!storyId) return;
    if (!adminSupabase) {
      setStatus("Supabase admin env is not configured.");
      return;
    }
    const detailVersion = prepareAdminDetailOpen();
    setSelectedStoryId(storyId);
    setStoryDetail(null);
    setIsLoadingStoryDetail(true);
    setStatus(null);
    try {
      const detail = await fetchStoryDetail(adminSupabase, storyId);
      if (detailVersion !== detailLoadVersionRef.current) return;
      setStoryDetail(detail);
    } catch (error) {
      if (detailVersion !== detailLoadVersionRef.current) return;
      setStatus(error instanceof Error ? error.message : "Could not load story detail.");
    } finally {
      if (detailVersion === detailLoadVersionRef.current) setIsLoadingStoryDetail(false);
    }
  }

  function closeStoryDetail() {
    clearAdminDetailState();
  }

  function selectSection(section: AdminSectionKey) {
    setActiveSection(section);
    setStatusFilter("all");
    setTypeFilter("all");
  }

  if (!profile) {
    return (
      <main
        className="admin-login-shell"
        style={{
          minHeight: "100svh",
          display: "grid",
          placeItems: "center",
          padding: 24,
          background: "#101713",
          color: "#f5f7f2",
          fontFamily: '"Rudaw Sorani", Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif',
        }}
      >
        <div className="admin-login-bg" aria-hidden="true" />
        <section
          className="admin-login-card"
          aria-label="KurdLove admin login"
          style={{
            position: "relative",
            zIndex: 1,
            width: "min(100%, 520px)",
            display: "grid",
            gap: 20,
            border: "1px solid rgba(255,255,255,0.13)",
            borderRadius: 8,
            background: "rgba(10, 9, 11, 0.94)",
            padding: 28,
            boxShadow: "0 30px 90px rgba(0,0,0,0.36)",
          }}
        >
          <div
            className="admin-login-mark"
            aria-hidden="true"
            style={{
              width: 60,
              height: 60,
              maxWidth: 60,
              maxHeight: 60,
              display: "grid",
              placeItems: "center",
              justifySelf: "center",
              borderRadius: 8,
              background: "#d6473f",
              color: "#fff",
              overflow: "hidden",
            }}
          >
            <svg width="30" height="30" viewBox="0 0 24 24" role="img" style={{ width: 30, height: 30, maxWidth: 30, maxHeight: 30, display: "block" }}>
              <path d="M12 3.25 18.5 5.7v5.46c0 4.36-2.62 7.74-6.5 9.59-3.88-1.85-6.5-5.23-6.5-9.59V5.7L12 3.25Z" />
              <path d="m9.35 12.1 1.83 1.83 3.72-4.05" />
            </svg>
          </div>
          <div className="admin-login-copy" style={{ display: "grid", gap: 8, textAlign: "center" }}>
            <p style={{ margin: 0, color: "#f2c84b", fontSize: 12, fontWeight: 700, letterSpacing: 0, textTransform: "uppercase" }}>KurdLove Command</p>
            <h1 style={{ margin: 0, color: "#fff", fontSize: 28, fontWeight: 700, lineHeight: 1.12 }}>Admin Dashboard</h1>
            <span style={{ color: "rgba(245,247,242,0.72)", fontSize: 14, lineHeight: 1.45 }}>Secure moderation access for users, reports, services, payments, and safety reviews.</span>
          </div>

          <div className="admin-login-form" style={{ display: "grid", gap: 16 }}>
            {isPasswordRecovery ? (
              <>
                {recoveryState === "ready" ? <>
                <label style={{ display: "grid", gap: 7 }}>
                  <span style={{ color: "rgba(245,247,242,0.82)", fontSize: 13, fontWeight: 650 }}>New password</span>
                  <input
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    placeholder="Minimum 12 characters"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    style={{
                      width: "100%",
                      minHeight: 46,
                      border: "1px solid rgba(255,255,255,0.16)",
                      borderRadius: 8,
                      background: "rgba(255,255,255,0.06)",
                      color: "#fff",
                      padding: "0 13px",
                      fontSize: 14,
                      boxSizing: "border-box",
                    }}
                  />
                </label>
                <label style={{ display: "grid", gap: 7 }}>
                  <span style={{ color: "rgba(245,247,242,0.82)", fontSize: 13, fontWeight: 650 }}>Confirm new password</span>
                  <input
                    value={confirmNewPassword}
                    onChange={(event) => setConfirmNewPassword(event.target.value)}
                    placeholder="Repeat new password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    style={{
                      width: "100%",
                      minHeight: 46,
                      border: "1px solid rgba(255,255,255,0.16)",
                      borderRadius: 8,
                      background: "rgba(255,255,255,0.06)",
                      color: "#fff",
                      padding: "0 13px",
                      fontSize: 14,
                      boxSizing: "border-box",
                    }}
                  />
                </label>
                <button
                  className="admin-login-submit"
                  disabled={isPasswordResetBusy || !hasSupabaseConfig()}
                  onClick={updateAdminRecoveryPassword}
                  style={{
                    minHeight: 48,
                    border: 0,
                    borderRadius: 8,
                    background: "#205c40",
                    color: "#fff",
                    fontSize: 14,
                    fontWeight: 750,
                    cursor: isPasswordResetBusy || !hasSupabaseConfig() ? "not-allowed" : "pointer",
                  }}
                >
                  {isPasswordResetBusy ? "Updating..." : "Update password"}
                </button>
                </> : null}
                <button
                  type="button"
                  className="admin-forgot-button"
                  onClick={() => void signOut()}
                  style={{ border: 0, background: "transparent", color: "#83caa0", fontSize: 13, fontWeight: 650 }}
                >
                  Back to sign in
                </button>
              </>
            ) : (
              <>
                <label style={{ display: "grid", gap: 7 }}>
                  <span style={{ color: "rgba(245,247,242,0.82)", fontSize: 13, fontWeight: 650 }}>Email Address</span>
                  <input
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="admin@kurdlove.com"
                    type="email"
                    autoComplete="email"
                    style={{
                      width: "100%",
                      minHeight: 46,
                      border: "1px solid rgba(255,255,255,0.16)",
                      borderRadius: 8,
                      background: "rgba(255,255,255,0.06)",
                      color: "#fff",
                      padding: "0 13px",
                      fontSize: 14,
                      boxSizing: "border-box",
                    }}
                  />
                </label>
                <label style={{ display: "grid", gap: 7 }}>
                  <span style={{ color: "rgba(245,247,242,0.82)", fontSize: 13, fontWeight: 650 }}>Password</span>
                  <div className="admin-password-field" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", alignItems: "center", gap: 8 }}>
                    <input
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="Enter password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      style={{
                        width: "100%",
                        minHeight: 46,
                        border: "1px solid rgba(255,255,255,0.16)",
                        borderRadius: 8,
                        background: "rgba(255,255,255,0.06)",
                        color: "#fff",
                        padding: "0 13px",
                        fontSize: 14,
                        boxSizing: "border-box",
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((current) => !current)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      style={{
                        minHeight: 38,
                        border: "1px solid rgba(255,255,255,0.14)",
                        borderRadius: 8,
                        background: "rgba(255,255,255,0.06)",
                        color: "#f5f7f2",
                        padding: "0 12px",
                        fontSize: 12,
                        fontWeight: 650,
                      }}
                    >
                      {showPassword ? "Hide" : "Show"}
                    </button>
                  </div>
                </label>

                <div className="admin-login-options" style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 12 }}>
                  <button
                    type="button"
                    className="admin-forgot-button"
                    disabled={isPasswordResetBusy}
                    onClick={requestAdminPasswordReset}
                    style={{ border: 0, background: "transparent", color: "#83caa0", fontSize: 13, fontWeight: 650, cursor: isPasswordResetBusy ? "not-allowed" : "pointer" }}
                  >
                    {isPasswordResetBusy ? "Sending..." : "Forgot password?"}
                  </button>
                </div>

                <button
                  className="admin-login-submit"
                  disabled={isBusy || !hasSupabaseConfig()}
                  onClick={signIn}
                  style={{
                    minHeight: 48,
                    border: 0,
                    borderRadius: 8,
                    background: "#205c40",
                    color: "#fff",
                    fontSize: 14,
                    fontWeight: 750,
                    cursor: isBusy || !hasSupabaseConfig() ? "not-allowed" : "pointer",
                  }}
                >
                  <span aria-hidden="true">→</span>
                  {isBusy ? "Signing in..." : "Sign In"}
                </button>
              </>
            )}

            <p className="admin-password-note" style={{ margin: 0, color: "rgba(245,247,242,0.58)", fontSize: 12, textAlign: "center" }}>
              {isPasswordRecovery ? "After resetting your password, sign in again to open the admin dashboard." : "Sign in with your administrator email and password."}
            </p>
          </div>

          {status ? <p className="admin-login-status" role="status">{status}</p> : null}
          <p className="admin-login-footnote" style={{ margin: 0, color: "rgba(245,247,242,0.56)", fontSize: 12, textAlign: "center" }}>Admin access requires an account with admin or super admin role.</p>
        </section>
      </main>
    );
  }

  return (
    <>
      <Workspace
        activeSection={activeSection}
        title={getSectionTitle(activeSection)}
        adminName={adminName}
        role={profile.role}
        groups={menuGroups.map(group => ({ ...group, items: group.items.map(item => ({ ...item, icon: getSectionIcon(item.key), badge: getSectionBadge(item.key, data) || null })) }))}
        search={search}
        searchEnabled={activeSection !== "launch-center" && activeSection !== "roles"}
        onSearch={setSearch}
        onNavigate={key => selectSection(key as AdminSectionKey)}
        onRefresh={() => void loadDashboard()}
        onSignOut={signOut}
        loading={isLoadingData}
        caseCount={data.cases.length}
        updatedAt={lastRefreshedAt}
      >
      <div className={activeSection === "dashboard" ? undefined : "admin-theme-clean-light"}>

        {!isAdmin ? (
          <AdminNotice title="Admin access required" body="This account must be an active, non-deleted, real admin or super_admin profile." />
        ) : (
          <>
            {activeSection !== "dashboard" && activeSection !== "launch-center" && activeSection !== "roles" ? <div className="admin-v2-toolbar">
              <span className="admin-v3-toolbar-label">
                <SlidersHorizontal size={16} aria-hidden="true" />
                <span>View controls</span>
              </span>
              <span className="admin-v2-refresh-state">
                <small>Last refreshed</small>
                <strong>{lastRefreshedAt ? formatDate(lastRefreshedAt) : "Not loaded"}</strong>
              </span>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Status filter">
                <option value="all">All statuses</option>
                {statusFilterOptions.map((option) => <option key={option} value={option}>{formatFilterLabel(option)}</option>)}
              </select>
              {typeFilterOptions.length ? (
                <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} aria-label="Type filter">
                  <option value="all">All types</option>
                  {typeFilterOptions.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              ) : null}
              <button disabled={isLoadingData} onClick={() => void loadDashboard()}>
                <RefreshCw className={isLoadingData ? "is-spinning" : ""} size={15} aria-hidden="true" />
                {isLoadingData ? "Refreshing..." : "Refresh"}
              </button>
            </div> : null}

            {isLoadingData && activeSection !== "dashboard" ? (
              <div className="admin-v2-live-loading" role="status" aria-live="polite">
                <span />
                <div>
                  <strong>Refreshing live Supabase data</strong>
                  <small>Keeping the current rows visible while admin counts, queues, and detail availability update.</small>
                </div>
              </div>
            ) : null}

            {activeSection !== "launch-center" && activeSection !== "roles" && search.trim().length >= 2 ? (
              <div className="admin-v2-global-results" aria-label="Global admin search results">
                {isUserServerSearch ? (
                  <span>
                    {isUserSearchBusy
                      ? "Searching/filtering all Supabase users..."
                      : `${userSearchRows.length}${typeof userSearchTotal === "number" ? ` of ${userSearchTotal}` : ""} user matches from Supabase`}
                  </span>
                ) : (
                  <>
                    <span>{globalSearchResults.length ? `${globalSearchResults.length} real matches` : "No matches in loaded Supabase rows"}</span>
                    {globalSearchResults.slice(0, 8).map((result) => (
                      <button key={`${result.section}-${result.id}`} onClick={() => selectSection(result.section)}>
                        <strong>{getSectionTitle(result.section)}</strong>
                        <em>{result.title}</em>
                      </button>
                    ))}
                  </>
                )}
              </div>
            ) : null}

            {status ? <AdminStatusBanner message={status} onDismiss={() => setStatus(null)} /> : null}
            {moderationNotice}
            {!dataEditDrawerOpen ? dataEditNotice : null}

            {activeSection === "dashboard" ? (
              adminTheme === "clean-light" ? (
                <AdminCleanDashboard
                  data={data}
                  actionItems={actionItems}
                  isLoading={isLoadingData}
                  lastRefreshedAt={lastRefreshedAt}
                  onRefresh={loadDashboard}
                  onSelectSection={selectSection}
                  openUserDetail={openUserDetail}
                  openPaymentDetail={openPaymentDetail}
                />
              ) : (
              <>
                <section className="admin-v2-metrics">
                  {data.counts.map((item) => (
                    <article key={item.label}>
                      <span>{item.label}</span>
                      <strong>{item.value ?? "-"}</strong>
                      <small>{item.hint}</small>
                    </article>
                  ))}
                </section>
                <section className="admin-v2-action-center">
                  <div className="admin-v2-card-head">
                    <div>
                      <h2>Action Center</h2>
                      <small>Highest-priority real Supabase rows visible to this admin role.</small>
                    </div>
                  </div>
                  <div className="admin-v2-action-summary">
                    <span><strong>{data.reports.length}</strong> reports</span>
                    <span><strong>{data.cases.length}</strong> cases</span>
                    <span><strong>{data.verifications.length}</strong> verifications</span>
                    <span><strong>{data.serviceProviders.length}</strong> services</span>
                    <span><strong>{data.syntheticUsers.length}</strong> synthetic users</span>
                    <span><strong>{data.posts.length}</strong> posts</span>
                    <span><strong>{data.stories.length}</strong> stories</span>
                    <span><strong>{data.events.length}</strong> events</span>
                    <span><strong>{data.questions.length}</strong> questions</span>
                    <span><strong>{data.payments.length}</strong> payments</span>
                    <span><strong>{data.paidUsers.length}</strong> paid users</span>
                    <span><strong>{data.membershipPlans.filter((row) => row.active).length}</strong> active plans</span>
                    <span><strong>{data.paymentHealth.length}</strong> payment health</span>
                  </div>
                  <div className="admin-v2-action-strip">
                    {actionItems.length ? actionItems.map((item) => (
                      <button key={item.key} onClick={() => selectSection(item.section)}>
                        <strong>{item.title}</strong>
                        <span>{item.detail}</span>
                        <small>{item.meta}</small>
                      </button>
                    )) : <p className="admin-v2-empty">No visible urgent admin work.</p>}
                  </div>
                </section>
                <AdminSectionGrid
                  data={data}
                  actionBusyId={actionBusyId}
                  moderateReport={moderateReport}
                  updateUserStatus={updateUserStatus}
                  moderateContent={moderateContent}
                  updateSafetyRow={updateSafetyRow}
                  isLoadingMoreUsers={isLoadingMoreUsers}
                  loadMoreUsers={loadMoreUsers}
                  isLoadingMoreSyntheticUsers={isLoadingMoreSyntheticUsers}
                  loadMoreSyntheticUsers={loadMoreSyntheticUsers}
                  openUserDetail={openUserDetail}
                  openVerificationDetail={openVerificationDetail}
                  openReportDetail={openReportDetail}
                  openServiceDetail={openServiceDetail}
                  openPaymentDetail={openPaymentDetail}
                  openEventDetail={openEventDetail}
                  openQuestionDetail={openQuestionDetail}
                  openPostDetail={openPostDetail}
                  openStoryDetail={openStoryDetail}
                />
              </>
              )
            ) : activeSection === "launch-center" ? (
              <LaunchCenter
                client={adminSupabase!}
                adminUserId={profile.user_id}
                onNavigate={(section) => selectSection(section as AdminSectionKey)}
              />
            ) : activeSection === "release-settings" ? (
              <ReleaseSettings
                client={adminSupabase!}
                adminRole={profile.role}
                adminUserId={profile.user_id}
                onNavigate={(section) => selectSection(section as AdminSectionKey)}
              />
            ) : activeSection === "roles" ? (
              <AdminRoles
                client={adminSupabase!}
                adminRole={profile.role}
                adminUserId={profile.user_id}
                onChanged={() => void loadDashboard({ force: true })}
              />
            ) : activeSection === "ops-status" ? (
              <OpsStatus checks={data.opsChecks} client={adminSupabase!} />
            ) : activeSection === "master-data" ? (
              <MasterDataWorkspace>
              <MasterDataPanel
                rows={data.masterData}
                errors={data.masterDataErrors}
                selectedTable={masterDataTable}
                editingId={masterDataEditingId}
                draft={masterDataDraft}
                isBusy={isMasterDataBusy}
                onSelectTable={selectMasterDataTable}
                onEdit={editMasterDataRow}
                onDraftChange={setMasterDataDraft}
                onNew={() => {
                  setMasterDataEditingId(null);
                  setMasterDataDraft(buildMasterDataDraft(masterDataTable));
                }}
                onSave={saveMasterData}
              />
              </MasterDataWorkspace>
            ) : (
              <>
                {activeSection === "synthetic-users" ? (
                  <SyntheticCleanupPanel
                    client={adminSupabase!}
                    result={syntheticCleanupResult}
                    isBusy={isSyntheticCleanupBusy}
                    onBatchToHideChange={setSyntheticBatchToHide}
                    batchToHide={syntheticBatchToHide}
                    onHideBatch={hideSyntheticBatch}
                  />
                ) : null}
                {activeSection === "beta-invites" ? (
                  <BetaLaunchRoundPanel
                    rows={data.betaInvites}
                    candidates={data.users}
                    requirements={data.realTesterRequirements}
                    requirementsError={data.realTesterRequirementsError}
                    client={adminSupabase!}
                    onNavigate={selectSection}
                    onRefresh={() => loadDashboard({ force: true })}
                  />
                ) : null}
                {activeSection === "photo-verification" ? <MediaPipelinePanel client={adminSupabase!} /> : null}
                <AdminDataCard
                  section={activeSection}
                  rows={filteredRows}
                  sectionTotal={activeSectionTotal}
                  actionBusyId={actionBusyId}
                  moderateReport={moderateReport}
                  updateUserStatus={updateUserStatus}
                  moderateContent={moderateContent}
                  updateSafetyRow={updateSafetyRow}
                  isLoadingMoreUsers={isLoadingMoreUsers}
                  loadMoreUsers={loadMoreUsers}
                  isLoadingMoreSyntheticUsers={isLoadingMoreSyntheticUsers}
                  loadMoreSyntheticUsers={loadMoreSyntheticUsers}
                  allowPagination
                  openUserDetail={openUserDetail}
                  openVerificationDetail={openVerificationDetail}
                  openReportDetail={openReportDetail}
                  openServiceDetail={openServiceDetail}
                  openPaymentDetail={openPaymentDetail}
                  openEventDetail={openEventDetail}
                  openQuestionDetail={openQuestionDetail}
                  openPostDetail={openPostDetail}
                  openStoryDetail={openStoryDetail}
                />
              </>
            )}
          </>
        )}
      </div>
      </Workspace>
      {moderationDialog}
      {accountActionDialog}
      <div className="admin-theme-clean-light">
      {selectedUserId ? (
        <UserDetailDrawer
          saveNotice={dataEditNotice}
          userId={selectedUserId}
          detail={userDetail}
          isLoading={isLoadingUserDetail}
          onClose={closeUserDetail}
          onSendPasswordReset={sendPasswordReset}
          openReportDetail={openReportDetail}
          openServiceDetail={openServiceDetail}
          openPaymentDetail={openPaymentDetail}
          openPostDetail={openPostDetail}
          openStoryDetail={openStoryDetail}
          authActionBusyId={authActionBusyId}
          moderateContent={moderateContent}
          updateUserStatus={updateUserStatus}
          saveProfileData={saveProfileData}
          saveContentData={saveContentData}
          actionBusyId={actionBusyId}
          profileEditBusyKey={profileEditBusyKey}
          contentEditBusyKey={contentEditBusyKey}
          editableChoices={editableChoices}
        />
      ) : null}
      {selectedReportId ? (
        <ReportDetailDrawer
          saveNotice={dataEditNotice}
          reportId={selectedReportId}
          detail={reportDetail}
          isLoading={isLoadingReportDetail}
          onClose={closeReportDetail}
          openUserDetail={openUserDetail}
          openServiceDetail={openServiceDetail}
          openEventDetail={openEventDetail}
          openQuestionDetail={openQuestionDetail}
          openPostDetail={openPostDetail}
          openStoryDetail={openStoryDetail}
          moderateReport={moderateReport}
          actionBusyId={actionBusyId}
          reportCategories={data.reportCategories}
          saveContentData={saveContentData}
          contentEditBusyKey={contentEditBusyKey}
        />
      ) : null}
      {selectedVerificationId ? (
        <VerificationDetailDrawer
          saveNotice={dataEditNotice}
          verificationId={selectedVerificationId}
          detail={verificationDetail}
          isLoading={isLoadingVerificationDetail}
          onClose={closeVerificationDetail}
          openUserDetail={openUserDetail}
          openReportDetail={openReportDetail}
          moderateContent={moderateContent}
          actionBusyId={actionBusyId}
          saveContentData={saveContentData}
          contentEditBusyKey={contentEditBusyKey}
        />
      ) : null}
      {selectedServiceId ? (
        <ServiceDetailDrawer
          saveNotice={dataEditNotice}
          providerId={selectedServiceId}
          detail={serviceDetail}
          isLoading={isLoadingServiceDetail}
          onClose={closeServiceDetail}
          openUserDetail={openUserDetail}
          openPaymentDetail={openPaymentDetail}
          moderateContent={moderateContent}
          actionBusyId={actionBusyId}
          saveContentData={saveContentData}
          contentEditBusyKey={contentEditBusyKey}
        />
      ) : null}
      {selectedPaymentId ? (
        <PaymentDetailDrawer
          saveNotice={dataEditNotice}
          paymentId={selectedPaymentId}
          detail={paymentDetail}
          isLoading={isLoadingPaymentDetail}
          onClose={closePaymentDetail}
          openUserDetail={openUserDetail}
          openServiceDetail={openServiceDetail}
        />
      ) : null}
      {selectedEventId ? (
        <EventDetailDrawer
          saveNotice={dataEditNotice}
          eventId={selectedEventId}
          detail={eventDetail}
          isLoading={isLoadingEventDetail}
          onClose={closeEventDetail}
          openUserDetail={openUserDetail}
          openReportDetail={openReportDetail}
          saveContentData={saveContentData}
          contentEditBusyKey={contentEditBusyKey}
        />
      ) : null}
      {selectedQuestionId ? (
        <QuestionDetailDrawer
          saveNotice={dataEditNotice}
          questionId={selectedQuestionId}
          detail={questionDetail}
          isLoading={isLoadingQuestionDetail}
          onClose={closeQuestionDetail}
          openUserDetail={openUserDetail}
          openReportDetail={openReportDetail}
          moderateContent={moderateContent}
          actionBusyId={actionBusyId}
          saveContentData={saveContentData}
          contentEditBusyKey={contentEditBusyKey}
        />
      ) : null}
      {selectedPostId ? (
        <PostDetailDrawer
          saveNotice={dataEditNotice}
          postId={selectedPostId}
          detail={postDetail}
          isLoading={isLoadingPostDetail}
          onClose={closePostDetail}
          openUserDetail={openUserDetail}
          openReportDetail={openReportDetail}
          moderateContent={moderateContent}
          actionBusyId={actionBusyId}
          saveContentData={saveContentData}
          contentEditBusyKey={contentEditBusyKey}
        />
      ) : null}
      {selectedStoryId ? (
        <StoryDetailDrawer
          saveNotice={dataEditNotice}
          storyId={selectedStoryId}
          detail={storyDetail}
          isLoading={isLoadingStoryDetail}
          onClose={closeStoryDetail}
          openUserDetail={openUserDetail}
          openReportDetail={openReportDetail}
          saveContentData={saveContentData}
          contentEditBusyKey={contentEditBusyKey}
        />
      ) : null}
      </div>
    </>
  );
}

function getSectionTitle(key: AdminSectionKey) {
  const item = menuGroups.flatMap((group) => group.items).find((entry) => entry.key === key);
  return item?.label ?? "Admin";
}

function renderAdminIcon(Icon: LucideIcon, size = 16) {
  return <Icon size={size} strokeWidth={2} aria-hidden="true" />;
}

function getMenuGroupIcon(title: string) {
  const icons: Record<string, LucideIcon> = {
    Command,
    People: Users,
    "Content Moderation": ShieldCheck,
    Marketplace: Store,
    System: Settings2,
  };
  return renderAdminIcon(icons[title] ?? LayoutDashboard);
}

function getSectionIcon(key: AdminSectionKey) {
  const icons: Record<AdminSectionKey, LucideIcon> = {
    dashboard: LayoutDashboard,
    "launch-center": Rocket,
    "release-settings": FileCheck2,
    "case-center": Inbox,
    users: Users,
    roles: UserCog,
    "beta-invites": UserCheck,
    "synthetic-users": Sparkles,
    "photo-verification": ScanFace,
    reports: MessageSquareWarning,
    safety: ShieldAlert,
    posts: Newspaper,
    stories: Images,
    events: CalendarDays,
    questions: MessagesSquare,
    services: Store,
    payments: CircleDollarSign,
    "paid-users": BadgeCheck,
    "membership-plans": WalletCards,
    "payment-health": Activity,
    "push-health": Bell,
    "master-data": Database,
    "ops-status": Gauge,
    audit: ClipboardList,
  };
  return renderAdminIcon(icons[key] ?? LayoutDashboard);
}

function getCompactLabelIcon(label: string) {
  const normalized = label.toLowerCase();
  let Icon: LucideIcon = ChartNoAxesCombined;
  if (/user|profile|age|people/.test(normalized)) Icon = Users;
  else if (/payment|membership|plan|revenue/.test(normalized)) Icon = WalletCards;
  else if (/report|safety|moderation|case/.test(normalized)) Icon = ShieldAlert;
  else if (/photo|media|story/.test(normalized)) Icon = Images;
  else if (/location|city|country/.test(normalized)) Icon = Flag;
  else if (/service|market/.test(normalized)) Icon = Store;
  else if (/system|ops|status|health/.test(normalized)) Icon = Gauge;
  else if (/launch|release|ready/.test(normalized)) Icon = PackageCheck;
  else if (/community|connection/.test(normalized)) Icon = HeartHandshake;
  return renderAdminIcon(Icon, 15);
}

function getSectionBadge(key: AdminSectionKey, data: AdminData) {
  const countBySection: Partial<Record<AdminSectionKey, number>> = {
    "case-center": data.cases.length,
    safety: data.safetyRows.length,
    reports: data.reports.filter((row) => row.status === "pending").length,
    "photo-verification": data.verifications.filter((row) => row.status === "pending").length,
    users: data.sectionTotals.users?.total ?? data.users.length,
    "beta-invites": data.betaInvites.length,
    "synthetic-users": data.sectionTotals["synthetic-users"]?.total ?? data.syntheticUsers.length,
    services: data.serviceProviders.filter((row) => row.status === "pending").length,
    posts: data.posts.filter((row) => row.status === "pending").length,
    stories: data.stories.filter((row) => row.status === "pending").length,
    events: data.events.filter((row) => row.status === "pending").length,
    questions: data.questions.filter((row) => row.status === "pending").length,
    payments: data.payments.filter((row) => row.status === "pending" || row.status === "failed").length,
    "paid-users": data.paidUsers.length,
    "membership-plans": data.membershipPlans.filter((row) => row.active).length,
    "payment-health": data.paymentHealth.length,
    "push-health": data.pushHealth.filter((row) => row.status === "retry" || row.status === "dead_letter" || row.status === "failed").length,
    "master-data": Object.values(data.masterData).reduce((total, rows) => total + rows.length, 0),
    audit: data.actions.length,
  };
  const count = countBySection[key] ?? 0;
  return count > 0 ? String(count) : "";
}

function rowSearchText(row: unknown) {
  return Object.values(row as Record<string, unknown>).join(" ").toLowerCase();
}

function rowStatusText(section: AdminSectionKey, row: unknown) {
  const value = row as Record<string, unknown>;
  if (section === "membership-plans" || section === "master-data") {
    if (typeof value.active === "boolean") return value.active ? "active" : "inactive";
  }
  return String(value.status ?? "").toLowerCase();
}

function getFilteredRows(section: AdminSectionKey, data: AdminData, search: string, statusFilter: string, typeFilter: string) {
  return getFilteredSectionRows(section, getRowsForSection(section, data), search, statusFilter, typeFilter);
}

function getFilteredSectionRows(
  section: AdminSectionKey,
  rows: Array<CaseCenterRow | SafetyRow | ReportRow | VerificationRow | UserRow | ServiceProviderRow | PaymentRow | PaidUserRow | MembershipPlanRow | PaymentHealthRow | PostRow | StoryRow | EventRow | QuestionRow | AdminActionRow | AdminJsonRow>,
  search: string,
  statusFilter: string,
  typeFilter: string,
) {
  const query = search.trim().toLowerCase();
  return rows.filter((row) => {
    const matchesSearch = !query || rowSearchText(row).includes(query);
    const matchesStatus = statusFilter === "all" || rowStatusText(section, row) === statusFilter;
    const matchesType = typeFilter === "all" || rowTypeText(section, row) === typeFilter;
    return matchesSearch && matchesStatus && matchesType;
  });
}

function getStatusFilterOptions(section: AdminSectionKey) {
  if (section === "users" || section === "synthetic-users") {
    return ["incomplete", "active", "hidden", "suspended", "deleted"];
  }
  if (section === "beta-invites") {
    return ["pending", "accepted", "revoked", "expired"];
  }
  if (section === "payments" || section === "paid-users" || section === "payment-health") {
    return ["pending", "succeeded", "failed", "cancelled", "refunded"];
  }
  if (section === "push-health") {
    return ["pending", "processing", "awaiting_receipt", "retry", "sent", "skipped", "dead_letter"];
  }
  if (section === "safety") {
    return ["active", "deactivated"];
  }
  if (
    section === "reports"
    || section === "photo-verification"
    || section === "services"
    || section === "posts"
    || section === "stories"
    || section === "events"
    || section === "questions"
  ) {
    return ["pending", "approved", "rejected", "hidden", "deleted"];
  }
  if (section === "membership-plans" || section === "master-data") {
    return ["active", "inactive"];
  }
  return ["pending", "active", "approved", "hidden", "suspended", "rejected", "failed"];
}

function getTypeFilterOptions(section: AdminSectionKey, data: AdminData) {
  if (section === "users") {
    return ["member", "service_provider", "event_organizer", "admin", "super_admin"];
  }

  const values = getRowsForSection(section, data)
    .map((row) => rowTypeText(section, row))
    .filter(Boolean);
  return Array.from(new Set(values)).sort((a, b) => a.localeCompare(b));
}

function formatFilterLabel(value: string) {
  return value
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function rowTypeText(section: AdminSectionKey, row: unknown) {
  const value = row as Record<string, unknown>;
  const raw = section === "case-center"
    ? value.case_type ?? value.severity
    : section === "safety"
    ? value.safety_type
    : section === "reports"
    ? value.target_type ?? value.category
    : section === "users"
      ? value.role
    : section === "beta-invites"
      ? value.status
    : section === "photo-verification"
      ? value.verification_status ?? value.status
    : section === "synthetic-users"
      ? value.synthetic_source ?? value.status
    : section === "services"
      ? value.category
    : section === "posts"
      ? value.post_type ?? value.visibility
    : section === "stories"
      ? value.status
    : section === "events"
      ? value.category ?? value.visibility
    : section === "questions"
      ? value.category ?? value.visibility
    : section === "payments"
      ? value.provider ?? value.purpose
    : section === "paid-users"
      ? value.tier ?? value.status
    : section === "membership-plans"
      ? value.active ? "active" : "inactive"
    : section === "payment-health"
      ? value.severity ?? value.issue_type
    : section === "push-health"
      ? value.latest_error_code ?? value.status
    : section === "master-data"
      ? value.group_slug ?? value.area ?? value.audience ?? value.severity ?? value.active
    : section === "audit"
      ? value.target_type ?? value.action
    : "";
  return String(raw ?? "").trim();
}

function getGlobalSearchResults(data: AdminData, search: string) {
  const query = search.trim().toLowerCase();
  if (query.length < 2) return [];

  const sections: AdminSectionKey[] = [
    "case-center",
    "reports",
    "safety",
    "photo-verification",
    "users",
    "beta-invites",
    "synthetic-users",
    "posts",
    "stories",
    "events",
    "questions",
    "services",
    "payments",
    "paid-users",
    "membership-plans",
    "payment-health",
    "push-health",
    "master-data",
    "audit",
  ];

  return sections.flatMap((section) =>
    getRowsForSection(section, data)
      .filter((row) => rowSearchText(row).includes(query))
      .slice(0, 4)
      .map((row, index) => ({
        section,
        id: getRowKey(row, index),
        title: getGlobalResultTitle(section, row),
      })),
  ).slice(0, 16);
}

function getGlobalResultTitle(section: AdminSectionKey, row: unknown) {
  const value = row as Record<string, unknown>;
  if (section === "case-center") return stringValue(value.title) || stringValue(value.detail) || "Case";
  if (section === "safety") return `${stringValue(value.safety_type) || "Safety"} ${stringValue(value.primary_display_name) || stringValue(value.primary_email) || stringValue(value.primary_user_id)}`;
  if (section === "users") return stringValue(value.display_name) || stringValue(value.email) || stringValue(value.user_id) || "User";
  if (section === "beta-invites") return stringValue(value.email) || "Beta invite";
  if (section === "synthetic-users") return stringValue(value.display_name) || stringValue(value.email) || stringValue(value.user_id) || "Synthetic user";
  if (section === "reports") return stringValue(value.category) || stringValue(value.reason) || stringValue(value.target_type) || "Report";
  if (section === "photo-verification") return stringValue(value.user_display_name) || stringValue(value.user_email) || stringValue(value.user_id) || "Photo verification";
  if (section === "posts") return stringValue(value.body).slice(0, 70) || "Post";
  if (section === "stories") return stringValue(value.caption).slice(0, 70) || "Story";
  if (section === "events") return stringValue(value.title) || "Event";
  if (section === "questions") return stringValue(value.title) || "Question";
  if (section === "services") return stringValue(value.business_name) || stringValue(value.display_name) || stringValue(value.category) || "Service";
  if (section === "payments") return stringValue(value.purpose) || stringValue(value.provider_reference) || "Payment";
  if (section === "paid-users") return stringValue(value.display_name) || stringValue(value.email) || stringValue(value.user_id) || "Paid user";
  if (section === "membership-plans") return stringValue(value.name) || stringValue(value.slug) || "Membership plan";
  if (section === "payment-health") return stringValue(value.issue_type) || stringValue(value.detail) || "Payment health";
  if (section === "push-health") return stringValue(value.user_display_name) || stringValue(value.user_email) || stringValue(value.latest_error_code) || "Push delivery";
  if (section === "master-data") return stringValue(value.label) || stringValue(value.name) || stringValue(value.title) || stringValue(value.slug) || stringValue(value.key) || "Master data";
  if (section === "audit") return stringValue(value.action) || "Audit action";
  return "Result";
}

function getRowsForSection(section: AdminSectionKey, data: AdminData): Array<CaseCenterRow | SafetyRow | ReportRow | VerificationRow | UserRow | ServiceProviderRow | PaymentRow | PaidUserRow | MembershipPlanRow | PaymentHealthRow | PostRow | StoryRow | EventRow | QuestionRow | AdminActionRow | AdminJsonRow> {
  if (section === "case-center") return data.cases;
  if (section === "safety") return data.safetyRows;
  if (section === "reports") return data.reports;
  if (section === "photo-verification") return data.verifications;
  if (section === "users") return data.users;
  if (section === "beta-invites") return data.betaInvites;
  if (section === "synthetic-users") return data.syntheticUsers;
  if (section === "services") return data.serviceProviders;
  if (section === "posts") return data.posts;
  if (section === "stories") return data.stories;
  if (section === "events") return data.events;
  if (section === "questions") return data.questions;
  if (section === "payments") return data.payments;
  if (section === "paid-users") return data.paidUsers;
  if (section === "membership-plans") return data.membershipPlans;
  if (section === "payment-health") return data.paymentHealth;
  if (section === "push-health") return data.pushHealth;
  if (section === "audit") return data.actions;
  if (section === "master-data") return Object.values(data.masterData).flat();
  return [];
}

function buildActionItems(data: AdminData) {
  return [
    ...data.cases.slice(0, 8).map((row) => ({
      key: row.id,
      section: "case-center" as const,
      title: row.title,
      detail: `${row.severity} / ${row.case_type} / ${row.detail}`,
      meta: formatDate(row.created_at),
    })),
    ...data.reports.filter((row) => row.status === "pending").map((row) => ({
      key: `report-${row.id}`,
      section: "reports" as const,
      title: row.category || row.reason || "Open report",
      detail: `${row.severity || "normal"} / ${row.target_type || "target"}`,
      meta: formatDate(row.created_at),
    })),
    ...data.verifications.filter((row) => row.status === "pending").map((row) => ({
      key: `verification-${row.id}`,
      section: "photo-verification" as const,
      title: "Pending profile verification",
      detail: row.user_id || "Unknown user",
      meta: row.rejection_reason || formatDate(row.submitted_at),
    })),
    ...data.serviceProviders.filter((row) => row.status === "pending").map((row) => ({
      key: `service-${row.id}`,
      section: "services" as const,
      title: row.business_name || row.display_name || "Service provider",
      detail: row.category || "No category",
      meta: [row.city, row.country].filter(Boolean).join(", ") || formatDate(row.created_at),
    })),
    ...data.posts.filter((row) => row.status === "pending").map((row) => ({
      key: `post-${row.id}`,
      section: "posts" as const,
      title: row.body?.slice(0, 80) || "Post awaiting review",
      detail: `${row.post_type || "post"} / ${row.author_display_name || row.author_email || "author unavailable"}`,
      meta: [row.city, row.country].filter(Boolean).join(", ") || formatDate(row.created_at),
    })),
    ...data.stories.filter((row) => row.status === "pending").map((row) => ({
      key: `story-${row.id}`,
      section: "stories" as const,
      title: row.caption || "Story awaiting review",
      detail: row.author_display_name || row.author_email || "author unavailable",
      meta: formatDate(row.created_at),
    })),
    ...data.events.filter((row) => row.status === "pending").map((row) => ({
      key: `event-${row.id}`,
      section: "events" as const,
      title: row.title || "Event awaiting review",
      detail: `${row.category || "No category"} / ${row.organizer_display_name || row.organizer_email || "organizer unavailable"}`,
      meta: [row.city, row.country].filter(Boolean).join(", ") || formatDate(row.starts_at ?? row.created_at),
    })),
    ...data.questions.filter((row) => row.status === "pending").map((row) => ({
      key: `question-${row.id}`,
      section: "questions" as const,
      title: row.title || "Question awaiting review",
      detail: `${row.category || "No category"} / ${row.is_anonymous ? "anonymous" : row.author_display_name || row.author_email || "author unavailable"}`,
      meta: [row.city, row.country].filter(Boolean).join(", ") || formatDate(row.created_at),
    })),
    ...data.payments.filter((row) => row.status === "pending" || row.status === "failed").map((row) => ({
      key: `payment-${row.id}`,
      section: "payments" as const,
      title: row.purpose || "Payment transaction",
      detail: `${row.status || "unknown"} / ${row.provider || "provider"}`,
      meta: formatMoney(row),
    })),
    ...data.paymentHealth.filter((row) => row.severity === "critical" || row.severity === "warning").map((row) => ({
      key: `payment-health-${row.id}`,
      section: "payment-health" as const,
      title: row.issue_type,
      detail: row.detail,
      meta: row.severity,
    })),
  ].slice(0, 12);
}

function AdminCleanDashboard({
  data,
  actionItems,
  isLoading,
  lastRefreshedAt,
  onRefresh,
  onSelectSection,
  openUserDetail,
  openPaymentDetail,
}: {
  data: AdminData;
  actionItems: ReturnType<typeof buildActionItems>;
  isLoading: boolean;
  lastRefreshedAt: string | null;
  onRefresh: () => void;
  onSelectSection: (section: AdminSectionKey) => void;
  openUserDetail: (userId: string) => void;
  openPaymentDetail: (paymentId: string) => void;
}) {
  const stats = data.dashboardStats;
  return (
    <Overview data={data} actionItems={actionItems} isLoading={isLoading} lastRefreshedAt={lastRefreshedAt} onSelectSection={onSelectSection} openUserDetail={openUserDetail} openPaymentDetail={openPaymentDetail}>
      <AdminProductionReadiness items={data.productionReadiness} syntheticPhotoPoolStatus={data.syntheticPhotoPoolStatus} onSelectSection={onSelectSection} />
      <div className="admin-clean-command-strip" aria-label="Additional profile and payment totals">
        {stats.summary.map(item => <span key={item.label}><strong>{item.value}</strong> {item.label}<small>{item.detail}</small></span>)}
      </div>
      <div className="admin-clean-chart-grid admin-v3-secondary-charts">
        <AdminBarChart title="Top locations" subtitle="Current city/country rows" points={stats.locationDistribution} />
        <AdminBarChart title="Age range" subtitle="Derived from birthday where visible" points={stats.ageDistribution} />
        <AdminBarChart title="Photo moderation" subtitle="Profile photo status rows" points={stats.photoStatus} />
        <AdminDonutChart title="Synthetic status" subtitle="Disclosed test profile distribution" points={stats.syntheticStatus} />
        <AdminDonutChart title="Payment status" subtitle="Visible transaction state" points={stats.paymentStatus} />
      </div>
      <AdminRecentActivityTable actions={data.actions} onOpenAudit={() => onSelectSection("audit")} />
    </Overview>
  );
}

function AdminProductionReadiness({
  items,
  syntheticPhotoPoolStatus,
  onSelectSection,
}: {
  items: ProductionReadinessItem[];
  syntheticPhotoPoolStatus: SyntheticPhotoPoolStatus | null;
  onSelectSection: (section: AdminSectionKey) => void;
}) {
  const readyCount = items.filter((item) => item.status === "ready").length;
  const verifyCount = items.filter((item) => item.status === "verify").length;
  const missingItems = items.filter((item) => item.status === "missing");
  const missingHumanFlowCount = missingItems.filter((item) => getReadinessWorkType(item) === "real-user-flow").length;
  const missingAdminConfigCount = missingItems.filter((item) => getReadinessWorkType(item) === "admin-config").length;
  const headline = items.length ? `${readyCount}/${items.length}` : "0/0";
  const realProfiles = items.find((item) => item.label === "Real active profiles");
  const adminAudit = items.find((item) => item.label === "Admin audit actions");
  const currentBlocker = missingItems[0];
  const launchSteps = [
    {
      label: "1. Public registration",
      status: "ready",
      detail: "Public signup is open without invitation codes. Age and legal consent are still required.",
    },
    {
      label: "2. Tester onboarding",
      status: realProfiles?.status === "ready" ? "ready" : "current",
      detail: realProfiles?.status === "ready" ? "Real launch-ready profiles are active." : "Share the registration link and have testers finish onboarding with real profiles.",
    },
    {
      label: "3. Real activity round",
      status: missingHumanFlowCount === 0 ? "ready" : realProfiles?.status === "ready" ? "current" : "locked",
      detail: missingHumanFlowCount === 0 ? "Human-flow launch data gates are satisfied." : "Run swipes, match, messages, posts, stories, Q&A, event, service, review, notification, and push checks.",
    },
    {
      label: "4. Admin signoff",
      status: missingItems.length === 0 && verifyCount === 0 ? "ready" : missingHumanFlowCount === 0 && adminAudit?.status !== "ready" ? "current" : "locked",
      detail: adminAudit?.status === "ready" ? "Audit trail exists for admin review." : "Approve/reject real submitted data and confirm the audit trail.",
    },
  ];
  const categorySummaries = Array.from(items.reduce((groups, item) => {
    const current = groups.get(item.category) ?? { total: 0, missing: 0, verify: 0 };
    current.total += 1;
    if (item.status === "missing") current.missing += 1;
    if (item.status === "verify") current.verify += 1;
    groups.set(item.category, current);
    return groups;
  }, new Map<ProductionReadinessCategory, { total: number; missing: number; verify: number }>()).entries());

  return (
    <article className="admin-production-readiness">
      <div className="admin-clean-panel-head">
        <div>
          <p className="admin-clean-kicker">Launch data</p>
          <h3>Real data readiness</h3>
          <small>{missingItems.length ? `${missingItems.length} data gaps before launch` : "Real data gates are satisfied"}</small>
        </div>
        <strong>{headline}</strong>
      </div>
      <div className="admin-production-readiness-summary">
        <span><b>{formatCompactNumber(readyCount)}</b> ready</span>
        <span><b>{formatCompactNumber(missingItems.length)}</b> missing</span>
        <span><b>{formatCompactNumber(verifyCount)}</b> verify</span>
      </div>
      <div className="admin-production-launch-guide" aria-label="Launch checklist">
        <div className="admin-production-launch-guide-head">
          <span>Current blocker</span>
          <strong>{currentBlocker ? currentBlocker.label : verifyCount ? "Verify live checks" : "Ready for launch signoff"}</strong>
          <p>{currentBlocker ? currentBlocker.nextAction : verifyCount ? "Review every verify item before launch approval." : "All visible real-data gates are satisfied."}</p>
        </div>
        <div className="admin-production-launch-steps">
          {launchSteps.map((step) => (
            <div key={step.label} className={`admin-production-launch-step status-${step.status}`}>
              <span>{step.label}</span>
              <strong>{step.status === "ready" ? "Ready" : step.status === "current" ? "Now" : "Locked"}</strong>
              <p>{step.detail}</p>
            </div>
          ))}
        </div>
      </div>
      {missingItems.length ? (
        <div className="admin-production-readiness-plan">
          <div>
            <strong>Launch data must come from real app flows</strong>
            <span>{formatCompactNumber(missingHumanFlowCount)} human-flow gaps, {formatCompactNumber(missingAdminConfigCount)} admin/config gaps</span>
          </div>
          <ol>
            <li>Invite 10 real beta testers and have them complete onboarding in the app.</li>
            <li>Run the launch-test script: swipes, match, messages, posts, stories, Q&A, event RSVP, services, review, and push device.</li>
            <li>Use admin only to review, approve, activate, and audit the real submitted data.</li>
          </ol>
        </div>
      ) : null}
      {missingItems.length ? (
        <div className="admin-production-readiness-test-round" aria-label="Recommended launch-test round">
          <strong>Recommended 10-account round</strong>
          <span>2 accounts complete dating flow, 3 create community content, 2 test events, 2 test services, 1 tests native push and safety/reporting. All activity must be performed by real consenting testers.</span>
        </div>
      ) : null}
      <SyntheticPhotoPoolReadiness status={syntheticPhotoPoolStatus} />
      <div className="admin-production-readiness-groups" role="region" aria-label="Launch data groups">
        {categorySummaries.map(([category, summary]) => (
          <span key={category} className={summary.missing || summary.verify ? "needs-work" : "ready"}>
            <b>{formatCompactNumber(summary.missing + summary.verify)} / {formatCompactNumber(summary.total)}</b>
            {category}
          </span>
        ))}
      </div>
      <div className="admin-production-readiness-grid">
        {items.map((item) => (
          <div key={item.label} className={`admin-production-readiness-row status-${item.status}`}>
            <em>{item.category}</em>
            <span>{item.label}</span>
            <strong>{item.value === null ? "Verify" : `${formatCompactNumber(item.value)} / ${formatCompactNumber(item.target)}`}</strong>
            {item.status !== "ready" ? <mark>{getReadinessWorkType(item) === "real-user-flow" ? "Real user flow" : "Admin/config"}</mark> : null}
            <small>{item.status === "ready" ? "Ready" : item.hint}</small>
            {item.status !== "ready" ? (
              <p className="admin-production-readiness-next"><b>Next:</b> {item.nextAction}</p>
            ) : null}
            {item.status !== "ready" && item.actionSection ? (
              <button type="button" className="admin-production-readiness-action" onClick={() => onSelectSection(item.actionSection!)}>
                <i aria-hidden="true">{getSectionIcon(item.actionSection)}</i>
                {item.actionLabel ?? "Open section"}
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </article>
  );
}

function SyntheticPhotoPoolReadiness({ status }: { status: SyntheticPhotoPoolStatus | null }) {
  const requiredAssignments = status?.required_assignments ?? 0;
  const hostedPoolPhotos = status?.available_pool_photos ?? 0;
  const assignedProfiles = status?.assigned_profiles ?? 0;
  const syntheticProfiles = status?.synthetic_profiles ?? 0;
  const currentAssignments = status?.current_assignments ?? 0;
  const syncedRows = status?.synthetic_external_profile_photo_rows ?? 0;
  const oldFiles = status?.old_synthetic_storage_files ?? 0;
  const oldBytes = status?.old_synthetic_storage_bytes ?? 0;
  const realLegacyRows = (status?.real_profile_photo_rows_using_legacy_synthetic ?? 0) + (status?.real_media_asset_rows_using_legacy_synthetic ?? 0);
  const readyForAssign = status?.ready_for_assign_sync === true;
  const readyForCleanup = status?.ready_for_legacy_cleanup === true;
  const isBlocked = Boolean(status?.error) || !readyForAssign || !readyForCleanup || oldFiles > 0;
  const nextAction = status?.error
    ? "Deploy the admin status RPC migration, then refresh this dashboard."
    : !readyForAssign
      ? "Deploy/host /synthetic-pool, set SYNTHETIC_PHOTO_POOL_BASE_URL, then run synthetic:photo-pool:finalize."
      : !readyForCleanup
        ? "Run finalize so assignments and profile_photos are synced to hosted external URLs."
        : oldFiles > 0
          ? "Run legacy storage cleanup after the dry-run stays clean."
          : "Synthetic media pool is ready and old storage is clean.";

  return (
    <div className="admin-production-synthetic-media" aria-label="Synthetic media pool readiness">
      <div className="admin-production-synthetic-media-head">
        <div>
          <span>Synthetic media</span>
          <strong>{isBlocked ? "Hosted pool blocker" : "Ready"}</strong>
          <p>{nextAction}</p>
        </div>
        <mark className={readyForCleanup && !oldFiles ? "ready" : "blocked"}>{readyForCleanup && !oldFiles ? "Ready" : "Blocked"}</mark>
      </div>
      <div className="admin-production-synthetic-media-grid">
        <span><b>{formatCompactNumber(hostedPoolPhotos)}</b> hosted pool photos</span>
        <span><b>{formatCompactNumber(currentAssignments)}</b> / {formatCompactNumber(requiredAssignments)} assignments</span>
        <span><b>{formatCompactNumber(assignedProfiles)}</b> / {formatCompactNumber(syntheticProfiles)} profiles assigned</span>
        <span><b>{formatCompactNumber(syncedRows)}</b> hosted profile photo rows</span>
        <span><b>{formatCompactNumber(oldFiles)}</b> old storage files</span>
        <span><b>{formatBytes(oldBytes)}</b> old storage size</span>
      </div>
      {realLegacyRows > 0 ? (
        <p className="admin-production-synthetic-media-warning">Real profile/media rows still reference the legacy synthetic storage path. Do not delete legacy storage yet.</p>
      ) : null}
      {status?.error ? (
        <p className="admin-production-synthetic-media-warning">{status.error}</p>
      ) : null}
    </div>
  );
}

function AdminCleanQueuePreview({
  data,
  openUserDetail,
  openPaymentDetail,
  onSelectSection,
}: {
  data: AdminData;
  openUserDetail: (userId: string) => void;
  openPaymentDetail: (paymentId: string) => void;
  onSelectSection: (section: AdminSectionKey) => void;
}) {
  const totalUsers = data.sectionTotals.users?.total;
  const userSampleLabel = typeof totalUsers === "number"
    ? `${data.users.length} loaded of ${totalUsers}`
    : `${data.users.length} loaded`;
  return (
    <div className="admin-clean-preview-grid">
      <article className="admin-clean-table-panel">
        <div className="admin-clean-panel-head">
          <div>
            <p className="admin-clean-kicker">People</p>
            <h3>Latest users</h3>
            <small>{userSampleLabel}</small>
          </div>
          <button type="button" onClick={() => onSelectSection("users")}>Open users</button>
        </div>
        <div className="admin-clean-table compact">
          <div className="admin-clean-table-row head users">
            <span>User</span>
            <span>Status</span>
            <span>Completion</span>
            <span>Created</span>
          </div>
          {data.users.length ? data.users.slice(0, 6).map((user) => (
            <button key={user.user_id} type="button" className="admin-clean-table-row users" onClick={() => openUserDetail(user.user_id)}>
              <i aria-hidden="true">{getSectionIcon("users")}</i>
              <strong>{user.display_name || user.email || "User without public name"}</strong>
              <span>{user.status || "unknown"} / {user.verification_status || "unverified"}</span>
              <span>{numberValue(user.completion_score, 0)}%</span>
              <em>{formatDate(user.created_at)}</em>
            </button>
          )) : <p className="admin-v2-empty">No real Supabase user rows visible.</p>}
        </div>
      </article>

      <article className="admin-clean-table-panel">
        <div className="admin-clean-panel-head">
          <div>
            <p className="admin-clean-kicker">Payments</p>
            <h3>Latest transactions</h3>
          </div>
          <button type="button" onClick={() => onSelectSection("payments")}>Open payments</button>
        </div>
        <div className="admin-clean-table compact">
          <div className="admin-clean-table-row head payments">
            <span>Purpose</span>
            <span>Status</span>
            <span>Amount</span>
            <span>Created</span>
          </div>
          {data.payments.length ? data.payments.slice(0, 6).map((payment) => (
            <button key={payment.id} type="button" className="admin-clean-table-row payments" onClick={() => openPaymentDetail(payment.id)}>
              <i aria-hidden="true">{getSectionIcon("payments")}</i>
              <strong>{payment.purpose || payment.provider || "Payment"}</strong>
              <span>{payment.status || "unknown"}</span>
              <span>{formatMoney(payment)}</span>
              <em>{formatDate(payment.created_at)}</em>
            </button>
          )) : <p className="admin-v2-empty">No real Supabase payment rows visible.</p>}
        </div>
      </article>
    </div>
  );
}

function AdminRecentActivityTable({ actions, onOpenAudit }: { actions: AdminActionRow[]; onOpenAudit: () => void }) {
  return (
    <article className="admin-clean-table-panel">
      <div className="admin-clean-panel-head">
        <div>
          <p className="admin-clean-kicker">Audit trail</p>
          <h3>Recent admin activity</h3>
        </div>
        <button type="button" onClick={onOpenAudit}>Open audit log</button>
      </div>
      <div className="admin-clean-table">
        <div className="admin-clean-table-row head">
          <span>Action</span>
          <span>Target</span>
          <span>Created</span>
          <span>ID</span>
        </div>
        {actions.length ? actions.slice(0, 8).map((action) => (
          <button key={action.id} type="button" className="admin-clean-table-row" onClick={onOpenAudit}>
            <i aria-hidden="true">{getSectionIcon("audit")}</i>
            <strong>{action.action || "Admin action"}</strong>
            <span>{action.target_type || "target"} / {action.target_id ? action.target_id.slice(0, 8) : "no target"}</span>
            <span>{formatDate(action.created_at)}</span>
            <em>{action.id.slice(0, 8)}</em>
          </button>
        )) : <p className="admin-v2-empty">No real Supabase admin action rows visible.</p>}
      </div>
    </article>
  );
}

function AdminLineChart({ title, subtitle, points, featured = false }: { title: string; subtitle: string; points: DashboardChartPoint[]; featured?: boolean }) {
  const max = Math.max(...points.map((point) => point.value), 1);
  return (
    <article className={`admin-clean-chart-card ${featured ? "featured" : ""}`}>
      <ChartHead title={title} subtitle={subtitle} total={points.reduce((sum, point) => sum + point.value, 0)} />
      <div className="admin-clean-line-chart">
        {points.length ? points.map((point) => (
          <div key={point.label}>
            <span style={{ height: `${Math.max(8, (point.value / max) * 100)}%` }} />
            <small>{point.label}</small>
          </div>
        )) : <p className="admin-v2-empty">No date-based Supabase rows available for this chart.</p>}
      </div>
    </article>
  );
}

function AdminBarChart({ title, subtitle, points }: { title: string; subtitle: string; points: DashboardDistributionPoint[] }) {
  const max = Math.max(...points.map((point) => point.value), 1);
  return (
    <article className="admin-clean-chart-card">
      <ChartHead title={title} subtitle={subtitle} total={points.reduce((sum, point) => sum + point.value, 0)} />
      <div className="admin-clean-bars">
        {points.length ? points.map((point) => (
          <div key={point.label}>
            <span>{point.label}</span>
            <div><i className={`tone-${point.tone ?? "neutral"}`} style={{ width: `${Math.max(5, (point.value / max) * 100)}%` }} /></div>
            <strong>{formatCompactNumber(point.value)}</strong>
          </div>
        )) : <p className="admin-v2-empty">No grouped Supabase rows available for this chart.</p>}
      </div>
    </article>
  );
}

function AdminDonutChart({
  title,
  subtitle,
  points,
}: {
  title: string;
  subtitle: string;
  points: DashboardDistributionPoint[];
}) {
  const total = points.reduce((sum, point) => sum + point.value, 0);
  const gradient = buildDonutGradient(points, total);
  return (
    <article className="admin-clean-chart-card">
      <ChartHead title={title} subtitle={subtitle} total={total} />
      <div className="admin-clean-donut-wrap">
        <div className="admin-clean-donut" style={{ background: gradient }}>
          <span>{total ? formatCompactNumber(total) : "-"}</span>
        </div>
        <div className="admin-clean-legend">
          {points.length ? points.map((point) => (
            <span key={point.label}><i className={`tone-${point.tone ?? "neutral"}`} />{point.label}<strong>{formatCompactNumber(point.value)}</strong></span>
          )) : <p className="admin-v2-empty">No distribution rows available from the current Supabase data.</p>}
        </div>
      </div>
    </article>
  );
}

function ChartHead({ title, subtitle, total }: { title: string; subtitle: string; total: number }) {
  return (
    <div className="admin-clean-chart-head">
      <i aria-hidden="true">{getCompactLabelIcon(title)}</i>
      <div>
        <h3>{title}</h3>
        <small>{subtitle}</small>
      </div>
      <strong>{formatCompactNumber(total)}</strong>
    </div>
  );
}

function buildDonutGradient(points: DashboardDistributionPoint[], total: number) {
  if (!points.length || total <= 0) return "conic-gradient(#e8edf7 0deg 360deg)";
  let cursor = 0;
  const stops = points.map((point) => {
    const start = cursor;
    const end = cursor + (point.value / total) * 360;
    cursor = end;
    return `${getToneColor(point.tone)} ${start}deg ${end}deg`;
  });
  return `conic-gradient(${stops.join(", ")})`;
}

function getToneColor(tone: DashboardDistributionPoint["tone"]) {
  switch (tone) {
    case "purple": return "#9f2f2b";
    case "blue": return "#2576ed";
    case "cyan": return "#19b7d8";
    case "green": return "#20b486";
    case "amber": return "#f3a51d";
    case "red": return "#e4566f";
    default: return "#9aa4b2";
  }
}

function AdminSectionGrid(props: {
  data: AdminData;
  actionBusyId: string | null;
  moderateReport: (reportId: string, nextStatus: ReportModerationStatus) => void;
  updateUserStatus: (userId: string, nextStatus: "active" | "hidden" | "suspended" | "deleted") => void;
  moderateContent: (targetType: ContentModerationTarget, targetId: string, nextStatus: ContentModerationStatus) => void;
  updateSafetyRow: (payload: SafetyAdminPayload) => void;
  isLoadingMoreUsers: boolean;
  loadMoreUsers: () => void;
  isLoadingMoreSyntheticUsers: boolean;
  loadMoreSyntheticUsers: () => void;
  openUserDetail: (userId: string) => void;
  openVerificationDetail: (verificationId: string) => void;
  openReportDetail: (reportId: string) => void;
  openServiceDetail: (providerId: string) => void;
  openPaymentDetail: (paymentId: string) => void;
  openEventDetail: (eventId: string) => void;
  openQuestionDetail: (questionId: string) => void;
  openPostDetail: (postId: string) => void;
  openStoryDetail: (storyId: string) => void;
}) {
  return (
    <section className="admin-v2-grid two">
      <AdminDataCard section="case-center" rows={props.data.cases.slice(0, ADMIN_SECTION_PREVIEW_LIMIT)} {...props} />
      <AdminDataCard section="reports" rows={props.data.reports.slice(0, ADMIN_SECTION_PREVIEW_LIMIT)} {...props} />
      <AdminDataCard section="safety" rows={props.data.safetyRows.slice(0, ADMIN_SECTION_PREVIEW_LIMIT)} {...props} />
      <AdminDataCard section="photo-verification" rows={props.data.verifications.slice(0, ADMIN_SECTION_PREVIEW_LIMIT)} {...props} />
      <AdminDataCard section="users" rows={props.data.users.slice(0, ADMIN_SECTION_PREVIEW_LIMIT)} sectionTotal={props.data.sectionTotals.users} {...props} />
      <AdminDataCard section="services" rows={props.data.serviceProviders.slice(0, ADMIN_SECTION_PREVIEW_LIMIT)} {...props} />
      <AdminDataCard section="payments" rows={props.data.payments.slice(0, ADMIN_SECTION_PREVIEW_LIMIT)} {...props} />
      <AdminDataCard section="paid-users" rows={props.data.paidUsers.slice(0, ADMIN_SECTION_PREVIEW_LIMIT)} {...props} />
      <AdminDataCard section="membership-plans" rows={props.data.membershipPlans.slice(0, ADMIN_SECTION_PREVIEW_LIMIT)} {...props} />
      <AdminDataCard section="payment-health" rows={props.data.paymentHealth.slice(0, ADMIN_SECTION_PREVIEW_LIMIT)} {...props} />
      <AdminDataCard section="posts" rows={props.data.posts.slice(0, ADMIN_SECTION_PREVIEW_LIMIT)} {...props} />
      <AdminDataCard section="stories" rows={props.data.stories.slice(0, ADMIN_SECTION_PREVIEW_LIMIT)} {...props} />
      <AdminDataCard section="events" rows={props.data.events.slice(0, ADMIN_SECTION_PREVIEW_LIMIT)} {...props} />
      <AdminDataCard section="questions" rows={props.data.questions.slice(0, ADMIN_SECTION_PREVIEW_LIMIT)} {...props} />
    </section>
  );
}

type BetaSessionDraft = {
  status: string;
  device: string;
  build: string;
  evidence: string;
};

const PUBLIC_BETA_AUTH_URL = process.env.NEXT_PUBLIC_APP_PUBLIC_URL || "https://kurdlove-beta.pages.dev/auth";

const REAL_TESTER_ASSIGNMENTS = [
  { code: "dating-a", label: "Dating flow A", detail: "Swipe, mutual match, chat" },
  { code: "dating-b", label: "Dating flow B", detail: "Pending message request" },
  { code: "community-post", label: "Community author", detail: "One post and one story" },
  { code: "community-response", label: "Community responder", detail: "Reaction and comment" },
  { code: "service-provider", label: "Service provider", detail: "Provider, service and listing" },
  { code: "service-customer", label: "Service customer", detail: "Contact the provider" },
  { code: "service-review", label: "Service reviewer", detail: "Complete contact and review" },
  { code: "safety", label: "Safety and moderation", detail: "Block and report controls" },
  { code: "native-push", label: "Native push", detail: "Physical phone and notification routing" },
  { code: "full-regression", label: "Full regression", detail: "Registration through account safety" },
] as const;

function BetaLaunchRoundPanel({
  rows,
  candidates,
  requirements,
  requirementsError,
  client,
  onNavigate,
  onRefresh,
}: {
  rows: AdminJsonRow[];
  candidates: UserRow[];
  requirements: RealTesterRequirement[];
  requirementsError: string | null;
  client: AdminSupabaseClient;
  onNavigate: (section: AdminSectionKey) => void;
  onRefresh: () => Promise<void>;
}) {
  const [drafts, setDrafts] = useState<Record<string, Partial<BetaSessionDraft>>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);
  const [enrollUserId, setEnrollUserId] = useState("");
  const [assignmentCode, setAssignmentCode] = useState("dating-a");
  const [pairedWith, setPairedWith] = useState("");
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const expected = 10;
  const total = rows.length;
  const accepted = rows.filter((row) => stringValue(row.status) === "accepted" || stringValue(row.user_id)).length;
  const profileReady = rows.filter((row) => Boolean(row.profile_ready)).length;
  const approvedPhotos = rows.filter((row) => numberValue(row.approved_photos, 0) > 0).length;
  const assignedBaselineDone = rows.filter((row) => isBetaAssignedBaselineDone(row)).length;
  const humanSessionsVerified = rows.filter(isHumanBetaSessionVerified).length;
  const pushReady = rows.filter((row) => numberValue(row.enabled_push_devices, 0) > 0).length;
  const rowsWithNextAction = rows.filter((row) => stringValue(row.next_action));
  const enrolledUserIds = new Set(rows.map((row) => stringValue(row.user_id || row.accepted_by)).filter(Boolean));
  const availableCandidates = candidates.filter((candidate) =>
    candidate.role === "member"
    && !candidate.is_synthetic_user
    && !candidate.is_internal_test_account
    && candidate.status !== "deleted"
    && Boolean(candidate.email)
    && !enrolledUserIds.has(candidate.user_id));
  const missingRequirements = requirements.filter((item) => Number(item.current_count) < Number(item.target_count));
  const testerInstructions = [
    "KurdLove final real-user test",
    `Open: ${PUBLIC_BETA_AUTH_URL}`,
    "1. Register with your own email and confirm it.",
    "2. Confirm that you are 18+ and accept the current policies yourself.",
    "3. Complete your real profile and upload a photo you have the right to use.",
    "4. Complete the assigned task shown by the test coordinator.",
    "5. Report the phone model, operating system, app build, what worked, and any error.",
    "Do not enter payment-card, identity-document, health, or other unnecessary sensitive data.",
  ].join("\n");
  const currentBlocker = missingRequirements[0]?.next_action || (total < expected
    ? "Share the public test link, then enroll registered real members below."
    : accepted < expected
      ? "Link registered real members to the final test round."
      : profileReady < expected
        ? "Have every tester complete onboarding to launch-ready profile status."
        : approvedPhotos < expected
          ? "Approve at least one real profile photo for every tester."
          : assignedBaselineDone < expected
            ? "Run the assigned real activity round for every tester."
            : humanSessionsVerified < expected
            ? "Verify each test session with device, build, and a recorded result."
            : "Review global readiness gaps and complete admin signoff.");
  const nextActions = rowsWithNextAction.length
    ? rowsWithNextAction.slice(0, 4)
    : rows.slice(0, 4);
  const steps = [
    {
      label: "Invites",
      value: `${formatCompactNumber(total)} / ${expected}`,
      status: total >= expected ? "ready" : "current",
      detail: total >= expected ? "Invite rows are visible." : "Apply real tester intake first.",
    },
    {
      label: "Signups",
      value: `${formatCompactNumber(accepted)} / ${expected}`,
      status: accepted >= expected ? "ready" : total >= expected ? "current" : "locked",
      detail: accepted >= expected ? "All testers accepted or linked." : "Enroll registered real members from the public beta.",
    },
    {
      label: "Profiles",
      value: `${formatCompactNumber(profileReady)} / ${expected}`,
      status: profileReady >= expected ? "ready" : accepted >= expected ? "current" : "locked",
      detail: "Onboarding, active profile, and launch score.",
    },
    {
      label: "Photos",
      value: `${formatCompactNumber(approvedPhotos)} / ${expected}`,
      status: approvedPhotos >= expected ? "ready" : profileReady >= expected ? "current" : "locked",
      detail: "At least one approved real profile photo per tester.",
    },
    {
      label: "Assigned activity",
      value: `${formatCompactNumber(assignedBaselineDone)} / ${expected}`,
      status: assignedBaselineDone >= expected ? "ready" : approvedPhotos >= expected ? "current" : "locked",
      detail: "Dating, content, event, service, safety, and push tasks.",
    },
    {
      label: "Human sessions",
      value: `${formatCompactNumber(humanSessionsVerified)} / ${expected}`,
      status: humanSessionsVerified >= expected ? "ready" : assignedBaselineDone >= expected ? "current" : "locked",
      detail: "Audited device, build, and result for every real tester.",
    },
    {
      label: "Push device",
      value: `${formatCompactNumber(pushReady)} / 1`,
      status: pushReady >= 1 ? "ready" : assignedBaselineDone >= expected ? "current" : "locked",
      detail: "One real native device with push enabled.",
    },
  ];

  function draftFor(row: AdminJsonRow): BetaSessionDraft {
    const id = stringValue(row.id);
    const draft = drafts[id] ?? {};
    return {
      status: draft.status ?? (stringValue(row.human_session_status) || "not_started"),
      device: draft.device ?? stringValue(row.human_session_device),
      build: draft.build ?? stringValue(row.human_session_build),
      evidence: draft.evidence ?? stringValue(row.human_session_evidence),
    };
  }

  function updateDraft(id: string, patch: Partial<BetaSessionDraft>) {
    setDrafts((current) => ({ ...current, [id]: { ...(current[id] ?? {}), ...patch } }));
  }

  async function copyTesterText(value: string, success: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyMessage(success);
    } catch {
      setCopyMessage("Copy was blocked by the browser. Select the public link manually.");
    }
  }

  async function enrollTester() {
    if (!enrollUserId || busyId) return;
    setBusyId("enroll");
    setSessionMessage(null);
    const { error } = await client.rpc("admin_enroll_real_beta_tester", {
      target_user_id: enrollUserId,
      assignment_code: assignmentCode,
      paired_with_label: pairedWith,
    });
    if (error) {
      setSessionMessage(error.message);
      setBusyId(null);
      return;
    }
    setEnrollUserId("");
    setPairedWith("");
    setSessionMessage("The registered member was added to the audited real-tester round.");
    await onRefresh();
    setBusyId(null);
  }

  async function saveSession(row: AdminJsonRow) {
    const id = stringValue(row.id);
    if (!id || busyId) return;
    const draft = draftFor(row);
    setBusyId(id);
    setSessionMessage(null);
    const { error } = await client.rpc("admin_record_beta_test_session", {
      target_invite_id: id,
      session_status: draft.status,
      device_label: draft.device,
      build_label: draft.build,
      evidence_note: draft.evidence,
    });
    if (error) {
      setSessionMessage(error.message);
      setBusyId(null);
      return;
    }
    setSessionMessage("Beta session saved and written to the admin audit log.");
    setDrafts((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    await onRefresh();
    setBusyId(null);
  }

  return (
    <section className="admin-beta-launch-panel" aria-label="Beta launch round">
      <div className="admin-beta-launch-head">
        <div>
          <p className="admin-v2-eyebrow">Final 10-person launch round</p>
          <h2>Real tester control</h2>
          <span>{currentBlocker}</span>
        </div>
        <strong>{formatCompactNumber(Math.min(readyBetaLaunchSteps(steps), steps.length))} / {steps.length}</strong>
      </div>
      <div className="admin-real-tester-share" aria-label="Share final beta test">
        <div>
          <strong>Public real-user test</strong>
          <a href={PUBLIC_BETA_AUTH_URL} target="_blank" rel="noreferrer">{PUBLIC_BETA_AUTH_URL}</a>
          <span>Registration is open without an invitation code. The tester must provide their own consent and perform their own activity.</span>
        </div>
        <div>
          <button type="button" onClick={() => void copyTesterText(PUBLIC_BETA_AUTH_URL, "Public test link copied.")}>Copy link</button>
          <button type="button" onClick={() => void copyTesterText(testerInstructions, "Complete tester instructions copied.")}>Copy instructions</button>
        </div>
        {copyMessage ? <p role="status">{copyMessage}</p> : null}
      </div>
      <div className="admin-real-tester-requirements" aria-label="Eleven real tester launch requirements">
        <div className="admin-real-tester-requirements-head">
          <div>
            <strong>11 real-tester requirements</strong>
            <span>{missingRequirements.length ? `${missingRequirements.length} still need real activity` : "All real-tester requirements are satisfied"}</span>
          </div>
          <b>{requirements.length - missingRequirements.length} / {requirements.length || 11}</b>
        </div>
        {requirements.length ? (
          <div className="admin-real-tester-requirements-grid">
            {requirements.map((item) => {
              const ready = Number(item.current_count) >= Number(item.target_count);
              return (
                <article key={item.requirement_key} className={ready ? "ready" : "missing"}>
                  <div>
                    <span>{ready ? "Ready" : item.requires_physical_device ? "Physical device" : "Real tester"}</span>
                    <strong>{item.label}</strong>
                  </div>
                  <b>{formatCompactNumber(Number(item.current_count))} / {formatCompactNumber(Number(item.target_count))}</b>
                  <p>{ready ? "Requirement satisfied by qualifying real-user data." : item.next_action}</p>
                  {!ready ? <button type="button" onClick={() => onNavigate(item.action_section)}>Open next action</button> : null}
                </article>
              );
            })}
          </div>
        ) : (
          <p className="admin-v2-empty">{requirementsError || "The live 11-requirement view is unavailable until the latest database migration is applied."}</p>
        )}
      </div>
      <div className="admin-real-tester-enroll" aria-label="Enroll a registered real tester">
        <div>
          <strong>Add a registered person to the test round</strong>
          <span>The person registers normally first. Admin only assigns the test mission; no invitation code is required.</span>
        </div>
        <label>
          <span>Registered member</span>
          <select value={enrollUserId} disabled={busyId === "enroll"} onChange={(event) => setEnrollUserId(event.target.value)}>
            <option value="">Select a real member</option>
            {availableCandidates.map((candidate) => (
              <option key={candidate.user_id} value={candidate.user_id}>
                {candidate.display_name || candidate.email} · {candidate.completion_score ?? 0}%
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Test mission</span>
          <select value={assignmentCode} disabled={busyId === "enroll"} onChange={(event) => setAssignmentCode(event.target.value)}>
            {REAL_TESTER_ASSIGNMENTS.map((assignment) => (
              <option key={assignment.code} value={assignment.code}>{assignment.label} · {assignment.detail}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Paired tester (optional)</span>
          <input value={pairedWith} disabled={busyId === "enroll"} placeholder="Name or RT number" onChange={(event) => setPairedWith(event.target.value)} />
        </label>
        <button type="button" disabled={!enrollUserId || busyId === "enroll"} onClick={() => void enrollTester()}>
          {busyId === "enroll" ? "Adding..." : "Add to real test"}
        </button>
      </div>
      <div className="admin-beta-launch-steps">
        {steps.map((step) => (
          <div key={step.label} className={`admin-beta-launch-step status-${step.status}`}>
            <span>{step.label}</span>
            <strong>{step.value}</strong>
            <p>{step.detail}</p>
          </div>
        ))}
      </div>
      <div className="admin-beta-launch-actions">
        <div>
          <strong>Safe production rule</strong>
          <p>No fake public activity. Onboarding, consent, content, messages, posts, stories, services, reviews, notifications, and push must come from real consenting testers.</p>
        </div>
        <div>
          <strong>Next tester actions</strong>
          {nextActions.length ? (
            <ul>
              {nextActions.map((row, index) => (
                <li key={stringValue(row.id) || stringValue(row.email) || `beta-next-${index}`}>
                  <b>{stringValue(row.email) || `Tester ${index + 1}`}</b>
                  <span>{stringValue(row.next_action) || "Collect/apply real tester intake"}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p>No real testers are linked yet. Share the public link, wait for registration, then add the member above.</p>
          )}
        </div>
      </div>
      <div className="admin-beta-session-head">
        <div>
          <strong>Human test verification</strong>
          <span>{humanSessionsVerified} of {expected} sessions passed</span>
        </div>
        {sessionMessage ? <p role="status">{sessionMessage}</p> : null}
      </div>
      <div className="admin-beta-session-list">
        {rows.map((row, index) => {
          const id = stringValue(row.id);
          const draft = draftFor(row);
          return (
            <article className="admin-beta-session-row" key={id || `beta-session-${index}`}>
              <div className="admin-beta-session-identity">
                <strong>{stringValue(row.note) || `Tester ${index + 1}`}</strong>
                <span>{stringValue(row.email) || "No email"}</span>
                <small>{isHumanBetaSessionVerified(row) ? `Verified ${formatDate(stringValue(row.human_session_verified_at))}` : "Not verified"}</small>
              </div>
              <label>
                <span>Result</span>
                <select value={draft.status} disabled={busyId === id} onChange={(event) => updateDraft(id, { status: event.target.value })}>
                  <option value="not_started">Not started</option>
                  <option value="in_progress">In progress</option>
                  <option value="passed">Passed</option>
                  <option value="failed">Failed</option>
                </select>
              </label>
              <label>
                <span>Device</span>
                <input value={draft.device} disabled={busyId === id} placeholder="iPhone 14 / iOS 18" onChange={(event) => updateDraft(id, { device: event.target.value })} />
              </label>
              <label>
                <span>App build</span>
                <input value={draft.build} disabled={busyId === id} placeholder="1.0.0 (42)" onChange={(event) => updateDraft(id, { build: event.target.value })} />
              </label>
              <label className="admin-beta-session-evidence">
                <span>Result evidence</span>
                <input value={draft.evidence} disabled={busyId === id} placeholder="Scenario result, issue, or evidence link" onChange={(event) => updateDraft(id, { evidence: event.target.value })} />
              </label>
              <button type="button" disabled={busyId === id} onClick={() => void saveSession(row)}>
                {busyId === id ? "Saving..." : "Save"}
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function readyBetaLaunchSteps(steps: Array<{ status: string }>) {
  return steps.filter((step) => step.status === "ready").length;
}

function isHumanBetaSessionVerified(row: AdminJsonRow) {
  return stringValue(row.human_session_status) === "passed"
    && Boolean(stringValue(row.human_session_verified_at))
    && stringValue(row.human_session_device).length >= 2
    && stringValue(row.human_session_build).length >= 2
    && stringValue(row.human_session_evidence).length >= 20;
}

function isBetaAssignedBaselineDone(row: AdminJsonRow) {
  const note = stringValue(row.note).toLowerCase();
  const required = stringValue(row.required_actions).toLowerCase();
  const assignment = `${note} ${required}`;
  if (!Boolean(row.profile_ready) || numberValue(row.approved_photos, 0) < 1) return false;
  if (assignment.includes("dating")) return numberValue(row.dating_actions, 0) > 0 && numberValue(row.messages_sent, 0) > 0;
  if (assignment.includes("community")) {
    return numberValue(row.approved_posts, 0)
      + numberValue(row.approved_comments, 0)
      + numberValue(row.post_reactions, 0)
      + numberValue(row.active_stories, 0) > 0;
  }
  if (assignment.includes("q&a") || assignment.includes("question")) {
    return numberValue(row.approved_questions, 0) + numberValue(row.approved_answers, 0) > 0;
  }
  if (assignment.includes("event")) return numberValue(row.upcoming_events, 0) + numberValue(row.event_rsvps, 0) > 0;
  if (assignment.includes("service")) {
    return numberValue(row.approved_service_providers, 0)
      + numberValue(row.approved_services, 0)
      + numberValue(row.live_service_listings, 0)
      + numberValue(row.service_contacts, 0)
      + numberValue(row.approved_service_reviews, 0) > 0;
  }
  if (assignment.includes("native") || assignment.includes("push") || assignment.includes("safety")) {
    return numberValue(row.enabled_push_devices, 0) > 0 && numberValue(row.notifications, 0) > 0;
  }
  return numberValue(row.messages_sent, 0)
    + numberValue(row.approved_posts, 0)
    + numberValue(row.approved_comments, 0)
    + numberValue(row.active_stories, 0)
    + numberValue(row.approved_questions, 0)
    + numberValue(row.upcoming_events, 0)
    + numberValue(row.service_contacts, 0) > 0;
}

function MasterDataPanel({
  rows,
  errors,
  selectedTable,
  editingId,
  draft,
  isBusy,
  onSelectTable,
  onEdit,
  onDraftChange,
  onNew,
  onSave,
}: {
  rows: MasterDataRows;
  errors: string[];
  selectedTable: MasterDataTableKey;
  editingId: string | null;
  draft: string;
  isBusy: boolean;
  onSelectTable: (table: MasterDataTableKey) => void;
  onEdit: (table: MasterDataTableKey, row: AdminJsonRow) => void;
  onDraftChange: (value: string) => void;
  onNew: () => void;
  onSave: () => void;
}) {
  const config = getMasterDataConfig(selectedTable);
  const tableRows = rows[selectedTable] ?? [];

  return (
    <section className="admin-v2-master-data">
      <article className="admin-v2-card">
        <div className="admin-v2-card-head">
          <div>
            <h2>Master Data</h2>
            <small>Schema-first product configuration. Reads use real Supabase rows; saves use admin-upsert-master-data and create audit records.</small>
          </div>
          <div className="admin-v2-card-head-meta">
            <em className="admin-v2-card-count">{Object.values(rows).reduce((total, current) => total + current.length, 0)} rows</em>
            <span>{errors.length ? "Some tables need verification" : "All configured tables loaded"}</span>
          </div>
        </div>

        {errors.length ? (
          <AdminNotice title="Master data query warnings" body={errors.join(" | ")} tone="warning" />
        ) : null}

        <div className="admin-v2-master-grid">
          <div className="admin-v2-master-tables" aria-label="Master data tables">
            {masterDataTableConfigs.map((item) => (
              <button
                key={item.table}
                type="button"
                className={selectedTable === item.table ? "active" : ""}
                onClick={() => onSelectTable(item.table)}
              >
                <i aria-hidden="true">{getCompactLabelIcon(item.label)}</i>
                <span>
                  <strong>{item.label}</strong>
                  <small>{rows[item.table]?.length ?? 0} row{(rows[item.table]?.length ?? 0) === 1 ? "" : "s"}</small>
                </span>
              </button>
            ))}
          </div>

          <div className="admin-v2-master-editor">
            <div className="admin-v2-master-copy">
              <p className="admin-v2-eyebrow">{config.table}</p>
              <h3>{config.label}</h3>
              <span>{config.description}</span>
              <small>Editable fields: {config.fields.join(", ")}</small>
            </div>

            <div className="admin-v2-master-list">
              {tableRows.length ? tableRows.map((row, index) => {
                const title = stringValue(row[config.displayField]) || stringValue(row.slug) || stringValue(row.key) || stringValue(row.id) || `Row ${index + 1}`;
                const subtitle = [
                  stringValue(row.group_slug),
                  stringValue(row.area),
                  stringValue(row.audience),
                  row.active === false || row.enabled === false ? "inactive" : "active",
                  stringValue(row.updated_at) ? `updated ${formatDate(stringValue(row.updated_at))}` : "",
                ].filter(Boolean).join(" / ");
                return (
                  <div className="admin-v2-row" key={stringValue(row.id) || `${config.table}-${index}`}>
                    <span className="admin-v2-row-icon" aria-hidden="true">{getCompactLabelIcon(title)}</span>
                    <div>
                      <strong>{title}</strong>
                      <span>{subtitle || "No extra metadata visible"}</span>
                      <small className="admin-v2-row-meta-line">
                        <i>{stringValue(row.id) ? `ID ${stringValue(row.id).slice(0, 8)}` : "No id visible"}</i>
                        {stringValue(row.slug) ? <i>{stringValue(row.slug)}</i> : null}
                        {stringValue(row.value) ? <i>{stringValue(row.value)}</i> : null}
                      </small>
                    </div>
                    <div className="admin-v2-actions">
                      <button type="button" onClick={() => onEdit(config.table, row)}>Edit</button>
                    </div>
                  </div>
                );
              }) : <p className="admin-v2-empty">No real Supabase rows visible for this master-data table.</p>}
            </div>

            <div className="admin-v2-master-form">
              <div className="admin-v2-card-head compact">
                <div>
                  <h3>{editingId ? "Update selected record" : "Create new record"}</h3>
                  <small>{editingId ? `Selected record ${editingId}` : "New record will be inserted through the audited Edge Function."}</small>
                </div>
                <button type="button" onClick={onNew}>New</button>
              </div>
              <textarea
                value={draft}
                onChange={(event) => onDraftChange(event.target.value)}
                rows={12}
                spellCheck={false}
                aria-label={`${config.label} JSON editor`}
              />
              <div className="admin-v2-actions inline">
                <button type="button" disabled={isBusy} onClick={onSave}>{isBusy ? "Saving..." : editingId ? "Save changes" : "Create row"}</button>
              </div>
              <p className="admin-v2-muted-line">No direct browser writes are used. Unsupported fields are ignored by the Edge Function whitelist.</p>
            </div>
          </div>
        </div>
      </article>
    </section>
  );
}

function SyntheticCleanupPanel({
  client,
  result,
  isBusy,
  batchToHide,
  onBatchToHideChange,
  onHideBatch,
}: {
  client: AdminSupabaseClient;
  result: SyntheticCleanupResult | null;
  isBusy: boolean;
  batchToHide: string;
  onBatchToHideChange: (value: string) => void;
  onHideBatch: () => void;
}) {
  const [poolStatus, setPoolStatus] = useState<BetaSyntheticPoolStatus | null>(null);
  const [poolSize, setPoolSize] = useState("30");
  const [poolStatusMessage, setPoolStatusMessage] = useState("Loading beta pool status...");
  const [isPoolBusy, setIsPoolBusy] = useState(false);
  const [activityStatus, setActivityStatus] = useState<BetaSyntheticActivityStatus | null>(null);
  const [activityStatusMessage, setActivityStatusMessage] = useState("Loading AI activity status...");
  const [isActivityBusy, setIsActivityBusy] = useState(false);
  const [batchStatuses, setBatchStatuses] = useState<BetaSyntheticBatchStatus[]>([]);
  const [batchStatusMessage, setBatchStatusMessage] = useState("Loading presentation batches...");
  const [busyBatchKey, setBusyBatchKey] = useState<string | null>(null);

  async function loadPoolStatus() {
    const { data, error } = await client.rpc("get_beta_synthetic_pool_status");
    if (error) {
      setPoolStatusMessage(error.message);
      return;
    }
    const row = ((data ?? []) as BetaSyntheticPoolStatus[])[0] ?? null;
    setPoolStatus(row);
    if (row) setPoolSize(String(row.max_profiles));
    setPoolStatusMessage(row ? "Beta pool status loaded." : "Beta pool status is unavailable.");
  }

  async function loadActivityStatus() {
    const { data, error } = await client.rpc("admin_get_beta_synthetic_activity_status");
    if (error) {
      setActivityStatusMessage(error.message);
      return;
    }
    setActivityStatus((data ?? null) as BetaSyntheticActivityStatus | null);
    setActivityStatusMessage(data ? "AI activity status loaded." : "AI activity status is unavailable.");
  }

  async function loadBatchStatuses() {
    const { data, error } = await client.rpc("admin_get_beta_synthetic_batch_status");
    if (error) {
      setBatchStatusMessage(error.message);
      return;
    }
    const rows = (data ?? []) as BetaSyntheticBatchStatus[];
    setBatchStatuses(rows);
    setBatchStatusMessage(rows.length ? `${rows.length} presentation batches loaded.` : "No presentation batches found.");
  }

  useEffect(() => {
    void loadPoolStatus();
    void loadActivityStatus();
    void loadBatchStatuses();
  }, [client]);

  async function setPoolEnabled(enabled: boolean) {
    const nextSize = Number(poolSize);
    if (!Number.isInteger(nextSize) || nextSize < 1 || nextSize > 200) {
      setPoolStatusMessage("Pool size must be a whole number between 1 and 200.");
      return;
    }
    setIsPoolBusy(true);
    setPoolStatusMessage(enabled ? "Enabling disclosed beta pool..." : "Pausing beta pool...");
    const { error } = await client.rpc("admin_set_beta_synthetic_pool", {
      enabled_value: enabled,
      max_profiles_value: nextSize,
    });
    if (error) {
      setPoolStatusMessage(error.message);
      setIsPoolBusy(false);
      return;
    }
    await loadPoolStatus();
    setPoolStatusMessage(enabled ? "Disclosed beta pool is live." : "Beta pool is paused. Synthetic profiles are no longer returned to the app.");
    setIsPoolBusy(false);
  }

  async function setActivityEnabled(enabled: boolean) {
    setIsActivityBusy(true);
    setActivityStatusMessage(enabled ? "Enabling disclosed AI activity..." : "Pausing disclosed AI activity...");
    const { error } = await client.rpc("admin_set_beta_synthetic_activity", {
      enabled_value: enabled,
      max_items_per_surface_value: activityStatus?.maxItemsPerSurface ?? 100,
    });
    if (error) {
      setActivityStatusMessage(error.message);
      setIsActivityBusy(false);
      return;
    }
    await loadActivityStatus();
    setActivityStatusMessage(enabled ? "Disclosed AI activity is visible in the app." : "AI activity is paused and no longer returned to users.");
    setIsActivityBusy(false);
  }

  async function setPresentationBatchStatus(batchKey: string, status: "available" | "paused") {
    setBusyBatchKey(batchKey);
    setBatchStatusMessage(status === "available" ? `Activating ${batchKey}...` : `Pausing ${batchKey}...`);
    const { error } = await client.rpc("admin_set_beta_synthetic_batch_status", {
      batch_key_value: batchKey,
      status_value: status,
    });
    if (error) {
      setBatchStatusMessage(error.message);
      setBusyBatchKey(null);
      return;
    }
    await Promise.all([loadBatchStatuses(), loadPoolStatus(), loadActivityStatus()]);
    setBatchStatusMessage(status === "available" ? `${batchKey} is active.` : `${batchKey} is paused and hidden from users.`);
    setBusyBatchKey(null);
  }

  return (
    <article className="admin-v2-card admin-section-synthetic-users">
      <div className="admin-v2-card-head">
        <div>
          <h2>Disclosed beta profiles</h2>
          <small>Read-only test inventory with mandatory AI disclosure and no real interactions.</small>
        </div>
        <div className="admin-v2-card-head-meta">
          <em className={`admin-v2-status-pill ${poolStatus?.enabled ? "warning" : "ready"}`}>{poolStatus?.enabled ? "beta pool live" : "paused"}</em>
        </div>
      </div>
      <div className="admin-v2-detail-list">
        <p className="admin-v2-muted-line">
          These profiles are always labeled as AI-generated and not real people. Public AI activity is also labeled and view-only; private dating, messaging, contact and follow flows are stored only as admin QA coverage and never sent to real users or counted as real launch activity.
        </p>
        <div className="admin-v2-table">
          <div className="admin-v2-row">
            <div>
              <strong>{poolStatus?.eligible_profiles ?? 0} eligible test profiles</strong>
              <span>{poolStatus?.eligible_female_profiles ?? 0} women / {poolStatus?.eligible_male_profiles ?? 0} men with complete profiles and approved external photos</span>
              <small>{poolStatus?.disclosure ?? "AI-generated beta test profile. This is not a real person."}</small>
            </div>
          </div>
        </div>
        <label>
          <span>Maximum profiles shown per tester</span>
          <input
            type="number"
            min={1}
            max={200}
            value={poolSize}
            onChange={(event) => setPoolSize(event.target.value)}
          />
        </label>
        <div className="admin-v2-actions inline">
          <button type="button" disabled={isPoolBusy || poolStatus?.enabled === true} onClick={() => void setPoolEnabled(true)}>
            {isPoolBusy ? "Saving..." : "Enable beta pool"}
          </button>
          <button type="button" disabled={isPoolBusy || poolStatus?.enabled !== true} onClick={() => void setPoolEnabled(false)}>
            Pause beta pool
          </button>
          <button type="button" disabled={isPoolBusy} onClick={() => void loadPoolStatus()}>Refresh</button>
        </div>
        <p className="admin-v2-muted-line" role="status">{poolStatusMessage}</p>
        <div className="admin-v2-table">
          <div className="admin-v2-row">
            <div>
              <strong>{activityStatus?.total ?? 0} disclosed AI activities</strong>
              <span>{activityStatus?.publicTotal ?? 0} public view-only items / {activityStatus?.privateQaTotal ?? 0} private admin QA events</span>
              <small>{activityStatus?.disclosure ?? "AI-generated test activity. This content was not created by a real person."}</small>
              <div className="admin-v2-row-pills">
                {Object.entries(activityStatus?.byType ?? {}).map(([type, count]) => (
                  <em className="admin-v2-status-pill" key={type}>{type.replaceAll("_", " ")}: {count}</em>
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className="admin-v2-actions inline">
          <button type="button" disabled={isActivityBusy || activityStatus?.enabled === true} onClick={() => void setActivityEnabled(true)}>
            {isActivityBusy ? "Saving..." : "Enable AI activity"}
          </button>
          <button type="button" disabled={isActivityBusy || activityStatus?.enabled !== true} onClick={() => void setActivityEnabled(false)}>
            Pause AI activity
          </button>
          <button type="button" disabled={isActivityBusy} onClick={() => void loadActivityStatus()}>Refresh activity</button>
        </div>
        <p className="admin-v2-muted-line" role="status">{activityStatusMessage}</p>
        <div className="admin-v2-card-head compact">
          <div>
            <h3>Presentation batches</h3>
            <small>Pause or restore one disclosed batch without deleting profiles, photos, activity, or audit history.</small>
          </div>
          <button type="button" disabled={busyBatchKey !== null} onClick={() => void loadBatchStatuses()}>Refresh batches</button>
        </div>
        <div className="admin-v2-table">
          {batchStatuses.length ? batchStatuses.map((batch) => {
            const fullyAvailable = batch.available_profiles === batch.profile_total;
            const fullyPaused = batch.paused_profiles === batch.profile_total;
            const isBusyBatch = busyBatchKey === batch.batch_key;
            return (
              <div className="admin-v2-row" key={batch.batch_key}>
                <div>
                  <strong>{batch.batch_key.replaceAll("_", " ")}</strong>
                  <span>{batch.available_profiles} active / {batch.paused_profiles} paused / {batch.profile_total} total</span>
                  <small>{batch.female_profiles} women / {batch.male_profiles} men / {batch.complete_photo_profiles} complete photo identities</small>
                  <div className="admin-v2-row-pills">
                    <em className={`admin-v2-status-pill ${fullyAvailable ? "ready" : fullyPaused ? "" : "warning"}`}>
                      {fullyAvailable ? "active" : fullyPaused ? "paused" : "mixed"}
                    </em>
                    <em className="admin-v2-status-pill">{batch.available_activities} activities</em>
                    <em className="admin-v2-status-pill">{batch.public_activities} public</em>
                  </div>
                </div>
                <div className="admin-v2-actions">
                  <button type="button" disabled={busyBatchKey !== null || fullyAvailable} onClick={() => void setPresentationBatchStatus(batch.batch_key, "available")}>
                    {isBusyBatch ? "Saving..." : "Activate"}
                  </button>
                  <button type="button" disabled={busyBatchKey !== null || fullyPaused} onClick={() => void setPresentationBatchStatus(batch.batch_key, "paused")}>
                    Pause
                  </button>
                </div>
              </div>
            );
          }) : <p className="admin-v2-empty">No presentation batches visible.</p>}
        </div>
        <p className="admin-v2-muted-line" role="status">{batchStatusMessage}</p>
        <label>
          <span>Hide a legacy synthetic batch</span>
          <input
            value={batchToHide}
            onChange={(event) => onBatchToHideChange(event.target.value)}
            placeholder="Paste synthetic batch id"
          />
          <small>
            This only sends the existing batch to the production cleanup path. It does not create, import, or activate users.
          </small>
        </label>
        <div className="admin-v2-actions inline">
          <button disabled={isBusy || !batchToHide.trim()} onClick={onHideBatch}>
            {isBusy ? "Hiding..." : "Hide batch"}
          </button>
        </div>
      </div>
      {result ? (
        <div className="admin-v2-table">
          <div className="admin-v2-row">
            <div>
              <strong>{result.batch_id ? `Batch ${result.batch_id}` : "Synthetic cleanup result"}</strong>
              <span>
                {typeof result.hidden_count === "number"
                  ? `${result.hidden_count} profile(s) hidden`
                  : `${result.created_count ?? 0} reviewed / ${result.error_count ?? 0} errors / ${result.status ?? "unknown"}`}
              </span>
              <div className="admin-v2-row-pills">
                {result.status ? <em className={`admin-v2-status-pill ${result.error_count ? "warning" : "ready"}`}>{result.status}</em> : null}
                {typeof result.hidden_count === "number" ? <em className="admin-v2-status-pill ready">hidden</em> : null}
              </div>
              {result.errors?.length ? (
                <small className="admin-v2-row-meta-line"><i>{result.errors.map((item) => `#${item.index + 1}: ${item.message}`).join(" | ")}</i></small>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </article>
  );
}

function AdminDataCard(props: {
  section: AdminSectionKey;
  rows: Array<CaseCenterRow | SafetyRow | ReportRow | VerificationRow | UserRow | ServiceProviderRow | PaymentRow | PaidUserRow | MembershipPlanRow | PaymentHealthRow | PostRow | StoryRow | EventRow | QuestionRow | AdminActionRow | AdminJsonRow>;
  sectionTotal?: SectionTotalSummary;
  actionBusyId: string | null;
  moderateReport: (reportId: string, nextStatus: ReportModerationStatus) => void;
  updateUserStatus: (userId: string, nextStatus: "active" | "hidden" | "suspended" | "deleted") => void;
  moderateContent: (targetType: ContentModerationTarget, targetId: string, nextStatus: ContentModerationStatus) => void;
  updateSafetyRow: (payload: SafetyAdminPayload) => void;
  isLoadingMoreUsers: boolean;
  loadMoreUsers: () => void;
  isLoadingMoreSyntheticUsers: boolean;
  loadMoreSyntheticUsers: () => void;
  allowPagination?: boolean;
  openUserDetail: (userId: string) => void;
  openVerificationDetail: (verificationId: string) => void;
  openReportDetail: (reportId: string) => void;
  openServiceDetail: (providerId: string) => void;
  openPaymentDetail: (paymentId: string) => void;
  openEventDetail: (eventId: string) => void;
  openQuestionDetail: (questionId: string) => void;
  openPostDetail: (postId: string) => void;
  openStoryDetail: (storyId: string) => void;
}) {
  const latestActivity = getLatestRowDate(props.rows);
  const statusSummary = getRowStatusSummary(props.rows);
  const totalRows = props.sectionTotal?.total;
  const totalStatusSummary = props.sectionTotal?.statusCounts
    ? Object.entries(props.sectionTotal.statusCounts)
      .filter(([, count]) => typeof count === "number")
      .map(([label, count]) => ({ label, count: count ?? 0 }))
    : [];
  const visibleStatusSummary = totalStatusSummary.length ? totalStatusSummary : statusSummary;
  const hasExactTotal = typeof totalRows === "number";
  const isSampledSection = hasExactTotal && totalRows > props.rows.length;
  const rowCountLabel = hasExactTotal
    ? props.rows.length >= totalRows
      ? `${totalRows} total`
      : `Showing ${props.rows.length} of ${totalRows} total`
    : `${props.rows.length} row${props.rows.length === 1 ? "" : "s"}`;

  return (
    <article className="admin-v2-card">
      <div className="admin-v2-card-head">
        <div className="admin-v2-card-title-line">
          <i className="admin-v2-section-icon" aria-hidden="true">{getSectionIcon(props.section)}</i>
          <div>
            <h2>{getSectionTitle(props.section)}</h2>
            <small>{sectionDescriptions[props.section]}</small>
          </div>
        </div>
        <div className="admin-v2-card-head-meta">
          <em className="admin-v2-card-count">{rowCountLabel}</em>
          <span>{latestActivity ? `Latest ${formatDate(latestActivity)}` : "No visible activity"}</span>
          {isSampledSection ? <span>Showing latest rows. Exact count is from Supabase.</span> : null}
          {props.sectionTotal?.hint ? <span>{props.sectionTotal.hint}</span> : null}
        </div>
      </div>
      <div className="admin-v2-table">
        {visibleStatusSummary.length ? (
          <div className="admin-v2-section-status-summary" aria-label={`${getSectionTitle(props.section)} status summary`}>
            {visibleStatusSummary.map(({ label, count }) => (
              <span key={label}>{label}: <strong>{count}</strong></span>
            ))}
          </div>
        ) : null}
        {props.rows.length ? props.rows.map((row, index) => (
          <AdminRowView key={getRowKey(row, index)} {...props} row={row} />
        )) : (
          <p className="admin-v2-empty">
            {hasExactTotal && totalRows > 0
              ? `No loaded rows match this view. Supabase has ${totalRows} total rows for this section.`
              : "No real Supabase rows visible for this section."}
          </p>
        )}
        {props.allowPagination && props.section === "users" && hasExactTotal && totalRows > props.rows.length ? (
          <div className="admin-v2-load-more">
            <button type="button" disabled={props.isLoadingMoreUsers} onClick={props.loadMoreUsers}>
              {props.isLoadingMoreUsers ? "Loading users..." : "Load more users"}
            </button>
            <span>Loads the next {ADMIN_USER_PAGE_SIZE} real Supabase profiles.</span>
          </div>
        ) : null}
        {props.allowPagination && props.section === "synthetic-users" && hasExactTotal && totalRows > props.rows.length ? (
          <div className="admin-v2-load-more">
            <button type="button" disabled={props.isLoadingMoreSyntheticUsers} onClick={props.loadMoreSyntheticUsers}>
              {props.isLoadingMoreSyntheticUsers ? "Loading synthetic users..." : "Load more synthetic users"}
            </button>
            <span>Loads the next {ADMIN_USER_PAGE_SIZE} hidden synthetic profiles from the real schema readiness view.</span>
          </div>
        ) : null}
      </div>
    </article>
  );
}

function getRowKey(row: unknown, index: number) {
  const value = row as Record<string, unknown>;
  return String(value.id ?? value.user_id ?? `${value.action ?? "row"}-${index}`);
}

function AdminRowView(props: {
  section: AdminSectionKey;
  row: CaseCenterRow | SafetyRow | ReportRow | VerificationRow | UserRow | ServiceProviderRow | PaymentRow | PaidUserRow | MembershipPlanRow | PaymentHealthRow | PostRow | StoryRow | EventRow | QuestionRow | AdminActionRow | AdminJsonRow;
  actionBusyId: string | null;
  moderateReport: (reportId: string, nextStatus: ReportModerationStatus) => void;
  updateUserStatus: (userId: string, nextStatus: "active" | "hidden" | "suspended" | "deleted") => void;
  moderateContent: (targetType: ContentModerationTarget, targetId: string, nextStatus: ContentModerationStatus) => void;
  updateSafetyRow: (payload: SafetyAdminPayload) => void;
  openUserDetail: (userId: string) => void;
  openVerificationDetail: (verificationId: string) => void;
  openReportDetail: (reportId: string) => void;
  openServiceDetail: (providerId: string) => void;
  openPaymentDetail: (paymentId: string) => void;
  openEventDetail: (eventId: string) => void;
  openQuestionDetail: (questionId: string) => void;
  openPostDetail: (postId: string) => void;
  openStoryDetail: (storyId: string) => void;
}) {
  const row = props.row as Record<string, any>;
  const id = String(row.id ?? row.user_id ?? "");
  const title = props.section === "case-center"
    ? row.title || "Case"
    : props.section === "safety"
    ? `${formatFilterLabel(row.safety_type || "safety")}: ${row.primary_display_name || row.primary_email || row.primary_user_id || "Unavailable member"}`
    : props.section === "reports"
    ? row.target_display_name || row.target_email || row.category || "Reported item"
    : props.section === "posts"
      ? row.body?.slice(0, 90) || "Post"
    : props.section === "stories"
      ? row.caption || "Story"
    : props.section === "events"
      ? row.title || "Event"
    : props.section === "questions"
      ? row.title || "Question"
    : props.section === "paid-users"
      ? row.display_name || row.email || row.user_id || "Paid user"
    : props.section === "beta-invites"
      ? row.email || "Beta invite"
    : props.section === "membership-plans"
      ? row.name || row.slug || "Membership plan"
    : props.section === "payment-health"
      ? row.issue_type || "Payment health"
    : props.section === "push-health"
      ? row.user_display_name || row.user_email || "Push delivery"
    : row.user_display_name || row.display_name || row.user_email || row.email || row.business_name || row.category || row.purpose || row.action || row.status || "Admin row";
  const detail = props.section === "case-center"
    ? `${row.severity || "info"} / ${row.case_type || "case"} / ${row.detail || "No detail"}`
    : props.section === "safety"
    ? row.safety_type === "post_hide"
      ? `Post: ${row.content_id || "Unavailable post"}`
      : `Member: ${row.secondary_display_name || row.secondary_email || row.secondary_user_id || "Unavailable member"}`
    : props.section === "users"
    ? `${row.status || "unknown"} / ${row.verification_status || "unverified"} / ${row.completion_score ?? 0}%`
    : props.section === "beta-invites"
      ? `${row.status || "pending"} / ${row.profile_ready ? "profile ready" : "profile not ready"} / photos: ${row.approved_photos ?? 0} / code: ${row.invite_code || "not generated"}${row.paired_with ? ` / paired: ${row.paired_with}` : ""}`
    : props.section === "photo-verification"
      ? `${row.status || "unknown"} / ${row.user_status || "unknown user status"} / ${row.user_completion_score ?? 0}%`
    : props.section === "reports"
      ? `${row.severity || "normal"} / ${row.target_type || "target"} / evidence: ${row.evidence_count ?? 0} / reporter: ${row.reporter_display_name || row.reporter_email || "unavailable"}`
    : props.section === "services"
      ? `${row.status || "unknown"} / ${row.category || "No category"} / owner: ${row.owner_display_name || row.owner_email || "unavailable"} / offerings: ${row.offering_count ?? 0}`
    : props.section === "posts"
      ? `${row.status || "unknown"} / ${row.post_type || "post"} / author: ${row.author_display_name || row.author_email || "unavailable"} / ${row.visibility || "visibility unknown"}`
    : props.section === "stories"
      ? `${row.status || "unknown"} / author: ${row.author_display_name || row.author_email || "unavailable"} / expires ${formatDate(row.expires_at ?? null)}`
    : props.section === "events"
      ? `${row.status || "unknown"} / ${row.category || "No category"} / organizer: ${row.organizer_display_name || row.organizer_email || "unavailable"} / ${row.visibility || "visibility unknown"}`
    : props.section === "questions"
      ? `${row.status || "unknown"} / ${row.category || "No category"} / ${row.is_anonymous ? "anonymous" : `author: ${row.author_display_name || row.author_email || "unavailable"}`} / ${row.visibility || "visibility unknown"}`
      : props.section === "payments"
        ? `${row.status || "unknown"} / ${row.provider || "provider"} / ${formatMoney(row as PaymentRow)}`
      : props.section === "paid-users"
        ? `${row.tier || "tier unknown"} / ${row.status || "status unknown"} / latest: ${row.latest_payment_status || "no visible payment"} / total: ${((row.succeeded_total_cents ?? 0) / 100).toFixed(2)}`
      : props.section === "membership-plans"
        ? `${row.active ? "active" : "inactive"} / ${row.price_label || "No price label"} / ${(row.features ?? []).length} features`
      : props.section === "payment-health"
        ? `${row.severity || "info"} / ${row.status || "status unavailable"} / ${row.detail || "No detail"}`
      : props.section === "push-health"
        ? `${row.status || "unknown"} / attempts: ${row.attempt_count ?? 0} / delivered: ${row.delivered_count ?? 0} / pending receipts: ${row.pending_receipt_count ?? 0} / ${row.latest_error_code || row.last_error || "no provider error"}`
        : props.section === "audit"
          ? `${row.target_type || "target"} / ${row.target_id || "no target"}`
          : `${row.status || "unknown"} / ${row.target_type || row.user_id || "record"}`;
  const locationMeta = [row.city, row.country].filter(Boolean).join(", ");
  const dateMeta = formatDate(row.accepted_at ?? row.invited_at ?? row.created_at ?? row.submitted_at ?? row.updated_at ?? null);
  const recordMeta = id ? `ID ${id.slice(0, 8)}` : "";
  const metaParts = [locationMeta, dateMeta, recordMeta].filter((item) => item && item !== "No date");
  const usesPreviewThumb = props.section === "photo-verification" || props.section === "posts" || props.section === "stories" || props.section === "events";

  return (
    <div className={`admin-v2-row-shell admin-section-${props.section}`}>
      <div className="admin-v2-row">
        {usesPreviewThumb ? (
          row.selfie_public_url || row.preview_url || row.cover_image_url ? (
            <img className="admin-v2-row-thumb" src={row.selfie_public_url || row.preview_url || row.cover_image_url} alt={`${getSectionTitle(props.section)} preview`} />
          ) : (
            <span className="admin-v2-row-thumb empty">No image</span>
          )
        ) : <span className="admin-v2-row-icon" aria-hidden="true">{getSectionIcon(props.section)}</span>}
        <div>
          <strong>{title}</strong>
          <span>{detail}</span>
          {props.section === "beta-invites" && row.required_actions ? <span>Task: {row.required_actions}</span> : null}
          {props.section === "beta-invites" && row.next_action ? <span>Next: {row.next_action}</span> : null}
          <small className="admin-v2-row-meta-line">
            {metaParts.length ? metaParts.map((part) => (
              <i key={part} title={part}>{part}</i>
            )) : <i>No row metadata</i>}
          </small>
          <div className="admin-v2-row-pills">
            {row.status ? <em className={`admin-v2-status-pill ${statusTone(row.status)}`}>{row.status}</em> : null}
            {row.role ? <em className="admin-v2-status-pill">{row.role}</em> : null}
            {props.section === "beta-invites" ? (
              <>
                <em className={`admin-v2-status-pill ${row.profile_ready ? "ready" : "warning"}`}>{row.profile_ready ? "profile ready" : "needs profile"}</em>
                {Number(row.messages_sent ?? 0) > 0 ? <em className="admin-v2-status-pill ready">messages {row.messages_sent}</em> : null}
                {Number(row.approved_posts ?? 0) > 0 ? <em className="admin-v2-status-pill ready">posts {row.approved_posts}</em> : null}
                {Number(row.enabled_push_devices ?? 0) > 0 ? <em className="admin-v2-status-pill ready">push</em> : null}
              </>
            ) : null}
            {props.section === "synthetic-users" ? (
              <>
                <em className={`admin-v2-status-pill ${row.is_profile_complete ? "ready" : "warning"}`}>
                  {row.is_profile_complete ? "complete" : "incomplete"}
                </em>
                <em className={`admin-v2-status-pill ${row.can_appear_publicly ? "ready" : "critical"}`}>
                  {row.can_appear_publicly ? "public-ready" : "not public"}
                </em>
                {Array.isArray(row.missing_required) && row.missing_required.length ? (
                  <em className="admin-v2-status-pill critical">{row.missing_required.length} required missing</em>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
        <RowActions {...props} id={id} row={row} />
      </div>
    </div>
  );
}

function statusTone(status: string) {
  const normalized = status.toLowerCase();
  if (["active", "approved", "resolved", "verified"].includes(normalized)) return "ready";
  if (["pending", "submitted", "in_review", "requires_action"].includes(normalized)) return "warning";
  if (["hidden", "suspended", "rejected", "failed", "deleted"].includes(normalized)) return "critical";
  return "";
}

function RowActions(props: {
  section: AdminSectionKey;
  id: string;
  actionBusyId: string | null;
  moderateReport: (reportId: string, nextStatus: ReportModerationStatus) => void;
  updateUserStatus: (userId: string, nextStatus: "active" | "hidden" | "suspended" | "deleted") => void;
  moderateContent: (targetType: ContentModerationTarget, targetId: string, nextStatus: ContentModerationStatus) => void;
  updateSafetyRow: (payload: SafetyAdminPayload) => void;
  openUserDetail: (userId: string) => void;
  openVerificationDetail: (verificationId: string) => void;
  openReportDetail: (reportId: string) => void;
  openServiceDetail: (providerId: string) => void;
  openPaymentDetail: (paymentId: string) => void;
  openEventDetail: (eventId: string) => void;
  openQuestionDetail: (questionId: string) => void;
  openPostDetail: (postId: string) => void;
  openStoryDetail: (storyId: string) => void;
  row: Record<string, any>;
}) {
  if (!props.id || props.section === "audit" || props.section === "ops-status") return null;
  if (props.section === "case-center") {
    const sourceSection = String(props.row.source_section || "");
    const sourceId = String(props.row.source_id || "");
    const targetUserId = typeof props.row.target_user_id === "string" ? props.row.target_user_id : "";
    return (
      <div className="admin-v2-actions">
        {sourceSection === "reports" ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openReportDetail(sourceId)}>Open report</button> : null}
        {sourceSection === "photo-verification" ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openVerificationDetail(sourceId)}>Open review</button> : null}
        {sourceSection === "services" ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openServiceDetail(sourceId)}>Open service</button> : null}
        {sourceSection === "posts" ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openPostDetail(sourceId)}>Open post</button> : null}
        {sourceSection === "stories" ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openStoryDetail(sourceId)}>Open story</button> : null}
        {sourceSection === "events" ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openEventDetail(sourceId)}>Open event</button> : null}
        {sourceSection === "questions" ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openQuestionDetail(sourceId)}>Open question</button> : null}
        {sourceSection === "payments" ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openPaymentDetail(sourceId)}>Open payment</button> : null}
        {targetUserId ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openUserDetail(targetUserId)}>Open target user</button> : null}
      </div>
    );
  }
  if (props.section === "reports") {
    const reporterId = typeof props.row.reporter_id === "string" ? props.row.reporter_id : "";
    const targetUserId = typeof props.row.target_user_id === "string" ? props.row.target_user_id : "";
    return (
      <div className="admin-v2-actions">
        <button disabled={props.actionBusyId === props.id} onClick={() => props.openReportDetail(props.id)}>Open report</button>
        {targetUserId ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openUserDetail(targetUserId)}>Open target</button> : null}
        {reporterId ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openUserDetail(reporterId)}>Open reporter</button> : null}
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateReport(props.id, "approved")}>Resolve</button>
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateReport(props.id, "hidden")}>Hide</button>
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateReport(props.id, "rejected")}>Reject</button>
      </div>
    );
  }
  if (props.section === "safety") {
    const primaryUserId = typeof props.row.primary_user_id === "string" ? props.row.primary_user_id : "";
    const secondaryUserId = typeof props.row.secondary_user_id === "string" ? props.row.secondary_user_id : "";
    const contentId = typeof props.row.content_id === "string" ? props.row.content_id : "";
    const safetyType = String(props.row.safety_type || "");
    const isDeactivatedBlock = safetyType === "block" && Boolean(props.row.deleted_at);
    const isDeactivatedProfileHide = safetyType === "profile_hide" && Boolean(props.row.deleted_at);
    const isDeactivatedPostHide = safetyType === "post_hide" && Boolean(props.row.deleted_at);
    return (
      <div className="admin-v2-actions">
        {primaryUserId ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openUserDetail(primaryUserId)}>Open primary user</button> : null}
        {secondaryUserId ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openUserDetail(secondaryUserId)}>Open hidden/blocked user</button> : null}
        {contentId ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openPostDetail(contentId)}>Open hidden post</button> : null}
        {safetyType === "block" ? (
          <button
            disabled={props.actionBusyId === props.id}
            onClick={() => props.updateSafetyRow({ blockId: props.id, action: isDeactivatedBlock ? "restore_block" : "deactivate_block" })}
          >
            {isDeactivatedBlock ? "Restore block" : "Deactivate block"}
          </button>
        ) : safetyType === "profile_hide" && primaryUserId && secondaryUserId ? (
          <button
            disabled={props.actionBusyId === props.id}
            onClick={() => props.updateSafetyRow({
              viewerId: primaryUserId,
              hiddenUserId: secondaryUserId,
              action: isDeactivatedProfileHide ? "restore_profile_hide" : "deactivate_profile_hide",
            })}
          >
            {isDeactivatedProfileHide ? "Restore profile hide" : "Deactivate profile hide"}
          </button>
        ) : (
          safetyType === "post_hide" && primaryUserId && contentId ? (
            <button
              disabled={props.actionBusyId === props.id}
              onClick={() => props.updateSafetyRow({
                userId: primaryUserId,
                postId: contentId,
                action: isDeactivatedPostHide ? "restore_post_hide" : "deactivate_post_hide",
              })}
            >
              {isDeactivatedPostHide ? "Restore post hide" : "Deactivate post hide"}
            </button>
          ) : (
            <button disabled title="This safety row is missing the schema keys required for an audited admin update.">Unavailable</button>
          )
        )}
      </div>
    );
  }
  if (props.section === "photo-verification") {
    const userId = typeof props.row.user_id === "string" ? props.row.user_id : "";
    return (
      <div className="admin-v2-actions">
        <button disabled={props.actionBusyId === props.id} onClick={() => props.openVerificationDetail(props.id)}>Open review</button>
        {userId ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openUserDetail(userId)}>Open user</button> : null}
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateContent("profile_verification", props.id, "approved")}>Verify</button>
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateContent("profile_verification", props.id, "rejected")}>Reject</button>
      </div>
    );
  }
  if (props.section === "users" || props.section === "synthetic-users") {
    const isSyntheticSection = props.section === "synthetic-users";
    return (
      <div className="admin-v2-actions">
        <button disabled={props.actionBusyId === props.id} onClick={() => props.openUserDetail(props.id)}>Open</button>
        {!isSyntheticSection ? (
          <button disabled={props.actionBusyId === props.id} onClick={() => props.updateUserStatus(props.id, "active")}>Activate</button>
        ) : null}
        <button disabled={props.actionBusyId === props.id} onClick={() => props.updateUserStatus(props.id, "hidden")}>Hide</button>
        <button disabled={props.actionBusyId === props.id} onClick={() => props.updateUserStatus(props.id, "suspended")}>Suspend</button>
        <button disabled={props.actionBusyId === props.id} onClick={() => props.updateUserStatus(props.id, "deleted")}>Soft delete</button>
      </div>
    );
  }
  if (props.section === "services") {
    const ownerId = typeof props.row.owner_id === "string" ? props.row.owner_id : "";
    return (
      <div className="admin-v2-actions">
        <button disabled={props.actionBusyId === props.id} onClick={() => props.openServiceDetail(props.id)}>Open service</button>
        {ownerId ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openUserDetail(ownerId)}>Open owner</button> : null}
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateContent("service_provider", props.id, "approved")}>Approve</button>
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateContent("service_provider", props.id, "hidden")}>Hide</button>
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateContent("service_provider", props.id, "rejected")}>Reject</button>
      </div>
    );
  }
  if (props.section === "posts") {
    const authorId = typeof props.row.author_id === "string" ? props.row.author_id : "";
    return (
      <div className="admin-v2-actions">
        <button disabled={props.actionBusyId === props.id} onClick={() => props.openPostDetail(props.id)}>Open post</button>
        {authorId ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openUserDetail(authorId)}>Open author</button> : null}
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateContent("post", props.id, "approved")}>Approve</button>
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateContent("post", props.id, "hidden")}>Hide</button>
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateContent("post", props.id, "rejected")}>Reject</button>
      </div>
    );
  }
  if (props.section === "stories") {
    const authorId = typeof props.row.author_id === "string" ? props.row.author_id : "";
    return (
      <div className="admin-v2-actions">
        <button disabled={props.actionBusyId === props.id} onClick={() => props.openStoryDetail(props.id)}>Open story</button>
        {authorId ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openUserDetail(authorId)}>Open author</button> : null}
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateContent("story", props.id, "approved")}>Approve</button>
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateContent("story", props.id, "hidden")}>Hide</button>
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateContent("story", props.id, "rejected")}>Reject</button>
      </div>
    );
  }
  if (props.section === "events") {
    const organizerId = typeof props.row.organizer_id === "string" ? props.row.organizer_id : "";
    return (
      <div className="admin-v2-actions">
        <button disabled={props.actionBusyId === props.id} onClick={() => props.openEventDetail(props.id)}>Open event</button>
        {organizerId ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openUserDetail(organizerId)}>Open organizer</button> : null}
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateContent("event", props.id, "approved")}>Approve</button>
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateContent("event", props.id, "hidden")}>Hide</button>
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateContent("event", props.id, "rejected")}>Reject</button>
      </div>
    );
  }
  if (props.section === "questions") {
    const authorId = typeof props.row.author_id === "string" ? props.row.author_id : "";
    return (
      <div className="admin-v2-actions">
        <button disabled={props.actionBusyId === props.id} onClick={() => props.openQuestionDetail(props.id)}>Open question</button>
        {authorId ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openUserDetail(authorId)}>Open author</button> : null}
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateContent("question", props.id, "approved")}>Approve</button>
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateContent("question", props.id, "hidden")}>Hide</button>
        <button disabled={props.actionBusyId === props.id} onClick={() => props.moderateContent("question", props.id, "rejected")}>Reject</button>
      </div>
    );
  }
  if (props.section === "payments") {
    const userId = typeof props.row.user_id === "string" ? props.row.user_id : "";
    return (
      <div className="admin-v2-actions">
        <button disabled={props.actionBusyId === props.id} onClick={() => props.openPaymentDetail(props.id)}>Open payment</button>
        {userId ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openUserDetail(userId)}>Open user</button> : null}
      </div>
    );
  }
  if (props.section === "paid-users") {
    const latestPaymentId = typeof props.row.latest_payment_id === "string" ? props.row.latest_payment_id : "";
    return (
      <div className="admin-v2-actions">
        <button disabled={props.actionBusyId === props.id} onClick={() => props.openUserDetail(props.id)}>Open user</button>
        {latestPaymentId ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openPaymentDetail(latestPaymentId)}>Open latest payment</button> : null}
      </div>
    );
  }
  if (props.section === "payment-health") {
    const paymentId = typeof props.row.payment_id === "string" ? props.row.payment_id : "";
    const userId = typeof props.row.user_id === "string" ? props.row.user_id : "";
    return (
      <div className="admin-v2-actions">
        {paymentId ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openPaymentDetail(paymentId)}>Open payment</button> : null}
        {userId ? <button disabled={props.actionBusyId === props.id} onClick={() => props.openUserDetail(userId)}>Open user</button> : null}
      </div>
    );
  }
  if (props.section === "push-health") {
    const userId = typeof props.row.user_id === "string" ? props.row.user_id : "";
    return userId ? (
      <div className="admin-v2-actions">
        <button disabled={props.actionBusyId === props.id} onClick={() => props.openUserDetail(userId)}>Open user</button>
      </div>
    ) : null;
  }
  return null;
}

function VerificationDetailDrawer({ saveNotice, verificationId, detail, isLoading, onClose, openUserDetail, openReportDetail, moderateContent, actionBusyId, saveContentData, contentEditBusyKey }: {
  saveNotice: ReactNode;
  verificationId: string;
  detail: VerificationDetailData | null;
  isLoading: boolean;
  onClose: () => void;
  openUserDetail: (userId: string) => void;
  openReportDetail: (reportId: string) => void;
  moderateContent: (targetType: ContentModerationTarget, targetId: string, nextStatus: ContentModerationStatus) => void;
  actionBusyId: string | null;
  saveContentData: (targetType: ContentDataTargetKey, targetId: string, values: Record<string, unknown>) => void;
  contentEditBusyKey: string | null;
}) {
  const userId = stringValue(detail?.verification?.user_id) || stringValue(detail?.user?.user_id);
  const userName = stringValue(detail?.user?.display_name) || stringValue(detail?.user?.email) || "Photo verification";
  const selfieUrl = stringValue(detail?.selfie?.public_url);
  const status = stringValue(detail?.verification?.status) || "unknown";

  return (
    <aside className="admin-v2-drawer-backdrop" aria-label="Photo verification detail">
      <section className="admin-v2-drawer">
        <header>
          <div>
            <p className="admin-v2-eyebrow">Photo verification</p>
            <h2>{userName}</h2>
            <span>{verificationId}</span>
          </div>
          <button onClick={onClose}>Close</button>
        </header>
        {saveNotice ? <div className="admin-v2-drawer-body">{saveNotice}</div> : null}

        {isLoading ? <p className="admin-v2-empty">Loading real Supabase verification data...</p> : null}
        {!isLoading && !detail ? <p className="admin-v2-empty">No verification detail loaded.</p> : null}

        {detail ? (
          <div className="admin-v2-drawer-body">
            {detail.errors.length ? (
              <AdminNotice title="Some verification data is unavailable" body={detail.errors.join(" | ")} tone="warning" />
            ) : null}

            <section>
              <h3>Review decision</h3>
              <div className="admin-v2-detail-grid">
                <DetailItem label="Status" value={status} />
                <DetailItem label="Submitted" value={detail.verification?.submitted_at} />
                <DetailItem label="Rejected reason" value={detail.verification?.rejection_reason} />
                <DetailItem label="Selfie media status" value={detail.selfie?.status} />
                <DetailItem label="Profile photos" value={detail.profilePhotos.length} />
                <DetailItem label="Reports against user" value={detail.reports.length} />
              </div>
              <div className="admin-v2-actions inline">
                <button disabled={actionBusyId === verificationId} onClick={() => moderateContent("profile_verification", verificationId, "approved")}>Verify selfie</button>
                <button disabled={actionBusyId === verificationId} onClick={() => moderateContent("profile_verification", verificationId, "rejected")}>Reject selfie</button>
                {userId ? <button onClick={() => openUserDetail(userId)}>Open full user history</button> : null}
              </div>
            </section>

            {detail.verification ? (
              <AdminContentDataEditor
                targetType="profile_verification"
                targetId={verificationId}
                row={detail.verification}
                onSave={saveContentData}
                busyKey={contentEditBusyKey}
              />
            ) : null}

            <section>
              <h3>Submitted selfie</h3>
              {selfieUrl ? (
                <div className="admin-v2-hero-media">
                  <img src={selfieUrl} alt="Submitted selfie for verification" />
                </div>
              ) : (
                <p className="admin-v2-empty">No selfie media asset is available for this verification row.</p>
              )}
            </section>

            <section>
              <h3>User profile photos</h3>
              {detail.profilePhotos.length ? (
                <div className="admin-v2-photo-grid">
                  {detail.profilePhotos.map((photo) => (
                    <figure key={photo.id}>
                      <img src={photo.public_url} alt="User profile photo" />
                      <figcaption>{photo.is_primary ? "Primary" : `Photo ${photo.sort_order ?? ""}`} / {photo.status ?? "unknown"}</figcaption>
                      <div className="admin-v2-actions inline compact">
                        <button disabled={actionBusyId === photo.id} onClick={() => moderateContent("profile_photo", stringValue(photo.id), "approved")}>Approve photo</button>
                        <button disabled={actionBusyId === photo.id} onClick={() => moderateContent("profile_photo", stringValue(photo.id), "hidden")}>Hide photo</button>
                        <button disabled={actionBusyId === photo.id} onClick={() => moderateContent("profile_photo", stringValue(photo.id), "rejected")}>Reject photo</button>
                      </div>
                      {stringValue(photo.id) ? (
                        <AdminContentDataEditor
                          targetType="profile_photo"
                          targetId={stringValue(photo.id)}
                          row={photo as AdminJsonRow}
                          onSave={saveContentData}
                          busyKey={contentEditBusyKey}
                        />
                      ) : null}
                    </figure>
                  ))}
                </div>
              ) : (
                <p className="admin-v2-empty">No active profile photos visible for comparison.</p>
              )}
            </section>

            <section>
              <h3>Safety context</h3>
              <div className="admin-v2-detail-grid">
                <DetailItem label="User status" value={detail.user?.status} />
                <DetailItem label="User verification" value={detail.user?.verification_status} />
                <DetailItem label="Completion" value={`${numberValue(detail.user?.completion_score, 0)}%`} />
                <DetailItem label="Blocks" value={detail.blocks.length} />
                <DetailItem label="Admin actions" value={detail.relatedActions.length} />
                <DetailItem label="Account created" value={detail.user?.created_at} />
              </div>
            </section>

            <DetailRowsSection
              title="Reports against this user"
              rows={detail.reports}
              fields={["status", "category", "severity", "reason", "created_at"]}
              openAction={{ label: "Open report", onOpen: openReportDetail }}
            />
            <DetailRowsSection title="Block relations" rows={detail.blocks} fields={["blocker_id", "blocked_id", "reason", "created_at"]} />
            <DetailRowsSection title="Moderation timeline" rows={detail.moderationEvents as unknown as AdminJsonRow[]} fields={["previous_status", "next_status", "reason", "actor_id", "created_at"]} />
            <DetailRowsSection title="Related admin actions" rows={detail.relatedActions as unknown as AdminJsonRow[]} fields={["action", "target_type", "target_id", "created_at"]} />
          </div>
        ) : null}
      </section>
    </aside>
  );
}

function getLatestRowDate(rows: unknown[]) {
  const timestamps = rows
    .flatMap((row) => {
      const value = row as Record<string, unknown>;
      return [value.updated_at, value.created_at, value.submitted_at, value.resolved_at, value.reviewed_at];
    })
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map((value) => {
      const time = new Date(value).getTime();
      return Number.isFinite(time) ? time : 0;
    })
    .filter((time) => time > 0);

  if (!timestamps.length) return null;
  return new Date(Math.max(...timestamps)).toISOString();
}

function getRowStatusSummary(rows: unknown[]) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const value = row as Record<string, unknown>;
    const status = stringValue(value.status || value.severity || value.issue_type);
    if (!status) continue;
    const label = status.replace(/_/g, " ");
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 4)
    .map(([label, count]) => ({ label, count }));
}

function UserDetailDrawer({ saveNotice, userId, detail, isLoading, onClose, onSendPasswordReset, openReportDetail, openServiceDetail, openPaymentDetail, openPostDetail, openStoryDetail, authActionBusyId, moderateContent, updateUserStatus, saveProfileData, saveContentData, actionBusyId, profileEditBusyKey, contentEditBusyKey, editableChoices }: {
  saveNotice: ReactNode;
  userId: string;
  detail: UserDetailData | null;
  isLoading: boolean;
  onClose: () => void;
  onSendPasswordReset: (userId: string, email: string | null | undefined) => void;
  openReportDetail: (reportId: string) => void;
  openServiceDetail: (providerId: string) => void;
  openPaymentDetail: (paymentId: string) => void;
  openPostDetail: (postId: string) => void;
  openStoryDetail: (storyId: string) => void;
  authActionBusyId: string | null;
  moderateContent: (targetType: ContentModerationTarget, targetId: string, nextStatus: ContentModerationStatus) => void;
  updateUserStatus: (userId: string, nextStatus: "active" | "hidden" | "suspended" | "deleted") => void;
  saveProfileData: (userId: string, section: ProfileDataSectionKey, values: Record<string, unknown>) => void;
  saveContentData: (targetType: ContentDataTargetKey, targetId: string, values: Record<string, unknown>) => void;
  actionBusyId: string | null;
  profileEditBusyKey: ProfileDataSectionKey | null;
  contentEditBusyKey: string | null;
  editableChoices: EditableChoiceMap;
}) {
  const profileName = stringValue(detail?.profile?.display_name) || stringValue(detail?.profile?.email) || "User detail";
  const locationLabel = [detail?.location?.city, detail?.location?.country].map((item) => stringValue(item)).filter(Boolean).join(", ") || "No public city/country";
  const riskFlags = detail ? [
    detail.reports.length ? `${detail.reports.length} report(s)` : "",
    detail.blocks.length ? `${detail.blocks.length} block relation(s)` : "",
    numberValue(detail.profile?.completion_score, 0) < 70 ? `low completion ${numberValue(detail.profile?.completion_score, 0)}%` : "",
    stringValue(detail.profile?.verification_status) !== "verified" ? `verification ${stringValue(detail.profile?.verification_status) || "unknown"}` : "",
    detail.photos.length === 0 ? "no visible profile photos" : "",
    stringValue(detail.profile?.status) !== "active" ? `profile ${stringValue(detail.profile?.status) || "unknown"}` : "",
  ].filter(Boolean) : [];

  return (
    <aside className="admin-v2-drawer-backdrop" aria-label="User detail">
      <section className="admin-v2-drawer">
        <header>
          <div>
            <p className="admin-v2-eyebrow">User record</p>
            <h2>{profileName}</h2>
            <span>{userId}</span>
          </div>
          <button onClick={onClose}>Close</button>
        </header>
        {saveNotice ? <div className="admin-v2-drawer-body">{saveNotice}</div> : null}

        {isLoading ? <p className="admin-v2-empty">Loading real Supabase user data...</p> : null}
        {!isLoading && !detail ? <p className="admin-v2-empty">No user detail loaded.</p> : null}

        {detail ? (
          <div className="admin-v2-drawer-body">
            {detail.errors.length ? (
              <AdminNotice title="Some related data is unavailable" body={detail.errors.join(" | ")} tone="warning" />
            ) : null}

            <AdminRecordSection title="User risk summary">
              <div className="admin-v2-detail-grid">
                <DetailItem label="Risk flags" value={riskFlags.length ? riskFlags.join(" / ") : "No visible risk flags"} />
                <DetailItem label="Reports" value={detail.reports.length} />
                <DetailItem label="Blocks" value={detail.blocks.length} />
                <DetailItem label="Verification attempts" value={detail.verifications.length} />
                <DetailItem label="Admin actions" value={detail.actions.length} />
                <DetailItem label="Visible photos" value={detail.photos.length} />
              </div>
            </AdminRecordSection>

            <AdminRecordSection title="Database completion report">
              {detail.completionReport ? (
                <div className="admin-v2-detail-grid">
                  <DetailItem label="Complete" value={detail.completionReport.is_profile_complete ? "Yes" : "No"} />
                  <DetailItem label="Publicly visible" value={detail.completionReport.can_appear_publicly ? "Yes" : "No"} />
                  <DetailItem label="DB score" value={`${numberValue(detail.completionReport.completion_score, 0)}%`} />
                  <DetailItem label="Missing required" value={detail.completionReport.missing_required} />
                  <DetailItem label="Missing recommended" value={detail.completionReport.missing_recommended} />
                </div>
              ) : (
                <p className="admin-v2-empty">No database completion report visible.</p>
              )}
            </AdminRecordSection>

            <AdminEditableProfileDataSection
              title="Account and profile"
              row={detail.profile}
              userId={userId}
              detail={detail}
              sectionKey="profile"
              onSave={saveProfileData}
              busyKey={profileEditBusyKey}
              editableChoices={editableChoices}
              displayFields={["email", "display_name", "gender", "birthday", "role", "status", "verification_status", "completion_score", "profile_visibility", "onboarding_step", "is_synthetic_user", "is_internal_test_account", "synthetic_source", "synthetic_batch_id"]}
            >
              <div className="admin-v2-actions inline">
                {!detail.profile?.is_synthetic_user ? (
                  <button disabled={actionBusyId === userId} onClick={() => updateUserStatus(userId, "active")}>Restore / activate</button>
                ) : null}
                <button disabled={actionBusyId === userId} onClick={() => updateUserStatus(userId, "hidden")}>Hide</button>
                <button disabled={actionBusyId === userId} onClick={() => updateUserStatus(userId, "suspended")}>Suspend</button>
                <button disabled={actionBusyId === userId} onClick={() => updateUserStatus(userId, "deleted")}>Soft delete</button>
              </div>
            </AdminEditableProfileDataSection>

            <AdminEditableProfileDataSection
              title="Location"
              row={detail.location}
              userId={userId}
              detail={detail}
              sectionKey="location"
              onSave={saveProfileData}
              busyKey={profileEditBusyKey}
              editableChoices={editableChoices}
              displayFields={["city", "country", "latitude", "longitude", "source", "updated_at"]}
            />

            <AdminRecordSection title="Auth controls">
              <p className="admin-v2-muted">
                Password reset is handled through a Supabase Edge Function with service-role access. Direct email/password changes stay unavailable here until we add a separate verified policy.
              </p>
              <div className="admin-v2-actions inline">
                <button
                  disabled={authActionBusyId === userId || !detail.profile?.email || detail.profile?.status === "deleted"}
                  onClick={() => onSendPasswordReset(userId, stringValue(detail.profile?.email))}
                >
                  {authActionBusyId === userId ? "Sending..." : "Send password reset"}
                </button>
              </div>
            </AdminRecordSection>

            <DetailRowsSection
              title="Account deletion requests"
              rows={detail.deletionRequests}
              fields={["status", "requested_at", "scheduled_for", "completed_at", "legal_hold_reason", "failure_count", "last_error", "updated_at"]}
            />
            <DetailRowsSection
              title="Legal consent history"
              rows={detail.legalConsents}
              fields={["policy_type", "policy_version", "policy_title", "accepted_at", "source", "locale", "client_platform", "client_app_version", "revoked_at"]}
            />

            <AdminRecordSection title="Profile photos">
              {detail.photos.length ? (
                <div className="admin-v2-photo-grid">
                  {detail.photos.map((photo) => (
                    <figure key={photo.id}>
                      <img src={photo.public_url} alt="Profile photo" />
                      <figcaption>{photo.is_primary ? "Primary" : `Photo ${photo.sort_order ?? ""}`} / {photo.status ?? "unknown"}</figcaption>
                      <div className="admin-v2-actions inline compact">
                        <button disabled={actionBusyId === photo.id} onClick={() => moderateContent("profile_photo", stringValue(photo.id), "approved")}>Approve</button>
                        <button disabled={actionBusyId === photo.id} onClick={() => moderateContent("profile_photo", stringValue(photo.id), "hidden")}>Hide</button>
                        <button disabled={actionBusyId === photo.id} onClick={() => moderateContent("profile_photo", stringValue(photo.id), "rejected")}>Reject</button>
                      </div>
                      {stringValue(photo.id) ? (
                        <AdminContentDataEditor
                          targetType="profile_photo"
                          targetId={stringValue(photo.id)}
                          row={photo as AdminJsonRow}
                          onSave={saveContentData}
                          busyKey={contentEditBusyKey}
                        />
                      ) : null}
                    </figure>
                  ))}
                </div>
              ) : <p className="admin-v2-empty">No active profile photos visible.</p>}
            </AdminRecordSection>

            <AdminEditableProfileDataSection
              title="Kurdish culture"
              row={detail.culture}
              userId={userId}
              detail={detail}
              sectionKey="culture"
              onSave={saveProfileData}
              busyKey={profileEditBusyKey}
              editableChoices={editableChoices}
            />
            <AdminEditableProfileDataSection
              title="Dating preferences"
              row={detail.dating}
              userId={userId}
              detail={detail}
              sectionKey="dating"
              onSave={saveProfileData}
              busyKey={profileEditBusyKey}
              editableChoices={editableChoices}
            />
            <AdminEditableProfileDataSection
              title="User settings"
              row={detail.settings}
              userId={userId}
              detail={detail}
              sectionKey="settings"
              onSave={saveProfileData}
              busyKey={profileEditBusyKey}
              editableChoices={editableChoices}
            />

            <AdminRecordSection title="User activity">
              <div className="admin-v2-detail-grid">
                <DetailItem label="Posts" value={detail.posts.length} />
                <DetailItem label="Stories" value={detail.stories.length} />
                <DetailItem label="Sent messages" value={detail.sentMessages.length} />
                <DetailItem label="Message requests" value={detail.messageRequests.length} />
                <DetailItem label="Notifications" value={detail.notifications.length} />
                <DetailItem label="Saved items" value={detail.savedItems.length} />
              </div>
            </AdminRecordSection>

            <AdminRecordSection title="Dating activity">
              <div className="admin-v2-detail-grid">
                <DetailItem label="Dating actions" value={detail.datingActions.length} />
                <DetailItem label="Matches" value={detail.matches.length} />
                <DetailItem label="Follows" value={detail.follows.length} />
                <DetailItem label="Connections" value={detail.connections.length} />
              </div>
            </AdminRecordSection>

            <DetailRowsSection
              title="Recent posts"
              rows={detail.posts}
              fields={["status", "visibility", "post_type", "body", "created_at"]}
              openAction={{ label: "Open full post", onOpen: openPostDetail }}
            />
            <DetailRowsSection
              title="Recent stories"
              rows={detail.stories}
              fields={["status", "caption", "expires_at", "created_at"]}
              openAction={{ label: "Open full story", onOpen: openStoryDetail }}
            />
            <DetailRowsSection title="Recent message requests" rows={detail.messageRequests} fields={["status", "sender_id", "receiver_id", "updated_at"]} />
            <DetailRowsSection title="Recent sent messages" rows={detail.sentMessages} fields={["message_type", "body", "media_uri", "media_asset_id", "shared_entity_type", "created_at", "deleted_at"]} />

            <AdminRecordSection title="Safety and moderation">
              <div className="admin-v2-detail-grid">
                <DetailItem label="Reports" value={detail.reports.length} />
                <DetailItem label="Blocks" value={detail.blocks.length} />
                <DetailItem label="Verifications" value={detail.verifications.length} />
                <DetailItem label="Admin actions" value={detail.actions.length} />
              </div>
            </AdminRecordSection>
            <DetailRowsSection
              title="Reports involving this user"
              rows={detail.reports}
              fields={["status", "category", "severity", "reason", "created_at"]}
              openAction={{ label: "Open report", onOpen: openReportDetail }}
            />

            <AdminRecordSection title="Commercial state">
              <div className="admin-v2-detail-grid">
                <DetailItem label="Membership rows" value={detail.memberships.length} />
                <DetailItem label="Payments" value={detail.payments.length} />
                <DetailItem label="Service profiles" value={detail.services.length} />
                <DetailItem label="Service contacts" value={detail.serviceContacts.length} />
              </div>
            </AdminRecordSection>
            <DetailRowsSection
              title="Service profiles"
              rows={detail.services as unknown as AdminJsonRow[]}
              fields={["display_name", "business_name", "status", "category", "city", "country", "created_at"]}
              openAction={{ label: "Open service profile", onOpen: openServiceDetail }}
            />
            <DetailRowsSection
              title="Payment transactions"
              rows={detail.payments as unknown as AdminJsonRow[]}
              fields={["provider", "purpose", "status", "amount_cents", "currency", "created_at"]}
              openAction={{ label: "Open payment", onOpen: openPaymentDetail }}
            />
            <DetailRowsSection title="Service contacts" rows={detail.serviceContacts} fields={["service_id", "message", "created_at"]} />
          </div>
        ) : null}
      </section>
    </aside>
  );
}

function ReportDetailDrawer({ saveNotice, reportId, detail, isLoading, onClose, openUserDetail, openServiceDetail, openEventDetail, openQuestionDetail, openPostDetail, openStoryDetail, moderateReport, actionBusyId, reportCategories, saveContentData, contentEditBusyKey }: {
  saveNotice: ReactNode;
  reportId: string;
  detail: ReportDetailData | null;
  isLoading: boolean;
  onClose: () => void;
  openUserDetail: (userId: string) => void;
  openServiceDetail: (providerId: string) => void;
  openEventDetail: (eventId: string) => void;
  openQuestionDetail: (questionId: string) => void;
  openPostDetail: (postId: string) => void;
  openStoryDetail: (storyId: string) => void;
  moderateReport: (reportId: string, nextStatus: ReportModerationStatus, resolutionNote?: string) => void;
  actionBusyId: string | null;
  reportCategories: ReportCategoryRow[];
  saveContentData: (targetType: ContentDataTargetKey, targetId: string, values: Record<string, unknown>) => void;
  contentEditBusyKey: string | null;
}) {
  const reporterId = stringValue(detail?.reporter?.user_id);
  const targetUserId = stringValue(detail?.targetUser?.user_id);
  const reportCategory = reportCategories.find((category) => category.slug === stringValue(detail?.report?.category));
  const targetType = stringValue(detail?.report?.target_type);
  const targetId = stringValue(detail?.report?.target_id);
  const openTargetAction = getReportTargetOpenAction(targetType, targetId, detail?.targetContext ?? null, {
    openUserDetail,
    openServiceDetail,
    openEventDetail,
    openQuestionDetail,
    openPostDetail,
    openStoryDetail,
  });

  return (
    <aside className="admin-v2-drawer-backdrop" aria-label="Report detail">
      <section className="admin-v2-drawer">
        <header>
          <div>
            <p className="admin-v2-eyebrow">Report record</p>
            <h2>{stringValue(detail?.report?.category) || stringValue(detail?.report?.reason) || "Report detail"}</h2>
            <span>{reportId}</span>
          </div>
          <button onClick={onClose}>Close</button>
        </header>
        {saveNotice ? <div className="admin-v2-drawer-body">{saveNotice}</div> : null}

        {isLoading ? <p className="admin-v2-empty">Loading real Supabase report data...</p> : null}
        {!isLoading && !detail ? <p className="admin-v2-empty">No report detail loaded.</p> : null}

        {detail ? (
          <div className="admin-v2-drawer-body">
            {detail.errors.length ? <AdminNotice title="Some related data is unavailable" body={detail.errors.join(" | ")} tone="warning" /> : null}

            <section>
              <h3>Report</h3>
              <div className="admin-v2-detail-grid">
                <DetailItem label="Status" value={detail.report?.status} />
                <DetailItem label="Category" value={reportCategory?.label || detail.report?.category} />
                <DetailItem label="Severity" value={detail.report?.severity} />
                <DetailItem label="Target type" value={detail.report?.target_type} />
                <DetailItem label="Target id" value={detail.report?.target_id} />
                <DetailItem label="Reason" value={detail.report?.reason} />
                <DetailItem label="Details" value={detail.report?.details} />
                <DetailItem label="Resolution note" value={detail.report?.resolution_note} />
                <DetailItem label="Resolved at" value={detail.report?.resolved_at} />
                <DetailItem label="Created" value={detail.report?.created_at} />
              </div>
              <div className="admin-v2-actions inline">
                <button disabled={actionBusyId === reportId} onClick={() => moderateReport(reportId, "approved", "Report reviewed and resolved from report detail.")}>Resolve</button>
                <button disabled={actionBusyId === reportId} onClick={() => moderateReport(reportId, "hidden", "Report reviewed and target/content hidden from report detail.")}>Hide target</button>
                <button disabled={actionBusyId === reportId} onClick={() => moderateReport(reportId, "rejected", "Report reviewed and rejected from report detail.")}>Reject report</button>
              </div>
              {reportCategories.length ? (
                <div className="admin-v2-inline-list">
                  <strong>Available report categories</strong>
                  <span>{reportCategories.map((category) => `${category.label || category.slug} (${category.severity || "medium"})`).join(" / ")}</span>
                </div>
              ) : (
                <p className="admin-v2-muted-line">Report category master data is unavailable to this admin session.</p>
              )}
            </section>

            <DetailJsonSection title="Report details" row={detail.report}>
              {detail.report ? (
                <AdminContentDataEditor
                  targetType="report"
                  targetId={reportId}
                  row={detail.report}
                    choicesByField={{ category: buildReportCategoryChoices(reportCategories, stringValue(detail.report.category)) }}
                  onSave={saveContentData}
                  busyKey={contentEditBusyKey}
                />
              ) : null}
            </DetailJsonSection>

            <section>
              <h3>People</h3>
              <div className="admin-v2-detail-grid">
                <DetailItem label="Reporter" value={detail.reporter?.display_name || detail.reporter?.email} />
                <DetailItem label="Reporter status" value={detail.reporter?.status} />
                <DetailItem label="Target user" value={detail.targetUser?.display_name || detail.targetUser?.email} />
                <DetailItem label="Target status" value={detail.targetUser?.status} />
              </div>
              <div className="admin-v2-actions inline">
                {reporterId ? <button onClick={() => openUserDetail(reporterId)}>Open reporter</button> : null}
                {targetUserId ? <button onClick={() => openUserDetail(targetUserId)}>Open target user</button> : null}
                {openTargetAction ? <button onClick={openTargetAction.onOpen}>{openTargetAction.label}</button> : null}
              </div>
            </section>

            <DetailJsonSection title="Target snapshot" row={detail.targetSnapshot} />
            <DetailJsonSection title="Target context" row={detail.targetContext} />
            <ReportEvidenceMediaSection evidence={detail.evidence} />
            <DetailRowsSection title="Moderation timeline" rows={detail.moderationEvents as unknown as AdminJsonRow[]} fields={["previous_status", "next_status", "reason", "actor_id", "created_at"]} />
            <DetailRowsSection title="Related admin actions" rows={detail.relatedActions as unknown as AdminJsonRow[]} fields={["action", "target_type", "target_id", "created_at"]} />
          </div>
        ) : null}
      </section>
    </aside>
  );
}

function getReportTargetOpenAction(targetType: string, targetId: string, targetContext: AdminJsonRow | null, actions: {
  openUserDetail: (userId: string) => void;
  openServiceDetail: (providerId: string) => void;
  openEventDetail: (eventId: string) => void;
  openQuestionDetail: (questionId: string) => void;
  openPostDetail: (postId: string) => void;
  openStoryDetail: (storyId: string) => void;
}) {
  if (!targetType || !targetId) return null;
  if (targetType === "profile" || targetType === "user" || targetType === "account") {
    return { label: "Open target profile", onOpen: () => actions.openUserDetail(targetId) };
  }
  if (targetType === "service" || targetType === "service_provider") {
    const providerId = stringValue(targetContext?.provider_id) || targetId;
    return { label: "Open target service", onOpen: () => actions.openServiceDetail(providerId) };
  }
  if (targetType === "event") return { label: "Open target event", onOpen: () => actions.openEventDetail(targetId) };
  if (targetType === "question") return { label: "Open target question", onOpen: () => actions.openQuestionDetail(targetId) };
  if (targetType === "post") return { label: "Open target post", onOpen: () => actions.openPostDetail(targetId) };
  if (targetType === "post_comment" || targetType === "comment") {
    const postId = stringValue(targetContext?.post_id);
    return postId ? { label: "Open parent post", onOpen: () => actions.openPostDetail(postId) } : null;
  }
  if (targetType === "answer") {
    const questionId = stringValue(targetContext?.question_id);
    return questionId ? { label: "Open parent question", onOpen: () => actions.openQuestionDetail(questionId) } : null;
  }
  if (targetType === "service_review") {
    const providerId = stringValue(targetContext?.provider_id);
    return providerId ? { label: "Open parent service", onOpen: () => actions.openServiceDetail(providerId) } : null;
  }
  if (targetType === "story") return { label: "Open target story", onOpen: () => actions.openStoryDetail(targetId) };
  return null;
}

function ReportEvidenceMediaSection({ evidence }: { evidence: AdminJsonRow[] }) {
  return (
    <AdminRecordSection title="Evidence media assets" className="admin-v2-record-section">
      {evidence.length ? (
        <div className="admin-v2-report-evidence-grid">
          {evidence.map((item, index) => {
            const id = stringValue(item.id) || `evidence-${index}`;
            const previewUrl = stringValue(item.preview_url);
            return (
              <figure key={id} className="admin-v2-report-evidence-card">
                {previewUrl ? (
                  <img src={previewUrl} alt={`Report evidence ${index + 1}`} />
                ) : (
                  <span>No preview available</span>
                )}
                <figcaption>
                  <strong>{stringValue(item.mime_type) || "media"}</strong>
                  <small>{stringValue(item.status) || "status unavailable"} / {formatDetailValue(item.byte_size)} bytes</small>
                  <small>{stringValue(item.created_at) || "No date"}</small>
                </figcaption>
              </figure>
            );
          })}
        </div>
      ) : (
        <p className="admin-v2-empty">No evidence media attached to this report.</p>
      )}
    </AdminRecordSection>
  );
}

function ServiceDetailDrawer({ saveNotice, providerId, detail, isLoading, onClose, openUserDetail, openPaymentDetail, moderateContent, actionBusyId, saveContentData, contentEditBusyKey }: {
  saveNotice: ReactNode;
  providerId: string;
  detail: ServiceDetailData | null;
  isLoading: boolean;
  onClose: () => void;
  openUserDetail: (userId: string) => void;
  openPaymentDetail: (paymentId: string) => void;
  moderateContent: (targetType: ContentModerationTarget, targetId: string, nextStatus: ContentModerationStatus) => void;
  actionBusyId: string | null;
  saveContentData: (targetType: ContentDataTargetKey, targetId: string, values: Record<string, unknown>) => void;
  contentEditBusyKey: string | null;
}) {
  const ownerId = stringValue(detail?.owner?.user_id);

  return (
    <aside className="admin-v2-drawer-backdrop" aria-label="Service provider detail">
      <section className="admin-v2-drawer">
        <header>
          <div>
            <p className="admin-v2-eyebrow">Service provider</p>
            <h2>{stringValue(detail?.provider?.business_name) || stringValue(detail?.provider?.display_name) || "Service detail"}</h2>
            <span>{providerId}</span>
          </div>
          <button onClick={onClose}>Close</button>
        </header>
        {saveNotice ? <div className="admin-v2-drawer-body">{saveNotice}</div> : null}

        {isLoading ? <p className="admin-v2-empty">Loading real Supabase service data...</p> : null}
        {!isLoading && !detail ? <p className="admin-v2-empty">No service detail loaded.</p> : null}

        {detail ? (
          <div className="admin-v2-drawer-body">
            {detail.errors.length ? <AdminNotice title="Some related data is unavailable" body={detail.errors.join(" | ")} tone="warning" /> : null}

            <section>
              <h3>Provider</h3>
              <div className="admin-v2-detail-grid">
                <DetailItem label="Status" value={detail.provider?.status} />
                <DetailItem label="Category" value={detail.provider?.category} />
                <DetailItem label="Location" value={[detail.provider?.city, detail.provider?.country].map((item) => stringValue(item)).filter(Boolean).join(", ")} />
                <DetailItem label="Price indication" value={detail.provider?.price_indication} />
                <DetailItem label="Owner" value={detail.owner?.display_name || detail.owner?.email} />
                <DetailItem label="Owner status" value={detail.owner?.status} />
              </div>
              {ownerId ? <div className="admin-v2-actions inline"><button onClick={() => openUserDetail(ownerId)}>Open owner</button></div> : null}
            </section>
            <DetailJsonSection title="Provider details" row={detail.provider}>
              {detail.provider ? (
                <AdminContentDataEditor
                  targetType="service_provider"
                  targetId={providerId}
                  row={detail.provider}
                  onSave={saveContentData}
                  busyKey={contentEditBusyKey}
                />
              ) : null}
            </DetailJsonSection>

            <DetailRowsSection
              title="Services"
              rows={detail.services}
              fields={["title", "status", "price_label", "duration_label", "location_label", "created_at"]}
              moderation={{ targetType: "service", actionBusyId, moderateContent }}
              editing={{ targetType: "service", contentEditBusyKey, saveContentData }}
            />
            <DetailRowsSection
              title="Offerings"
              rows={detail.offerings}
              fields={["name", "status", "price_label", "duration_label", "created_at"]}
              moderation={{ targetType: "service_offering", actionBusyId, moderateContent }}
              editing={{ targetType: "service_offering", contentEditBusyKey, saveContentData }}
            />
            <DetailRowsSection
              title="Listings"
              rows={detail.listings}
              fields={["listing_period", "status", "payment_transaction_id", "activated_at", "expires_at"]}
              moderation={{
                targetType: "service_listing",
                actionBusyId,
                moderateContent,
                actions: [
                  { label: "Activate", status: "active" },
                  { label: "Reject", status: "rejected" },
                  { label: "Cancel", status: "cancelled" },
                  { label: "Expire", status: "expired" },
                ],
              }}
            />
            <section>
              <h3>Gallery</h3>
              {detail.gallery.length ? (
                <div className="admin-v2-photo-grid">
                  {detail.gallery.map((item, index) => (
                    <figure key={stringValue(item.id) || `service-gallery-${index}`}>
                      {stringValue(item.preview_url) ? <img src={stringValue(item.preview_url)} alt={`Service gallery ${index + 1}`} /> : <span>No preview</span>}
                      <figcaption>{stringValue(item.asset_mime_type) || "media"} / {stringValue(item.asset_status) || "status unavailable"}</figcaption>
                    </figure>
                  ))}
                </div>
              ) : <p className="admin-v2-empty">No gallery media visible for this provider.</p>}
            </section>
            <DetailRowsSection
              title="Reviews"
              rows={detail.reviews}
              fields={["rating", "status", "body", "reviewer_id", "created_at"]}
              moderation={{ targetType: "service_review", actionBusyId, moderateContent }}
              editing={{ targetType: "service_review", contentEditBusyKey, saveContentData }}
            />
            <DetailRowsSection title="Contact requests" rows={detail.contacts} fields={["service_id", "requester_id", "message", "created_at"]} />
            <DetailRowsSection
              title="Owner payments"
              rows={detail.payments as unknown as AdminJsonRow[]}
              fields={["provider", "purpose", "status", "amount_cents", "currency", "created_at"]}
              openAction={{ label: "Open payment", onOpen: openPaymentDetail }}
            />
            <DetailRowsSection title="Moderation timeline" rows={detail.moderationEvents as unknown as AdminJsonRow[]} fields={["previous_status", "next_status", "reason", "actor_id", "created_at"]} />
            <DetailRowsSection title="Related admin actions" rows={detail.relatedActions as unknown as AdminJsonRow[]} fields={["action", "target_type", "target_id", "created_at"]} />
          </div>
        ) : null}
      </section>
    </aside>
  );
}

function PaymentDetailDrawer({ saveNotice, paymentId, detail, isLoading, onClose, openUserDetail, openServiceDetail }: {
  saveNotice: ReactNode;
  paymentId: string;
  detail: PaymentDetailData | null;
  isLoading: boolean;
  onClose: () => void;
  openUserDetail: (userId: string) => void;
  openServiceDetail: (providerId: string) => void;
}) {
  const userId = stringValue(detail?.user?.user_id);
  const paymentWarnings = detail ? getPaymentDetailWarnings(detail) : [];

  return (
    <aside className="admin-v2-drawer-backdrop" aria-label="Payment detail">
      <section className="admin-v2-drawer">
        <header>
          <div>
            <p className="admin-v2-eyebrow">Payment transaction</p>
            <h2>{stringValue(detail?.payment?.purpose) || "Payment detail"}</h2>
            <span>{paymentId}</span>
          </div>
          <button onClick={onClose}>Close</button>
        </header>
        {saveNotice ? <div className="admin-v2-drawer-body">{saveNotice}</div> : null}

        {isLoading ? <p className="admin-v2-empty">Loading real Supabase payment data...</p> : null}
        {!isLoading && !detail ? <p className="admin-v2-empty">No payment detail loaded.</p> : null}

        {detail ? (
          <div className="admin-v2-drawer-body">
            {detail.errors.length ? <AdminNotice title="Some related data is unavailable" body={detail.errors.join(" | ")} tone="warning" /> : null}

            <section>
              <h3>Payment</h3>
              <div className="admin-v2-detail-grid">
                <DetailItem label="Provider" value={detail.payment?.provider} />
                <DetailItem label="Reference" value={detail.payment?.provider_reference} />
                <DetailItem label="Purpose" value={detail.payment?.purpose} />
                <DetailItem label="Status" value={detail.payment?.status} />
                <DetailItem label="Amount" value={`${numberValue(detail.payment?.amount_cents, 0) / 100} ${stringValue(detail.payment?.currency).toUpperCase() || ""}`} />
                <DetailItem label="Created" value={detail.payment?.created_at} />
                <DetailItem label="Updated" value={detail.payment?.updated_at} />
              </div>
            </section>

            <section>
              <h3>Payment integrity</h3>
              <div className="admin-v2-detail-grid">
                <DetailItem label="Membership row" value={detail.membership ? "Visible" : "Not visible"} />
                <DetailItem label="Entitlements" value={detail.entitlements.length} />
                <DetailItem label="Receipts" value={detail.receipts.length} />
                <DetailItem label="Linked listings" value={detail.listings.length} />
                <DetailItem label="Provider events" value={detail.events.length} />
                <DetailItem label="Admin actions" value={detail.relatedActions.length} />
              </div>
              <div className="admin-v2-inline-list">
                {paymentWarnings.length ? paymentWarnings.map((warning) => (
                  <span key={warning} className="admin-v2-warning-line">{warning}</span>
                )) : <span className="admin-v2-muted-line">No visible integrity warnings for this payment row.</span>}
              </div>
            </section>

            <section>
              <h3>User</h3>
              <div className="admin-v2-detail-grid">
                <DetailItem label="Name" value={detail.user?.display_name} />
                <DetailItem label="Email" value={detail.user?.email} />
                <DetailItem label="Status" value={detail.user?.status} />
                <DetailItem label="Membership" value={detail.membership?.status} />
              </div>
              {userId ? <div className="admin-v2-actions inline"><button onClick={() => openUserDetail(userId)}>Open user</button></div> : null}
            </section>

            <DetailJsonSection title="Payment metadata" row={(detail.payment?.metadata as AdminJsonRow | null) ?? null} />
            <DetailJsonSection title="Membership row" row={detail.membership} />
            <DetailRowsSection title="Subscription entitlements" rows={detail.entitlements} fields={["provider", "product_id", "tier", "status", "expires_at", "auto_renews", "environment", "last_verified_at"]} />
            <DetailRowsSection title="Receipts and refund records" rows={detail.receipts} fields={["receipt_number", "document_type", "provider", "product_id", "status", "amount_cents", "currency", "issued_at"]} />
            <DetailRowsSection
              title="Linked service listings"
              rows={detail.listings}
              fields={["provider_id", "listing_period", "status", "activated_at", "expires_at"]}
              openAction={{ label: "Open service profile", idField: "provider_id", onOpen: openServiceDetail }}
            />
            <DetailRowsSection title="Payment events" rows={detail.events} fields={["provider", "provider_event_id", "event_type", "payload", "processed_at", "created_at"]} />
            <DetailRowsSection title="Related admin actions" rows={detail.relatedActions as unknown as AdminJsonRow[]} fields={["action", "target_type", "target_id", "created_at"]} />
            <section>
              <h3>Payment actions</h3>
              <p className="admin-v2-empty">Refund, cancel subscription, checkout creation, and webhook replay are unavailable here until payment provider Edge Functions are configured and audited.</p>
            </section>
          </div>
        ) : null}
      </section>
    </aside>
  );
}

function getPaymentDetailWarnings(detail: PaymentDetailData) {
  const warnings: string[] = [];
  const payment = detail.payment;
  const status = stringValue(payment?.status);
  const purpose = stringValue(payment?.purpose);
  if (status === "succeeded" && stringValue(payment?.provider_reference) && detail.events.length === 0) {
    warnings.push("Succeeded payment has no visible provider event row.");
  }
  if (purpose.includes("membership") && status === "succeeded" && !detail.membership) {
    warnings.push("Succeeded membership payment has no visible membership row.");
  }
  if (purpose.includes("membership") && status === "succeeded" && detail.entitlements.length === 0) {
    warnings.push("Succeeded membership payment has no visible subscription entitlement.");
  }
  if (["succeeded", "refunded"].includes(status) && detail.receipts.length === 0) {
    warnings.push("Completed payment has no visible receipt or refund record.");
  }
  if (detail.listings.some((listing) => stringValue(listing.status) === "active" && status !== "succeeded")) {
    warnings.push("Linked active service listing does not have a visible succeeded payment.");
  }
  if (detail.events.some((event) => !stringValue(event.processed_at))) {
    warnings.push("One or more provider events are visible but not marked processed.");
  }
  return warnings;
}

function EventDetailDrawer({ saveNotice, eventId, detail, isLoading, onClose, openUserDetail, openReportDetail, saveContentData, contentEditBusyKey }: {
  saveNotice: ReactNode;
  eventId: string;
  detail: EventDetailData | null;
  isLoading: boolean;
  onClose: () => void;
  openUserDetail: (userId: string) => void;
  openReportDetail: (reportId: string) => void;
  saveContentData: (targetType: ContentDataTargetKey, targetId: string, values: Record<string, unknown>) => void;
  contentEditBusyKey: string | null;
}) {
  const organizerId = stringValue(detail?.organizer?.user_id);

  return (
    <aside className="admin-v2-drawer-backdrop" aria-label="Event detail">
      <section className="admin-v2-drawer">
        <header>
          <div>
            <p className="admin-v2-eyebrow">Event record</p>
            <h2>{stringValue(detail?.event?.title) || "Event detail"}</h2>
            <span>{eventId}</span>
          </div>
          <button onClick={onClose}>Close</button>
        </header>
        {saveNotice ? <div className="admin-v2-drawer-body">{saveNotice}</div> : null}

        {isLoading ? <p className="admin-v2-empty">Loading real Supabase event data...</p> : null}
        {!isLoading && !detail ? <p className="admin-v2-empty">No event detail loaded.</p> : null}

        {detail ? (
          <div className="admin-v2-drawer-body">
            {detail.errors.length ? <AdminNotice title="Some related data is unavailable" body={detail.errors.join(" | ")} tone="warning" /> : null}

            {stringValue(detail.event?.cover_preview_url) ? (
              <section>
                <h3>Cover image</h3>
                <div className="admin-v2-photo-grid">
                  <figure>
                    <img src={stringValue(detail.event?.cover_preview_url)} alt="Event cover" />
                    <figcaption>{stringValue(detail.event?.status) || "event"} / cover</figcaption>
                  </figure>
                </div>
              </section>
            ) : null}

            <section>
              <h3>Event</h3>
              <div className="admin-v2-detail-grid">
                <DetailItem label="Status" value={detail.event?.status} />
                <DetailItem label="Category" value={detail.event?.category} />
                <DetailItem label="Visibility" value={detail.event?.visibility} />
                <DetailItem label="Starts" value={detail.event?.starts_at} />
                <DetailItem label="Location" value={[detail.event?.city, detail.event?.country].map((item) => stringValue(item)).filter(Boolean).join(", ")} />
                <DetailItem label="Capacity" value={detail.event?.capacity} />
              </div>
            </section>

            <section>
              <h3>Organizer</h3>
              <div className="admin-v2-detail-grid">
                <DetailItem label="Name" value={detail.organizer?.display_name} />
                <DetailItem label="Email" value={detail.organizer?.email} />
                <DetailItem label="Status" value={detail.organizer?.status} />
                <DetailItem label="Completion" value={`${numberValue(detail.organizer?.completion_score, 0)}%`} />
              </div>
              {organizerId ? <div className="admin-v2-actions inline"><button onClick={() => openUserDetail(organizerId)}>Open organizer</button></div> : null}
            </section>

            <DetailJsonSection title="Event details" row={detail.event}>
              {detail.event ? (
                <AdminContentDataEditor
                  targetType="event"
                  targetId={eventId}
                  row={detail.event}
                  onSave={saveContentData}
                  busyKey={contentEditBusyKey}
                />
              ) : null}
            </DetailJsonSection>
            <DetailRowsSection title="RSVPs" rows={detail.rsvps} fields={["user_id", "status", "created_at"]} />
            <DetailRowsSection
              title="Reports about this event"
              rows={detail.reports}
              fields={["status", "category", "severity", "reason", "created_at"]}
              openAction={{ label: "Open report", onOpen: openReportDetail }}
            />
            <DetailRowsSection title="Moderation timeline" rows={detail.moderationEvents as unknown as AdminJsonRow[]} fields={["previous_status", "next_status", "reason", "actor_id", "created_at"]} />
            <DetailRowsSection title="Related admin actions" rows={detail.relatedActions as unknown as AdminJsonRow[]} fields={["action", "target_type", "target_id", "created_at"]} />
          </div>
        ) : null}
      </section>
    </aside>
  );
}

function QuestionDetailDrawer({ saveNotice, questionId, detail, isLoading, onClose, openUserDetail, openReportDetail, moderateContent, actionBusyId, saveContentData, contentEditBusyKey }: {
  saveNotice: ReactNode;
  questionId: string;
  detail: QuestionDetailData | null;
  isLoading: boolean;
  onClose: () => void;
  openUserDetail: (userId: string) => void;
  openReportDetail: (reportId: string) => void;
  moderateContent: (targetType: ContentModerationTarget, targetId: string, nextStatus: ContentModerationStatus) => void;
  actionBusyId: string | null;
  saveContentData: (targetType: ContentDataTargetKey, targetId: string, values: Record<string, unknown>) => void;
  contentEditBusyKey: string | null;
}) {
  const authorId = stringValue(detail?.author?.user_id);

  return (
    <aside className="admin-v2-drawer-backdrop" aria-label="Question detail">
      <section className="admin-v2-drawer">
        <header>
          <div>
            <p className="admin-v2-eyebrow">Question record</p>
            <h2>{stringValue(detail?.question?.title) || "Question detail"}</h2>
            <span>{questionId}</span>
          </div>
          <button onClick={onClose}>Close</button>
        </header>
        {saveNotice ? <div className="admin-v2-drawer-body">{saveNotice}</div> : null}

        {isLoading ? <p className="admin-v2-empty">Loading real Supabase question data...</p> : null}
        {!isLoading && !detail ? <p className="admin-v2-empty">No question detail loaded.</p> : null}

        {detail ? (
          <div className="admin-v2-drawer-body">
            {detail.errors.length ? <AdminNotice title="Some related data is unavailable" body={detail.errors.join(" | ")} tone="warning" /> : null}

            <section>
              <h3>Question</h3>
              <div className="admin-v2-detail-grid">
                <DetailItem label="Status" value={detail.question?.status} />
                <DetailItem label="Category" value={detail.question?.category} />
                <DetailItem label="Visibility" value={detail.question?.visibility} />
                <DetailItem label="Anonymous" value={detail.question?.is_anonymous} />
                <DetailItem label="Location" value={[detail.question?.city, detail.question?.country].map((item) => stringValue(item)).filter(Boolean).join(", ")} />
                <DetailItem label="Created" value={detail.question?.created_at} />
              </div>
            </section>

            <section>
              <h3>Author</h3>
              <div className="admin-v2-detail-grid">
                <DetailItem label="Name" value={detail.author?.display_name} />
                <DetailItem label="Email" value={detail.author?.email} />
                <DetailItem label="Status" value={detail.author?.status} />
                <DetailItem label="Completion" value={`${numberValue(detail.author?.completion_score, 0)}%`} />
              </div>
              {authorId ? <div className="admin-v2-actions inline"><button onClick={() => openUserDetail(authorId)}>Open author</button></div> : null}
            </section>

            <DetailJsonSection title="Question details" row={detail.question}>
              {detail.question ? (
                <AdminContentDataEditor
                  targetType="question"
                  targetId={questionId}
                  row={detail.question}
                  onSave={saveContentData}
                  busyKey={contentEditBusyKey}
                />
              ) : null}
            </DetailJsonSection>
            <DetailRowsSection
              title="Answers"
              rows={detail.answers}
              fields={["status", "is_best_answer", "author_id", "body", "created_at", "deleted_at"]}
              moderation={{ targetType: "answer", actionBusyId, moderateContent }}
              editing={{ targetType: "answer", contentEditBusyKey, saveContentData }}
            />
            <DetailRowsSection
              title="Reports about this question"
              rows={detail.reports}
              fields={["status", "category", "severity", "reason", "created_at"]}
              openAction={{ label: "Open report", onOpen: openReportDetail }}
            />
            <DetailRowsSection title="Moderation timeline" rows={detail.moderationEvents as unknown as AdminJsonRow[]} fields={["previous_status", "next_status", "reason", "actor_id", "created_at"]} />
            <DetailRowsSection title="Related admin actions" rows={detail.relatedActions as unknown as AdminJsonRow[]} fields={["action", "target_type", "target_id", "created_at"]} />
          </div>
        ) : null}
      </section>
    </aside>
  );
}

function PostDetailDrawer({ saveNotice, postId, detail, isLoading, onClose, openUserDetail, openReportDetail, moderateContent, actionBusyId, saveContentData, contentEditBusyKey }: {
  saveNotice: ReactNode;
  postId: string;
  detail: PostDetailData | null;
  isLoading: boolean;
  onClose: () => void;
  openUserDetail: (userId: string) => void;
  openReportDetail: (reportId: string) => void;
  moderateContent: (targetType: ContentModerationTarget, targetId: string, nextStatus: ContentModerationStatus) => void;
  actionBusyId: string | null;
  saveContentData: (targetType: ContentDataTargetKey, targetId: string, values: Record<string, unknown>) => void;
  contentEditBusyKey: string | null;
}) {
  const authorId = stringValue(detail?.author?.user_id);
  const postTitle = stringValue(detail?.post?.body).slice(0, 80) || "Post detail";

  return (
    <aside className="admin-v2-drawer-backdrop" aria-label="Post detail">
      <section className="admin-v2-drawer">
        <header>
          <div>
            <p className="admin-v2-eyebrow">Post record</p>
            <h2>{postTitle}</h2>
            <span>{postId}</span>
          </div>
          <button onClick={onClose}>Close</button>
        </header>
        {saveNotice ? <div className="admin-v2-drawer-body">{saveNotice}</div> : null}

        {isLoading ? <p className="admin-v2-empty">Loading real Supabase post data...</p> : null}
        {!isLoading && !detail ? <p className="admin-v2-empty">No post detail loaded.</p> : null}

        {detail ? (
          <div className="admin-v2-drawer-body">
            {detail.errors.length ? <AdminNotice title="Some related data is unavailable" body={detail.errors.join(" | ")} tone="warning" /> : null}

            {detail.media.length ? (
              <section>
                <h3>Post media</h3>
                <div className="admin-v2-photo-grid">
                  {detail.media.map((item, index) => (
                    <figure key={stringValue(item.id) || `post-media-${index}`}>
                      {stringValue(item.preview_url) ? <img src={stringValue(item.preview_url)} alt={`Post media ${index + 1}`} /> : <span>No preview</span>}
                      <figcaption>{stringValue(item.media_type) || stringValue(item.asset_mime_type) || "media"} / {stringValue(item.asset_status) || "status unavailable"}</figcaption>
                    </figure>
                  ))}
                </div>
              </section>
            ) : null}

            <section>
              <h3>Post</h3>
              <div className="admin-v2-detail-grid">
                <DetailItem label="Status" value={detail.post?.status} />
                <DetailItem label="Type" value={detail.post?.post_type} />
                <DetailItem label="Visibility" value={detail.post?.visibility} />
                <DetailItem label="Mood" value={detail.post?.mood} />
                <DetailItem label="Location" value={[detail.post?.city, detail.post?.country].map((item) => stringValue(item)).filter(Boolean).join(", ")} />
                <DetailItem label="Created" value={detail.post?.created_at} />
              </div>
            </section>

            <section>
              <h3>Author</h3>
              <div className="admin-v2-detail-grid">
                <DetailItem label="Name" value={detail.author?.display_name} />
                <DetailItem label="Email" value={detail.author?.email} />
                <DetailItem label="Status" value={detail.author?.status} />
                <DetailItem label="Completion" value={`${numberValue(detail.author?.completion_score, 0)}%`} />
              </div>
              {authorId ? <div className="admin-v2-actions inline"><button onClick={() => openUserDetail(authorId)}>Open author</button></div> : null}
            </section>

            <DetailJsonSection title="Post details" row={detail.post}>
              {detail.post ? (
                <AdminContentDataEditor
                  targetType="post"
                  targetId={postId}
                  row={detail.post}
                  onSave={saveContentData}
                  busyKey={contentEditBusyKey}
                />
              ) : null}
            </DetailJsonSection>
            <DetailRowsSection
              title="Comments"
              rows={detail.comments}
              fields={["status", "author_id", "body", "created_at", "deleted_at"]}
              moderation={{ targetType: "post_comment", actionBusyId, moderateContent }}
              editing={{ targetType: "post_comment", contentEditBusyKey, saveContentData }}
            />
            <DetailRowsSection title="Post reactions" rows={detail.reactions} fields={["reaction", "user_id", "created_at"]} />
            <DetailRowsSection title="Comment reactions" rows={detail.commentReactions} fields={["comment_id", "reaction", "user_id", "created_at"]} />
            <DetailRowsSection
              title="Reports about this post"
              rows={detail.reports}
              fields={["status", "category", "severity", "reason", "created_at"]}
              openAction={{ label: "Open report", onOpen: openReportDetail }}
            />
            <DetailRowsSection title="Moderation timeline" rows={detail.moderationEvents as unknown as AdminJsonRow[]} fields={["previous_status", "next_status", "reason", "actor_id", "created_at"]} />
            <DetailRowsSection title="Related admin actions" rows={detail.relatedActions as unknown as AdminJsonRow[]} fields={["action", "target_type", "target_id", "created_at"]} />
          </div>
        ) : null}
      </section>
    </aside>
  );
}

function StoryDetailDrawer({ saveNotice, storyId, detail, isLoading, onClose, openUserDetail, openReportDetail, saveContentData, contentEditBusyKey }: {
  saveNotice: ReactNode;
  storyId: string;
  detail: StoryDetailData | null;
  isLoading: boolean;
  onClose: () => void;
  openUserDetail: (userId: string) => void;
  openReportDetail: (reportId: string) => void;
  saveContentData: (targetType: ContentDataTargetKey, targetId: string, values: Record<string, unknown>) => void;
  contentEditBusyKey: string | null;
}) {
  const authorId = stringValue(detail?.author?.user_id);
  const storyTitle = stringValue(detail?.story?.caption).slice(0, 80) || "Story detail";

  return (
    <aside className="admin-v2-drawer-backdrop" aria-label="Story detail">
      <section className="admin-v2-drawer">
        <header>
          <div>
            <p className="admin-v2-eyebrow">Story record</p>
            <h2>{storyTitle}</h2>
            <span>{storyId}</span>
          </div>
          <button onClick={onClose}>Close</button>
        </header>
        {saveNotice ? <div className="admin-v2-drawer-body">{saveNotice}</div> : null}

        {isLoading ? <p className="admin-v2-empty">Loading real Supabase story data...</p> : null}
        {!isLoading && !detail ? <p className="admin-v2-empty">No story detail loaded.</p> : null}

        {detail ? (
          <div className="admin-v2-drawer-body">
            {detail.errors.length ? <AdminNotice title="Some related data is unavailable" body={detail.errors.join(" | ")} tone="warning" /> : null}

            {stringValue(detail.media?.preview_url) ? (
              <section>
                <h3>Story media</h3>
                <div className="admin-v2-photo-grid">
                  <figure>
                    <img src={stringValue(detail.media?.preview_url)} alt="Story media" />
                    <figcaption>{stringValue(detail.media?.mime_type) || "media"} / {stringValue(detail.media?.status) || "status unavailable"}</figcaption>
                  </figure>
                </div>
              </section>
            ) : null}

            <section>
              <h3>Story</h3>
              <div className="admin-v2-detail-grid">
                <DetailItem label="Status" value={detail.story?.status} />
                <DetailItem label="Caption" value={detail.story?.caption} />
                <DetailItem label="Expires" value={detail.story?.expires_at} />
                <DetailItem label="Created" value={detail.story?.created_at} />
              </div>
            </section>

            <section>
              <h3>Author</h3>
              <div className="admin-v2-detail-grid">
                <DetailItem label="Name" value={detail.author?.display_name} />
                <DetailItem label="Email" value={detail.author?.email} />
                <DetailItem label="Status" value={detail.author?.status} />
                <DetailItem label="Completion" value={`${numberValue(detail.author?.completion_score, 0)}%`} />
              </div>
              {authorId ? <div className="admin-v2-actions inline"><button onClick={() => openUserDetail(authorId)}>Open author</button></div> : null}
            </section>

            <DetailJsonSection title="Story details" row={detail.story}>
              {detail.story ? (
                <AdminContentDataEditor
                  targetType="story"
                  targetId={storyId}
                  row={detail.story}
                  onSave={saveContentData}
                  busyKey={contentEditBusyKey}
                />
              ) : null}
            </DetailJsonSection>
            <DetailRowsSection title="Story views" rows={detail.views} fields={["viewer_id", "viewed_at"]} />
            <DetailRowsSection title="Story reactions" rows={detail.reactions} fields={["reaction", "user_id", "created_at"]} />
            <DetailRowsSection
              title="Reports about this story"
              rows={detail.reports}
              fields={["status", "category", "severity", "reason", "created_at"]}
              openAction={{ label: "Open report", onOpen: openReportDetail }}
            />
            <DetailRowsSection title="Moderation timeline" rows={detail.moderationEvents as unknown as AdminJsonRow[]} fields={["previous_status", "next_status", "reason", "actor_id", "created_at"]} />
            <DetailRowsSection title="Related admin actions" rows={detail.relatedActions as unknown as AdminJsonRow[]} fields={["action", "target_type", "target_id", "created_at"]} />
          </div>
        ) : null}
      </section>
    </aside>
  );
}

function DetailItem({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="admin-v2-detail-item">
      <i aria-hidden="true">{getCompactLabelIcon(label)}</i>
      <small>{label}</small>
      <strong>{formatDetailValue(value)}</strong>
    </div>
  );
}

function AdminRecordSection({ title, defaultOpen = true, children, className = "" }: {
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <details className={`admin-v2-record-collapse ${className}`} open={defaultOpen}>
      <summary>
        <h3><i aria-hidden="true">{getCompactLabelIcon(title)}</i>{title}</h3>
        <span>Show / hide</span>
      </summary>
      <div className="admin-v2-record-collapse-body">{children}</div>
    </details>
  );
}

function getEditableFieldKind(field: string): EditableFieldKind {
  if (editableBooleanFields.has(field)) return "boolean";
  if (field === "birthday" || field.endsWith("_at")) return "date";
  if (editableNumberFields.has(field)) return "number";
  if (editableArrayFields.has(field)) return "array";
  if (editableTextareaFields.has(field)) return "textarea";
  if (editableFieldChoices[field]) return "choice";
  return "text";
}

function parseEditableDraft(draft: string) {
  try {
    const parsed = JSON.parse(draft);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function serializeEditableDraft(values: Record<string, unknown>) {
  return JSON.stringify(values, null, 2);
}

function formatEditableArrayValue(value: unknown) {
  if (Array.isArray(value)) return value.map((item) => String(item)).join(", ");
  if (typeof value === "string") return value;
  return "";
}

function parseEditableArrayValue(value: string) {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function normalizeEditableArrayValue(value: unknown) {
  if (Array.isArray(value)) return value.map((item) => String(item)).filter(Boolean);
  if (typeof value === "string") return parseEditableArrayValue(value);
  return [];
}

function toggleEditableArrayChoice(currentValue: unknown, optionValue: string) {
  const current = normalizeEditableArrayValue(currentValue);
  return current.includes(optionValue) ? current.filter((item) => item !== optionValue) : [...current, optionValue];
}

function normalizeEditableBoolean(value: unknown) {
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "string") return value === "true" ? "true" : value === "false" ? "false" : "";
  return "";
}

function AdminStructuredDraftEditor({ fields, draft, onDraftChange, choicesByField = {} }: {
  fields: string[];
  draft: string;
  onDraftChange: (value: string) => void;
  choicesByField?: EditableChoiceMap;
}) {
  const values = parseEditableDraft(draft);

  function updateField(field: string, value: unknown) {
    onDraftChange(serializeEditableDraft({ ...values, [field]: value }));
  }

  return (
    <div className="admin-v2-structured-editor">
      {fields.map((field) => {
        const kind = getEditableFieldKind(field);
        const value = values[field];
        const label = field.replace(/_/g, " ");
        const choices = choicesByField[field] ?? getStaticEditableChoiceOptions(field);
        const resolvedKind = kind === "text" && choices.length ? "choice" : kind;
        const stringValue = typeof value === "string" || typeof value === "number" ? String(value) : "";
        const objectValue = typeof value === "object" && value !== null && !Array.isArray(value);
        const selectedArrayValues = normalizeEditableArrayValue(value);

        return (
          <label key={field} className={`admin-v2-structured-field ${resolvedKind}`}>
            <span><i aria-hidden="true">{getCompactLabelIcon(field)}</i>{label}</span>
            {objectValue ? (
              <textarea
                value={JSON.stringify(value, null, 2)}
                readOnly
                rows={4}
                aria-label={`${label} stored values preview`}
              />
            ) : resolvedKind === "boolean" ? (
              <select
                value={normalizeEditableBoolean(value)}
                onChange={(event) => updateField(field, event.target.value === "" ? null : event.target.value === "true")}
              >
                <option value="">Choose</option>
                <option value="true">Yes</option>
                <option value="false">No</option>
              </select>
            ) : resolvedKind === "choice" ? (
              <select value={stringValue} onChange={(event) => updateField(field, event.target.value || null)}>
                <option value="">Choose</option>
                {choices.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            ) : resolvedKind === "array" ? (
              choices.length ? (
                <div className="admin-v2-choice-grid" role="group" aria-label={`${label} choices`}>
                  {choices.map((option) => {
                    const isSelected = selectedArrayValues.includes(option.value);
                    return (
                      <button
                        key={option.value}
                        type="button"
                        className={isSelected ? "selected" : ""}
                        onClick={() => updateField(field, toggleEditableArrayChoice(value, option.value))}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <input value={formatEditableArrayValue(value)} onChange={(event) => updateField(field, parseEditableArrayValue(event.target.value))} placeholder="Comma-separated values" />
              )
            ) : resolvedKind === "number" ? (
              <input type="number" value={stringValue} onChange={(event) => updateField(field, event.target.value === "" ? null : Number(event.target.value))} />
            ) : resolvedKind === "date" ? (
              <input type={field === "birthday" ? "date" : "datetime-local"} value={stringValue.slice(0, field === "birthday" ? 10 : 16)} onChange={(event) => updateField(field, event.target.value)} />
            ) : resolvedKind === "textarea" ? (
              <textarea value={typeof value === "string" ? value : JSON.stringify(value ?? "", null, 2)} onChange={(event) => updateField(field, event.target.value)} rows={3} />
            ) : (
              <input value={stringValue} onChange={(event) => updateField(field, event.target.value)} />
            )}
          </label>
        );
      })}
    </div>
  );
}

function AdminProfileDataEditor({ userId, detail, onSave, busyKey, editableChoices = {} }: {
  userId: string;
  detail: UserDetailData;
  onSave: (userId: string, section: ProfileDataSectionKey, values: Record<string, unknown>) => void;
  busyKey: ProfileDataSectionKey | null;
  editableChoices?: EditableChoiceMap;
}) {
  const [sectionKey, setSectionKey] = useState<ProfileDataSectionKey>("profile");
  const [draft, setDraft] = useState(() => buildProfileDataDraft(detail, "profile"));
  const [localError, setLocalError] = useState<string | null>(null);
  const config = profileDataSectionConfigs.find((item) => item.key === sectionKey) ?? profileDataSectionConfigs[0];

  useEffect(() => {
    setDraft(buildProfileDataDraft(detail, sectionKey));
    setLocalError(null);
  }, [detail, sectionKey]);

  function save() {
    try {
      const parsed = JSON.parse(draft) as Record<string, unknown>;
      setLocalError(null);
      onSave(userId, sectionKey, parsed);
    } catch {
      setLocalError("Profile edit data is invalid. Check the stored values preview.");
    }
  }

  return (
    <AdminRecordSection title="Profile editor">
      <p className="admin-v2-muted">
        Guided profile updates only. Account status, email, payment, role, and synthetic metadata stay in separate admin actions.
      </p>
      <div className="admin-v2-editor-tabs">
        {profileDataSectionConfigs.map((item) => (
          <button
            key={item.key}
            type="button"
            className={sectionKey === item.key ? "active" : ""}
            onClick={() => setSectionKey(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="admin-v2-editor-field-map">
        <strong>Editable {config.label.toLowerCase()} fields</strong>
        <div>
          {config.fields.map((field) => (
            <span key={field}><i aria-hidden="true">{getCompactLabelIcon(field)}</i>{field.replace(/_/g, " ")}</span>
          ))}
        </div>
      </div>
      <AdminStructuredDraftEditor fields={config.fields} draft={draft} onDraftChange={setDraft} choicesByField={editableChoices} />
      {localError ? <p className="admin-v2-field-error">{localError}</p> : null}
      <div className="admin-v2-actions inline">
        <button type="button" disabled={busyKey === sectionKey} onClick={save}>
          {busyKey === sectionKey ? "Saving..." : `Save ${config.label}`}
        </button>
        <button type="button" disabled={busyKey === sectionKey} onClick={() => setDraft(buildProfileDataDraft(detail, sectionKey))}>
          Reset form
        </button>
      </div>
      <details className="admin-v2-advanced-editor">
        <summary>
          <span>
            <strong>Stored values preview</strong>
            <small>For support review only. Main editing happens through the fields above.</small>
          </span>
        </summary>
        <div className="admin-v2-json-editor">
          <div>
            <strong>{config.label}</strong>
            <span>Read-only stored values with the same editable fields</span>
          </div>
          <textarea value={draft} readOnly spellCheck={false} />
        </div>
      </details>
    </AdminRecordSection>
  );
}

function AdminEditableProfileDataSection({ title, row, userId, detail, sectionKey, onSave, busyKey, editableChoices = {}, displayFields, children }: {
  title: string;
  row: AdminJsonRow | null;
  userId: string;
  detail: UserDetailData;
  sectionKey: ProfileDataSectionKey;
  onSave: (userId: string, section: ProfileDataSectionKey, values: Record<string, unknown>) => void;
  busyKey: ProfileDataSectionKey | null;
  editableChoices?: EditableChoiceMap;
  displayFields?: string[];
  children?: ReactNode;
}) {
  const config = profileDataSectionConfigs.find((item) => item.key === sectionKey) ?? profileDataSectionConfigs[0];
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(() => buildProfileDataDraft(detail, sectionKey));
  const [localError, setLocalError] = useState<string | null>(null);
  const sourceRow = row ?? {};
  const visibleFields = (displayFields?.length ? displayFields : config.fields).filter((field) => field in sourceRow || config.fields.includes(field));

  useEffect(() => {
    setDraft(buildProfileDataDraft(detail, sectionKey));
    setLocalError(null);
  }, [detail, sectionKey]);

  function save() {
    try {
      const parsed = JSON.parse(draft) as Record<string, unknown>;
      setLocalError(null);
      onSave(userId, sectionKey, parsed);
    } catch {
      setLocalError(`${config.label} data is invalid. Check the guided fields and try again.`);
    }
  }

  return (
    <AdminRecordSection title={title} className="admin-v2-merged-profile-section">
      <div className="admin-v2-section-summary-row">
        <p className="admin-v2-muted">
          {config.label} data and safe editing are kept together. Only approved schema fields can be saved.
        </p>
        <button type="button" className="admin-v2-edit-section-button" onClick={() => setIsEditing((value) => !value)}>
          {isEditing ? "Close editor" : `Edit ${config.label}`}
        </button>
      </div>
      <div className="admin-v2-detail-grid compact">
        {visibleFields.map((field) => (
          <DetailItem key={field} label={field.replace(/_/g, " ")} value={sourceRow[field]} />
        ))}
      </div>
      {children}
      {isEditing ? (
        <div className="admin-v2-merged-editor-panel">
          <div className="admin-v2-editor-field-map compact">
            <strong>Editable fields</strong>
            <div>
              {config.fields.map((field) => (
                <span key={field}><i aria-hidden="true">{getCompactLabelIcon(field)}</i>{field.replace(/_/g, " ")}</span>
              ))}
            </div>
          </div>
          <AdminStructuredDraftEditor fields={config.fields} draft={draft} onDraftChange={setDraft} choicesByField={editableChoices} />
          {localError ? <p className="admin-v2-field-error">{localError}</p> : null}
          <div className="admin-v2-actions inline">
            <button type="button" disabled={busyKey === sectionKey} onClick={save}>
              {busyKey === sectionKey ? "Saving..." : `Save ${config.label}`}
            </button>
            <button type="button" disabled={busyKey === sectionKey} onClick={() => setDraft(buildProfileDataDraft(detail, sectionKey))}>
              Reset form
            </button>
          </div>
        </div>
      ) : null}
    </AdminRecordSection>
  );
}

function AdminProfileInlineSectionEditor({ userId, detail, sectionKey, onSave, busyKey, editableChoices = {} }: {
  userId: string;
  detail: UserDetailData;
  sectionKey: ProfileDataSectionKey;
  onSave: (userId: string, section: ProfileDataSectionKey, values: Record<string, unknown>) => void;
  busyKey: ProfileDataSectionKey | null;
  editableChoices?: EditableChoiceMap;
}) {
  const config = profileDataSectionConfigs.find((item) => item.key === sectionKey) ?? profileDataSectionConfigs[0];
  const [draft, setDraft] = useState(() => buildProfileDataDraft(detail, sectionKey));
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(buildProfileDataDraft(detail, sectionKey));
    setLocalError(null);
  }, [detail, sectionKey]);

  function save() {
    try {
      const parsed = JSON.parse(draft) as Record<string, unknown>;
      setLocalError(null);
      onSave(userId, sectionKey, parsed);
    } catch {
      setLocalError("Section data is invalid. Check the fields and try again.");
    }
  }

  return (
    <details className="admin-v2-inline-section-editor">
      <summary>
        <span>
          <strong>Edit {config.label}</strong>
          <small>Dropdowns and guided fields. Saves only approved schema fields.</small>
        </span>
      </summary>
      <AdminStructuredDraftEditor fields={config.fields} draft={draft} onDraftChange={setDraft} choicesByField={editableChoices} />
      {localError ? <p className="admin-v2-field-error">{localError}</p> : null}
      <div className="admin-v2-actions inline">
        <button type="button" disabled={busyKey === sectionKey} onClick={save}>
          {busyKey === sectionKey ? "Saving..." : `Save ${config.label}`}
        </button>
        <button type="button" disabled={busyKey === sectionKey} onClick={() => setDraft(buildProfileDataDraft(detail, sectionKey))}>
          Reset form
        </button>
      </div>
    </details>
  );
}

function buildProfileDataDraft(detail: UserDetailData, sectionKey: ProfileDataSectionKey) {
  const config = profileDataSectionConfigs.find((item) => item.key === sectionKey) ?? profileDataSectionConfigs[0];
  const sourceRow = (detail[config.source] as AdminJsonRow | null) ?? {};
  const values = Object.fromEntries(config.fields.map((field) => [field, sourceRow[field] ?? defaultProfileEditValue(field)]));
  return JSON.stringify(values, null, 2);
}

function defaultProfileEditValue(field: string) {
  if (["notification_preferences", "privacy_preferences"].includes(field)) return {};
  if (field.endsWith("_preferences") || field.endsWith("_interests") || ["occupation", "interests", "dialects", "traditional_dance", "favorite_kurdish_food", "favorite_kurdish_music", "kurdish_values", "kurdish_heroes", "other_languages", "dealbreakers", "green_flags"].includes(field)) {
    return [];
  }
  if (["family_oriented", "verified_only", "online_only", "with_photos_only"].includes(field)) return false;
  if (["latitude", "longitude", "height_cm", "min_age", "max_age", "max_distance_km", "age_min", "age_max", "distance_km"].includes(field)) return null;
  return "";
}

function buildReportCategoryChoices(categories: ReportCategoryRow[], current: string): EditableChoiceOption[] {
  const choices = categories.filter((category) => category.slug && (category.active !== false || category.slug === current))
    .map((category) => ({ value: category.slug, label: category.label || toChoiceLabel(category.slug) }));
  if (current && !choices.some((choice) => choice.value === current)) {
    choices.push({ value: current, label: toChoiceLabel(current) });
  }
  return choices;
}

function AdminContentDataEditor({ targetType, targetId, row, onSave, busyKey, choicesByField }: {
  targetType: ContentDataTargetKey;
  targetId: string;
  row: AdminJsonRow;
  onSave: (targetType: ContentDataTargetKey, targetId: string, values: Record<string, unknown>) => void;
  busyKey: string | null;
  choicesByField?: EditableChoiceMap;
}) {
  const [draft, setDraft] = useState(() => buildContentDataDraft(targetType, row));
  const [localError, setLocalError] = useState<string | null>(null);
  const config = contentDataTargetConfigs[targetType];
  const currentBusyKey = `${targetType}:${targetId}`;

  useEffect(() => {
    setDraft(buildContentDataDraft(targetType, row));
    setLocalError(null);
  }, [targetType, targetId, row]);

  function save() {
    try {
      const parsed = JSON.parse(draft) as Record<string, unknown>;
      setLocalError(null);
      onSave(targetType, targetId, parsed);
    } catch {
      setLocalError("Content edit data is invalid. Check the stored values preview.");
    }
  }

  return (
    <AdminRecordSection title={`Edit ${config.label}`} className="admin-v2-content-editor">
      <p className="admin-v2-muted">
        Guided content update. Moderation status changes stay in the approve, hide, and reject actions.
      </p>
      <div className="admin-v2-editor-field-map">
        <strong>Editable {config.label.toLowerCase()} fields</strong>
        <div>
          {config.fields.map((field) => (
            <span key={field}><i aria-hidden="true">{getCompactLabelIcon(field)}</i>{field.replace(/_/g, " ")}</span>
          ))}
        </div>
      </div>
      <AdminStructuredDraftEditor fields={config.fields} draft={draft} onDraftChange={setDraft} choicesByField={choicesByField} />
      {localError ? <p className="admin-v2-field-error">{localError}</p> : null}
      <div className="admin-v2-actions inline">
        <button type="button" disabled={busyKey === currentBusyKey} onClick={save}>
          {busyKey === currentBusyKey ? "Saving..." : `Save ${config.label}`}
        </button>
        <button type="button" disabled={busyKey === currentBusyKey} onClick={() => setDraft(buildContentDataDraft(targetType, row))}>
          Reset form
        </button>
      </div>
      <details className="admin-v2-advanced-editor">
        <summary>
          <span>
            <strong>Stored values preview</strong>
            <small>For support review only. Main editing happens through the fields above.</small>
          </span>
        </summary>
        <div className="admin-v2-json-editor">
          <div>
            <strong>{config.label}</strong>
            <span>Read-only stored values with the same editable fields</span>
          </div>
          <textarea value={draft} readOnly spellCheck={false} />
        </div>
      </details>
    </AdminRecordSection>
  );
}

function buildContentDataDraft(targetType: ContentDataTargetKey, row: AdminJsonRow) {
  const config = contentDataTargetConfigs[targetType];
  const values = Object.fromEntries(config.fields.map((field) => [field, row[field] ?? defaultContentEditValue(field)]));
  return JSON.stringify(values, null, 2);
}

function defaultContentEditValue(field: string) {
  if (["hashtags", "tags", "subcategories"].includes(field)) return [];
  if (["is_anonymous", "is_best_answer", "is_primary", "face_required"].includes(field)) return false;
  if (["latitude", "longitude", "capacity", "sort_order", "rating"].includes(field)) return null;
  return "";
}

function DetailJsonSection({ title, row, children }: { title: string; row: AdminJsonRow | null; children?: ReactNode }) {
  if (!row) {
    return (
      <AdminRecordSection title={title} className="admin-v2-record-section">
        <p className="admin-v2-empty">No row visible for this section.</p>
        {children}
      </AdminRecordSection>
    );
  }

  const entries = Object.entries(row).filter(([key]) => !["user_id", "updated_at"].includes(key));
  return (
    <AdminRecordSection title={title} className="admin-v2-record-section">
      <div className="admin-v2-detail-grid">
        {entries.map(([key, value]) => <DetailItem key={key} label={key.replace(/_/g, " ")} value={value} />)}
      </div>
      {children}
    </AdminRecordSection>
  );
}

function DetailRowsSection({ title, rows, fields, moderation, editing, openAction }: {
  title: string;
  rows: AdminJsonRow[];
  fields: string[];
  openAction?: {
    label: string;
    idField?: string;
    onOpen: (id: string) => void;
  };
  moderation?: {
    targetType: ContentModerationTarget;
    actionBusyId: string | null;
    moderateContent: (targetType: ContentModerationTarget, targetId: string, nextStatus: ContentModerationStatus) => void;
    actions?: Array<{ label: string; status: ContentModerationStatus }>;
  };
  editing?: {
    targetType: ContentDataTargetKey;
    contentEditBusyKey: string | null;
    saveContentData: (targetType: ContentDataTargetKey, targetId: string, values: Record<string, unknown>) => void;
  };
}) {
  return (
    <AdminRecordSection title={title} className="admin-v2-record-section">
      {rows.length ? (
        <div className="admin-v2-detail-list">
          {rows.map((row, index) => {
            const rowId = stringValue(row.id);
            const openTargetId = openAction ? stringValue(row[openAction.idField ?? "id"]) : "";
            const moderationActions = moderation?.actions ?? [
              { label: "Approve", status: "approved" as const },
              { label: "Hide", status: "hidden" as const },
              { label: "Reject", status: "rejected" as const },
            ];
            return (
              <article className="admin-v2-record-row" key={rowId || `${title}-${index}`}>
                {fields.map((field) => (
                  <div key={field}>
                    <small>{field.replace(/_/g, " ")}</small>
                    <span>{formatDetailValue(row[field])}</span>
                  </div>
                ))}
                {openAction && openTargetId ? (
                  <div className="admin-v2-actions inline compact">
                    <button type="button" onClick={() => openAction.onOpen(openTargetId)}>{openAction.label}</button>
                  </div>
                ) : null}
                {moderation && rowId ? (
                  <div className="admin-v2-actions inline compact">
                    {moderationActions.map((action) => (
                      <button key={action.status} disabled={moderation.actionBusyId === rowId} onClick={() => moderation.moderateContent(moderation.targetType, rowId, action.status)}>{action.label}</button>
                    ))}
                  </div>
                ) : null}
                {editing && rowId ? (
                  <AdminContentDataEditor
                    targetType={editing.targetType}
                    targetId={rowId}
                    row={row}
                    onSave={editing.saveContentData}
                    busyKey={editing.contentEditBusyKey}
                  />
                ) : null}
              </article>
            );
          })}
        </div>
      ) : (
        <p className="admin-v2-empty">No visible rows for this section.</p>
      )}
    </AdminRecordSection>
  );
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function numberValue(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function formatDetailValue(value: unknown) {
  if (Array.isArray(value)) return value.length ? value.join(", ") : "No value";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return value.trim() || "No value";
  if (value == null) return "No value";
  return JSON.stringify(value);
}

function OpsStatus({ checks, client }: { checks: OpsCheck[]; client: AdminSupabaseClient }) {
  const [governance, setGovernance] = useState<DataGovernanceOverview | null>(null);
  const [deletionWorker, setDeletionWorker] = useState<AccountDeletionWorkerStatus | null>(null);
  const [governanceError, setGovernanceError] = useState<string | null>(null);
  const [isGovernanceLoading, setIsGovernanceLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setIsGovernanceLoading(true);
    void (async () => {
      try {
        const [governanceResult, workerResult] = await Promise.all([
          client.rpc("admin_data_governance_overview"),
          client.rpc("admin_account_deletion_worker_status"),
        ]);
        if (!active) return;
        if (governanceResult.error || workerResult.error) {
          setGovernanceError(governanceResult.error?.message || workerResult.error?.message || "Could not load data governance status.");
          setGovernance(null);
          setDeletionWorker(null);
        } else {
          setGovernance((governanceResult.data ?? null) as DataGovernanceOverview | null);
          setDeletionWorker((workerResult.data ?? null) as AccountDeletionWorkerStatus | null);
          setGovernanceError(null);
        }
      } catch (error) {
        if (active) {
          setGovernanceError(error instanceof Error ? error.message : "Could not load data governance status.");
          setGovernance(null);
          setDeletionWorker(null);
        }
      } finally {
        if (active) setIsGovernanceLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [client]);

  const visibleChecks = checks.length
    ? checks
    : [
        {
          title: "Supabase status",
          status: "Verify" as const,
          detail: "Sign in and refresh to load live Supabase ops checks.",
        },
      ];
  const readyCount = visibleChecks.filter((check) => check.status === "Available").length;
  const verifyCount = visibleChecks.filter((check) => check.status === "Verify").length;
  const unavailableCount = visibleChecks.filter((check) => check.status === "Unavailable").length;
  const actionChecks = visibleChecks.filter((check) => check.status !== "Available");
  const adminUseBoundary = unavailableCount > 0
    ? "Admin dashboard is usable for live review, but production launch still has deferred external setup."
    : verifyCount > 0
      ? "Admin dashboard is usable, but verify items must be reviewed before production signoff."
      : "Admin dashboard checks visible to this session are ready.";

  const workerStatus = governance?.worker?.status ?? "never_run";
  const workerTone = workerStatus === "healthy" ? "ready" : workerStatus === "never_run" ? "warning" : "critical";
  const workerLabel = workerStatus === "never_run" ? "Never run" : workerStatus === "attention" ? "Needs attention" : workerStatus === "failed" ? "Failed" : "Healthy";
  const formatTimestamp = (value?: string | null) => value ? new Date(value).toLocaleString() : "No run recorded";
  const deploymentReady = deletionWorker?.deploymentVerified === true;
  const scheduleReady = deletionWorker?.schedule?.configured === true && deletionWorker.schedule.active === true;
  const scheduleExpression = deletionWorker?.schedule?.expression;
  const scheduleLabel = scheduleExpression === "17 3 * * *" ? "Daily at 03:17 UTC" : scheduleExpression ? `${scheduleExpression} UTC` : "Configured interval";
  const awaitingScheduledRun = deploymentReady && scheduleReady && deletionWorker?.postActivationRunConfirmed !== true;
  const heartbeatOverdue = deletionWorker?.heartbeatStale === true || governance?.worker?.heartbeatStale === true;
  const displayedWorkerTone = heartbeatOverdue ? "critical" : awaitingScheduledRun ? "warning" : workerTone;
  const displayedWorkerLabel = heartbeatOverdue ? "Heartbeat overdue" : awaitingScheduledRun ? "First run pending" : workerLabel;
  const heartbeatDetail = heartbeatOverdue
    ? `No successful run within 36 hours. Last success: ${formatTimestamp(governance?.worker?.lastSucceededAt)}`
    : awaitingScheduledRun
      ? `Activation test passed. First automatic run is pending. ${scheduleLabel}.`
      : `Last successful run: ${formatTimestamp(governance?.worker?.lastSucceededAt)}`;

  return (
    <>
    <article className="admin-v2-card admin-v2-ops-card">
      <div className="admin-v2-card-head">
        <div>
          <h2><i aria-hidden="true">{getSectionIcon("ops-status")}</i>Production checklist</h2>
          <small>Live status only. Verify/unavailable items need external Supabase or native setup.</small>
        </div>
      </div>
      <div className="admin-v2-readiness-card">
        <div>
          <span>Admin use boundary</span>
          <strong>{adminUseBoundary}</strong>
          <p>Based only on live checks available to this admin session.</p>
        </div>
        <div className="admin-v2-readiness-grid">
          <div>
            <span>Available</span>
            <strong>{readyCount}</strong>
            <p>Queryable and connected.</p>
          </div>
          <div>
            <span>Verify</span>
            <strong>{verifyCount}</strong>
            <p>Needs review or setup validation.</p>
          </div>
          <div>
            <span>Unavailable</span>
            <strong>{unavailableCount}</strong>
            <p>Deferred external/native setup.</p>
          </div>
        </div>
        <div className="admin-v2-action-summary">
          <span>Needs action</span>
          {actionChecks.length ? (
            <ul>
              {actionChecks.slice(0, 5).map((check) => (
                <li key={check.title}>
                  <strong>{check.title}</strong>
                  <p>{check.detail}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p>No visible blocker in the current admin session.</p>
          )}
        </div>
      </div>
      <div className="admin-v2-table">
        {visibleChecks.map(({ title, status, detail }) => (
          <div className="admin-v2-row" key={title}>
            <span className="admin-v2-row-icon" aria-hidden="true">{getCompactLabelIcon(title)}</span>
            <div>
              <strong>{title}</strong>
              <span>{detail}</span>
            </div>
            <em className={`admin-v2-status-pill ${status === "Available" ? "ready" : status === "Unavailable" ? "critical" : "warning"}`}>{status}</em>
          </div>
        ))}
      </div>
    </article>
    <article className="admin-v2-card admin-v2-ops-card">
      <div className="admin-v2-card-head">
        <div>
          <h2><i aria-hidden="true">DG</i>Data governance</h2>
          <small>Live account deletion, personal data export, worker health, and retention approval status.</small>
        </div>
        <em className={`admin-v2-status-pill ${displayedWorkerTone}`}>{displayedWorkerLabel}</em>
      </div>
      {isGovernanceLoading ? (
        <p className="admin-v2-empty">Loading live data governance status...</p>
      ) : governanceError ? (
        <AdminNotice title="Data governance status unavailable" body={governanceError} tone="warning" />
      ) : (
        <>
          <div className="admin-v2-readiness-grid">
            <div>
              <span>Deletion requests</span>
              <strong>{governance?.deletions?.requested ?? 0}</strong>
              <p>{governance?.deletions?.due ?? 0} due, {governance?.deletions?.failed ?? 0} failed.</p>
            </div>
            <div>
              <span>Data exports (24h)</span>
              <strong>{governance?.exports?.completed24Hours ?? 0}</strong>
              <p>{governance?.exports?.failed24Hours ?? 0} failed.</p>
            </div>
            <div>
              <span>Retention drafts</span>
              <strong>{governance?.retention?.draft ?? 0}</strong>
              <p>{governance?.retention?.requiringLegalReview ?? 0} require legal review.</p>
            </div>
          </div>
          <div className="admin-v2-table">
            <div className="admin-v2-row">
              <span className="admin-v2-row-icon" aria-hidden="true">W</span>
              <div><strong>Deletion worker</strong><span>{deploymentReady ? `Disposable activation passed ${formatTimestamp(deletionWorker?.activation?.completedAt)}` : "Disposable end-to-end activation has not passed."}</span></div>
              <em className={`admin-v2-status-pill ${deploymentReady ? "ready" : "critical"}`}>{deploymentReady ? "Verified" : "Blocked"}</em>
            </div>
            <div className="admin-v2-row">
              <span className="admin-v2-row-icon" aria-hidden="true">S</span>
              <div><strong>Deletion schedule</strong><span>{scheduleReady ? `${scheduleLabel}.` : "Daily server-side schedule is not active."}</span></div>
              <em className={`admin-v2-status-pill ${scheduleReady ? "ready" : "critical"}`}>{scheduleReady ? "Active" : "Missing"}</em>
            </div>
            <div className="admin-v2-row">
              <span className="admin-v2-row-icon" aria-hidden="true">H</span>
              <div><strong>Worker heartbeat</strong><span>{heartbeatDetail}</span></div>
              <em className={`admin-v2-status-pill ${displayedWorkerTone}`}>{displayedWorkerLabel}</em>
            </div>
            <div className="admin-v2-row">
              <span className="admin-v2-row-icon" aria-hidden="true">Q</span>
              <div><strong>Queue health</strong><span>{governance?.deletions?.staleProcessing ?? 0} stale processing, {governance?.deletions?.legalHold ?? 0} legal hold.</span></div>
              <em className={`admin-v2-status-pill ${(governance?.deletions?.staleProcessing ?? 0) > 0 ? "critical" : "ready"}`}>{(governance?.deletions?.staleProcessing ?? 0) > 0 ? "Action" : "Clear"}</em>
            </div>
            <div className="admin-v2-row">
              <span className="admin-v2-row-icon" aria-hidden="true">R</span>
              <div><strong>Published retention policy</strong><span>Draft rules are operational guidance only until legal review is recorded.</span></div>
              <em className={`admin-v2-status-pill ${(governance?.retention?.active ?? 0) > 0 ? "ready" : "warning"}`}>{(governance?.retention?.active ?? 0) > 0 ? "Active" : "Pending"}</em>
            </div>
          </div>
        </>
      )}
    </article>
    </>
  );
}

function AdminNotice({ title, body, tone = "default" }: { title: string; body: string; tone?: "default" | "warning" }) {
  return (
    <section className={`admin-v2-notice ${tone}`}>
      <strong><i aria-hidden="true">{tone === "warning" ? "!" : "i"}</i>{title}</strong>
      <p>{body}</p>
    </section>
  );
}

function AdminStatusBanner({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <section className="admin-v2-status-banner" role="status" aria-live="polite">
      <div>
        <strong><i aria-hidden="true">{getSectionIcon("ops-status")}</i>Admin status</strong>
        <p>{message}</p>
      </div>
      <button type="button" onClick={onDismiss} aria-label="Dismiss admin status">Dismiss</button>
    </section>
  );
}

function AdminList({ title, empty, children }: { title: string; empty: string; children: ReactNode }) {
  const hasChildren = Array.isArray(children) ? children.length > 0 : Boolean(children);

  return (
    <article className="admin-list-card">
      <h2>{title}</h2>
      {hasChildren ? <ul>{children}</ul> : <p>{empty}</p>}
    </article>
  );
}
