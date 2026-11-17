import { apiClient } from "@/lib/api/client";
import { isSupabaseAuthEnabled, supabase } from "@/lib/supabase/client";
import { rawSyntheticActivityId } from "@/lib/api/syntheticActivity";
import { withPublicationAccount } from "./publicationAccount";

export interface CreateReportPayload {
  clientActionId?: string;
  entityType: string;
  entityId: string;
  reason: string;
  details?: string;
  category?: string;
  severity?: string;
  reporterId?: string;
  evidenceMediaAssetIds?: string[];
  isSyntheticTarget?: boolean;
}

interface CreateReportResponse {
  data?: {
    id: string;
  };
}

export interface LiveReportCategory {
  slug: string;
  label: string;
  severity: "low" | "medium" | "high" | "critical" | string;
}

const DEFAULT_REPORT_CATEGORIES: LiveReportCategory[] = [
  { slug: "fake_profile", label: "Fake profile / impersonation", severity: "medium" },
  { slug: "harassment", label: "Harassment", severity: "high" },
  { slug: "scam", label: "Scam / money request", severity: "high" },
  { slug: "underage", label: "Underage", severity: "critical" },
  { slug: "hate_or_discrimination", label: "Hate or discrimination", severity: "high" },
  { slug: "sexual_content", label: "Sexual content", severity: "high" },
  { slug: "threats_or_violence", label: "Threats or violence", severity: "critical" },
  { slug: "spam", label: "Spam", severity: "low" },
  { slug: "inappropriate_content", label: "Inappropriate content", severity: "medium" },
  { slug: "other", label: "Other", severity: "medium" },
];

export function getDefaultReportCategories() {
  return DEFAULT_REPORT_CATEGORIES;
}

function categoryFromReason(reason: string) {
  return DEFAULT_REPORT_CATEGORIES.find((category) => category.label === reason)?.slug ?? "other";
}

function severityFromCategory(category: string) {
  return DEFAULT_REPORT_CATEGORIES.find((item) => item.slug === category)?.severity ?? "medium";
}

export async function fetchLiveReportCategories(): Promise<LiveReportCategory[]> {
  if (!isSupabaseAuthEnabled()) {
    return DEFAULT_REPORT_CATEGORIES;
  }

  const { data, error } = await supabase
    .from("report_categories")
    .select("slug,label,severity")
    .eq("active", true)
    .order("sort_order", { ascending: true })
    .order("label", { ascending: true });

  if (error) throw error;

  const categories = ((data ?? []) as LiveReportCategory[])
    .map((category) => ({
      slug: category.slug?.trim(),
      label: category.label?.trim(),
      severity: category.severity?.trim() || "medium",
    }))
    .filter((category): category is LiveReportCategory => Boolean(category.slug && category.label));
  return categories.length > 0 ? categories : DEFAULT_REPORT_CATEGORIES;
}

export async function createLiveReport(payload: CreateReportPayload, expectedUserId?: string): Promise<string> {
  if (isSupabaseAuthEnabled()) {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user?.id) {
      throw new Error(authError?.message ?? "Sign in before reporting content.");
    }
    if (expectedUserId && authData.user.id !== expectedUserId) throw new Error("Not signed in");

    return withPublicationAccount(authData.user.id, async (account) => {
      const category = payload.category?.trim() || categoryFromReason(payload.reason);
      const severity = payload.severity?.trim() || severityFromCategory(category);
      const normalizedEntityId = rawSyntheticActivityId(payload.entityId) ?? payload.entityId;
      const report = {
        reporter_id: account.userId,
        target_user_id: payload.entityType === "profile" && !payload.isSyntheticTarget ? normalizedEntityId : null,
        target_type: payload.entityType,
        target_id: normalizedEntityId,
        category,
        reason: payload.reason,
        details: payload.details?.trim() || null,
        evidence_media_asset_ids: payload.evidenceMediaAssetIds ?? [],
        severity,
      };
      if (payload.clientActionId !== undefined) {
        const id = payload.clientActionId;
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
          throw new Error("Invalid create report payload");
        }
        const expected = { id, ...report };
        const columns = Object.keys(expected).join(",");
        const confirm = (row: unknown) => {
          if (!row || typeof row !== "object" || Object.entries(expected).some(([key, value]) =>
            JSON.stringify((row as Record<string, unknown>)[key]) !== JSON.stringify(value))) {
            throw new Error("Could not confirm report");
          }
          return id;
        };
        const findExisting = async () => {
          account.assertCurrent();
          const { data, error } = await account.client.from("reports").select(columns)
            .eq("id", id).eq("reporter_id", account.userId).maybeSingle();
          account.assertCurrent();
          if (error) throw error;
          return data === null ? null : confirm(data);
        };
        // Only an explicit user retry reaches this path. The same primary key prevents a second report.
        const existing = await findExisting();
        if (existing) return existing;
        account.assertCurrent();
        const { data, error } = await account.client.from("reports").insert(expected).select(columns).single();
        account.assertCurrent();
        if (!error) return confirm(data);
        const confirmed = await findExisting();
        if (confirmed) return confirmed;
        throw new Error("Could not confirm report");
      }
      account.assertCurrent();
      const { data, error } = await account.client
        .from("reports")
        .insert(report)
        .select("id")
        .single();
      account.assertCurrent();

      if (error) {
        throw new Error(`Could not save report: ${error.message}`);
      }
      if (!data?.id) {
        throw new Error("Invalid create report payload");
      }
      return data.id;
    });
  }

  const { reporterId: _reporterId, clientActionId: _clientActionId, ...requestPayload } = payload;
  const response = await apiClient.post<CreateReportResponse>("/api/reports", requestPayload);
  const reportId = response.data?.id;

  if (!reportId) {
    throw new Error("Invalid create report payload");
  }

  return reportId;
}
