import { captureApiAuthScope, requestJson } from "@/lib/api/client";
import { isSupabaseAuthEnabled, supabase } from "@/lib/supabase/client";
import { requirePushAccount } from "@/lib/notifications/pushAccount";

type PushDevicePayload = {
  token: string;
  platform?: string;
  deviceName?: string;
  installationId?: string;
  appVersion?: string;
  projectId?: string;
  permissionStatus?: "granted" | "provisional" | "denied" | "unknown";
};

type PushDeviceResponse = {
  data?: {
    tokenPreview?: string;
    updatedAt?: string;
  };
};

type RemovePushDeviceResponse = {
  data?: {
    removed?: boolean;
  };
};

export async function capturePushApiAccount(expectedUserId: string) {
  const scope = await captureApiAuthScope();
  const assertCurrent = () => {
    if (!expectedUserId || !scope.token || !scope.isCurrent()) {
      throw new Error("You must be signed in to register push notifications");
    }
  };
  assertCurrent();
  const headers = { Authorization: `Bearer ${scope.token}` };
  const authenticated = await requestJson<{ user?: { id?: string } }>("/api/auth/me", { headers });
  assertCurrent();
  if (authenticated.user?.id !== expectedUserId) throw new Error("You must be signed in to register push notifications");
  return { headers, assertCurrent };
}

export async function registerLivePushDevice(payload: PushDevicePayload, expectedUserId: string) {
  if (isSupabaseAuthEnabled()) {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !expectedUserId || authData.user?.id !== expectedUserId) throw new Error("You must be signed in to register push notifications");
    const accessToken = await requirePushAccount(expectedUserId);
    const { data, error } = await supabase.rpc("register_push_device", {
      push_token: payload.token,
      push_platform: payload.platform ?? null,
      push_installation_id: payload.installationId ?? null,
      push_device_name: payload.deviceName ?? null,
      push_app_version: payload.appVersion ?? null,
      push_project_id: payload.projectId ?? null,
      push_permission_status: payload.permissionStatus ?? "granted",
    }).setHeader("Authorization", `Bearer ${accessToken}`);
    if (error) throw error;
    await requirePushAccount(expectedUserId);
    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.updated_at) throw new Error("Invalid push device registration response");
    return {
      tokenPreview: row.token_preview,
      updatedAt: row.updated_at,
    };
  }

  const account = await capturePushApiAccount(expectedUserId);
  account.assertCurrent();
  const response = await requestJson<PushDeviceResponse>("/api/push/devices", {
    method: "POST", headers: account.headers, body: JSON.stringify(payload),
  });
  account.assertCurrent();
  if (!response.data?.updatedAt) {
    throw new Error("Invalid push device response");
  }

  return response.data;
}

export async function removeLivePushDevice(token: string | undefined, installationId: string | undefined, expectedUserId: string) {
  if (isSupabaseAuthEnabled()) {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !expectedUserId || authData.user?.id !== expectedUserId) throw new Error("You must be signed in to remove push notifications");
    const accessToken = await requirePushAccount(expectedUserId);
    const { data, error } = await supabase.rpc("disable_push_device", {
      push_token: token ?? null,
      push_installation_id: installationId ?? null,
    }).setHeader("Authorization", `Bearer ${accessToken}`);
    if (error) throw error;
    await requirePushAccount(expectedUserId);
    return Boolean(data);
  }

  const account = await capturePushApiAccount(expectedUserId);
  account.assertCurrent();
  const response = await requestJson<RemovePushDeviceResponse>("/api/push/devices/remove", {
    method: "POST", headers: account.headers, body: JSON.stringify({ token, installationId }),
  });
  account.assertCurrent();
  if (typeof response.data?.removed !== "boolean") throw new Error("Invalid push device response");
  return response.data.removed;
}
