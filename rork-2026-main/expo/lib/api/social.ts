import { apiClient, withApiQuery } from "@/lib/api/client";
import { UserProfile } from "@/mocks/users";
import { Conversation } from "@/mocks/conversations";

export interface CreatePostPayload {
  content: string;
  tags: string[];
  visibility: string;
  mood: string | null;
  userId: string;
  media?: string[];
  location?: string | null;
}

export interface FeedQueryParams {
  userId?: string;
  authorId?: string;
  city?: string;
  country?: string;
  query?: string;
  tag?: string;
  likedOnly?: boolean;
  limit?: number;
  offset?: number;
}

export interface SendMessagePayload {
  recipientId: string;
  text: string;
  sharedServiceId?: string;
  sharedServiceName?: string;
  sharedServiceImage?: string;
  sharedEventId?: string;
  sharedEventName?: string;
  sharedEventImage?: string;
  sharedProfileId?: string;
  sharedProfileName?: string;
  sharedProfileImage?: string;
  sharedPostId?: string;
  sharedPostName?: string;
  sharedPostImage?: string;
  senderId: string;
  type?: LiveMessage["type"];
  mediaUri?: string;
}

export interface LiveMessage {
  id: string;
  senderId: string;
  recipientId: string;
  text: string;
  sharedServiceId?: string;
  sharedServiceName?: string;
  sharedServiceImage?: string;
  sharedEventId?: string;
  sharedEventName?: string;
  sharedEventImage?: string;
  sharedProfileId?: string;
  sharedProfileName?: string;
  sharedProfileImage?: string;
  sharedPostId?: string;
  sharedPostName?: string;
  sharedPostImage?: string;
  createdAt: string;
  read: boolean;
  type: "text" | "voice" | "image" | "gif";
  mediaUri?: string;
}

export interface LiveMessageRequest {
  id: string;
  userId: string;
  recipientId: string;
  name: string;
  avatar: string;
  message: string;
  createdAt: string;
  status: "pending" | "accepted" | "declined";
}

export interface LivePostComment {
  id: string;
  postId: string;
  authorId: string;
  body: string;
  likes: number;
  liked?: boolean;
  createdAt: string;
  author?: {
    id: string;
    name: string;
    avatar: string;
  };
}

export interface LiveSavedItem {
  id: string;
  entityType: "post" | "question" | "service" | "event" | string;
  entityId: string;
  createdAt: string;
  entityTitle?: string;
  entityMeta?: string;
  route?: string;
}

export interface LiveFeedPost {
  id: string;
  authorId: string;
  caption: string;
  mediaUrl?: string;
  likes: number;
  comments: number;
  liked?: boolean;
  saved?: boolean;
  createdAt: string;
  type: "image" | "video" | "status";
  city?: string;
  country?: string;
  language?: string;
  author?: UserProfile;
}

interface CreatePostResponse {
  postId: string;
}

interface SendMessageResponse {
  messageId: string;
  data?: LiveMessage;
}

interface MessagesResponse {
  data: LiveMessage[];
}

interface ConversationsResponse {
  data: Conversation[];
}

interface MessageRequestsResponse {
  data: LiveMessageRequest[];
}

interface MessageRequestActionResponse {
  data: LiveMessageRequest;
}

interface PostCommentsResponse {
  data: LivePostComment[];
}

interface FeedResponse {
  data: LiveFeedPost[];
}

