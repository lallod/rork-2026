import { apiClient, requestJson, withApiQuery } from "@/lib/api/client";
import { fetchVisiblePrefix } from "@/lib/api/discoveryPaging";
import { withMessageAccount } from "@/lib/messages/messageAccount";
import { requireMessageAcknowledgement, requireMessageParticipants } from "@/lib/messages/messageAcknowledgement";
import { requireApiHistoryCursor, requireApiHistoryId, requireApiHistoryPage, requireHistoryConversationIds, requireHistoryParticipants, requireHistoryReadReceipts, requireSupabaseHistoryRows, requireMessageHistoryCursor, requireOlderHistoryRows, requireSyntheticHistoryCursor, requireHistoryMessageId, requireSyntheticHistoryPage, completeLegacySyntheticPage, type MessageHistoryCursor } from "@/lib/messages/messageHistory";
import * as Crypto from "expo-crypto";
import { confirmPublication, withPublicationAccount, type PublicationAccount } from "./publicationAccount";
import { fetchSyntheticPostComments } from "./syntheticComments";
import { fetchSupabasePostComments } from "./postComments";
import { createSupabasePostComment, deleteSupabasePostComment, likeSupabasePostComment } from "./postCommentMutations";
import { setSupabasePostReaction } from "./postReactions";
import { confirmPostMedia, postMediaAttemptId } from "./postPublication";
import { normalizePostAudience, isRestrictedPost, protectedPostMediaReference } from "@/lib/feed/postAudience";
import { requirePostAudienceCapability } from "./postCapability";
import type { UserProfile, Conversation } from "@/types/domain";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { isSupabaseAuthEnabled, supabase } from "@/lib/supabase/client";
import { attachSignedSupabaseMediaUrls, createSignedSupabaseMediaUrl, resolvedSupabaseMediaUrl } from "@/lib/supabase/mediaUrls";
import { uploadSupabaseMessageAudio, uploadSupabaseMessageImage } from "@/lib/supabase/messageMedia";
import {
  fetchSyntheticActivities,
  isSyntheticActivityId,
  rawSyntheticActivityId,
  syntheticActivityReadOnlyError,
  type SyntheticActivityRecord,
} from "@/lib/api/syntheticActivity";
import {
  fetchSyntheticActivityEngagement,
  fetchSyntheticProfileEngagement,
  fetchSyntheticUserActivityIds,
  setSyntheticActivityInteraction,
  setSyntheticProfileInteraction,
} from "@/lib/api/syntheticInteractions";

export interface LiveMatchSummary {
  id: string;
  name: string;
  avatar: string;
  online: boolean;
  verified: boolean;
  compatibility: number;
  matchedAt: string;
}

export interface CreatePostPayload {
  content: string;
  tags: string[];
  visibility: string;
  mood: string | null;
  userId: string;
  clientActionId?: string;
  media?: string[];
  mediaAssetIds?: string[];
  location?: string | null;
}

type SupabasePostRow = {
  id: string;
  author_id: string;
  body: string;
  visibility: string;
  hashtags?: string[] | null;
  mood?: string | null;
  location_label?: string | null;
  created_at: string;
};

type SupabaseProfileRow = {
  user_id: string;
  display_name?: string | null;
  status?: string | null;
  profile_completed_at?: string | null;
  completion_score?: number | null;
  is_synthetic_user?: boolean | null;
};

type SupabasePostMediaRow = {
  post_id: string;
  media_asset_id?: string | null;
  media_url?: string | null;
};

type SupabaseMediaAssetRow = {
  id: string;
  bucket: string | null;
  storage_path: string | null;
  external_url?: string | null;
  signedUrl?: string;
};

type SupabaseStoryViewRow = {
  story_id: string;
};

type SupabaseReactionRow = {
  post_id?: string | null;
  comment_id?: string | null;
  user_id: string;
  reaction?: string | null;
};

type SupabasePostEngagement = {
  likes: number;
  comments: number;
  liked: boolean;
  saved: boolean;
  reactionType?: string | null;
  reactions: { type: string; count: number }[];
};

const SUPABASE_MESSAGE_SELECT = "id, conversation_id, sender_id, body, created_at, read_at, message_type, media_asset_id, media_uri, shared_entity_type, shared_entity_id, shared_entity_title, shared_entity_image, shared_entity_meta, client_message_id";
const MESSAGE_HISTORY_LIMIT = 200;
const CONVERSATION_LIST_LIMIT = 80;
const CONVERSATION_MESSAGE_SCAN_LIMIT = 800;
const UNREAD_MESSAGE_SCAN_LIMIT = 1_000;
const MESSAGE_REQUEST_LIMIT = 50;
const SAVED_ITEM_LIMIT = 100;
const DATING_ACTION_HISTORY_LIMIT = 1_000;

function publicSupabaseMediaUrl(asset?: SupabaseMediaAssetRow | null) {
  return resolvedSupabaseMediaUrl(asset) || undefined;
}

async function fetchSupabaseMediaAssetMap(mediaAssetIds: string[], account?: PublicationAccount) {
  account?.assertCurrent();
  const uniqueMediaAssetIds = [...new Set(mediaAssetIds.filter(Boolean))];
  if (uniqueMediaAssetIds.length === 0) {
    return new Map<string, SupabaseMediaAssetRow>();
  }

  const { data, error } = await (account?.client ?? supabase)
    .from("media_assets")
    .select("id,bucket,storage_path,external_url")
    .in("id", uniqueMediaAssetIds)
    .is("deleted_at", null);
  account?.assertCurrent();
  if (error) throw error;

  const assets = await attachSignedSupabaseMediaUrls((data ?? []) as SupabaseMediaAssetRow[], account);
  account?.assertCurrent();
  return new Map(assets.map((asset) => [asset.id, asset]));
}

async function fetchSupabaseMessageMediaAssetMap(rows: SupabaseMessageRow[], account: PublicationAccount) {
  return fetchSupabaseMediaAssetMap(rows.map((row) => row.media_asset_id).filter((id): id is string => Boolean(id)), account);
}

async function fetchSupabaseSyntheticMessageMediaMap(rows: Record<string, unknown>[], account: PublicationAccount) {
  account.assertCurrent();
  const ids = [...new Set(rows.map(row => row.mediaAssetId).filter((id): id is string => typeof id === "string" && Boolean(id)))];
  if (ids.length === 0) return new Map<string, SupabaseMediaAssetRow>();
  const { data, error } = await account.client.from("media_assets")
    .select("id,owner_id,bucket,storage_path,external_url,status,deleted_at")
    .in("id", ids).eq("owner_id", account.userId).eq("bucket", "message-media")
    .in("status", ["pending", "approved"]).is("deleted_at", null).is("external_url", null);
  account.assertCurrent();
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error("Could not load messages. Try again.");
  const seen = new Set<string>();
  const assets = data.filter(asset => {
    if (!asset || typeof asset.id !== "string" || !ids.includes(asset.id) || seen.has(asset.id)) {
      throw new Error("Could not load messages. Try again.");
    }
    seen.add(asset.id);
    const storagePath = asset.storage_path;
    return asset.owner_id === account.userId && asset.bucket === "message-media"
      && asset.external_url === null && asset.deleted_at === null && ["pending", "approved"].includes(asset.status)
      && typeof storagePath === "string" && storagePath.startsWith(`${account.userId}/`) && storagePath.length > account.userId.length + 1
      && !/(^|\/)\.{1,2}(\/|$)|[\\%?#]|\/\//.test(storagePath);
  });
  const signed = await attachSignedSupabaseMediaUrls(assets as SupabaseMediaAssetRow[], account);
  account.assertCurrent();
  return new Map(signed.map(asset => [asset.id, asset]));
}

export interface FeedQueryParams {
  userId?: string;
  authorId?: string;
  city?: string;
  country?: string;
  query?: string;
  tag?: string;
  tagMatch?: "exact" | "partial";
  likedOnly?: boolean;
  limit?: number;
  offset?: number;
}

export interface SendMessagePayload {
  recipientId: string;
  recipientIsSynthetic?: boolean;
  syntheticSourceActivityId?: string;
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
  senderId?: string;
  type?: LiveMessage["type"];
  mediaUri?: string;
  mediaAssetId?: string;
  mediaStoragePath?: string;
  clientMessageId?: string;
}

export interface LiveMessage {
  id: string;
  conversationId?: string;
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
  sharedPostRestricted?: boolean;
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
  isSynthetic?: boolean;
  syntheticDisclosure?: string;
}

export interface SavedItemTranslationSource {
  kind: "post" | "profile" | "event" | "service";
  id: string;
  field: "body" | "bio" | "title";
  original: string;
  parentId: string;
  ownerId: string;
  memberId: string;
  slot: "title" | "meta";
}

export interface LiveSavedItem {
  id: string;
  entityType: "post" | "question" | "service" | "event" | string;
  entityId: string;
  createdAt: string;
  entityTitle?: string;
  entityMeta?: string;
  entityTitleIsOriginal?: boolean;
  entityMetaIsOriginal?: boolean;
  route?: string;
  translationSource?: SavedItemTranslationSource;
}

export type LiveDatingActionType = "like" | "superlike" | "pass";

export interface LiveDatingAction {
  userId: string;
  profileId: string;
  action: LiveDatingActionType;
  createdAt: string;
  matched?: boolean;
  isSynthetic?: boolean;
}

export interface LiveFeedPost {
  id: string;
  authorId: string;
  caption: string;
  hashtags?: string[];
  mood?: string | null;
  locationLabel?: string | null;
  mediaUrl?: string;
  mediaUrls?: string[];
  likes: number;
  comments: number;
  reactions?: { type: string; count: number }[];
  liked?: boolean;
  saved?: boolean;
  reactionType?: string | null;
  visibility?: string;
  createdAt: string;
  type: "image" | "video" | "status";
  city?: string;
  country?: string;
  language?: string;
  author?: UserProfile;
  isSynthetic?: boolean;
  syntheticDisclosure?: string;
}

export interface LiveStory {
  id: string;
  userId: string;
  userName: string;
  userAvatar: string;
  seen: boolean;
  hasNew: boolean;
  isOwn: boolean;
  imageUrl?: string;
  caption?: string;
  liked?: boolean;
  createdAt?: string;
  expiresAt?: string;
  isSynthetic?: boolean;
  syntheticDisclosure?: string;
}

type SyntheticPostActivity = SyntheticActivityRecord & {
  caption?: string;
  mediaUrl?: string;
  likes?: number;
  comments?: number;
  reactions?: { type: string; count: number }[];
  type?: "image" | "video" | "status";
  city?: string;
  country?: string;
  language?: string;
};

type SyntheticStoryActivity = SyntheticActivityRecord & { imageUrl?: string; caption?: string };
type SyntheticCommentActivity = SyntheticActivityRecord & { body?: string; likes?: number };

async function addRealCommentCountsToSyntheticPosts(activities: SyntheticPostActivity[]) {
  const rawPostIds = activities
    .map((activity) => rawSyntheticActivityId(activity.id))
    .filter((id): id is string => Boolean(id && isUuid(id)));
  if (rawPostIds.length === 0) return activities;

  const { data, error } = await supabase.rpc("beta_synthetic_post_comment_counts", {
    post_activity_ids: rawPostIds,
  });
  if (error) throw error;
  const countByPostId = new Map<string, number>();
  for (const row of Array.isArray(data) ? data : []) {
    if (!row || typeof row !== "object") continue;
    const postActivityId = String((row as { post_activity_id?: unknown }).post_activity_id ?? "");
    if (!postActivityId) continue;
    countByPostId.set(postActivityId, Number((row as { comment_count?: unknown }).comment_count ?? 0));
  }

  return activities.map((activity) => {
    const rawPostId = rawSyntheticActivityId(activity.id) ?? "";
    return {
      ...activity,
      comments: Number(activity.comments ?? 0) + (countByPostId.get(rawPostId) ?? 0),
    };
  });
}

function syntheticAuthor(activity: SyntheticActivityRecord) {
  return {
    id: activity.actor.id,
    name: `${activity.actor.name} · AI test`,
    avatar: activity.actor.avatar,
    isSynthetic: true,
    syntheticDisclosure: activity.syntheticDisclosure,
  } as UserProfile;
}

function mapSyntheticPost(activity: SyntheticPostActivity): LiveFeedPost {
  return {
    id: activity.id,
    authorId: activity.actor.id,
    caption: `AI test · ${activity.caption ?? "Synthetic test post"}`,
    mediaUrl: activity.mediaUrl || undefined,
    likes: Number(activity.likes ?? 0),
    comments: Number(activity.comments ?? 0),
    reactions: Array.isArray(activity.reactions) ? activity.reactions : [],
    liked: false,
    saved: false,
    reactionType: null,
    visibility: "public",
    createdAt: activity.occurredAt,
    type: activity.type ?? (activity.mediaUrl ? "image" : "status"),
    city: activity.city,
    country: activity.country,
    language: activity.language,
    author: syntheticAuthor(activity),
    isSynthetic: true,
    syntheticDisclosure: activity.syntheticDisclosure,
  };
}

function mapSyntheticStory(activity: SyntheticStoryActivity): LiveStory {
  return {
    id: activity.id,
    userId: activity.actor.id,
    userName: `${activity.actor.name} · AI test`,
    userAvatar: activity.actor.avatar,
    seen: false,
    hasNew: true,
    isOwn: false,
    imageUrl: activity.imageUrl,
    caption: `AI test · ${activity.caption ?? "Synthetic test story"}`,
    createdAt: activity.occurredAt,
    isSynthetic: true,
    syntheticDisclosure: activity.syntheticDisclosure,
  };
}

function mergeReactionCounts(
  seeded: { type: string; count: number }[],
  memberCounts: Record<string, number>,
) {
  const totals = new Map<string, number>();
  for (const item of seeded) totals.set(item.type, (totals.get(item.type) ?? 0) + Number(item.count ?? 0));
  for (const [type, count] of Object.entries(memberCounts)) totals.set(type, (totals.get(type) ?? 0) + Number(count ?? 0));
  return Array.from(totals, ([type, count]) => ({ type, count })).filter((item) => item.count > 0);
}

async function mapSyntheticPostsWithMemberEngagement(activities: SyntheticPostActivity[]) {
  const engagementById = await fetchSyntheticActivityEngagement(activities.map((activity) => activity.id));
  return activities.map((activity) => {
    const post = mapSyntheticPost(activity);
    const engagement = engagementById.get(activity.id);
    if (!engagement) return post;
    return {
      ...post,
      likes: post.likes + engagement.likeCount,
      liked: engagement.liked,
      saved: engagement.saved,
      reactionType: engagement.reaction,
      reactions: mergeReactionCounts(post.reactions ?? [], engagement.reactionCounts),
    };
  });
}

async function mapSyntheticStoriesWithMemberEngagement(activities: SyntheticStoryActivity[]) {
  const engagementById = await fetchSyntheticActivityEngagement(activities.map((activity) => activity.id));
  return activities.map((activity) => {
    const story = mapSyntheticStory(activity);
    const engagement = engagementById.get(activity.id);
    if (!engagement) return story;
    return {
      ...story,
      seen: engagement.viewed,
      hasNew: !engagement.viewed,
      liked: engagement.liked,
    };
  });
}

interface CreatePostResponse {
  postId: string;
}

interface CreateStoryResponse {
  storyId: string;
}

interface StoriesResponse {
  data: LiveStory[];
}

interface StoryResponse {
  data: LiveStory;
}

interface StoryLikeResponse {
  data?: {
    storyId: string;
    liked: boolean;
    actorId?: string;
  };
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

type SupabaseMessageRequestRow = {
  id: string;
  sender_id: string;
  receiver_id: string;
  status: string;
  created_at: string;
};

export type SupabaseMessageRow = {
  id: string;
  conversation_id?: string;
  sender_id: string;
  body: string;
  created_at: string;
  read_at?: string | null;
  client_message_id?: string | null;
  message_type?: LiveMessage["type"] | null;
  media_asset_id?: string | null;
  media_uri?: string | null;
  shared_entity_type?: string | null;
  shared_entity_id?: string | null;
  shared_entity_title?: string | null;
  shared_entity_image?: string | null;
  shared_entity_meta?: Record<string, unknown> | null;
};

type SupabaseConversationMemberRow = {
  conversation_id: string;
  user_id: string;
};

type SupabaseConversationMessageRow = SupabaseMessageRow & {
  conversation_id: string;
};

type SupabaseMessageReadReceiptRow = {
  message_id: string;
  user_id: string;
  read_at?: string | null;
};

type SupabaseProfileSummaryRow = {
  user_id: string;
  display_name: string | null;
  verified_at?: string | null;
  online?: boolean | null;
  is_synthetic_user?: boolean | null;
};

type SupabaseUserSettingsRow = {
  user_id: string;
  show_online_status?: boolean | null;
};

type SupabaseProfilePhotoRow = {
  user_id: string;
  storage_path: string | null;
  external_url?: string | null;
};

type SupabaseMatchRow = {
  id: string;
  user_a_id: string;
  user_b_id: string;
  created_at: string;
};

function isUuid(value?: string) {
  return Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value));
}

