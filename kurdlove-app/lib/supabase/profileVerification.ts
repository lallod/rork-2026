import type { SupabaseClient } from "@supabase/supabase-js";
import { imageReferenceToBlob } from "@/lib/media/uploadMedia";
import { uploadMediaAsset } from "@/lib/media/storage";
import { findResumableMediaObject } from "@/lib/media/resumableMediaAsset";
import { createAccountSupabaseClient } from "@/lib/supabase/client";
import { captureSupabaseAccount } from "@/lib/supabase/accountScope";
import {
  clearVerificationAttempt, createVerificationAttempt, readVerificationAttempt, verificationAttemptPath, verificationAttemptScope,
  assertVerificationRecoveryActive, InvalidVerificationAttemptError, UnprovenVerificationAttemptError,
} from "@/lib/supabase/verificationAttempt";

export type ProfileVerificationStatus = "unverified" | "pending" | "approved" | "rejected" | "hidden" | "deleted";
export type ProfileVerificationSummary = {
  id: string;
  status: ProfileVerificationStatus;
  rejectionReason: string | null;
  submittedAt: string;
};
const submissions = new Map<string, Promise<ProfileVerificationSummary>>();
const fields = "id, status, rejection_reason, submitted_at";
const safeMessages = {
  selfieMessage: "Choose a clear selfie before submitting verification.",
  restoreMessage: "Could not restore verification attempt",
  checkMessage: "Could not check verification request",
  statusMessage: "Verification was sent. Retry to finish updating its status.",
};

function summary(data: { id: string; status: ProfileVerificationStatus; rejection_reason?: string | null; submitted_at: string }): ProfileVerificationSummary {
  if (!data?.id || !data.submitted_at
    || !["pending", "approved", "rejected", "hidden", "deleted"].includes(data.status)) {
    throw new Error("Could not check verification request");
  }
  return { id: data.id, status: data.status, rejectionReason: data.rejection_reason ?? null, submittedAt: data.submitted_at };
}

async function readRequest(client: SupabaseClient, userId: string, requestId?: string) {
  let query = client.from("profile_verifications").select(fields).eq("user_id", userId);
  query = requestId ? query.eq("id", requestId) : query.is("deleted_at", null).order("submitted_at", { ascending: false }).limit(1);
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error("Could not check verification request");
  return data ? summary(data) : null;
}

function restoreAttempt(client: SupabaseClient, userId: string, assertCurrent: () => void) {
  return readVerificationAttempt(userId, async attempt => {
    assertCurrent();
    const { data: request, error: requestError } = await client.from("profile_verifications")
      .select("id, user_id, selfie_media_asset_id").eq("user_id", userId).eq("id", attempt.requestId).maybeSingle();
    assertCurrent();
    if (requestError) throw new Error("Could not check verification request");
    if (request) return request.id === attempt.requestId && request.user_id === userId
      && request.selfie_media_asset_id === attempt.mediaAssetId;
    const path = verificationAttemptPath(attempt);
    const { data: asset, error: assetError } = await client.from("media_assets")
      .select("id, owner_id, bucket, storage_path").eq("id", attempt.mediaAssetId).maybeSingle();
    assertCurrent();
    if (assetError) throw new Error("Could not check verification request");
    if (asset) return asset.id === attempt.mediaAssetId && asset.owner_id === userId
      && asset.bucket === "verification-media" && asset.storage_path === path;
    const object = await findResumableMediaObject(client, "verification-media", path);
    assertCurrent();
    return Boolean(object);
  });
}

export async function fetchSupabaseProfileVerification(userId: string): Promise<ProfileVerificationSummary | null> {
  const account = await captureSupabaseAccount(userId);
  try {
    const result = await readRequest(createAccountSupabaseClient(account.accessToken), userId);
    account.assertCurrent();
    return result;
  } finally {
    account.dispose();
  }
}

