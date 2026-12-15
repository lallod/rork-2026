"use client";

import { useCallback, useEffect, useState } from "react";
import type { getSupabaseClient } from "../../lib/supabase/client";

type Policy = { requires_payment: boolean; revision: number };
type Props = { client: ReturnType<typeof getSupabaseClient>; adminRole: string; adminUserId: string };

function isPolicy(value: unknown): value is Policy {
  const row = value as Partial<Policy> | null;
  return typeof row?.requires_payment === "boolean" && Number.isSafeInteger(row.revision) && Number(row.revision) > 0;
}

export default function ServiceListingBilling({ client, adminRole, adminUserId }: Props) {
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const canEdit = adminRole === "super_admin";

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const result = await client.rpc("service_listing_policy");
      if (result.error || !isPolicy(result.data)) throw new Error();
      setPolicy(result.data);
    } catch {
      setPolicy(null);
      setError("Listing policy unavailable. Check that this environment has the listing update and try again.");
    } finally { setBusy(false); }
  }, [client]);

  useEffect(() => { void load(); }, [load]);

  async function change() {
    if (!policy || busy || !canEdit) return;
    const required = !policy.requires_payment;
    if (!window.confirm(required
      ? "Require payment for new periods? Until a verified listing checkout is connected, new paid listings will stay unpublished. Existing periods keep their terms."
      : "Allow new listings and renewals for free? Moderation will still apply.")) return;
    setBusy(true);
    setError("");
    try {
      const identity = await client.auth.getUser();
      if (identity.error || identity.data.user?.id !== adminUserId) throw new Error();
      const result = await client.rpc("set_service_listing_payment", { p_required: required, p_revision: policy.revision });
      if (result.error || !isPolicy(result.data) || result.data.requires_payment !== required || result.data.revision !== policy.revision + 1) throw new Error();
      setPolicy(result.data);
    } catch {
      setPolicy(null);
      setError("Change could not be confirmed. Refresh to check the current policy.");
    } finally { setBusy(false); }
  }

  return <section className="admin-release-panel" aria-busy={busy}>
    <div className="admin-release-panel-head">
      <div><span>Services</span><h3>Service listing fees</h3></div>
      <strong role="status">{busy ? "Checking…" : !policy ? "Unavailable" : policy.requires_payment ? "Payment required" : "Free"}</strong>
    </div>
    <p>Applies to new listings and renewals. Existing periods keep their terms. Moderation and membership settings stay unchanged.</p>
    <p>Requiring payment holds new listings until a verified listing receipt is available. This switch does not connect checkout or charge users.</p>
    {error ? <div className="admin-release-alert danger" role="alert"><span>{error}</span></div> : null}
    <div className="admin-release-savebar">
      <button type="button" className="secondary" disabled={busy} onClick={() => void load()}>Refresh listing policy</button>
      {canEdit && policy ? <button type="button" disabled={busy} onClick={() => void change()}>
        {policy.requires_payment ? "Make listings free" : "Require payment"}
      </button> : null}
    </div>
  </section>;
}
