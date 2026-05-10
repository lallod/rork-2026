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

export interface LivePostComment {
  id: string;
  postId: string;
  authorId: string;
  body: string;
  likes: number;
  createdAt: string;
  author?: {
    id: string;
    name: string;
    avatar: string;
  };
}

interface CreatePostResponse {
  postId: string;
}

interface SendMessageResponse {
  messageId: string;
}

interface PostCommentsResponse {
  data: LivePostComment[];
}

interface CreatePostCommentResponse {
  data: LivePostComment;
}

interface LikePostResponse {
  data?: {
    postId: string;
    liked: boolean;
    actorId: string;
  };
}

interface SaveEntityResponse {
  data?: {
    id: string;
    entityType: string;
    entityId: string;
    removed?: boolean;
  };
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

export async function fetchLivePostComments(postId: string): Promise<LivePostComment[]> {
  const response = await apiClient.get<PostCommentsResponse>(`/api/feed/${encodeURIComponent(postId)}/comments`);
  if (!Array.isArray(response.data)) {
    throw new Error("Invalid post comments payload");
  }

  return response.data;
}

export async function createLivePostComment(postId: string, body: string): Promise<LivePostComment> {
  const response = await apiClient.post<CreatePostCommentResponse>(`/api/feed/${encodeURIComponent(postId)}/comments`, { body });
  if (!response.data?.id) {
    throw new Error("Invalid create post comment payload");
  }

  return response.data;
}

export async function likeLivePost(postId: string, userId: string): Promise<boolean> {
  const response = await apiClient.post<LikePostResponse>(`/api/feed/${encodeURIComponent(postId)}/like`, { userId });
  if (!response.data?.postId) {
    throw new Error("Invalid like post payload");
  }

  return Boolean(response.data.liked);
}

export async function toggleLiveSavedItem(entityType: string, entityId: string, userId: string): Promise<boolean> {
  const response = await apiClient.post<SaveEntityResponse>("/api/saved", { entityType, entityId, userId });
  if (!response.data?.entityId) {
    throw new Error("Invalid saved item payload");
  }

  return !response.data.removed;
}