function formatConversationTime(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

async function fetchSupabaseProfileSummaries(userIds: string[], account?: PublicationAccount) {
  account?.assertCurrent();
  const client = account?.client ?? supabase;
  const uniqueUserIds = [...new Set(userIds.filter(Boolean))];
  if (uniqueUserIds.length === 0) {
    return new Map<string, { name: string; avatar: string; online: boolean; verified: boolean }>();
  }

  const [profilesResult, settingsResult, photosResult] = await Promise.all([
    client
      .from("profiles")
      .select("user_id, display_name, verified_at, online, status, profile_completed_at, completion_score, is_synthetic_user")
      .in("user_id", uniqueUserIds)
      .eq("status", "active")
      .not("profile_completed_at", "is", null)
      .gte("completion_score", 70)
      .eq("is_synthetic_user", false)
      .is("deleted_at", null),
    client.from("user_settings").select("user_id, show_online_status").in("user_id", uniqueUserIds),
    client
      .from("profile_photos")
      .select("user_id, storage_path, external_url")
      .in("user_id", uniqueUserIds)
      .eq("is_primary", true)
      .eq("status", "approved")
      .is("deleted_at", null),
  ]);

  account?.assertCurrent();
  if (profilesResult.error) throw profilesResult.error;
  if (settingsResult.error) throw settingsResult.error;
  if (photosResult.error) throw photosResult.error;

  const settingsByUserId = new Map((settingsResult.data as SupabaseUserSettingsRow[] | null ?? []).map((row) => [row.user_id, row]));
  const photosByUserId = new Map<string, string>();
  for (const photo of (photosResult.data as SupabaseProfilePhotoRow[] | null ?? [])) {
    account?.assertCurrent();
    if (!photosByUserId.has(photo.user_id)) {
      const photoUrl = resolvedSupabaseMediaUrl(photo) || await createSignedSupabaseMediaUrl("profile-photos", photo.storage_path, account);
      account?.assertCurrent();
      if (photoUrl) photosByUserId.set(photo.user_id, photoUrl);
    }
  }

  return new Map((profilesResult.data as SupabaseProfileSummaryRow[] | null ?? []).map((profile) => {
    const settings = settingsByUserId.get(profile.user_id);
    return [profile.user_id, {
      name: profile.display_name?.trim() || "KurdLove member",
      avatar: photosByUserId.get(profile.user_id) ?? "",
      online: settings?.show_online_status === true && Boolean(profile.online),
      verified: Boolean(profile.verified_at),
    }];
  }));
}

function getSharedEntity(payload: SendMessagePayload) {
  if (payload.sharedServiceId) {
    return {
      type: "service",
      id: payload.sharedServiceId,
      title: payload.sharedServiceName,
      image: payload.sharedServiceImage,
    };
  }
  if (payload.sharedEventId) {
    return {
      type: "event",
      id: payload.sharedEventId,
      title: payload.sharedEventName,
      image: payload.sharedEventImage,
    };
  }
  if (payload.sharedProfileId) {
    return {
      type: "profile",
      id: payload.sharedProfileId,
      title: payload.sharedProfileName,
      image: payload.sharedProfileImage,
    };
  }
  if (payload.sharedPostId) {
    return {
      type: "post",
      id: payload.sharedPostId,
      title: payload.sharedPostName,
      image: payload.sharedPostImage,
    };
  }
  return null;
}

function mapSupabaseMessage(
  row: SupabaseMessageRow,
  recipientId: string,
  mediaAssetById = new Map<string, SupabaseMediaAssetRow>(),
  readReceiptMessageIds = new Set<string>(),
  sharedById = new Map<string, SyntheticSharePreview>(),
): LiveMessage {
  const sharedType = row.shared_entity_type ?? "";
  const shared = row.shared_entity_id ? sharedById.get(`${sharedType}:${row.shared_entity_id.toLowerCase()}`) : undefined;
  const restrictedPost = sharedType === "post" && (row.shared_entity_title === "Post" || isRestrictedPost(shared?.postVisibility));
  const mediaUrl = row.media_uri ?? publicSupabaseMediaUrl(row.media_asset_id ? mediaAssetById.get(row.media_asset_id) : undefined);
  return {
    id: row.id,
    conversationId: row.conversation_id ?? undefined,
    senderId: row.sender_id,
    recipientId,
    text: row.body,
    sharedServiceId: sharedType === "service" ? shared?.routeId : undefined,
    sharedServiceName: sharedType === "service" ? shared?.title : undefined,
    sharedServiceImage: sharedType === "service" ? shared?.image : undefined,
    sharedEventId: sharedType === "event" ? shared?.routeId : undefined,
    sharedEventName: sharedType === "event" ? shared?.title : undefined,
    sharedEventImage: sharedType === "event" ? shared?.image : undefined,
    sharedProfileId: sharedType === "profile" ? shared?.routeId : undefined,
    sharedProfileName: sharedType === "profile" ? shared?.title : undefined,
    sharedProfileImage: sharedType === "profile" ? shared?.image : undefined,
    sharedPostId: sharedType === "post" ? shared?.routeId ?? (restrictedPost ? row.shared_entity_id ?? undefined : undefined) : undefined,
    sharedPostName: sharedType === "post" ? shared?.title : undefined,
    sharedPostImage: sharedType === "post" ? shared?.image : undefined,
    sharedPostRestricted: restrictedPost || undefined,
    createdAt: row.created_at,
    read: Boolean(row.read_at || readReceiptMessageIds.has(row.id)),
    type: row.message_type ?? "text",
    mediaUri: mediaUrl ?? undefined,
  };
}

type SyntheticSharePreview = { type: string; id: string; routeId: string; title: string; image?: string; postVisibility?: string };

async function fetchSupabaseSyntheticShareMap(rows: Record<string, unknown>[], account: PublicationAccount) {
  account.assertCurrent();
  const refs = new Map<string, { type: string; id: string }>();
  for (const row of rows) {
    if (typeof row.sharedEntityType !== "string" || !["post", "event", "service", "profile"].includes(row.sharedEntityType)
      || typeof row.sharedEntityId !== "string" || !isUuid(row.sharedEntityId)) continue;
    const id = row.sharedEntityId.toLowerCase();
    refs.set(`${row.sharedEntityType}:${id}`, { type: row.sharedEntityType, id });
  }
  const result = new Map<string, SyntheticSharePreview>();
  if (refs.size === 0) return result;
  if (refs.size > MESSAGE_HISTORY_LIMIT) throw new Error("Could not load messages. Try again.");
  const { data, error } = await account.client.rpc("beta_message_shared_entities", { entities: [...refs.values()] });
  account.assertCurrent();
  if (error) throw error;
  if (!Array.isArray(data) || data.length > refs.size) throw new Error("Could not load messages. Try again.");
  const safeImage = (value: unknown) => {
    if (typeof value !== "string" || value.length > 4096) return undefined;
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password ? value : undefined;
    } catch { return undefined; }
  };
  const seen = new Set<string>();
  for (const row of data) {
    const key = `${row?.type}:${row?.id}`;
    if (!row || !refs.has(key) || seen.has(key) || typeof row.title !== "string" || Array.from(row.title).length > 300
      || typeof row.isSynthetic !== "boolean"
      || (row.postVisibility != null && (row.type !== "post" || !["public", "private", "followers"].includes(row.postVisibility)))
      || row.routeId !== (row.isSynthetic && row.type !== "profile" ? `ai:${row.id}` : row.id)
      || (row.mediaAssetId != null && (typeof row.mediaAssetId !== "string" || !isUuid(row.mediaAssetId)))
      || (row.profilePath != null && (row.type !== "profile" || typeof row.profilePath !== "string"
        || !row.profilePath.startsWith(`${row.id}/`) || row.profilePath.length <= row.id.length + 1
        || /(^|\/)\.{1,2}(\/|$)|[\\%?#]|\/\//.test(row.profilePath)))) {
      throw new Error("Could not load messages. Try again.");
    }
    seen.add(key);
  }
  const assetIds = data.filter(row => !isRestrictedPost(row.postVisibility ?? undefined))
    .map(row => row.mediaAssetId).filter((id): id is string => typeof id === "string");
  const media = await fetchSupabaseMediaAssetMap(assetIds, account);
  account.assertCurrent();
  for (const row of data) {
    let image = isRestrictedPost(row.postVisibility ?? undefined) ? undefined
      : row.mediaAssetId ? safeImage(publicSupabaseMediaUrl(media.get(row.mediaAssetId))) : safeImage(row.image);
    if (!image && !row.mediaAssetId && row.profilePath) {
      image = safeImage(await createSignedSupabaseMediaUrl("profile-photos", row.profilePath, account));
      account.assertCurrent();
    }
    const restricted = isRestrictedPost(row.postVisibility ?? undefined);
    result.set(`${row.type}:${row.id}`, { type: row.type, id: row.id, routeId: row.routeId,
      title: restricted ? "Post" : row.title, image: restricted ? undefined : image, postVisibility: row.postVisibility ?? undefined });
  }
  return result;
}

function mapSyntheticMessage(value: unknown, mediaAssetById: Map<string, SupabaseMediaAssetRow> = new Map(), sharedById = new Map<string, SyntheticSharePreview>()): LiveMessage {
  const row = value && typeof value === "object" ? value as Record<string, unknown> : null;
  if (!row?.id || !row.senderId || !row.recipientId || !row.createdAt) {
    throw new Error("Invalid AI test message response.");
  }
  const sharedType = typeof row.sharedEntityType === "string" ? row.sharedEntityType : "";
  const shared = typeof row.sharedEntityId === "string" ? sharedById.get(`${sharedType}:${row.sharedEntityId.toLowerCase()}`) : undefined;
  const sharedId = shared?.routeId;
  const sharedName = shared?.title;
  const sharedImage = shared?.image;
  const restrictedPost = sharedType === "post" && (row.sharedEntityTitle === "Post" || isRestrictedPost(shared?.postVisibility));
  return {
    id: String(row.id),
    conversationId: typeof row.conversationId === "string" ? row.conversationId : undefined,
    senderId: String(row.senderId),
    recipientId: String(row.recipientId),
    text: typeof row.text === "string" ? row.text : "",
    sharedServiceId: sharedType === "service" ? sharedId : undefined,
    sharedServiceName: sharedType === "service" ? sharedName : undefined,
    sharedServiceImage: sharedType === "service" ? sharedImage : undefined,
    sharedEventId: sharedType === "event" ? sharedId : undefined,
    sharedEventName: sharedType === "event" ? sharedName : undefined,
    sharedEventImage: sharedType === "event" ? sharedImage : undefined,
    sharedProfileId: sharedType === "profile" ? sharedId : undefined,
    sharedProfileName: sharedType === "profile" ? sharedName : undefined,
    sharedProfileImage: sharedType === "profile" ? sharedImage : undefined,
    sharedPostId: sharedType === "post" ? sharedId ?? (restrictedPost && typeof row.sharedEntityId === "string" ? row.sharedEntityId : undefined) : undefined,
    sharedPostName: sharedType === "post" ? sharedName : undefined,
    sharedPostImage: sharedType === "post" ? sharedImage : undefined,
    sharedPostRestricted: restrictedPost || undefined,
    createdAt: String(row.createdAt),
    read: true,
    type: row.type === "image" || row.type === "voice" || row.type === "gif" ? row.type : "text",
    // Old raw URLs are not evidence of an owned, still-readable private upload.
    mediaUri: typeof row.mediaAssetId === "string" ? mediaAssetById.get(row.mediaAssetId)?.signedUrl || undefined : undefined,
  };
}

async function fetchSupabaseReadReceiptMessageIds(rows: SupabaseMessageRow[], recipientId: string, account: PublicationAccount) {
  account.assertCurrent();
  const uniqueMessageIds = rows.map(row => row.id);
  if (uniqueMessageIds.length === 0) {
    return new Set<string>();
  }

  const { data, error } = await account.client
    .from("message_read_receipts")
    .select("message_id,user_id,read_at")
    .in("message_id", uniqueMessageIds);
  account.assertCurrent();
  if (error) throw error;

  return requireHistoryReadReceipts(data, rows, account.userId, recipientId);
}

async function fetchOwnReadReceiptMessageIds(messageIds: string[], account: PublicationAccount) {
  account.assertCurrent();
  const uniqueMessageIds = [...new Set(messageIds.filter(Boolean))];
  if (uniqueMessageIds.length === 0) {
    return new Set<string>();
  }

  const { data, error } = await account.client
    .from("message_read_receipts")
    .select("message_id")
    .eq("user_id", account.userId)
    .in("message_id", uniqueMessageIds);
  account.assertCurrent();
  if (error) throw error;

  return new Set((data as SupabaseMessageReadReceiptRow[] | null ?? [])
    .map((receipt) => receipt.message_id)
    .filter(Boolean));
}

function mapSupabaseMessageRequest(row: SupabaseMessageRequestRow, profile: { name: string; avatar: string }): LiveMessageRequest {
  return {
    id: row.id,
    userId: row.sender_id,
    recipientId: row.receiver_id,
    name: profile.name || "KurdLove member",
    avatar: profile.avatar,
    message: "Wants to start a conversation with you.",
    createdAt: row.created_at,
    status: row.status === "accepted" || row.status === "declined" ? row.status : "pending",
  };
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

interface DeletePostCommentResponse {
  data?: {
    commentId: string;
    postId: string;
    deleted: boolean;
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

interface HiddenPostsResponse {
  data: string[];
}

interface HiddenPostResponse {
  data?: {
    postId: string;
    hidden: boolean;
    removed?: boolean;
  };
}

interface DatingActionsResponse {
  data: LiveDatingAction[];
}

interface DatingActionResponse {
  data: LiveDatingAction;
}

async function getSupabaseSocialUserId(action: string) {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user?.id) {
    throw new Error(`You must be signed in to ${action}`);
  }
  return data.user.id;
}

async function getOptionalSupabaseSocialUserId(throwReadError = false) {
  const { data, error } = await supabase.auth.getUser();
  if (error) {
    if (throwReadError) throw error;
    return null;
  }
  return data.user?.id ?? null;
}

export async function createLivePost(payload: CreatePostPayload): Promise<string> {
  const { userId: _userId, clientActionId: _clientActionId, ...requestPayload } = payload;
  if (isSupabaseAuthEnabled()) {
    const visibility = normalizePostAudience(payload.visibility);
    if (visibility !== "public") {
      await requirePostAudienceCapability(payload.userId);
      if (!payload.clientActionId || (payload.media ?? []).some((_url, i) => !payload.mediaAssetIds?.[i])) {
        throw new Error("Could not confirm publication");
      }
    }
    return withPublicationAccount(payload.userId, async (account) => {
      const postId = payload.clientActionId ?? Crypto.randomUUID();
      const mediaRows = (payload.media ?? []).map((mediaUrl, index) => ({
        id: postMediaAttemptId(postId, index),
        post_id: postId,
        media_asset_id: payload.mediaAssetIds?.[index] ?? null,
        media_url: payload.mediaAssetIds?.[index] ? null : mediaUrl,
        media_type: "image",
        sort_order: index,
      }));
      const mood = payload.mood?.trim() || null;
      const locationLabel = payload.location?.trim() || null;
      const postType = mediaRows.length > 0 ? "image" : "status";
      const columns = "id,author_id,body,hashtags,mood,location_label,visibility,post_type,status,deleted_at";
      const post = await confirmPublication<{
        id: string; author_id: string; body: string; hashtags: string[]; status: string; deleted_at: string | null;
        mood: string | null; location_label: string | null; visibility: string; post_type: string;
      }>({
        id: postId,
        account,
        insert: () => account.client.from("posts").insert({
          id: postId,
          author_id: account.userId,
          body: payload.content.trim(),
          hashtags: payload.tags,
          mood,
          location_label: locationLabel,
          visibility,
          post_type: postType,
          status: "approved",
        }).select(columns).single(),
        findExisting: () => account.client.from("posts").select(columns)
          .eq("id", postId).eq("author_id", account.userId).is("deleted_at", null).maybeSingle(),
      });

      account.assertCurrent();
      if (post.author_id !== account.userId || post.body !== payload.content.trim()
        || JSON.stringify(post.hashtags) !== JSON.stringify(payload.tags)
        || post.mood !== mood || post.location_label !== locationLabel
        || post.visibility !== visibility || post.post_type !== postType
        || post.status !== "approved" || post.deleted_at !== null) {
        throw new Error("Could not confirm publication");
      }
      await confirmPostMedia(account, postId, mediaRows);
      return post.id;
    }, 20000);
  }

  const response = await apiClient.post<CreatePostResponse>("/api/posts", requestPayload);
  if (!response.postId) {
    throw new Error("Invalid create post payload");
  }

  return response.postId;
}

function mapSupabasePostToLivePost(
  post: SupabasePostRow,
  profile: SupabaseProfileRow,
  mediaUrls: string[] = [],
  engagement: SupabasePostEngagement = { likes: 0, comments: 0, liked: false, saved: false, reactionType: null, reactions: [] },
): LiveFeedPost {
  return {
    id: post.id,
    authorId: post.author_id,
    caption: post.body,
    hashtags: post.hashtags ?? [],
    mood: post.mood ?? null,
    locationLabel: post.location_label ?? null,
    mediaUrl: mediaUrls[0],
    mediaUrls,
    likes: engagement.likes,
    comments: engagement.comments,
    reactions: engagement.reactions,
    liked: engagement.liked,
    saved: engagement.saved,
    reactionType: engagement.reactionType ?? null,
    visibility: post.visibility,
    createdAt: post.created_at,
    type: mediaUrls.length > 0 ? "image" : "status",
    author: {
      id: post.author_id,
      name: profile.display_name || "KurdLove member",
      avatar: "",
    } as UserProfile,
  };
}

export async function fetchLiveOwnPostCount(userId: string): Promise<number> {
  if (!isSupabaseAuthEnabled()) throw new Error("Post count is unavailable");
  return withPublicationAccount(userId, async (account) => {
    const { count, error } = await account.client.from("posts")
      .select("id", { count: "exact", head: true })
      .eq("author_id", account.userId)
      .eq("status", "approved")
      .is("deleted_at", null);
    account.assertCurrent();
    if (error) throw error;
    if (count === null || !Number.isSafeInteger(count) || count < 0) throw new Error("Post count is unavailable");
    return count;
  });
}

async function fetchSupabaseFeedPostRows(
  params: FeedQueryParams,
  currentUserId: string | null,
  likedPostIds?: string[],
): Promise<LiveFeedPost[]> {
  const limit = params.limit ?? 20;
  const offset = params.offset ?? 0;
  const hasTagSearch = Boolean(params.tag?.trim());
  let query = (hasTagSearch
    ? supabase.rpc("search_post_hashtags", { p_tag: params.tag, p_exact: params.tagMatch !== "partial" })
    : supabase.from("posts"))
    .select("id, author_id, body, hashtags, mood, location_label, visibility, created_at")
    .eq("status", "approved")
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  if (likedPostIds) {
    query = query.in("id", likedPostIds);
  } else {
    query = query.range(offset, offset + limit - 1);
  }

  if (params.authorId) {
    query = query.eq("author_id", params.authorId);
  }
  if (hasTagSearch) query = query.order("id", { ascending: false });

  const { data: posts, error } = await query;
  if (error) throw error;

  const postRows = (posts ?? []) as SupabasePostRow[];
  const authorIds = Array.from(new Set(postRows.map((post) => post.author_id).filter(Boolean)));
  const postIds = postRows.map((post) => post.id);
  // These reads depend on the page IDs, not on one another's responses.
  const [profilesResult, mediaResult, reactionsResult, commentsResult, savedResult] = await Promise.all([
    authorIds.length > 0
      ? supabase.from("profiles").select("user_id, display_name, status, profile_completed_at, completion_score, is_synthetic_user").in("user_id", authorIds).eq("status", "active").not("profile_completed_at", "is", null).gte("completion_score", 70).eq("is_synthetic_user", false).is("deleted_at", null)
      : Promise.resolve({ data: [], error: null }),
    postIds.length > 0
      ? supabase.from("post_media").select("post_id, media_asset_id, media_url").in("post_id", postIds).is("deleted_at", null).order("sort_order", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    postIds.length > 0
      ? supabase.from("post_reactions").select("post_id,user_id,reaction").in("post_id", postIds)
      : Promise.resolve({ data: [], error: null }),
    postIds.length > 0
      ? supabase.from("post_comments").select("post_id").in("post_id", postIds).eq("status", "approved").is("deleted_at", null)
      : Promise.resolve({ data: [], error: null }),
    currentUserId && postIds.length > 0
      ? supabase.from("saved_items").select("item_id").eq("user_id", currentUserId).eq("item_type", "post").in("item_id", postIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (profilesResult.error) throw profilesResult.error;
  if (mediaResult.error) throw mediaResult.error;
  if (reactionsResult.error) throw reactionsResult.error;
  if (commentsResult.error) throw commentsResult.error;
  if (savedResult.error) throw savedResult.error;

  const postMediaRows = (mediaResult.data ?? []) as SupabasePostMediaRow[];
  const postMediaAssetIds = Array.from(new Set(postMediaRows.map((media) => media.media_asset_id).filter(Boolean))) as string[];
  const mediaAssetById = await fetchSupabaseMediaAssetMap(postMediaAssetIds);

  const profilesByUserId = new Map(((profilesResult.data ?? []) as SupabaseProfileRow[]).map((profile) => [profile.user_id, profile]));
  const mediaByPostId = new Map<string, string[]>();
  const savedPostIds = new Set(((savedResult.data ?? []) as { item_id: string }[]).map((item) => item.item_id));
  const commentsByPostId = new Map<string, number>();
  ((commentsResult.data ?? []) as { post_id: string }[]).forEach((comment) => {
    commentsByPostId.set(comment.post_id, (commentsByPostId.get(comment.post_id) ?? 0) + 1);
  });
  const engagementByPostId = new Map<string, SupabasePostEngagement>();
  postIds.forEach((postId) => {
    engagementByPostId.set(postId, {
      likes: 0,
      comments: commentsByPostId.get(postId) ?? 0,
      liked: false,
      saved: savedPostIds.has(postId),
      reactionType: null,
      reactions: [],
    });
  });
  ((reactionsResult.data ?? []) as SupabaseReactionRow[]).forEach((reaction) => {
    if (!reaction.post_id) return;
    const engagement = engagementByPostId.get(reaction.post_id);
    if (!engagement) return;
    const reactionType = reaction.reaction || "like";
    const existingReaction = engagement.reactions.find((item) => item.type === reactionType);
    if (existingReaction) {
      existingReaction.count += 1;
    } else {
      engagement.reactions.push({ type: reactionType, count: 1 });
    }
    engagement.likes += 1;
    if (currentUserId && reaction.user_id === currentUserId) {
      engagement.liked = true;
      engagement.reactionType = reactionType;
    }
  });
  postMediaRows.forEach((media) => {
    const parent = postRows.find(post => post.id === media.post_id);
    const mediaUrl = isRestrictedPost(parent?.visibility)
      ? (media.media_asset_id ? protectedPostMediaReference(media.post_id, media.media_asset_id) : undefined)
      : publicSupabaseMediaUrl(media.media_asset_id ? mediaAssetById.get(media.media_asset_id) : undefined) || media.media_url;
    if (media.post_id && mediaUrl) {
      const mediaUrls = mediaByPostId.get(media.post_id) ?? [];
      mediaUrls.push(mediaUrl);
      mediaByPostId.set(media.post_id, mediaUrls);
    }
  });

  const livePosts = postRows
    .map((post) => {
      const profile = profilesByUserId.get(post.author_id);
      return profile ? mapSupabasePostToLivePost(post, profile, mediaByPostId.get(post.id), engagementByPostId.get(post.id)) : null;
    })
    .filter((post): post is LiveFeedPost => Boolean(post));
  return livePosts;
}

export async function fetchLiveFeedPosts(userIdOrParams?: string | FeedQueryParams): Promise<LiveFeedPost[]> {
  const params = typeof userIdOrParams === "string" ? {} : { ...(userIdOrParams ?? {}) };
  delete params.userId;
  if (isSupabaseAuthEnabled()) {
    const limit = params.limit ?? 20;
    const offset = params.offset ?? 0;
    const currentUserId = await getOptionalSupabaseSocialUserId(params.likedOnly === true);
    if (params.likedOnly) {
      if (!currentUserId) return [];
      return withPublicationAccount(currentUserId, async (account) => {
        // AI rows precede ordinary likes in this combined list.
        const syntheticIds = [...new Set(await fetchSyntheticUserActivityIds("like", currentUserId, "post"))];
        account.assertCurrent();
        const syntheticPageIds = syntheticIds.slice(offset, offset + limit);
        const syntheticRows = await Promise.all(syntheticPageIds.map(async (postId) => {
          account.assertCurrent();
          const post = await fetchLiveFeedPost(postId);
          account.assertCurrent();
          return post;
        }));
        const likedSyntheticPosts = syntheticRows.filter((post) => post.liked);
        const regularLimit = limit - syntheticPageIds.length;
        if (regularLimit === 0) return likedSyntheticPosts;
        const regularOffset = Math.max(0, offset - syntheticIds.length);
        // Reactions can outlive post visibility. Advance the raw scan independently
        // of visible offsets so a filtered window cannot masquerade as the end.
        const visiblePosts = await fetchVisiblePrefix(regularOffset + regularLimit, async (rawOffset, rawLimit) => {
          account.assertCurrent();
          const { data: likedRows, error } = await supabase
            .from("post_reactions")
            .select("post_id,created_at")
            .eq("user_id", currentUserId)
            .order("created_at", { ascending: false })
            .order("post_id", { ascending: false })
            .range(rawOffset, rawOffset + rawLimit - 1);
          if (error) throw error;
          account.assertCurrent();
          const rows = likedRows ?? [];
          const ids: string[] = rows.map((row) => row.post_id).filter(Boolean);
          const posts = ids.length ? await fetchSupabaseFeedPostRows(params, currentUserId, ids) : [];
          account.assertCurrent();
          const byId = new Map(posts.filter((post) => post.liked).map((post) => [post.id, post]));
          const items = ids.map((id) => byId.get(id)).filter((post): post is LiveFeedPost => Boolean(post));
          return { items, scanned: rows.length };
        });
        return [...likedSyntheticPosts, ...visiblePosts.slice(regularOffset, regularOffset + regularLimit)];
      });
    }

    const livePosts = await fetchSupabaseFeedPostRows(params, currentUserId);
    if (offset > 0 || params.authorId || params.tag?.trim()) return livePosts;
    const syntheticPosts = await fetchSyntheticActivities<SyntheticPostActivity>("post", { limit });
    const syntheticPostsWithRealCommentCounts = await addRealCommentCountsToSyntheticPosts(syntheticPosts);
    const syntheticPostsWithEngagement = await mapSyntheticPostsWithMemberEngagement(syntheticPostsWithRealCommentCounts);
    return [...livePosts, ...syntheticPostsWithEngagement]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, limit);
  }

  const response = await apiClient.get<FeedResponse>(withApiQuery("/api/feed", params));
  if (!Array.isArray(response.data)) {
    throw new Error("Invalid live feed payload");
  }

  return response.data;
}

export async function fetchLiveFeedPost(postId: string, userId?: string): Promise<LiveFeedPost> {
  void userId;
  if (isSupabaseAuthEnabled()) {
    if (isSyntheticActivityId(postId)) {
      const [activity] = await fetchSyntheticActivities<SyntheticPostActivity>("post", { activityId: postId, limit: 1 });
      if (!activity) throw new Error("AI test post is not available");
      const [activityWithRealCommentCount] = await addRealCommentCountsToSyntheticPosts([activity]);
      const [post] = await mapSyntheticPostsWithMemberEngagement([activityWithRealCommentCount ?? activity]);
      return post ?? mapSyntheticPost(activityWithRealCommentCount ?? activity);
    }
    const { data: post, error } = await supabase
      .from("posts")
      .select("id, author_id, body, hashtags, mood, location_label, visibility, created_at")
      .eq("id", postId)
      .eq("status", "approved")
      .is("deleted_at", null)
      .maybeSingle();
    if (error) throw error;
    if (!post) throw new Error("Post not found or unavailable");
    if (!post.id) throw new Error("Invalid live feed post payload");

    const currentUserId = await getOptionalSupabaseSocialUserId();
    const [profileResult, mediaResult, reactionsResult, commentsResult, savedResult] = await Promise.all([
      supabase.from("profiles").select("user_id, display_name, status, profile_completed_at, completion_score, is_synthetic_user").eq("user_id", post.author_id).eq("status", "active").not("profile_completed_at", "is", null).gte("completion_score", 70).eq("is_synthetic_user", false).is("deleted_at", null).maybeSingle(),
      supabase.from("post_media").select("post_id, media_asset_id, media_url").eq("post_id", post.id).is("deleted_at", null).order("sort_order", { ascending: true }),
      supabase.from("post_reactions").select("post_id,user_id,reaction").eq("post_id", post.id),
      supabase.from("post_comments").select("post_id").eq("post_id", post.id).eq("status", "approved").is("deleted_at", null),
      currentUserId
        ? supabase.from("saved_items").select("item_id").eq("user_id", currentUserId).eq("item_type", "post").eq("item_id", post.id)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (profileResult.error) throw profileResult.error;
    if (mediaResult.error) throw mediaResult.error;
    if (reactionsResult.error) throw reactionsResult.error;
    if (commentsResult.error) throw commentsResult.error;
    if (savedResult.error) throw savedResult.error;

    if (!profileResult.data) throw new Error("Post author is not available");
    const mediaRows = (mediaResult.data ?? []) as SupabasePostMediaRow[];
    const mediaAssetIds = Array.from(new Set(mediaRows.map((media) => media.media_asset_id).filter(Boolean))) as string[];
    const mediaAssetById = await fetchSupabaseMediaAssetMap(mediaAssetIds);
    const mediaUrls = mediaRows.map((media) => isRestrictedPost(post.visibility)
      ? (media.media_asset_id ? protectedPostMediaReference(post.id, media.media_asset_id) : undefined)
      : publicSupabaseMediaUrl(media.media_asset_id ? mediaAssetById.get(media.media_asset_id) : null) || media.media_url)
      .filter((url): url is string => Boolean(url));
    const engagement: SupabasePostEngagement = {
      likes: 0,
      comments: ((commentsResult.data ?? []) as { post_id: string }[]).length,
      liked: false,
      saved: ((savedResult.data ?? []) as { item_id: string }[]).length > 0,
      reactionType: null,
      reactions: [],
    };
    ((reactionsResult.data ?? []) as SupabaseReactionRow[]).forEach((reaction) => {
      const reactionType = reaction.reaction || "like";
      const existingReaction = engagement.reactions.find((item) => item.type === reactionType);
      if (existingReaction) {
        existingReaction.count += 1;
      } else {
        engagement.reactions.push({ type: reactionType, count: 1 });
      }
      engagement.likes += 1;
      if (currentUserId && reaction.user_id === currentUserId) {
        engagement.liked = true;
        engagement.reactionType = reactionType;
      }
    });
    return mapSupabasePostToLivePost(post as SupabasePostRow, profileResult.data as SupabaseProfileRow, mediaUrls, engagement);
  }

  const response = await apiClient.get<FeedPostResponse>(`/api/feed/${encodeURIComponent(postId)}`);
  if (!response.data?.id) {
    throw new Error("Invalid live feed post payload");
  }

  return response.data;
}

export async function deleteLiveFeedPost(postId: string): Promise<void> {
  if (isSyntheticActivityId(postId)) throw syntheticActivityReadOnlyError();
  if (isSupabaseAuthEnabled()) {
    const currentUserId = await getSupabaseSocialUserId("delete posts");
    const { data, error } = await supabase
      .from("posts")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", postId)
      .eq("author_id", currentUserId)
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data?.id) throw new Error("Post was not found or cannot be deleted.");
    return;
  }

  await apiClient.delete(`/api/feed/${encodeURIComponent(postId)}`);
}

export async function fetchLiveHiddenPostIds(userId: string): Promise<string[]> {
  if (isSupabaseAuthEnabled()) {
    return withPublicationAccount(userId, async (account) => {
      const [{ data, error }, syntheticIds] = await Promise.all([
        account.client.from("post_hides").select("post_id").eq("user_id", account.userId),
        fetchSyntheticUserActivityIds("hide", account.userId, "post"),
      ]);
      if (error) throw error;
      return [...(data ?? []).map((row) => row.post_id).filter(Boolean), ...syntheticIds];
    });
  }

  const response = await apiClient.get<HiddenPostsResponse>("/api/feed/hidden");
  if (!Array.isArray(response.data)) {
    throw new Error("Invalid hidden posts payload");
  }

  return response.data;
}

export async function hideLiveFeedPost(postId: string, userId: string): Promise<string[]> {
  if (isSyntheticActivityId(postId)) {
    await setSyntheticActivityInteraction(postId, "hide", true, userId);
    return fetchLiveHiddenPostIds(userId);
  }

  if (isSupabaseAuthEnabled()) {
    const currentUserId = await getSupabaseSocialUserId("hide posts");
    const { error } = await supabase.from("post_hides").upsert({
      post_id: postId,
      user_id: currentUserId,
    }, { onConflict: "post_id,user_id" });
    if (error) throw error;
    return fetchLiveHiddenPostIds(currentUserId);
  }

  const response = await apiClient.post<HiddenPostResponse>(`/api/feed/${encodeURIComponent(postId)}/hide`, {});
  if (!response.data?.postId) {
    throw new Error("Invalid hidden post payload");
  }

  return fetchLiveHiddenPostIds(userId);
}

export async function unhideLiveFeedPost(postId: string, userId: string): Promise<string[]> {
  if (isSyntheticActivityId(postId)) {
    await setSyntheticActivityInteraction(postId, "hide", false, userId);
    return fetchLiveHiddenPostIds(userId);
  }

  if (isSupabaseAuthEnabled()) {
    const currentUserId = await getSupabaseSocialUserId("unhide posts");
    const { error } = await supabase
      .from("post_hides")
      .delete()
      .eq("post_id", postId)
      .eq("user_id", currentUserId);
    if (error) throw error;
    return fetchLiveHiddenPostIds(currentUserId);
  }

  const response = await apiClient.delete<HiddenPostResponse>(`/api/feed/${encodeURIComponent(postId)}/hide`);
  if (!response.data?.postId) {
    throw new Error("Invalid hidden post payload");
  }

  return fetchLiveHiddenPostIds(userId);
}

export async function fetchLiveStories(): Promise<LiveStory[]> {
  if (isSupabaseAuthEnabled()) {
    const currentUserId = await getOptionalSupabaseSocialUserId();
    const { data: stories, error } = await supabase
      .from("stories")
      .select("id, author_id, media_asset_id, caption, created_at, expires_at")
      .eq("status", "approved")
      .is("deleted_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(30);

    if (error) throw error;

    const authorIds = Array.from(new Set((stories ?? []).map((story) => story.author_id).filter(Boolean)));
    const mediaAssetIds = Array.from(new Set((stories ?? []).map((story) => story.media_asset_id).filter(Boolean)));
    const storyIds = Array.from(new Set((stories ?? []).map((story) => story.id).filter(Boolean)));

    const [profilesResult, mediaResult, storyViewsResult] = await Promise.all([
      authorIds.length > 0
        ? supabase.from("profiles").select("user_id, display_name, status, profile_completed_at, completion_score, is_synthetic_user").in("user_id", authorIds).eq("status", "active").not("profile_completed_at", "is", null).gte("completion_score", 70).eq("is_synthetic_user", false).is("deleted_at", null)
        : Promise.resolve({ data: [], error: null }),
      mediaAssetIds.length > 0
        ? supabase.from("media_assets").select("id, bucket, storage_path, external_url").in("id", mediaAssetIds).is("deleted_at", null)
        : Promise.resolve({ data: [], error: null }),
      currentUserId && storyIds.length > 0
        ? supabase.from("story_views").select("story_id").eq("viewer_id", currentUserId).in("story_id", storyIds)
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (profilesResult.error) throw profilesResult.error;
    if (mediaResult.error) throw mediaResult.error;
    if (storyViewsResult.error) throw storyViewsResult.error;

    const profilesByUserId = new Map((profilesResult.data ?? []).map((profile) => [profile.user_id, profile]));
    const mediaAssets = await attachSignedSupabaseMediaUrls((mediaResult.data ?? []) as SupabaseMediaAssetRow[]);
    const mediaById = new Map(mediaAssets.map((asset) => [asset.id, asset]));
    const viewedStoryIds = new Set(((storyViewsResult.data ?? []) as SupabaseStoryViewRow[]).map((view) => view.story_id));

    const liveStories = (stories ?? []).map((story) => {
      const profile = profilesByUserId.get(story.author_id);
      if (!profile) return null;
      const media = story.media_asset_id ? mediaById.get(story.media_asset_id) : null;
      const mediaUrl = resolvedSupabaseMediaUrl(media) || undefined;
      const isOwn = Boolean(currentUserId && story.author_id === currentUserId);
      const seen = isOwn || viewedStoryIds.has(story.id);

      return {
        id: story.id,
        userId: story.author_id,
        userName: profile.display_name || "KurdLove member",
        userAvatar: mediaUrl ?? "",
        seen,
        hasNew: !seen,
        isOwn,
        imageUrl: mediaUrl,
        caption: story.caption ?? undefined,
        createdAt: story.created_at,
        expiresAt: story.expires_at,
      };
    }).filter((story): story is NonNullable<typeof story> => Boolean(story));
    const syntheticStories = await fetchSyntheticActivities<SyntheticStoryActivity>("story", { limit: 30 });
    const syntheticStoriesWithEngagement = await mapSyntheticStoriesWithMemberEngagement(syntheticStories);
    return [...liveStories, ...syntheticStoriesWithEngagement]
      .sort((a, b) => Date.parse(b.createdAt ?? "") - Date.parse(a.createdAt ?? ""))
      .slice(0, 40);
  }

  const response = await apiClient.get<StoriesResponse>("/api/stories");
  if (!Array.isArray(response.data)) {
    throw new Error("Invalid live stories payload");
  }

  return response.data;
}

export async function fetchLiveStory(storyId: string): Promise<LiveStory> {
  if (isSupabaseAuthEnabled()) {
    if (isSyntheticActivityId(storyId)) {
      const [activity] = await fetchSyntheticActivities<SyntheticStoryActivity>("story", { activityId: storyId, limit: 1 });
      if (!activity) throw new Error("AI test story is not available");
      const [story] = await mapSyntheticStoriesWithMemberEngagement([activity]);
      return story ?? mapSyntheticStory(activity);
    }
    const currentUserId = await getOptionalSupabaseSocialUserId();
    const { data: story, error } = await supabase
      .from("stories")
      .select("id, author_id, media_asset_id, caption, created_at, expires_at")
      .eq("id", storyId)
      .eq("status", "approved")
      .is("deleted_at", null)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (error) throw error;
    if (!story?.id) throw new Error("Story not found");

    const [profileResult, mediaResult] = await Promise.all([
      supabase.from("profiles").select("user_id, display_name, status, profile_completed_at, completion_score, is_synthetic_user").eq("user_id", story.author_id).eq("status", "active").not("profile_completed_at", "is", null).gte("completion_score", 70).eq("is_synthetic_user", false).is("deleted_at", null).maybeSingle(),
      story.media_asset_id
        ? supabase.from("media_assets").select("id, bucket, storage_path, external_url").eq("id", story.media_asset_id).is("deleted_at", null).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (profileResult.error) throw profileResult.error;
    if (mediaResult.error) throw mediaResult.error;
    if (!profileResult.data) throw new Error("Story author is not available");

    const [media] = await attachSignedSupabaseMediaUrls(mediaResult.data ? [mediaResult.data as SupabaseMediaAssetRow] : []);
    const mediaUrl = resolvedSupabaseMediaUrl(media) || undefined;
    const storyViewResult = currentUserId
      ? await supabase.from("story_views").select("story_id").eq("story_id", story.id).eq("viewer_id", currentUserId).maybeSingle()
      : { data: null, error: null };
    if (storyViewResult.error) throw storyViewResult.error;
    const isOwn = Boolean(currentUserId && story.author_id === currentUserId);
    const seen = isOwn || Boolean(storyViewResult.data?.story_id);

    return {
      id: story.id,
      userId: story.author_id,
      userName: profileResult.data.display_name || "KurdLove member",
      userAvatar: mediaUrl ?? "",
      seen,
      hasNew: !seen,
      isOwn,
      imageUrl: mediaUrl,
      caption: story.caption ?? undefined,
      createdAt: story.created_at,
      expiresAt: story.expires_at,
    };
  }

  const response = await apiClient.get<StoryResponse>(`/api/stories/${encodeURIComponent(storyId)}`);
  if (!response.data?.id) {
    throw new Error("Invalid live story payload");
  }

  return response.data;
}

export async function markLiveStoryViewed(storyId: string, userId: string): Promise<void> {
  if (isSyntheticActivityId(storyId)) {
    await setSyntheticActivityInteraction(storyId, "view", true, userId);
    return;
  }
  if (isSupabaseAuthEnabled()) {
    const currentUserId = await getSupabaseSocialUserId("mark stories viewed");
    const { error } = await supabase.from("story_views").upsert({
      story_id: storyId,
      viewer_id: currentUserId,
      viewed_at: new Date().toISOString(),
    }, { onConflict: "story_id,viewer_id" });
    if (error) throw error;
  }
}

export async function createLiveStory(payload: { userId: string; clientActionId?: string; caption?: string; mediaUrl?: string; mediaAssetId?: string }): Promise<string> {
  if (isSupabaseAuthEnabled()) {
    if (!payload.mediaAssetId) {
      throw new Error("Choose a photo before posting your story");
    }
    return withPublicationAccount(payload.userId, async (account) => {
      const id = payload.clientActionId ?? Crypto.randomUUID();
      const data = await confirmPublication<{ id: string }>({
        id, account,
        insert: () => account.client.from("stories").insert({
          id,
          author_id: account.userId,
          media_asset_id: payload.mediaAssetId,
          caption: payload.caption ?? null,
          status: "approved",
        }).select("id").single(),
        findExisting: () => account.client.from("stories").select("id")
          .eq("id", id).eq("author_id", account.userId).is("deleted_at", null).maybeSingle(),
      });
      return data.id;
    });
  }

  const { userId: _userId, clientActionId: _clientActionId, ...requestPayload } = payload;
  const response = await apiClient.post<CreateStoryResponse>("/api/stories", requestPayload);
  if (!response.storyId) {
    throw new Error("Invalid create story payload");
  }

  return response.storyId;
}

export async function deleteLiveStory(storyId: string): Promise<void> {
  if (isSyntheticActivityId(storyId)) throw syntheticActivityReadOnlyError();
  if (isSupabaseAuthEnabled()) {
    const currentUserId = await getSupabaseSocialUserId("delete stories");
    const { data, error } = await supabase
      .from("stories")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", storyId)
      .eq("author_id", currentUserId)
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data?.id) throw new Error("Story was not found or cannot be deleted.");
    return;
  }

  await apiClient.delete(`/api/stories/${encodeURIComponent(storyId)}`);
}

export async function fetchLiveStoryLike(storyId: string, userId: string): Promise<boolean> {
  if (isSyntheticActivityId(storyId)) {
    const engagement = await fetchSyntheticActivityEngagement([storyId], userId);
    return Boolean(engagement.get(storyId)?.liked);
  }
  if (isSupabaseAuthEnabled()) {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user?.id) {
      throw new Error("You must be signed in to view story likes");
    }
    const { data, error } = await supabase
      .from("story_reactions")
      .select("story_id")
      .eq("story_id", storyId)
      .eq("user_id", authData.user.id)
      .maybeSingle();
    if (error) throw error;
    return Boolean(data?.story_id);
  }

  const response = await apiClient.get<StoryLikeResponse>(`/api/stories/${encodeURIComponent(storyId)}/like`);
  return Boolean(response.data?.liked);
}

export async function setLiveStoryLike(storyId: string, liked: boolean, userId: string): Promise<boolean> {
  if (isSyntheticActivityId(storyId)) {
    const result = await setSyntheticActivityInteraction(storyId, "like", liked, userId, "like");
    return result.enabled;
  }
  if (isSupabaseAuthEnabled()) {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user?.id) {
      throw new Error("You must be signed in to like stories");
    }
    if (!liked) {
      const { error } = await supabase
        .from("story_reactions")
        .delete()
        .eq("story_id", storyId)
        .eq("user_id", authData.user.id);
      if (error) throw error;
      return false;
    }

    const { error } = await supabase.from("story_reactions").upsert({
      story_id: storyId,
      user_id: authData.user.id,
      reaction: "like",
    }, { onConflict: "story_id,user_id" });
    if (error) throw error;
    return true;
  }

  const response = await apiClient.post<StoryLikeResponse>(`/api/stories/${encodeURIComponent(storyId)}/like`, { liked });
  return Boolean(response.data?.liked);
}

export async function sendLiveMessage(payload: SendMessagePayload, expectedSenderId: string, isCurrent: () => boolean = () => true, canDispatch: () => boolean = isCurrent): Promise<LiveMessage> {
  payload = { ...payload, clientMessageId: payload.clientMessageId ?? Crypto.randomUUID() };
  const clientMessageId = payload.clientMessageId!;
  return withMessageAccount(expectedSenderId, isCurrent, async account => {
    account.assertCurrent();
    // A foreground interruption blocks new delivery, not an acknowledgement already in flight.
    if (!canDispatch()) throw new Error("Not signed in");
    if (account.client) {
      const senderId = account.userId;
      if (isSameLiveUserId(payload.recipientId, senderId)) {
        throw new Error("You cannot message your own profile.");
      }

      let shared = getSharedEntity(payload);
      const shareIds = [payload.sharedServiceId, payload.sharedEventId, payload.sharedProfileId, payload.sharedPostId]
        .filter(id => id != null);
      if (shareIds.length > 1 || (shareIds.length === 1 && !shared)) throw new Error("Could not send message");
      const sharedId = shared ? rawSyntheticActivityId(shared.id)?.toLowerCase() : null;
      if (shared && (!sharedId || !isUuid(sharedId)
        || (shared.type === "profile" && shared.id.startsWith("ai:")))) throw new Error("Could not send message");
      const sharedById = shared ? await fetchSupabaseSyntheticShareMap([
        { sharedEntityType: shared.type, sharedEntityId: sharedId },
      ], { userId: account.userId, client: account.client, assertCurrent: account.assertCurrent }) : new Map<string, SyntheticSharePreview>();
      const preview = shared && sharedId ? sharedById.get(`${shared.type}:${sharedId}`) : undefined;
      if (shared && (!preview || (shared.id.startsWith("ai:") && preview.routeId !== `ai:${sharedId}`))) throw new Error("Could not send message");
      if (shared && isRestrictedPost(preview?.postVisibility)) shared = { ...shared, title: "Post", image: undefined };
      account.assertCurrent();
      if (!canDispatch()) throw new Error("Not signed in");
      const pendingImage = payload.type === "image" && payload.mediaStoragePath?.includes("/outbox-image-");
      const pendingAudio = payload.type === "voice" && payload.mediaStoragePath?.includes("/outbox-voice-");
      if ((pendingImage || pendingAudio) && payload.mediaStoragePath) {
        const upload = pendingAudio ? uploadSupabaseMessageAudio : uploadSupabaseMessageImage;
        const uploaded = await upload(senderId, payload.mediaUri ?? "", () => {
          account.assertCurrent();
          return canDispatch();
        }, { id: payload.mediaAssetId ?? "", path: payload.mediaStoragePath });
        account.assertCurrent();
        if (!canDispatch()) throw new Error("Not signed in");
        payload = { ...payload, mediaUri: uploaded.url };
      }
      if (payload.recipientIsSynthetic) {
        const syntheticSharedId = sharedId;
        const syntheticSourceActivityId = rawSyntheticActivityId(payload.syntheticSourceActivityId);
        const { data, error } = await account.client.rpc("send_beta_synthetic_profile_message_v2", {
          profile_id_value: payload.recipientId,
          body_value: payload.text,
          message_type_value: payload.type ?? "text",
          media_asset_id_value: payload.mediaAssetId ?? null,
          media_uri_value: payload.mediaAssetId ? null : payload.mediaUri ?? null,
          source_activity_id_value: syntheticSourceActivityId ?? null,
          shared_entity_type_value: shared?.type ?? null,
          shared_entity_id_value: syntheticSharedId && isUuid(syntheticSharedId) ? syntheticSharedId : null,
          shared_entity_title_value: shared?.title ?? null,
          shared_entity_image_value: null,
          shared_entity_meta_value: "Disclosed AI test content",
          client_message_id_value: clientMessageId,
        });
        account.assertCurrent();
        if (error) {
          if (error.code === "PGRST202" || error.code === "42883") {
            throw new Error("AI test chat needs a server update before sending. Your draft was kept.");
          }
          throw new Error(error.message || "Could not send message");
        }
        const sqlTrim = (value?: string) => value?.replace(/^ +| +$/g, "") || null;
        const row = requireMessageAcknowledgement(data, {
          clientMessageId, sourceActivityId: syntheticSourceActivityId ?? null,
          senderId, recipientId: payload.recipientId, conversationId: `ai-chat:${payload.recipientId}`,
          text: sqlTrim(payload.text) ?? "", type: payload.type ?? "text",
          mediaAssetId: payload.mediaAssetId ?? null,
          mediaUri: payload.mediaAssetId ? null : sqlTrim(payload.mediaUri),
          sharedEntityType: shared?.type ?? null,
          sharedEntityId: syntheticSharedId && isUuid(syntheticSharedId) ? syntheticSharedId : null,
          sharedEntityTitle: sqlTrim(shared?.title), sharedEntityImage: null,
          sharedEntityMeta: "Disclosed AI test content",
        }, clientMessageId);
        if (!Object.hasOwn(row, "sourceActivityId")) throw new Error("Could not read the saved message");
        const sentMessage = mapSyntheticMessage(row, new Map(), sharedById);
        return payload.mediaAssetId && payload.mediaUri ? { ...sentMessage, mediaUri: payload.mediaUri } : sentMessage;
      }

      const visibleShared = shared && sharedId ? { ...shared, id: sharedId } : null;
      const { data, error } = await account.client.rpc("send_message_idempotent", {
        target_user_id: payload.recipientId,
        message_client_id: clientMessageId,
        message_body: payload.text,
        message_kind_value: payload.type ?? "text",
        message_media_asset_id: payload.mediaAssetId ?? null,
        message_media_uri: payload.mediaAssetId ? null : payload.mediaUri ?? null,
        shared_entity_type_value: visibleShared?.type ?? null,
        shared_entity_id_value: visibleShared?.id ?? null,
        shared_entity_title_value: visibleShared?.title ?? null,
        shared_entity_image_value: null,
        shared_entity_meta_value: {},
        attachment_storage_path: payload.mediaStoragePath ?? null,
        attachment_media_url: payload.mediaAssetId ? null : payload.mediaUri ?? null,
        attachment_media_type: payload.type === "voice" ? "audio" : "image",
      });

      account.assertCurrent();
      if (error) throw new Error(error.message ?? "Could not send message");
      const row = requireMessageAcknowledgement(Array.isArray(data) ? (data.length === 1 ? data[0] : null) : data, {
        sender_id: senderId, client_message_id: clientMessageId, body: payload.text,
        message_type: payload.type ?? "text", media_asset_id: payload.mediaAssetId ?? null,
        media_uri: payload.mediaAssetId ? null : payload.mediaUri ?? null,
        shared_entity_type: visibleShared?.type ?? null, shared_entity_id: visibleShared?.id ?? null,
        shared_entity_title: visibleShared?.title ?? null, shared_entity_image: null,
        shared_entity_meta: {},
      }, clientMessageId, "created_at");
      if (typeof row.conversation_id !== "string" || !row.conversation_id.trim()) {
        throw new Error("Could not read the saved message");
      }
      const { data: members, error: membersError } = await account.client.from("conversation_members")
        .select("conversation_id, user_id").eq("conversation_id", row.conversation_id).limit(3);
      account.assertCurrent();
      if (membersError) throw membersError;
      requireMessageParticipants(members, row.conversation_id, senderId, payload.recipientId);
      const sentMessage = mapSupabaseMessage(row as SupabaseMessageRow, payload.recipientId, new Map(), new Set(), sharedById);
      return payload.mediaUri ? { ...sentMessage, mediaUri: payload.mediaUri } : sentMessage;
    }

    const { senderId: _senderId, ...requestPayload } = payload;
    const response = await requestJson<{ messageId?: unknown; data?: unknown }>("/api/messages/send", {
      method: "POST", headers: account.headers, body: JSON.stringify(requestPayload),
    });
    account.assertCurrent();
    if (!response || typeof response.messageId !== "string" || !response.messageId.trim()) {
      throw new Error("Could not read the saved message");
    }
    const apiText = payload.text.trim() || (payload.mediaUri && payload.type === "image" ? "Shared an image"
      : payload.mediaUri && payload.type === "voice" ? "Voice message" : payload.sharedPostId ? "Shared a post"
        : payload.sharedProfileId ? "Shared a profile" : payload.sharedEventId ? "Shared an event" : "Shared a service");
    const row = requireMessageAcknowledgement(response.data, {
      id: response.messageId,
      clientMessageId,
      senderId: account.userId,
      recipientId: toLiveUserId(payload.recipientId),
      text: apiText,
      sharedServiceId: payload.sharedServiceId?.trim() || null,
      sharedServiceName: payload.sharedServiceName?.trim() || null,
      sharedServiceImage: payload.sharedServiceImage?.trim() || null,
      sharedEventId: payload.sharedEventId?.trim() || null,
      sharedEventName: payload.sharedEventName?.trim() || null,
      sharedEventImage: payload.sharedEventImage?.trim() || null,
      sharedProfileId: payload.sharedProfileId ? toLiveUserId(payload.sharedProfileId) : null,
      sharedProfileName: payload.sharedProfileName?.trim() || null,
      sharedProfileImage: payload.sharedProfileImage?.trim() || null,
      sharedPostId: payload.sharedPostId?.trim() || null,
      sharedPostName: payload.sharedPostName?.trim() || null,
      sharedPostImage: payload.sharedPostImage?.trim() || null,
      type: payload.type ?? "text",
      mediaUri: payload.mediaUri?.trim() || null,
    }, clientMessageId);
    return { ...row, conversationId: toLiveUserId(payload.recipientId.replace(/^api-person-/, "")) } as unknown as LiveMessage;
  });
}

export async function fetchLiveSyntheticMessagePage(recipientId: string, userId: string,
  options: { before?: MessageHistoryCursor; messageId?: string; isCurrent?: () => boolean } = {}): Promise<{ messages: LiveMessage[]; hasMore: boolean }> {
  const before = options.before ? requireSyntheticHistoryCursor(options.before, recipientId) : undefined;
  const messageId = options.messageId === undefined ? undefined : requireHistoryMessageId(options.messageId);
  if (before && messageId) throw new Error("Could not load messages. Try again.");
  return withMessageAccount(userId, options.isCurrent ?? (() => true), async account => {
    if (!account.client) throw new Error("Could not load messages. Try again.");
    const { data, error } = await account.client.rpc("beta_synthetic_profile_message_page", {
      profile_id_value: recipientId,
      result_limit: MESSAGE_HISTORY_LIMIT,
      before_created_at_value: before?.createdAt ?? null,
      before_message_id_value: before?.id ?? null,
      message_id_value: messageId ?? null,
    });
    account.assertCurrent();
    let page;
    if (error) {
      // Only an absent versioned RPC permits the complete legacy-history fallback.
      if (error.code !== "PGRST202") throw error;
      const legacy = await account.client.rpc("beta_synthetic_profile_messages", { profile_id_value: recipientId, result_limit: 500 });
      account.assertCurrent();
      if (legacy.error) throw legacy.error;
      page = completeLegacySyntheticPage(legacy.data, account.userId, recipientId, MESSAGE_HISTORY_LIMIT, before, messageId);
    } else {
      page = requireSyntheticHistoryPage(data, account.userId, recipientId, MESSAGE_HISTORY_LIMIT, before, messageId);
    }
    const mediaAssetById = await fetchSupabaseSyntheticMessageMediaMap(page.rows, {
      userId: account.userId, client: account.client, assertCurrent: account.assertCurrent,
    });
    account.assertCurrent();
    const sharedById = await fetchSupabaseSyntheticShareMap(page.rows, {
      userId: account.userId, client: account.client, assertCurrent: account.assertCurrent,
    });
    account.assertCurrent();
    return { messages: page.rows.map(row => mapSyntheticMessage(row, mediaAssetById, sharedById)), hasMore: page.hasMore };
  });
}

export async function fetchLiveMessages(recipientId: string, userId: string, recipientIsSynthetic = false, options: { before?: MessageHistoryCursor; isCurrent?: () => boolean } = {}): Promise<LiveMessage[]> {
  if (!isSupabaseAuthEnabled()) return (await fetchLiveApiMessagePage(recipientId, userId, options)).messages;
  if (recipientIsSynthetic && isSupabaseAuthEnabled()) return (await fetchLiveSyntheticMessagePage(recipientId, userId, options)).messages;
  const before = options.before ? requireMessageHistoryCursor(options.before) : undefined;
  return withMessageAccount(userId, options.isCurrent ?? (() => true), async account => {
    if (before && (!account.client || recipientIsSynthetic)) throw new Error("Could not load messages. Try again.");
    if (account.client) {
      const readAccount = { userId: account.userId, client: account.client, assertCurrent: account.assertCurrent };
      let sharedConversationId = before?.conversationId;
      let lastMembershipId: string | undefined;
      while (!sharedConversationId) {
        let membershipsQuery = account.client
          .from("conversation_members")
          .select("conversation_id")
          .eq("user_id", account.userId)
          .order("conversation_id", { ascending: true })
          .limit(CONVERSATION_LIST_LIMIT);
        if (lastMembershipId) membershipsQuery = membershipsQuery.gt("conversation_id", lastMembershipId);
        const { data: currentMemberships, error: currentMembershipsError } = await membershipsQuery;
        account.assertCurrent();
        if (currentMembershipsError) throw currentMembershipsError;

        const conversationIds = requireHistoryConversationIds(currentMemberships, CONVERSATION_LIST_LIMIT);
        if (conversationIds.some((id, index) => (lastMembershipId && id <= lastMembershipId)
          || (index > 0 && id <= conversationIds[index - 1]))) throw new Error("Could not load messages. Try again.");
        if (conversationIds.length === 0) return [];

        const { data: sharedMemberships, error: sharedMembershipsError } = await account.client
          .from("conversation_members")
          .select("conversation_id")
          .eq("user_id", recipientId)
          .in("conversation_id", conversationIds);
        account.assertCurrent();
        if (sharedMembershipsError) throw sharedMembershipsError;

        const sharedIds = requireHistoryConversationIds(sharedMemberships, 1, conversationIds);
        sharedConversationId = sharedIds[0];
        if (!sharedConversationId) {
          if (conversationIds.length < CONVERSATION_LIST_LIMIT) return [];
          lastMembershipId = conversationIds[conversationIds.length - 1];
        }
      }

      const { data: members, error: membersError } = await account.client
        .from("conversation_members").select("conversation_id, user_id").eq("conversation_id", sharedConversationId).limit(3);
      account.assertCurrent();
      if (membersError) throw membersError;
      requireHistoryParticipants(members, sharedConversationId, account.userId, recipientId);

      let messagesQuery = account.client
        .from("messages")
        .select(SUPABASE_MESSAGE_SELECT)
        .eq("conversation_id", sharedConversationId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(MESSAGE_HISTORY_LIMIT);
      if (before) messagesQuery = messagesQuery.or(`created_at.lt.${before.createdAt},and(created_at.eq.${before.createdAt},id.lt.${before.id})`);
      const { data, error } = await messagesQuery;
      account.assertCurrent();
      if (error) throw error;

      const rows = requireOlderHistoryRows(requireSupabaseHistoryRows(data, account.userId, recipientId, sharedConversationId, MESSAGE_HISTORY_LIMIT), before);
      const [mediaAssetById, readReceiptMessageIds, sharedById] = await Promise.all([
        fetchSupabaseMessageMediaAssetMap(rows, readAccount),
        fetchSupabaseReadReceiptMessageIds(rows, recipientId, readAccount),
        fetchSupabaseSyntheticShareMap(rows.map(row => ({ sharedEntityType: row.shared_entity_type, sharedEntityId: row.shared_entity_id })), readAccount),
      ]);
      account.assertCurrent();
      return rows.map((row) => mapSupabaseMessage(row, recipientId, mediaAssetById, readReceiptMessageIds, sharedById));
    }

    throw new Error("Could not load messages. Try again.");
  });
}

export async function fetchLiveApiMessagePage(recipientId: string, userId: string,
  options: { before?: MessageHistoryCursor; messageId?: string; isCurrent?: () => boolean } = {}): Promise<{ messages: LiveMessage[]; hasMore: boolean }> {
  requireApiHistoryId(recipientId);
  const before = options.before ? requireApiHistoryCursor(options.before, recipientId) : undefined;
  const messageId = options.messageId === undefined ? undefined : requireApiHistoryId(options.messageId);
  if (before && messageId) throw new Error("Could not load messages. Try again.");
  return withMessageAccount(userId, options.isCurrent ?? (() => true), async account => {
    if (account.client) throw new Error("Could not load messages. Try again.");
    const query = new URLSearchParams({ limit: String(MESSAGE_HISTORY_LIMIT) });
    if (before) { query.set("beforeId", before.id); query.set("beforeCreatedAt", before.createdAt); }
    if (messageId) query.set("messageId", messageId);
    const response = await requestJson<unknown>(`/api/messages/${encodeURIComponent(recipientId)}/history?${query}`, { headers: account.headers });
    account.assertCurrent();
    return requireApiHistoryPage(response, account.userId, recipientId, MESSAGE_HISTORY_LIMIT, before, messageId);
  });
}

export async function fetchLiveConversationMessages(conversationId: string, userId: string, messageId?: string): Promise<LiveMessage[]> {
  if (!isSupabaseAuthEnabled()) return (await fetchLiveApiMessagePage(conversationId, userId, { messageId })).messages;
  if (conversationId.startsWith("ai-chat:")) {
    return (await fetchLiveSyntheticMessagePage(conversationId.slice("ai-chat:".length), userId, { messageId })).messages;
  }
  return withMessageAccount(userId, () => true, async account => {
    if (!account.client) throw new Error("Conversation is not available");
    const readAccount = { userId: account.userId, client: account.client, assertCurrent: account.assertCurrent };

    const { data: members, error: membersError } = await account.client
      .from("conversation_members")
      .select("conversation_id, user_id")
      .eq("conversation_id", conversationId);
    account.assertCurrent();
    if (membersError) throw membersError;

    const recipientId = requireHistoryParticipants(members, conversationId, account.userId);
    let messagesQuery = account.client
      .from("messages")
      .select(SUPABASE_MESSAGE_SELECT)
      .eq("conversation_id", conversationId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(MESSAGE_HISTORY_LIMIT);
    if (messageId) messagesQuery = messagesQuery.eq("id", messageId);
    const { data, error } = await messagesQuery;

    account.assertCurrent();
    if (error) throw error;

    const rows = requireSupabaseHistoryRows(data, account.userId, recipientId, conversationId, MESSAGE_HISTORY_LIMIT);
    if (messageId && rows.some(row => row.id !== messageId)) throw new Error("Could not load messages. Try again.");
    const [mediaAssetById, readReceiptMessageIds, sharedById] = await Promise.all([
      fetchSupabaseMessageMediaAssetMap(rows, readAccount),
      fetchSupabaseReadReceiptMessageIds(rows, recipientId, readAccount),
      fetchSupabaseSyntheticShareMap(rows.map(row => ({ sharedEntityType: row.shared_entity_type, sharedEntityId: row.shared_entity_id })), readAccount),
    ]);
    account.assertCurrent();
    return rows.map((row) => mapSupabaseMessage(row, recipientId, mediaAssetById, readReceiptMessageIds, sharedById));
  });
}

export async function markLiveConversationMessagesRead(
  conversationId: string,
  userId: string,
  messageIds: string[],
  isCurrent: () => boolean,
): Promise<string[]> {
  // AI test conversations contain only the current user's outgoing messages.
  if (isSupabaseAuthEnabled() && conversationId.startsWith("ai-chat:")) return [];
  if (!conversationId.trim() || !Array.isArray(messageIds) || messageIds.length > MESSAGE_HISTORY_LIMIT
    || Array.from(messageIds).some(id => typeof id !== "string" || !id.trim() || id.trim() !== id)) {
    throw new Error("Conversation is not available");
  }
  const requestedIds = [...new Set(messageIds)];
  if (!requestedIds.length) return [];
  return withMessageAccount(userId, isCurrent, async account => {
    if (!account.client) {
      const recipientId = toLiveUserId(conversationId);
      const response = await requestJson<{ data?: { userId?: unknown; recipientId?: unknown; messageIds?: unknown } }>(
        `/api/messages/${encodeURIComponent(recipientId)}/read`,
        { method: "POST", headers: account.headers, body: JSON.stringify({ messageIds: requestedIds }) },
      );
      account.assertCurrent();
      const confirmed = response?.data;
      if (confirmed?.userId !== account.userId || confirmed.recipientId !== recipientId
        || !Array.isArray(confirmed.messageIds) || confirmed.messageIds.length > requestedIds.length
        || Array.from(confirmed.messageIds).some(id => typeof id !== "string" || !requestedIds.includes(id))
        || new Set(confirmed.messageIds).size !== confirmed.messageIds.length) {
        throw new Error("Conversation is not available");
      }
      return confirmed.messageIds;
    }
    const { data: members, error: membersError } = await account.client
      .from("conversation_members")
      .select("conversation_id,user_id")
      .eq("conversation_id", conversationId)
      .eq("user_id", account.userId)
      .maybeSingle();
    account.assertCurrent();
    if (membersError) throw membersError;
    if (members?.conversation_id !== conversationId || members.user_id !== account.userId) {
      throw new Error("Conversation is not available");
    }

    const { data: incomingMessages, error: messagesError } = await account.client
      .from("messages")
      .select("id,conversation_id,sender_id,deleted_at")
      .eq("conversation_id", conversationId)
      .neq("sender_id", account.userId)
      .in("id", requestedIds)
      .is("deleted_at", null)
      .limit(MESSAGE_HISTORY_LIMIT);
    account.assertCurrent();
    if (messagesError) throw messagesError;
    if (!Array.isArray(incomingMessages) || incomingMessages.some(message =>
      !message || typeof message.id !== "string" || !requestedIds.includes(message.id)
      || message.conversation_id !== conversationId || message.deleted_at !== null
      || typeof message.sender_id !== "string" || !message.sender_id.trim() || message.sender_id === account.userId)
      || new Set(incomingMessages.map(message => message.id)).size !== incomingMessages.length) {
      throw new Error("Conversation is not available");
    }
    const eligibleIds = incomingMessages.map(message => message.id);
    if (!eligibleIds.length) return [];

    const readAt = new Date().toISOString();
    const { data: receipts, error: receiptError } = await account.client.from("message_read_receipts").upsert(
      eligibleIds.map((messageId) => ({
        message_id: messageId,
        user_id: account.userId,
        read_at: readAt,
      })),
      { onConflict: "message_id,user_id" },
    ).select("message_id,user_id,read_at");
    account.assertCurrent();
    if (receiptError) throw receiptError;
    if (!Array.isArray(receipts) || receipts.length !== eligibleIds.length
      || receipts.some(receipt => !receipt || !eligibleIds.includes(receipt.message_id)
        || receipt.user_id !== account.userId || typeof receipt.read_at !== "string"
        || Date.parse(receipt.read_at) !== Date.parse(readAt))
      || new Set(receipts.map(receipt => receipt.message_id)).size !== eligibleIds.length) {
      throw new Error("Conversation is not available");
    }
    return eligibleIds;
  });
}

export async function fetchLiveConversations(userId: string): Promise<Conversation[]> {
  return withMessageAccount(userId, () => true, async account => {
    if (account.client) {
      const readAccount = { userId: account.userId, client: account.client, assertCurrent: account.assertCurrent };
      const currentUserId = account.userId;
      const { data: syntheticConversationRows, error: syntheticConversationError } = await account.client.rpc("beta_synthetic_conversations");
      account.assertCurrent();
      if (syntheticConversationError) throw syntheticConversationError;
      const syntheticConversations = (Array.isArray(syntheticConversationRows) ? syntheticConversationRows : []).flatMap((row) => {
        const value = row && typeof row === "object" && "conversation" in row
          ? (row as { conversation?: unknown }).conversation
          : row;
        if (!value || typeof value !== "object") return [];
        const item = value as Record<string, unknown>;
        if (!item.id || !item.userId || !item.userName) return [];
        return [{
          id: String(item.id),
          userId: String(item.userId),
          userName: String(item.userName),
          userAvatar: typeof item.userAvatar === "string" ? item.userAvatar : "",
          lastMessage: typeof item.lastMessage === "string" ? item.lastMessage : "AI test chat",
          lastMessageIsSystem: typeof item.lastMessage !== "string",
          lastMessageTime: formatConversationTime(typeof item.lastMessageTime === "string" ? item.lastMessageTime : undefined),
          unreadCount: 0,
          online: false,
          isTyping: false,
          muted: false,
          verified: false,
        } satisfies Conversation];
      });

      const { data: currentMemberships, error: currentMembershipsError } = await account.client
        .from("conversation_members")
        .select("conversation_id, user_id")
        .eq("user_id", currentUserId)
        .limit(CONVERSATION_LIST_LIMIT);
      account.assertCurrent();
      if (currentMembershipsError) throw currentMembershipsError;

      const conversationIds = (currentMemberships as SupabaseConversationMemberRow[] | null ?? [])
        .map((row) => row.conversation_id)
        .filter(Boolean);
      if (conversationIds.length === 0) {
        return syntheticConversations;
      }

      const [otherMembershipsResult, messagesResult, incomingMessagesResult] = await Promise.all([
        account.client
          .from("conversation_members")
          .select("conversation_id, user_id")
          .in("conversation_id", conversationIds)
          .neq("user_id", currentUserId)
          .limit(CONVERSATION_LIST_LIMIT),
        account.client
          .from("messages")
          .select(SUPABASE_MESSAGE_SELECT)
          .in("conversation_id", conversationIds)
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(CONVERSATION_MESSAGE_SCAN_LIMIT),
        account.client
          .from("messages")
          .select("id,conversation_id")
          .in("conversation_id", conversationIds)
          .neq("sender_id", currentUserId)
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(UNREAD_MESSAGE_SCAN_LIMIT),
      ]);

      account.assertCurrent();
      if (otherMembershipsResult.error) throw otherMembershipsResult.error;
      if (messagesResult.error) throw messagesResult.error;
      if (incomingMessagesResult.error) throw incomingMessagesResult.error;

      const otherMembers = (otherMembershipsResult.data as SupabaseConversationMemberRow[] | null ?? []);
      const profileMap = await fetchSupabaseProfileSummaries(otherMembers.map((row) => row.user_id), readAccount);
      account.assertCurrent();
      const latestMessageByConversation = new Map<string, SupabaseConversationMessageRow>();
      for (const message of (messagesResult.data as SupabaseConversationMessageRow[] | null ?? [])) {
        if (!latestMessageByConversation.has(message.conversation_id)) {
          latestMessageByConversation.set(message.conversation_id, message);
        }
      }

      const unreadCounts = new Map<string, number>();
      const incomingMessages = incomingMessagesResult.data as { id: string; conversation_id: string }[] | null ?? [];
      const ownReadReceiptMessageIds = await fetchOwnReadReceiptMessageIds(incomingMessages.map((message) => message.id), readAccount);
      account.assertCurrent();
      for (const message of incomingMessages) {
        if (ownReadReceiptMessageIds.has(message.id)) continue;
        unreadCounts.set(message.conversation_id, (unreadCounts.get(message.conversation_id) ?? 0) + 1);
      }

      const realConversations = otherMembers
        .map((member) => {
          const profile = profileMap.get(member.user_id);
          if (!profile) return null;
          const latestMessage = latestMessageByConversation.get(member.conversation_id);
          return {
            id: member.conversation_id,
            userId: member.user_id,
            userName: profile?.name ?? "KurdLove member",
            userAvatar: profile?.avatar ?? "",
            lastMessage: latestMessage?.body || "New conversation",
            lastMessageIsSystem: !latestMessage?.body,
            lastMessageTime: formatConversationTime(latestMessage?.created_at),
            unreadCount: unreadCounts.get(member.conversation_id) ?? 0,
            online: profile?.online ?? false,
            isTyping: false,
            muted: false,
            verified: profile?.verified ?? false,
          };
        })
        .filter((conversation): conversation is NonNullable<typeof conversation> => Boolean(conversation))
        .sort((a, b) => {
          const aTime = latestMessageByConversation.get(a.id)?.created_at ?? "";
          const bTime = latestMessageByConversation.get(b.id)?.created_at ?? "";
          return new Date(bTime).getTime() - new Date(aTime).getTime();
        });
      return [...syntheticConversations, ...realConversations];
    }

    const response = await requestJson<ConversationsResponse>("/api/messages/conversations", { headers: account.headers });
    account.assertCurrent();
    if (!Array.isArray(response.data)) {
      throw new Error("Invalid conversations payload");
    }

    return response.data;
  });
}

export async function fetchLiveMatches(userId: string): Promise<LiveMatchSummary[]> {
  if (!isSupabaseAuthEnabled()) return [];
  return withMessageAccount(userId, () => true, async account => {
    if (!account.client) return [];
    const readAccount = { userId: account.userId, client: account.client, assertCurrent: account.assertCurrent };
    const currentUserId = account.userId;

    const { data, error } = await account.client
      .from("matches")
      .select("id, user_a_id, user_b_id, created_at")
      .or(`user_a_id.eq.${currentUserId},user_b_id.eq.${currentUserId}`)
      .is("unmatched_at", null)
      .order("created_at", { ascending: false })
      .limit(12);
    account.assertCurrent();
    if (error) throw error;

    const matchRows = (data as SupabaseMatchRow[] | null ?? []);
    const otherUserIds = matchRows.map((match) => match.user_a_id === currentUserId ? match.user_b_id : match.user_a_id);
    const profileMap = await fetchSupabaseProfileSummaries(otherUserIds, readAccount);
    account.assertCurrent();

    return matchRows
      .map((match) => {
        const otherUserId = match.user_a_id === currentUserId ? match.user_b_id : match.user_a_id;
        const profile = profileMap.get(otherUserId);
        if (!profile) return null;
        return {
          id: otherUserId,
          name: profile?.name?.split(" ")[0] || profile?.name || "Match",
          avatar: profile?.avatar ?? "",
          online: profile?.online ?? false,
          verified: profile?.verified ?? false,
          compatibility: 0,
          matchedAt: match.created_at,
        };
      })
      .filter((match): match is NonNullable<typeof match> => Boolean(match?.id));
  });
}

async function fetchAcceptedMessageRequestRecovery(account: PublicationAccount) {
  const accepted = new Map<string, SupabaseMessageRequestRow>();
  let cursor = "";
  // Read to exhaustion: completed requests must not crowd an older failed acceptance off page one.
  while (true) {
    account.assertCurrent();
    let query = account.client.from("message_requests")
      .select("id, sender_id, receiver_id, status, created_at")
      .eq("receiver_id", account.userId).eq("status", "accepted")
      .order("id", { ascending: true }).limit(MESSAGE_REQUEST_LIMIT);
    if (cursor) query = query.gt("id", cursor);
    const { data, error } = await query;
    account.assertCurrent();
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error("Invalid message requests payload");
    if (data.length === 0) break;
    for (const value of data) {
      if (typeof value?.sender_id !== "string" || !value.sender_id.trim() || value.sender_id === account.userId) {
        throw new Error("Invalid message requests payload");
      }
      const row = validateMessageRequestRow(value, { senderId: value.sender_id, receiverId: account.userId });
      if (row.status !== "accepted" || row.id <= cursor) throw new Error("Invalid message requests payload");
      accepted.set(row.id, row);
      cursor = row.id;
    }
  }
  if (accepted.size === 0) return { acceptedIds: new Set<string>(), requests: [] as SupabaseMessageRequestRow[] };

  const completedSenders = new Set<string>();
  cursor = "";
  while (true) {
    account.assertCurrent();
    let query = account.client.from("conversations")
      .select("id, deleted_at, own:conversation_members!inner(user_id), conversation_members(user_id)")
      .eq("own.user_id", account.userId).is("deleted_at", null)
      .order("id", { ascending: true }).limit(MESSAGE_REQUEST_LIMIT);
    if (cursor) query = query.gt("id", cursor);
    const { data, error } = await query;
    account.assertCurrent();
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error("Invalid conversation recovery payload");
    if (data.length === 0) break;
    for (const row of data) {
      if (!row || typeof row.id !== "string" || !row.id.trim() || row.id <= cursor
        || row.deleted_at !== null || !Array.isArray(row.conversation_members)
        || row.conversation_members.some((member: { user_id?: unknown } | null) => typeof member?.user_id !== "string" || !member.user_id.trim())) {
        throw new Error("Invalid conversation recovery payload");
      }
      const members = row.conversation_members.map((member: { user_id: string }) => member.user_id);
      // Match the RPC's live, exactly-two-member pair. Incomplete evidence keeps recovery visible.
      if (members.length === 2 && members.includes(account.userId)) {
        const peer = members.find((id: string) => id !== account.userId);
        if (peer) completedSenders.add(peer);
      }
      cursor = row.id;
    }
  }
  return {
    acceptedIds: new Set(accepted.keys()),
    requests: [...accepted.values()].filter(row => !completedSenders.has(row.sender_id)),
  };
}

export async function fetchLiveMessageRequests(userId: string): Promise<LiveMessageRequest[]> {
  return withMessageAccount(userId, () => true, async account => {
    if (account.client) {
      const readAccount = { userId: account.userId, client: account.client, assertCurrent: account.assertCurrent };
      const { data, error } = await account.client
        .from("message_requests")
        .select("id, sender_id, receiver_id, status, created_at")
        .eq("receiver_id", account.userId)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(MESSAGE_REQUEST_LIMIT);
      account.assertCurrent();
      if (error) throw error;

      if (!Array.isArray(data)) throw new Error("Invalid message requests payload");
      const pending = data.map(value => {
        if (typeof value?.sender_id !== "string" || !value.sender_id.trim() || value.sender_id === account.userId) {
          throw new Error("Invalid message requests payload");
        }
        const row = validateMessageRequestRow(value, { senderId: value.sender_id, receiverId: account.userId });
        if (row.status !== "pending") throw new Error("Invalid message requests payload");
        return row;
      });
      const recovery = await fetchAcceptedMessageRequestRecovery(readAccount);
      const rows = [...pending.filter(row => !recovery.acceptedIds.has(row.id)), ...recovery.requests]
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      const profileMap: Awaited<ReturnType<typeof fetchSupabaseProfileSummaries>> = new Map();
      for (let offset = 0; offset < rows.length; offset += MESSAGE_REQUEST_LIMIT) {
        const batch = await fetchSupabaseProfileSummaries(rows.slice(offset, offset + MESSAGE_REQUEST_LIMIT).map(row => row.sender_id), readAccount);
        for (const [id, profile] of batch) profileMap.set(id, profile);
      }
      account.assertCurrent();
      return rows.map((row) => {
        const profile = profileMap.get(row.sender_id);
        if (!profile) return null;
        return mapSupabaseMessageRequest(row, profile);
      }).filter((request): request is NonNullable<typeof request> => Boolean(request));
    }

    const response = await requestJson<MessageRequestsResponse>("/api/message-requests", { headers: account.headers });
    account.assertCurrent();
    if (!Array.isArray(response.data)) {
      throw new Error("Invalid message requests payload");
    }

    return response.data;
  });
}

type MessageRequestIdentity = { senderId: string; receiverId: string; id?: string };

function validateMessageRequestRow(value: unknown, expected: MessageRequestIdentity): SupabaseMessageRequestRow {
  const row = value as SupabaseMessageRequestRow | null;
  if (!row || Array.isArray(row) || typeof row.id !== "string" || !row.id.trim()
    || (expected.id !== undefined && row.id !== expected.id)
    || row.sender_id !== expected.senderId || row.receiver_id !== expected.receiverId
    || !["pending", "accepted", "declined"].includes(row.status)
    || typeof row.created_at !== "string" || !Number.isFinite(Date.parse(row.created_at))) {
    throw new Error("Invalid message request action payload");
  }
  return row;
}

async function readSupabaseMessageRequest(account: PublicationAccount, expected: MessageRequestIdentity) {
  account.assertCurrent();
  let query = account.client.from("message_requests")
    .select("id, sender_id, receiver_id, status, created_at")
    .eq("sender_id", expected.senderId).eq("receiver_id", expected.receiverId);
  if (expected.id !== undefined) query = query.eq("id", expected.id);
  const { data, error } = await query.maybeSingle();
  account.assertCurrent();
  if (error) throw error;
  return data === null ? null : validateMessageRequestRow(data, expected);
}

async function createSupabaseMessageRequest(targetUserId: string, account: PublicationAccount) {
  const expected = { senderId: account.userId, receiverId: targetUserId };
  let row = await readSupabaseMessageRequest(account, expected);
  const profileMap = await fetchSupabaseProfileSummaries([account.userId], account);
  account.assertCurrent();
  const profile = profileMap.get(account.userId);
  if (!profile) throw new Error("Message request sender is not available");
  if (!row) {
    try {
      const { data, error } = await account.client.from("message_requests")
        .insert({ sender_id: account.userId, receiver_id: targetUserId, status: "pending" })
        .select("id, sender_id, receiver_id, status, created_at").single();
      account.assertCurrent();
      if (error) throw error;
      row = validateMessageRequestRow(data, expected);
      if (row.status !== "pending") throw new Error("Invalid message request payload");
    } catch (error) {
      account.assertCurrent();
      // The pair is unique in the database. Confirm a lost response without another insert.
      row = await readSupabaseMessageRequest(account, expected);
      if (!row) throw error;
    }
  }
  return mapSupabaseMessageRequest(row, profile);
}

export async function createLiveMessageRequest(receiverId: string, userId: string, isCurrent: () => boolean): Promise<LiveMessageRequest> {
  if (!receiverId?.trim()) throw new Error("Invalid message request payload");
  if (!isSupabaseAuthEnabled()) throw new Error("Message requests require live Supabase mode.");
  return withMessageAccount(userId, isCurrent, async account => {
    if (!account.client) throw new Error("Message requests require live Supabase mode.");
    const targetUserId = toLiveUserId(receiverId);
    if (isSameLiveUserId(targetUserId, account.userId)) throw new Error("You cannot send a message request to your own profile.");
    return createSupabaseMessageRequest(targetUserId, { ...account, client: account.client });
  });
}

export async function startLiveConversationOrCreateMessageRequest(receiverId: string, userId: string, isCurrent: () => boolean): Promise<{ mode: "conversation" } | { mode: "request"; request: LiveMessageRequest }> {
  if (!receiverId?.trim()) throw new Error("Invalid message request payload");
  return withMessageAccount(userId, isCurrent, async account => {
    const targetUserId = toLiveUserId(receiverId);
    if (isSameLiveUserId(targetUserId, account.userId)) throw new Error("You cannot message your own profile.");
    if (!account.client) return { mode: "conversation" };
    const { data, error } = await account.client.rpc("create_dating_conversation", { target_user_id: targetUserId });
    account.assertCurrent();
    if (!error) {
      if (typeof data !== "string" || !isUuid(data)) throw new Error("Conversation is not available");
      return { mode: "conversation" };
    }
    if (error.code !== "42501" || !/requires a match or accepted message request/i.test(error.message)) throw error;
    const request = await createSupabaseMessageRequest(targetUserId, { ...account, client: account.client });
    return { mode: "request", request };
  });
}

export async function updateLiveMessageRequest(requestId: string, action: "accept" | "decline", userId: string, senderId: string, isCurrent: () => boolean): Promise<LiveMessageRequest> {
  if (!requestId?.trim() || !senderId?.trim() || isSameLiveUserId(senderId, userId)
    || (action !== "accept" && action !== "decline")) throw new Error("Invalid message request action payload");
  return withMessageAccount(userId, isCurrent, async account => {
    const nextStatus = action === "accept" ? "accepted" : "declined";
    if (account.client) {
      const writeAccount = { ...account, client: account.client };
      const expected = { id: requestId, senderId, receiverId: account.userId };
      let row = await readSupabaseMessageRequest(writeAccount, expected);
      if (!row || (row.status !== "pending" && row.status !== nextStatus)) throw new Error("Invalid message request action payload");
      const profileMap = await fetchSupabaseProfileSummaries([senderId], writeAccount);
      account.assertCurrent();
      const profile = profileMap.get(senderId);
      if (!profile) throw new Error("Message request sender is not available");
      if (row.status === "pending") {
        try {
          const { data, error } = await account.client.from("message_requests")
            .update({ status: nextStatus, updated_at: new Date().toISOString() })
            .eq("id", requestId).eq("sender_id", senderId).eq("receiver_id", account.userId).eq("status", "pending")
            .select("id, sender_id, receiver_id, status, created_at").single();
          account.assertCurrent();
          if (error) throw error;
          row = validateMessageRequestRow(data, expected);
          if (row.status !== nextStatus) throw new Error("Invalid message request action payload");
        } catch (error) {
          account.assertCurrent();
          row = await readSupabaseMessageRequest(writeAccount, expected);
          if (!row || row.status !== nextStatus) throw error;
        }
      }
      if (action === "accept") {
        const { data, error } = await account.client.rpc("create_dating_conversation", { target_user_id: senderId });
        account.assertCurrent();
        if (error) throw error;
        if (typeof data !== "string" || !isUuid(data)) throw new Error("Conversation is not available");
      }
      return mapSupabaseMessageRequest(row, profile);
    }
    const response = await requestJson<MessageRequestActionResponse>(`/api/message-requests/${encodeURIComponent(requestId)}/${action}`, {
      method: "POST", headers: account.headers, body: JSON.stringify({}),
    });
    account.assertCurrent();
    const row = response.data;
    if (!row || row.id !== requestId || row.userId !== senderId || row.recipientId !== account.userId || row.status !== nextStatus
      || typeof row.name !== "string" || typeof row.avatar !== "string" || typeof row.message !== "string"
      || typeof row.createdAt !== "string" || !Number.isFinite(Date.parse(row.createdAt))) {
      throw new Error("Invalid message request action payload");
    }
    return row;
  });
}

export async function fetchLivePostComments(postId: string, userId?: string, signal?: AbortSignal): Promise<LivePostComment[]> {
  if (isSupabaseAuthEnabled()) {
    if (isSyntheticActivityId(postId)) {
      return fetchSyntheticPostComments(postId, userId ?? "", signal);
    }
    return fetchSupabasePostComments(postId, userId ?? "", signal);
  }

  const response = await apiClient.get<PostCommentsResponse>(`/api/feed/${encodeURIComponent(postId)}/comments`);
  if (!Array.isArray(response.data)) {
    throw new Error("Invalid post comments payload");
  }

  return response.data;
}

export async function createLivePostComment(postId: string, body: string, userId: string, clientActionId = Crypto.randomUUID()): Promise<LivePostComment> {
  if (isSupabaseAuthEnabled()) {
    const cleanBody = body.trim();
    if (!cleanBody) throw new Error("Comment cannot be empty.");

    if (isSyntheticActivityId(postId)) {
      const rawPostId = rawSyntheticActivityId(postId);
      if (!rawPostId || !isUuid(rawPostId)) throw new Error("AI test post is not available");
      if (Array.from(cleanBody).length > 1000) throw new Error("Comment must contain between 1 and 1000 characters.");
      return withPublicationAccount(userId, async (account) => {
        const { data, error } = await account.client.rpc("create_beta_synthetic_post_comment", {
          post_activity_id_value: rawPostId,
          body_value: cleanBody,
        });
        if (error) throw error;
        const created = data && typeof data === "object" && !Array.isArray(data)
          ? data as Record<string, unknown> : null;
        if (!created || typeof created.id !== "string" || !isUuid(created.id)
          || created.postId !== postId || created.authorId !== account.userId || created.body !== cleanBody
          || created.likes !== 0 || created.liked !== false
          || typeof created.createdAt !== "string" || !Number.isFinite(Date.parse(created.createdAt))) {
          throw new Error("Invalid create AI test post comment payload");
        }
        return { id: created.id, postId, authorId: account.userId, body: cleanBody, likes: 0, liked: false, createdAt: created.createdAt };
      });
    }

    return createSupabasePostComment(postId, cleanBody, userId, clientActionId);
  }

  const response = await apiClient.post<CreatePostCommentResponse>(`/api/feed/${encodeURIComponent(postId)}/comments`, { body });
  if (!response.data?.id) {
    throw new Error("Invalid create post comment payload");
  }

  return response.data;
}

export async function deleteLivePostComment(postId: string, commentId: string, userId: string): Promise<void> {
  if (isSupabaseAuthEnabled()) {
    if (isSyntheticActivityId(commentId)) throw syntheticActivityReadOnlyError();
    if (isSyntheticActivityId(postId)) {
      const rawPostId = rawSyntheticActivityId(postId);
      if (!rawPostId || !isUuid(rawPostId) || !isUuid(commentId)) throw new Error("Comment is not available");
      return withPublicationAccount(userId, async (account) => {
        const { data, error } = await account.client.rpc("delete_beta_synthetic_post_comment", {
          post_activity_id_value: rawPostId,
          comment_id_value: commentId,
        });
        if (error) throw error;
        if (data !== true) throw new Error("Comment was not found or cannot be deleted.");
      });
    }
    return deleteSupabasePostComment(postId, commentId, userId);
  }

  const response = await apiClient.delete<DeletePostCommentResponse>(`/api/feed/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`);
  if (!response.data?.deleted) {
    throw new Error("Invalid delete post comment payload");
  }
}

export async function likeLivePost(postId: string, userId: string, liked = true, reaction = "like"): Promise<boolean> {
  if (isSyntheticActivityId(postId)) {
    const result = await setSyntheticActivityInteraction(postId, "like", liked, userId, reaction);
    return result.enabled;
  }
  if (isSupabaseAuthEnabled()) {
    return setSupabasePostReaction(postId, userId, liked, reaction);
  }

  const response = await apiClient.post<LikePostResponse>(`/api/feed/${encodeURIComponent(postId)}/like`, { liked });
  if (!response.data?.postId) {
    throw new Error("Invalid like post payload");
  }

  return Boolean(response.data.liked);
}

export async function likeLivePostComment(postId: string, commentId: string, userId: string, liked = true): Promise<{ liked: boolean; likes: number }> {
  if (isSupabaseAuthEnabled()) {
    if (isSyntheticActivityId(commentId)) {
      const [activity] = await fetchSyntheticActivities<SyntheticCommentActivity>("post_comment", { activityId: commentId, limit: 1 });
      const result = await setSyntheticActivityInteraction(commentId, "like", liked, userId, "like");
      return {
        liked: result.enabled,
        likes: Number(activity?.likes ?? 0) + result.count,
      };
    }
    if (isSyntheticActivityId(postId)) {
      const rawPostId = rawSyntheticActivityId(postId);
      if (!rawPostId || !isUuid(rawPostId) || !isUuid(commentId)) throw new Error("Comment is not available");
      return withPublicationAccount(userId, async (account) => {
        const { data, error } = await account.client.rpc("set_beta_synthetic_post_comment_reaction", {
          post_activity_id_value: rawPostId,
          comment_id_value: commentId,
          liked_value: liked,
        });
        if (error) throw error;
        const result = data && typeof data === "object" && !Array.isArray(data)
          ? data as Record<string, unknown> : null;
        if (!result || result.liked !== liked || typeof result.likes !== "number"
          || !Number.isSafeInteger(result.likes) || result.likes < 0) {
          throw new Error("Invalid AI test post comment reaction payload");
        }
        return { liked, likes: result.likes };
      });
    }
    return likeSupabasePostComment(postId, commentId, userId, liked);
  }

  const response = await apiClient.post<LikePostCommentResponse>(`/api/feed/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}/like`, { liked });
  if (!response.data?.commentId) {
    throw new Error("Invalid like post comment payload");
  }

  return {
    liked: Boolean(response.data.liked),
    likes: response.data.likes,
  };
}

export async function toggleLiveSavedItem(entityType: string, entityId: string, userId: string): Promise<boolean> {
  void userId;
  if (isSyntheticActivityId(entityId)) {
    return withPublicationAccount(userId, async (account) => {
      const engagement = await fetchSyntheticActivityEngagement([entityId], account.userId);
      account.assertCurrent();
      const current = engagement.get(entityId);
      if (!current) throw new Error("AI test content is not available.");
      const result = await setSyntheticActivityInteraction(entityId, "save", !current.saved, account.userId);
      return result.enabled;
    });
  }
  if (isSupabaseAuthEnabled()) {
    if (entityType === "profile" || entityType === "person" || entityType === "user") {
      const syntheticEngagement = await fetchSyntheticProfileEngagement([entityId], userId);
      const current = syntheticEngagement.get(entityId);
      if (current) {
        const result = await setSyntheticProfileInteraction(entityId, "save", !current.saved, userId);
        return result.enabled;
      }
    }
    const currentUserId = await getSupabaseSocialUserId("manage saved items");
    const { data: existing, error: existingError } = await supabase
      .from("saved_items")
      .select("item_id")
      .eq("user_id", currentUserId)
      .eq("item_type", entityType)
      .eq("item_id", entityId)
      .maybeSingle();
    if (existingError) throw existingError;

    if (existing?.item_id) {
      const { error } = await supabase
        .from("saved_items")
        .delete()
        .eq("user_id", currentUserId)
        .eq("item_type", entityType)
        .eq("item_id", entityId);
      if (error) throw error;
      return false;
    }

    const { error } = await supabase.from("saved_items").insert({
      user_id: currentUserId,
      item_type: entityType,
      item_id: entityId,
    });
    if (error) throw error;
    return true;
  }

  const response = await apiClient.post<SaveEntityResponse>("/api/saved", { entityType, entityId });
  if (!response.data?.entityId) {
    throw new Error("Invalid saved item payload");
  }

  return !response.data.removed;
}

export async function fetchLiveSavedItems(userId: string): Promise<LiveSavedItem[]> {
  void userId;
  if (isSupabaseAuthEnabled()) {
    const currentUserId = await getSupabaseSocialUserId("load saved items");
    const [{ data, error }, { data: syntheticSavedData, error: syntheticSavedError }] = await Promise.all([
      supabase
        .from("saved_items")
        .select("item_type, item_id, created_at")
        .eq("user_id", currentUserId)
        .order("created_at", { ascending: false })
        .limit(SAVED_ITEM_LIMIT),
      supabase.rpc("beta_synthetic_saved_items", { result_limit: SAVED_ITEM_LIMIT }),
    ]);
    if (error) throw error;
    if (syntheticSavedError) throw syntheticSavedError;

    const syntheticSavedItems = (Array.isArray(syntheticSavedData) ? syntheticSavedData : []).flatMap((row): LiveSavedItem[] => {
      const value = row && typeof row === "object" && "item" in row
        ? (row as { item?: unknown }).item
        : row;
      if (!value || typeof value !== "object") return [];
      const item = value as Record<string, unknown>;
      if (!item.id || !item.entityType || !item.entityId || !item.createdAt || !item.entityTitle) return [];
      return [{
        id: String(item.id),
        entityType: String(item.entityType),
        entityId: String(item.entityId),
        createdAt: String(item.createdAt),
        entityTitle: String(item.entityTitle),
        entityMeta: typeof item.entityMeta === "string" ? item.entityMeta : String(item.entityType),
        route: typeof item.route === "string" ? item.route : undefined,
      }];
    });

    const savedRows = (data ?? []) as { item_type: string; item_id: string; created_at: string }[];
    const idsForType = (types: string[]) => Array.from(new Set(
      savedRows
        .filter((item) => types.includes(item.item_type))
        .map((item) => item.item_id)
        .filter(Boolean),
    ));
    const profileIds = idsForType(["profile", "person", "user"]);
    const postIds = idsForType(["post"]);
    const questionIds = idsForType(["question"]);
    const eventIds = idsForType(["event"]);
    const serviceIds = idsForType(["service"]);

    const [profilesResult, postsResult, questionsResult, eventsResult, providersResult, servicesResult] = await Promise.all([
      profileIds.length
        ? supabase.from("profiles").select("user_id,display_name,bio,profile_completed_at,completion_score,is_synthetic_user").in("user_id", profileIds).eq("status", "active").not("profile_completed_at", "is", null).gte("completion_score", 70).eq("is_synthetic_user", false).is("deleted_at", null)
        : Promise.resolve({ data: [], error: null }),
      postIds.length
        ? supabase.from("posts").select("id,body,author_id").in("id", postIds).eq("status", "approved").is("deleted_at", null)
        : Promise.resolve({ data: [], error: null }),
      questionIds.length
        ? supabase.from("questions").select("id,title,body").in("id", questionIds).eq("status", "approved").is("deleted_at", null)
        : Promise.resolve({ data: [], error: null }),
      eventIds.length
        ? supabase.from("events").select("id,organizer_id,title,city,country,starts_at").in("id", eventIds).eq("status", "approved").is("deleted_at", null)
        : Promise.resolve({ data: [], error: null }),
      serviceIds.length
        ? supabase.from("service_providers").select("id,display_name,business_name,category,city,country").in("id", serviceIds).eq("status", "approved").is("deleted_at", null)
        : Promise.resolve({ data: [], error: null }),
      serviceIds.length
        ? supabase.from("services").select("id,provider_id,title,price_label,location_label,provider:service_providers(id,owner_id,status,deleted_at)").in("id", serviceIds).eq("status", "approved").is("deleted_at", null)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (profilesResult.error) throw profilesResult.error;
    if (postsResult.error) throw postsResult.error;
    if (questionsResult.error) throw questionsResult.error;
    if (eventsResult.error) throw eventsResult.error;
    if (providersResult.error) throw providersResult.error;
    if (servicesResult.error) throw servicesResult.error;

    const titleById = new Map<string, Pick<LiveSavedItem, "entityId" | "entityMeta" | "entityTitle" | "route" | "translationSource" | "entityTitleIsOriginal" | "entityMetaIsOriginal">>();
    ((profilesResult.data ?? []) as { user_id: string; display_name?: string | null; bio?: string | null }[]).forEach((profile) => {
      titleById.set(profile.user_id, {
        entityId: profile.user_id,
        entityTitle: profile.display_name || "KurdLove member",
        entityMeta: profile.bio || "Profile",
        entityTitleIsOriginal: Boolean(profile.display_name),
        entityMetaIsOriginal: Boolean(profile.bio),
        route: "/user-profile",
        translationSource: profile.bio ? { kind: "profile", id: profile.user_id, field: "bio", original: profile.bio,
          parentId: profile.user_id, ownerId: profile.user_id, memberId: currentUserId, slot: "meta" } : undefined,
      });
    });
    ((postsResult.data ?? []) as { id: string; body?: string | null; author_id?: string | null }[]).forEach((post) => {
      titleById.set(post.id, {
        entityId: post.id,
        entityTitle: post.body?.slice(0, 80) || "Community post",
        entityMeta: "Post",
        entityTitleIsOriginal: Boolean(post.body),
        entityMetaIsOriginal: false,
        route: "/post-detail",
        translationSource: post.body && post.author_id ? { kind: "post", id: post.id, field: "body", original: post.body,
          parentId: post.author_id, ownerId: post.author_id, memberId: currentUserId, slot: "title" } : undefined,
      });
    });
    ((questionsResult.data ?? []) as { id: string; title?: string | null; body?: string | null }[]).forEach((question) => {
      titleById.set(question.id, {
        entityId: question.id,
        entityTitle: question.title || "Question",
        entityMeta: question.body?.slice(0, 80) || "Q&A",
        entityTitleIsOriginal: Boolean(question.title),
        entityMetaIsOriginal: Boolean(question.body),
      });
    });
    ((eventsResult.data ?? []) as { id: string; organizer_id?: string | null; title?: string | null; city?: string | null; country?: string | null; starts_at?: string | null }[]).forEach((event) => {
      const location = [event.city, event.country].filter(Boolean).join(", ");
      titleById.set(event.id, {
        entityId: event.id,
        entityTitle: event.title || "Community event",
        entityMeta: location || event.starts_at || "Event",
        entityTitleIsOriginal: Boolean(event.title),
        entityMetaIsOriginal: Boolean(location || event.starts_at),
        route: "/event-detail",
        translationSource: event.title && event.organizer_id ? { kind: "event", id: event.id, field: "title", original: event.title,
          parentId: event.organizer_id, ownerId: event.organizer_id, memberId: currentUserId, slot: "title" } : undefined,
      });
    });
    ((providersResult.data ?? []) as { id: string; display_name?: string | null; business_name?: string | null; category?: string | null; city?: string | null; country?: string | null }[]).forEach((provider) => {
      const location = [provider.city, provider.country].filter(Boolean).join(", ");
      titleById.set(provider.id, {
        entityId: provider.id,
        entityTitle: provider.business_name || provider.display_name || "Service provider",
        entityMeta: [provider.category, location].filter(Boolean).join(" · ") || "Service",
        entityTitleIsOriginal: Boolean(provider.business_name || provider.display_name),
        entityMetaIsOriginal: Boolean(provider.category || location),
        route: "/service-profile",
      });
    });
    ((servicesResult.data ?? []) as { id: string; provider_id: string; title?: string | null; price_label?: string | null; location_label?: string | null;
      provider?: { id: string; owner_id?: string | null; status?: string; deleted_at?: string | null } | null }[]).forEach((service) => {
      titleById.set(service.id, {
        entityId: service.provider_id,
        entityTitle: service.title || "Service",
        entityMeta: [service.price_label, service.location_label].filter(Boolean).join(" · ") || "Service",
        entityTitleIsOriginal: Boolean(service.title),
        entityMetaIsOriginal: Boolean(service.price_label || service.location_label),
        route: "/service-profile",
        translationSource: service.title && service.provider?.id === service.provider_id && service.provider.owner_id
          && service.provider.status === "approved" && service.provider.deleted_at === null
          ? { kind: "service", id: service.id, field: "title", original: service.title, parentId: service.provider_id,
            ownerId: service.provider.owner_id, memberId: currentUserId, slot: "title" } : undefined,
      });
    });

    const liveSavedItems = (() => {
      return savedRows.flatMap((item) => {
        const resolved = titleById.get(item.item_id);
        if (!resolved) return [];

        return [{
          id: `${item.item_type}:${item.item_id}`,
          entityType: item.item_type,
          entityId: resolved.entityId,
          createdAt: item.created_at,
          entityTitle: resolved.entityTitle,
          entityMeta: resolved.entityMeta ?? item.item_type,
          entityTitleIsOriginal: resolved.entityTitleIsOriginal,
          entityMetaIsOriginal: resolved.entityMetaIsOriginal,
          route: resolved.route,
          translationSource: resolved.translationSource,
        } satisfies LiveSavedItem];
      });
    })();
    return [...liveSavedItems, ...syntheticSavedItems]
      .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
      .slice(0, SAVED_ITEM_LIMIT);
  }

  const response = await apiClient.get<SavedItemsResponse>("/api/saved");
  if (!Array.isArray(response.data)) {
    throw new Error("Invalid saved items payload");
  }

  return response.data;
}

export async function fetchLiveDatingActions(userId: string): Promise<LiveDatingAction[]> {
  void userId;
  if (isSupabaseAuthEnabled()) {
    const currentUserId = await getSupabaseSocialUserId("load dating actions");
    const [{ data, error }, { data: syntheticData, error: syntheticError }] = await Promise.all([
      supabase
        .from("dating_actions")
        .select("actor_id, target_id, action, created_at")
        .eq("actor_id", currentUserId)
        .order("created_at", { ascending: false })
        .limit(DATING_ACTION_HISTORY_LIMIT),
      supabase.rpc("beta_synthetic_dating_actions"),
    ]);

    if (error) throw error;
    if (syntheticError) throw syntheticError;

    const realActions = (data ?? []).map((action) => ({
      userId: action.actor_id,
      profileId: action.target_id,
      action: action.action as LiveDatingActionType,
      createdAt: action.created_at,
    }));
    const syntheticActions = (Array.isArray(syntheticData) ? syntheticData : []).flatMap((row) => {
      if (!row || typeof row !== "object") return [];
      const item = row as { profile_id?: unknown; action?: unknown; created_at?: unknown };
      if (!item.profile_id || !item.created_at || (item.action !== "pass" && item.action !== "like" && item.action !== "superlike")) return [];
      return [{
        userId: currentUserId,
        profileId: String(item.profile_id),
        action: item.action,
        createdAt: String(item.created_at),
        isSynthetic: true,
      } satisfies LiveDatingAction];
    });
    return [...realActions, ...syntheticActions]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, DATING_ACTION_HISTORY_LIMIT);
  }

  const response = await apiClient.get<DatingActionsResponse>("/api/dating-actions");
  if (!Array.isArray(response.data)) {
    throw new Error("Invalid dating actions payload");
  }

  return response.data;
}

export async function saveLiveDatingAction(userId: string, profileId: string, action: LiveDatingActionType, isCurrent: () => boolean = () => true): Promise<LiveDatingAction> {
  if (!userId || !profileId || isSameLiveUserId(profileId, userId) || !["pass", "like", "superlike"].includes(action)) {
    throw new Error("Invalid dating action");
  }
  return withMessageAccount(userId, isCurrent, async account => {
  if (account.client) {
    const syntheticEngagement = await fetchSyntheticProfileEngagement([profileId], userId);
    account.assertCurrent();
    if (syntheticEngagement.has(profileId)) {
      await setSyntheticProfileInteraction(profileId, action, true, userId);
      account.assertCurrent();
      return {
        userId,
        profileId,
        action,
        createdAt: new Date().toISOString(),
        matched: false,
        isSynthetic: true,
      };
    }
    const { data: payload, error } = await account.client.functions.invoke<DatingActionResponse>("dating-action", {
      body: { profileId, action },
    });
    account.assertCurrent();
    if (error) throw error;
    if (payload?.data?.userId !== userId || payload.data.profileId !== profileId || payload.data.action !== action || !Number.isFinite(Date.parse(payload.data.createdAt))) {
      throw new Error("Invalid dating action response");
    }
    return payload.data;
  }

  const response = await requestJson<DatingActionResponse>("/api/dating-actions", { method: "POST", headers: account.headers, body: JSON.stringify({ profileId, action }) });
  account.assertCurrent();
  if (response.data?.userId !== userId || response.data.profileId !== profileId || response.data.action !== action || !Number.isFinite(Date.parse(response.data.createdAt))) {
    throw new Error("Invalid dating action payload");
  }

  return response.data;
  });
}

export async function removeLiveDatingAction(userId: string, profileId: string, isCurrent: () => boolean = () => true): Promise<void> {
  if (!userId || !profileId || isSameLiveUserId(profileId, userId)) throw new Error("Invalid dating action");
  return withMessageAccount(userId, isCurrent, async account => {
  if (account.client) {
    const syntheticEngagement = await fetchSyntheticProfileEngagement([profileId], userId);
    account.assertCurrent();
    const syntheticAction = syntheticEngagement.get(profileId)?.datingAction;
    if (syntheticAction) {
      await setSyntheticProfileInteraction(profileId, syntheticAction, false, userId);
      account.assertCurrent();
      return;
    }
    const { data, error } = await account.client.functions.invoke("dating-action", {
      body: { profileId, action: "undo" },
    });
    account.assertCurrent();
    if (error) throw error;
    if (data?.data?.userId !== userId || data.data.profileId !== profileId || data.data.removed !== true) throw new Error("Invalid dating action response");
    return;
  }

  const response = await requestJson<{ data?: { userId?: string; profileId?: string; removed?: boolean } }>(`/api/dating-actions/${encodeURIComponent(profileId)}`, { method: "DELETE", headers: account.headers });
  account.assertCurrent();
  if (response.data?.userId !== userId || response.data.profileId !== profileId || response.data.removed !== true) throw new Error("Invalid dating action response");
  });
}
