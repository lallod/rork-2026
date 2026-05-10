import { apiClient } from "@/lib/api/client";

export interface CreatePostPayload {
  content: string;
  tags: string[];
  visibility: string;
  mood: string | null;
  media?: string[];
  location?: string | null;
}

export interface SendMessagePayload {
  recipientId: string;
  text: string;
  sharedServiceId?: string;
}

interface CreatePostResponse {
  postId: string;
}

interface SendMessageResponse {
  messageId: string;
}

export async function createLivePost(payload: CreatePostPayload): Promise<string> {
  const response = await apiClient.post<CreatePostResponse>("/api/posts", payload);
  if (!response.postId) {
    throw new Error("Invalid create post payload");
  }

  return response.postId;
}

export async function sendLiveMessage(payload: SendMessagePayload): Promise<string> {
  const response = await apiClient.post<SendMessageResponse>("/api/messages", payload);
  if (!response.messageId) {
    throw new Error("Invalid send message payload");
  }

  return response.messageId;
}
