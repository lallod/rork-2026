import { apiClient } from "@/lib/api/client";
import { isSupabaseAuthEnabled, supabase } from "@/lib/supabase/client";
import { purchaseNativeMembership, restoreNativeMembership, type NativeMembershipProduct } from "@/lib/payments/nativePurchases";
import { hasConfiguredPaymentProvider } from "@/lib/payments/config";
import { requireMembershipAccount } from "@/lib/payments/account";
import { hasActivePaidMembership } from "@/lib/social/datingLimits";

export type MembershipPlan = "free" | "premium" | "gold";
export type MembershipStatus = "inactive" | "active" | "restored" | "cancelled";

export interface LiveMembership {
  id: string;
  userId: string;
  plan: MembershipPlan;
  status: MembershipStatus;
  renewsAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LiveMembershipPlan {
  slug: string;
  name: string;
  description?: string;
  priceLabel?: string;
  features: string[];
  limits: Record<string, unknown>;
}

export interface LivePaymentReceipt {
  id: string;
  receiptNumber: string;
  documentType: "payment_record" | "refund_record" | "order_confirmation" | "payout_statement";
  provider: string;
  productId?: string;
  status: "issued" | "void" | "refunded";
  amountCents?: number;
  currency?: string;
  externalReceiptUrl?: string;
  issuedAt: string;
}

interface LiveMembershipResponse {
  membership: LiveMembership;
}

function validateMembership(payload: LiveMembershipResponse): LiveMembership {
  if (!payload.membership?.id) {
    throw new Error("Invalid membership payload");
  }

  return payload.membership;
}

function freeMembership(userId: string): LiveMembership {
  const now = new Date().toISOString();
  return {
    id: userId,
    userId,
    plan: "free",
    status: "inactive",
    createdAt: now,
    updatedAt: now,
  };
}

function mapSupabaseMembership(row: {
  user_id: string;
  tier: string | null;
  status: string | null;
  current_period_end: string | null;
  updated_at: string | null;
}): LiveMembership {
  const now = new Date().toISOString();
  const plan = row.tier === "premium" || row.tier === "gold" ? row.tier : "free";
  const status = row.status === "active" || row.status === "restored" || row.status === "cancelled" ? row.status : "inactive";
  return {
    id: row.user_id,
    userId: row.user_id,
    plan,
    status,
    renewsAt: row.current_period_end ?? undefined,
    createdAt: row.updated_at ?? now,
    updatedAt: row.updated_at ?? now,
  };
}

function membershipIsServerActive(membership: LiveMembership, expectedPlan: Exclude<MembershipPlan, "free">) {
  return membership.plan === expectedPlan && hasActivePaidMembership(membership);
}

async function waitForServerMembership(userId: string, expectedPlan: Exclude<MembershipPlan, "free">) {
  const attempts = 13;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 5_000));
    const membership = await fetchLiveMembership(userId);
    if (membershipIsServerActive(membership, expectedPlan)) return membership;
  }

  throw new Error("The store accepted the purchase, but server verification is still pending. Your purchase is safe; reopen Premium or use Restore Purchase shortly.");
}

export async function fetchLiveMembershipPlans(): Promise<LiveMembershipPlan[]> {
  if (isSupabaseAuthEnabled()) {
    const { data, error } = await supabase
      .from("membership_plans")
      .select("slug,name,description,price_label,features,limits")
      .eq("active", true)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true });
    if (error) throw error;
    return ((data ?? []) as Array<{
      slug: string | null;
      name: string | null;
      description: string | null;
      price_label: string | null;
      features: string[] | null;
      limits: Record<string, unknown> | null;
    }>)
      .map((row) => ({
        slug: row.slug?.trim() ?? "",
        name: row.name?.trim() ?? "",
        description: row.description?.trim() || undefined,
        priceLabel: row.price_label?.trim() || undefined,
        features: Array.isArray(row.features) ? row.features.filter((item) => item.trim()) : [],
        limits: row.limits ?? {},
      }))
      .filter((plan) => Boolean(plan.slug && plan.name));
  }

  return [
    {
      slug: "free",
      name: "Free",
      description: "Core community, dating, services, and events access.",
      priceLabel: "Free",
      features: ["Create profile", "Browse feed", "Basic dating filters"],
      limits: {},
    },
  ];
}

export async function fetchLiveMembership(userId: string): Promise<LiveMembership> {
  if (isSupabaseAuthEnabled()) {
    const targetUserId = await requireMembershipAccount(userId);
    const { data, error } = await supabase
      .from("memberships")
      .select("user_id,tier,status,current_period_end,updated_at")
      .eq("user_id", targetUserId)
      .maybeSingle();
    if (error) throw error;
    await requireMembershipAccount(userId);
    return data ? mapSupabaseMembership(data) : freeMembership(targetUserId);
  }

  const payload = await apiClient.get<LiveMembershipResponse>("/api/membership");
  return validateMembership(payload);
}

export async function fetchLivePaymentReceipts(userId: string): Promise<LivePaymentReceipt[]> {
  if (!isSupabaseAuthEnabled()) return [];

  const targetUserId = await requireMembershipAccount(userId);
  const { data, error } = await supabase
    .from("payment_receipts")
    .select("id,receipt_number,document_type,provider,product_id,status,amount_cents,currency,external_receipt_url,issued_at")
    .eq("user_id", targetUserId)
    .order("issued_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  await requireMembershipAccount(userId);

  return (data ?? []).map((row) => ({
    id: row.id,
    receiptNumber: row.receipt_number,
    documentType: row.document_type as LivePaymentReceipt["documentType"],
    provider: row.provider,
    productId: row.product_id ?? undefined,
    status: row.status as LivePaymentReceipt["status"],
    amountCents: row.amount_cents ?? undefined,
    currency: row.currency ?? undefined,
    externalReceiptUrl: row.external_receipt_url ?? undefined,
    issuedAt: row.issued_at,
  }));
}

export async function checkoutLiveMembership(selection: NativeMembershipProduct, userId: string): Promise<LiveMembership> {
  if (!isSupabaseAuthEnabled() || !hasConfiguredPaymentProvider()) {
    throw new Error("Apple/Google purchases are not configured for this build.");
  }
  const purchase = await purchaseNativeMembership(selection, userId);
  return waitForServerMembership(userId, purchase.plan);
}

export async function restoreLiveMembership(userId: string): Promise<LiveMembership> {
  if (isSupabaseAuthEnabled()) {
    const purchase = await restoreNativeMembership(userId);
    return waitForServerMembership(userId, purchase.plan);
  }

  const payload = await apiClient.post<LiveMembershipResponse>("/api/membership/restore", {});
  return validateMembership(payload);
}