interface FeedPostResponse {
  data: LiveFeedPost;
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

interface LikePostCommentResponse {
  data?: {
    commentId: string;
    liked: boolean;
    likes: number;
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

interface SavedItemsResponse {
  data: LiveSavedItem[];
}

export async function createLivePost(payload: CreatePostPayload): Promise<string> {
  const response = await apiClient.post<CreatePostResponse>("/api/posts", payload);
  if (!response.postId) {
    throw new Error("Invalid create post payload");
  }

  return response.postId;
}

function withUserQuery(endpoint: string, userId?: string) {
  return withApiQuery(endpoint, { userId });
}

export async function fetchLiveFeedPosts(userIdOrParams?: string | FeedQueryParams): Promise<LiveFeedPost[]> {
  const params = typeof userIdOrParams === "string" ? { userId: userIdOrParams } : userIdOrParams ?? {};
  const response = await apiClient.get<FeedResponse>(withApiQuery("/api/feed", params));
  if (!Array.isArray(response.data)) {
    throw new Error("Invalid live feed payload");
  }

  return response.data;
}

export async function fetchLiveFeedPost(postId: string, userId?: string): Promise<LiveFeedPost> {
  const response = await apiClient.get<FeedPostResponse>(withUserQuery(`/api/feed/${encodeURIComponent(postId)}`, userId));
  if (!response.data?.id) {
    throw new Error("Invalid live feed post payload");
  }

  return response.data;
}

export async function sendLiveMessage(payload: SendMessagePayload): Promise<LiveMessage> {
  const response = await apiClient.post<SendMessageResponse>("/api/messages", payload);
  if (!response.messageId) {
    throw new Error("Invalid send message payload");
  }

  return response.data ?? {
    id: response.messageId,
    senderId: payload.senderId,
    recipientId: payload.recipientId,
    text: payload.text,
    sharedServiceId: payload.sharedServiceId,
    sharedServiceName: payload.sharedServiceName,
    sharedServiceImage: payload.sharedServiceImage,
    sharedEventId: payload.sharedEventId,
    sharedEventName: payload.sharedEventName,
    sharedEventImage: payload.sharedEventImage,
    sharedProfileId: payload.sharedProfileId,
    sharedProfileName: payload.sharedProfileName,
    sharedProfileImage: payload.sharedProfileImage,
    sharedPostId: payload.sharedPostId,
    sharedPostName: payload.sharedPostName,
    sharedPostImage: payload.sharedPostImage,
    createdAt: new Date().toISOString(),
    read: false,
    type: payload.type ?? "text",
    mediaUri: payload.mediaUri,
  };
}

export async function fetchLiveMessages(recipientId: string, userId: string): Promise<LiveMessage[]> {
  const response = await apiClient.get<MessagesResponse>(`/api/messages/${encodeURIComponent(recipientId)}?userId=${encodeURIComponent(userId)}`);
  if (!Array.isArray(response.data)) {
    throw new Error("Invalid messages payload");
  }

  return response.data;
}

export async function fetchLiveConversations(userId: string): Promise<Conversation[]> {
  const response = await apiClient.get<ConversationsResponse>(`/api/messages/conversations?userId=${encodeURIComponent(userId)}`);
  if (!Array.isArray(response.data)) {
    throw new Error("Invalid conversations payload");
  }

  return response.data;
}

export async function fetchLiveMessageRequests(userId: string): Promise<LiveMessageRequest[]> {
  const response = await apiClient.get<MessageRequestsResponse>(`/api/message-requests?userId=${encodeURIComponent(userId)}`);
  if (!Array.isArray(response.data)) {
    throw new Error("Invalid message requests payload");
  }

  return response.data;
}

export async function updateLiveMessageRequest(requestId: string, action: "accept" | "decline", userId: string): Promise<LiveMessageRequest> {
  const response = await apiClient.post<MessageRequestActionResponse>(`/api/message-requests/${encodeURIComponent(requestId)}/${action}`, { userId });
  if (!response.data?.id) {
    throw new Error("Invalid message request action payload");
  }

  return response.data;
}

export async function fetchLivePostComments(postId: string, userId?: string): Promise<LivePostComment[]> {
  const response = await apiClient.get<PostCommentsResponse>(withUserQuery(`/api/feed/${encodeURIComponent(postId)}/comments`, userId));
  if (!Array.isArray(response.data)) {
    throw new Error("Invalid post comments payload");
  }

  return response.data;
}

export async function createLivePostComment(postId: string, body: string, userId: string): Promise<LivePostComment> {
  const response = await apiClient.post<CreatePostCommentResponse>(`/api/feed/${encodeURIComponent(postId)}/comments`, { body, userId });
  if (!response.data?.id) {
    throw new Error("Invalid create post comment payload");
  }

  return response.data;
}

export async function likeLivePost(postId: string, userId: string, liked = true): Promise<boolean> {
  const response = await apiClient.post<LikePostResponse>(`/api/feed/${encodeURIComponent(postId)}/like`, { userId, liked });
  if (!response.data?.postId) {
    throw new Error("Invalid like post payload");
  }

  return Boolean(response.data.liked);
}

export async function likeLivePostComment(postId: string, commentId: string, userId: string, liked = true): Promise<{ liked: boolean; likes: number }> {
  const response = await apiClient.post<LikePostCommentResponse>(`/api/feed/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}/like`, { userId, liked });
  if (!response.data?.commentId) {
    throw new Error("Invalid like post comment payload");
  }

  return {
    liked: Boolean(response.data.liked),
    likes: response.data.likes,
  };
}

export async function toggleLiveSavedItem(entityType: string, entityId: string, userId: string): Promise<boolean> {
  const response = await apiClient.post<SaveEntityResponse>("/api/saved", { entityType, entityId, userId });
  if (!response.data?.entityId) {
    throw new Error("Invalid saved item payload");
  }

  return !response.data.removed;
}

export async function fetchLiveSavedItems(userId: string): Promise<LiveSavedItem[]> {
  const response = await apiClient.get<SavedItemsResponse>(`/api/saved?userId=${encodeURIComponent(userId)}`);
  if (!Array.isArray(response.data)) {
    throw new Error("Invalid saved items payload");
  }

  return response.data;
}