export async function fetchVerificationResumeState(userId: string): Promise<{ canResume: boolean; needsHelp?: boolean; helpReason?: "unreadable" }> {
  const account = await captureSupabaseAccount(userId);
  try {
    const client = createAccountSupabaseClient(account.accessToken);
    const attempt = await restoreAttempt(client, userId, account.assertCurrent);
    account.assertCurrent();
    if (!attempt) {
      const latest = await readRequest(client, userId);
      account.assertCurrent();
      if (latest?.status !== "pending") return { canResume: false };
      const { data: profile, error } = await client.from("profiles")
        .select("verification_status, verified_at").eq("user_id", userId).single();
      account.assertCurrent();
      if (error || !profile) throw new Error("Could not check verification request");
      return { canResume: !profile.verified_at && !["pending", "verified"].includes(profile.verification_status) };
    }
    const request = await readRequest(client, userId, attempt.requestId);
    account.assertCurrent();
    if (request) return { canResume: true };
    const uploaded = await findResumableMediaObject(client, "verification-media", verificationAttemptPath(attempt));
    account.assertCurrent();
    return { canResume: Boolean(uploaded) };
  } catch (error) {
    account.assertCurrent();
    assertVerificationRecoveryActive(userId);
    if (error instanceof InvalidVerificationAttemptError) return { canResume: false, needsHelp: true, helpReason: "unreadable" };
    if (error instanceof UnprovenVerificationAttemptError) return { canResume: false, needsHelp: true };
    throw error;
  } finally {
    account.dispose();
  }
}

async function submitVerification(userId: string, selfieUri?: string) {
  const captured = await captureSupabaseAccount(userId);
  const account = { ...captured, assertCurrent: () => {
    captured.assertCurrent();
    assertVerificationRecoveryActive(userId);
  } };
  try {
    const client = createAccountSupabaseClient(account.accessToken);
    let attempt = await restoreAttempt(client, userId, account.assertCurrent);
    account.assertCurrent();
    let verification = attempt ? await readRequest(client, userId, attempt.requestId) : null;
    account.assertCurrent();
    if (!verification && !attempt) {
      const latest = await readRequest(client, userId);
      account.assertCurrent();
      if (latest?.status === "pending" || latest?.status === "approved") verification = latest;
    }
    if (!verification) {
      if (!attempt) {
        if (!selfieUri) throw new Error("Choose a clear selfie before submitting verification.");
        attempt = await createVerificationAttempt(userId);
        account.assertCurrent();
      }
      const uploaded = await uploadMediaAsset({
        ownerId: userId, bucket: "verification-media", path: verificationAttemptPath(attempt), status: "pending",
        blob: async () => {
          if (!selfieUri) throw new Error("Choose a clear selfie before submitting verification.");
          return imageReferenceToBlob(selfieUri);
        },
        errorLabel: "Could not save verification media metadata",
        resume: { assetId: attempt.mediaAssetId, client, assertCurrent: account.assertCurrent },
      });
      account.assertCurrent();
      try {
        const { data, error } = await client.from("profile_verifications").insert({
          id: attempt.requestId, user_id: userId, selfie_media_asset_id: uploaded.id, status: "pending",
        }).select(fields).single();
        account.assertCurrent();
        if (error) throw error;
        if (data?.id !== attempt.requestId) throw new Error("Could not check verification request");
        verification = summary(data);
      } catch {
        account.assertCurrent();
        verification = await readRequest(client, userId, attempt.requestId);
        account.assertCurrent();
        if (!verification) throw new Error("Could not send verification request. Try again to resume safely.");
      }
    }

    if (verification.status === "pending") {
      const { data: profile, error: profileReadError } = await client.from("profiles")
        .select("verification_status, verified_at").eq("user_id", userId).single();
      account.assertCurrent();
      if (profileReadError || !profile) throw new Error("Verification was sent. Retry to finish updating its status.");
      if (profile.verification_status !== "verified" && !profile.verified_at && profile.verification_status !== "pending") {
        // Preserve a concurrently approved profile; never reset verified_at from the client.
        const { data: updated, error } = await client.from("profiles").update({ verification_status: "pending" })
          .eq("user_id", userId).eq("verification_status", profile.verification_status).is("verified_at", null)
          .select("user_id").maybeSingle();
        account.assertCurrent();
        if (error || updated?.user_id !== userId) throw new Error("Verification was sent. Retry to finish updating its status.");
      }
    }
    account.assertCurrent();
    if (attempt) await clearVerificationAttempt(attempt).catch(() => undefined);
    account.assertCurrent();
    return verification;
  } catch (error) {
    account.assertCurrent();
    if (error instanceof Error && Object.values(safeMessages).includes(error.message)) throw error;
    throw new Error("Could not send verification request. Try again to resume safely.");
  } finally {
    account.dispose();
  }
}

export function submitSupabaseProfileVerification(userId: string, selfieUri?: string) {
  const scope = verificationAttemptScope(userId);
  const pending = submissions.get(scope);
  if (pending) return pending;
  const operation = submitVerification(userId, selfieUri).finally(() => {
    if (submissions.get(scope) === operation) submissions.delete(scope);
  });
  submissions.set(scope, operation);
  return operation;
}
