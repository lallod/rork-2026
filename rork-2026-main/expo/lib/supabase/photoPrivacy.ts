import { supabase } from "@/lib/supabase/client";
import { captureSupabaseAccount } from "@/lib/supabase/accountScope";
import { resolveProfilePhotoReferences } from "@/lib/supabase/profilePhotoMedia";

export type ProfilePhotoVisibilityMode = "visible" | "blur_until_match" | "blur_until_approved";

export type ProfilePhotoAccessRequestSummary = {
  id: string;
  requesterId: string;
  requesterName: string;
  requesterAvatar: string;
  status: "pending" | "approved";
  requestedAt: string;
};

export async function fetchMyProfilePhotoPrivacy(expectedUserId?: string) {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !sessionData.session?.user.id) throw sessionError ?? new Error("Not signed in");
  if (expectedUserId && sessionData.session.user.id !== expectedUserId) throw new Error("Not signed in");

  const { data, error } = await supabase
    .from("profile_photo_privacy_settings")
    .select("visibility_mode,protect_native_capture")
    .eq("user_id", sessionData.session.user.id)
    .maybeSingle();
  if (error) throw error;
  return {
    visibilityMode: (data?.visibility_mode ?? "visible") as ProfilePhotoVisibilityMode,
    protectNativeCapture: data?.protect_native_capture !== false,
  };
}

export async function setMyProfilePhotoVisibility(visibilityMode: ProfilePhotoVisibilityMode, expectedUserId: string) {
  const account = await captureSupabaseAccount(expectedUserId);
  try {
    account.assertCurrent();
    const { data, error } = await supabase.rpc("set_my_profile_photo_visibility", {
      visibility_mode_value: visibilityMode,
    }).setHeader("Authorization", `Bearer ${account.accessToken}`);
    if (error) throw new Error(error.message);
    account.assertCurrent();
    return data;
  } finally {
    account.dispose();
  }
}

export async function requestProfilePhotoAccess(ownerId: string) {
  const { data, error } = await supabase.rpc("request_profile_photo_access", {
    owner_user_id: ownerId,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function respondToProfilePhotoAccess(requestId: string, approve: boolean) {
  const { data, error } = await supabase.rpc("respond_profile_photo_access", {
    request_id_value: requestId,
    approve,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function revokeProfilePhotoAccess(viewerId: string) {
  const { data, error } = await supabase.rpc("revoke_profile_photo_access", {
    viewer_user_id: viewerId,
  });
  if (error) throw new Error(error.message);
  return data === true;
}

export async function fetchMyProfilePhotoAccessRequests(): Promise<ProfilePhotoAccessRequestSummary[]> {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  const ownerId = sessionData.session?.user.id;
  if (sessionError || !ownerId) throw sessionError ?? new Error("Not signed in");

  const { data: requestRows, error: requestError } = await supabase
    .from("photo_access_requests")
    .select("id,requester_id,status,requested_at")
    .eq("owner_id", ownerId)
    .in("status", ["pending", "approved"])
    .order("requested_at", { ascending: false });
  if (requestError) throw requestError;

  const requesterIds = [...new Set((requestRows ?? []).map((row) => row.requester_id).filter(Boolean))];
  if (requesterIds.length === 0) return [];

  const [profilesResult, photosResult] = await Promise.all([
    supabase.from("profiles").select("user_id,display_name").in("user_id", requesterIds),
    supabase
      .from("profile_photos")
      .select("id,user_id,storage_path,external_url,is_primary,sort_order")
      .in("user_id", requesterIds)
      .eq("status", "approved")
      .is("deleted_at", null)
      .order("is_primary", { ascending: false })
      .order("sort_order"),
  ]);
  if (profilesResult.error) throw profilesResult.error;
  if (photosResult.error) throw photosResult.error;

  const profileNames = new Map((profilesResult.data ?? []).map((profile) => [profile.user_id, profile.display_name ?? "Member"]));
  const primaryPhotos = new Map<string, (typeof photosResult.data)[number]>();
  for (const photo of photosResult.data ?? []) {
    if (!primaryPhotos.has(photo.user_id)) primaryPhotos.set(photo.user_id, photo);
  }
  const photoRows = requesterIds.map((requesterId) => primaryPhotos.get(requesterId)).filter((photo): photo is NonNullable<typeof photo> => Boolean(photo));
  const resolvedPhotos = await resolveProfilePhotoReferences(photoRows, "avatar");
  const avatars = new Map(photoRows.map((photo, index) => [photo.user_id, resolvedPhotos[index]?.url ?? ""]));

  return (requestRows ?? []).map((request) => ({
    id: request.id,
    requesterId: request.requester_id,
    requesterName: profileNames.get(request.requester_id) ?? "Member",
    requesterAvatar: avatars.get(request.requester_id) ?? "",
    status: request.status as "pending" | "approved",
    requestedAt: request.requested_at,
  }));
}
