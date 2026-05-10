import { apiClient } from "@/lib/api/client";

export interface CreateReportPayload {
  entityType: string;
  entityId: string;
  reason: string;
  reporterId?: string;
}

interface CreateReportResponse {
  data?: {
    id: string;
  };
}

export async function createLiveReport(payload: CreateReportPayload): Promise<string> {
  const response = await apiClient.post<CreateReportResponse>("/api/reports", payload);
  const reportId = response.data?.id;

  if (!reportId) {
    throw new Error("Invalid create report payload");
  }

  return reportId;
}
