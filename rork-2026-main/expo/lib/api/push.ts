import { apiClient } from "@/lib/api/client";

type PushDevicePayload = {
  token: string;
  platform?: string;
  deviceName?: string;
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

export async function registerLivePushDevice(payload: PushDevicePayload) {
  const response = await apiClient.post<PushDeviceResponse>("/api/push/devices", payload);
  if (!response.data?.updatedAt) {
    throw new Error("Invalid push device response");
  }

  return response.data;
}

export async function removeLivePushDevice(token: string) {
  const response = await apiClient.post<RemovePushDeviceResponse>("/api/push/devices/remove", { token });
  return Boolean(response.data?.removed);
}
