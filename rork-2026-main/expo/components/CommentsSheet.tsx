import React, { useState, useCallback, useEffect, useRef } from "react";
import { View, StyleSheet, Animated, Modal, Platform, type TextInput as NativeTextInput } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity, LocalizedPressable as Pressable , LocalizedText as Text, LocalizedTextInput as TextInput } from "@/components/LocalizedText";
import { Image } from "expo-image";
import * as Crypto from "expo-crypto";
import { useRouter } from "expo-router";
import { ChevronUp, Heart, Send, X, CornerDownRight, Flag, Trash2, RefreshCw } from "lucide-react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { MemberTranslationField } from "@/components/translation/MemberTranslationField";
import { SyntheticPostTranslation } from "@/components/translation/SyntheticPostTranslation";
import { AiPostMemberCommentTranslation } from "@/components/translation/AiPostMemberCommentTranslation";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { createLivePostComment, deleteLivePostComment, fetchLivePostComments, likeLivePostComment, type LiveFeedPost, type LivePostComment } from "@/lib/api/social";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalPostComments, findLocalPostComment, prependLocalPostComment, removeLocalPostComment, type LocalPostComment } from "@/lib/feed/localComments";
import { fetchLocalCommentLikes, saveLocalCommentLike, type LocalCommentLike } from "@/lib/feed/localCommentLikes";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { confirmAppAction, showAppAlert } from "@/lib/ui/alerts";
import * as Haptics from "@/lib/ui/haptics";

const INITIAL_INLINE_COMMENT_COUNT = 5;
const INLINE_COMMENT_BATCH_SIZE = 5;

interface Comment {
  id: string;
  userId: string;
  userName: string;
  userAvatar: string;
  text: string;
  timeAgo: string;
  likes: number;
  liked: boolean;
  replies: Comment[];
  isSynthetic?: boolean;
}

type CommentActionKind = "delete" | "report";

interface CommentActionSelection {
  comment: Comment;
  kind: CommentActionKind;
}

type LiveCommentSubmission = {
  body: string;
  clientActionId: string;
};

function isLocalPostId(postId: string, postSource?: "live" | "local") {
  if (postSource === "live") {
    return false;
  }
  if (postSource === "local") {
    return true;
  }

  const stablePostId = postId.replace(/-page-\d+$/, "");
  return stablePostId.startsWith("local-post-");
}

interface CommentsSheetProps {
  visible: boolean;
  onClose: () => void;
  postId: string;
  postSource?: "live" | "local";
  totalCount?: number;
  onCommentCountChange?: (delta: number) => void;
  onComposerFocus?: (input: NativeTextInput | null) => void;
}

function formatCommentTime(createdAt?: string) {
  if (!createdAt) return "Now";
  const createdTime = new Date(createdAt).getTime();
  if (!Number.isFinite(createdTime)) return "Now";
  const minutes = Math.max(0, Math.floor((Date.now() - createdTime) / 60_000));
  if (minutes < 1) return "Now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function mapLiveComment(comment: LivePostComment, currentUser: ReturnType<typeof useAppData>["currentUser"], liveCurrentUserId: string): Comment {
  const isCurrentUser = isSameLiveUserId(comment.authorId, currentUser.id) || isSameLiveUserId(comment.authorId, liveCurrentUserId);
  return {
    id: comment.id,
    userId: comment.authorId,
    userName: comment.author?.name ?? (isCurrentUser ? currentUser.name : "Community member"),
    userAvatar: comment.author?.avatar ?? (isCurrentUser ? currentUser.avatar : ""),
    text: comment.body,
    timeAgo: formatCommentTime(comment.createdAt),
    likes: comment.likes ?? 0,
    liked: Boolean(comment.liked),
    replies: [],
    isSynthetic: comment.isSynthetic,
  };
}

function mapLocalComment(comment: LocalPostComment): Comment {
  return {
    id: comment.id,
    userId: comment.userId,
    userName: comment.userName,
    userAvatar: comment.userAvatar,
    text: comment.text,
    timeAgo: comment.timeAgo,
    likes: comment.likes,
    liked: comment.liked,
    replies: comment.replies.map(mapLocalComment),
  };
}

function applyLocalCommentLikes(comments: Comment[], likes: LocalCommentLike[]) {
  const likeByCommentId = new Map(likes.map((like) => [like.commentId, like]));
  const applyLike = (comment: Comment): Comment => {
    const override = likeByCommentId.get(comment.id);
    const liked = override?.liked ?? comment.liked;
    let likeCount = comment.likes;
    if (override && override.liked !== comment.liked) {
      likeCount = override.liked ? comment.likes + 1 : Math.max(0, comment.likes - 1);
    }

    return {
      ...comment,
      liked,
      likes: likeCount,
      replies: comment.replies.map(applyLike),
    };
  };

  return comments.map(applyLike);
}

function filterPublicComments(comments: Comment[], canShowComment: (comment: Comment) => boolean): Comment[] {
  return comments
    .filter(canShowComment)
    .map((comment) => ({
      ...comment,
      replies: filterPublicComments(comment.replies, canShowComment),
    }));
}

function getCommentA11ySummary(comment: Comment) {
  const text = comment.text.replace(/\s+/g, " ").trim();
  return text.length > 48 ? `${text.slice(0, 48)}...` : text;
}

function getCommentLikeLabel(comment: Comment, liked: boolean) {
  const summary = getCommentA11ySummary(comment);
  const target = summary ? `${comment.userName}'s comment: ${summary}` : `${comment.userName}'s comment`;
  return liked ? `Unlike ${target}` : `Like ${target}`;
}

function incrementPostCommentCount(post: LiveFeedPost): LiveFeedPost {
  return { ...post, comments: post.comments + 1 };
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const initials = parts.slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");
  return initials || "?";
}

function CommentAvatar({ uri, name, isReply }: { uri: string; name: string; isReply: boolean }) {
  const { colors } = useTheme();
  const [imageFailed, setImageFailed] = useState(false);
  const avatarStyle = isReply ? styles.replyAvatar : styles.commentAvatar;

  if (!uri || imageFailed) {
    return (
      <View style={[avatarStyle, styles.avatarFallback, { backgroundColor: colors.secondary }]}>
        <Text style={[styles.avatarInitials, { color: colors.primary }]}>{getInitials(name)}</Text>
      </View>
    );
  }

  return (
    <Image
      source={{ uri }}
      style={[avatarStyle, { backgroundColor: colors.secondary }]}
      contentFit="cover"
      onError={() => setImageFailed(true)}
    />
  );
}

function CommentItem({ comment, postId, usesLiveDeletion, isReadOnly = false, isReply = false, isReplyDisabled = false, isLikeReadBlocked = false, isTranslationCurrent, onReply, onOpenActions }: { comment: Comment; postId: string; usesLiveDeletion: boolean; isReadOnly?: boolean; isReply?: boolean; isReplyDisabled?: boolean; isLikeReadBlocked?: boolean; isTranslationCurrent: () => boolean; onReply: (comment: Comment) => void; onOpenActions: (comment: Comment, kind: CommentActionKind) => void }) {
  const reducedMotion = useReducedMotion();
  const { colors } = useTheme();
  const { currentUser, isCurrentUserLoading, isCurrentUserError } = useAppData();
  const { dataSourceMode, authUserId } = useAppAccess();
  const liveCurrentUserId = dataSourceMode === "live" && isSupabaseAuthEnabled() ? authUserId ?? "" : toLiveUserId(currentUser.id);
  const canUseLiveIdentity = Boolean(liveCurrentUserId) && (dataSourceMode !== "live" || (!isCurrentUserLoading && !isCurrentUserError && isSameLiveUserId(currentUser.id, liveCurrentUserId)));
  const canReportComment = canUseLiveIdentity && !isSameLiveUserId(comment.userId, liveCurrentUserId);
  const isPendingLiveComment = usesLiveDeletion && comment.id.startsWith("local-comment-");
  const canDeleteComment = canUseLiveIdentity && !isReadOnly && !isPendingLiveComment && (comment.id.startsWith("local-comment-") || usesLiveDeletion) && isSameLiveUserId(comment.userId, liveCurrentUserId);
  const availableAction: CommentActionKind | null = canDeleteComment ? "delete" : canReportComment ? "report" : null;
  const queryClient = useQueryClient();
  const [liked, setLiked] = useState(comment.liked);
  const [likeCount, setLikeCount] = useState(comment.likes);
  const [isLiking, setIsLiking] = useState(false);
  const commentAccount = useSettingsAccount(liveCurrentUserId, JSON.stringify([dataSourceMode, usesLiveDeletion, postId, comment.id]));
  const likePending = useRef(false);
  const [showReplies, setShowReplies] = useState(false);
  const scaleAnim = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!likePending.current && !isLikeReadBlocked) {
      setLiked(comment.liked);
      setLikeCount(comment.likes);
    }
  }, [comment.liked, comment.likes, isLikeReadBlocked]);

  const handleLongPress = useCallback(() => {
    if (!availableAction) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onOpenActions(comment, availableAction);
  }, [availableAction, comment, onOpenActions]);

  const handleLike = useCallback(async () => {
    if (!commentAccount.isCurrent() || likePending.current || !canUseLiveIdentity || isLikeReadBlocked) return;
    if (usesLiveDeletion && comment.id.startsWith("local-comment-")) {
      showAppAlert("Could not update comment like", "Wait until the comment is posted, then try again.");
      return;
    }
    const nextLiked = !liked;
    likePending.current = true;
    setIsLiking(true);
    try {
      const commentQueryKey = usesLiveDeletion
        ? queryKeys.feed.comments(postId, liveCurrentUserId)
        : queryKeys.feed.localCommentLikes(liveCurrentUserId, postId);
      await queryClient.cancelQueries({ queryKey: commentQueryKey });
      if (!commentAccount.isCurrent()) return;
      if (!usesLiveDeletion) {
        const savedLike = await saveLocalCommentLike(liveCurrentUserId, postId, comment.id, nextLiked);
        if (savedLike.userId !== liveCurrentUserId || savedLike.postId !== postId || savedLike.commentId !== comment.id || savedLike.liked !== nextLiked) throw new Error("Could not update comment like");
        if (!commentAccount.isCurrent()) return;
        // Confirmed storage is independent of cache maintenance.
        try { await queryClient.cancelQueries({ queryKey: commentQueryKey }); } catch { /* Keep the confirmed result. */ }
        if (!commentAccount.isCurrent()) return;
        try {
          queryClient.setQueryData<LocalCommentLike[]>(commentQueryKey, (previous = []) => [
            savedLike, ...previous.filter((item) => item.commentId !== comment.id),
          ]);
        } catch { /* Retry reads independently. */ }
        setLiked(nextLiked);
        setLikeCount(nextLiked ? likeCount + 1 : Math.max(0, likeCount - 1));
      } else {
        const synced = await likeLivePostComment(postId, comment.id, liveCurrentUserId, nextLiked);
        if (!commentAccount.isCurrent()) return;
        await queryClient.cancelQueries({ queryKey: commentQueryKey });
        if (!commentAccount.isCurrent()) return;
        setLiked(synced.liked);
        setLikeCount(synced.likes);
        queryClient.setQueryData<LivePostComment[]>(commentQueryKey, (previous = []) => previous.map((item) => (
          item.id === comment.id ? { ...item, liked: synced.liked, likes: synced.likes } : item
        )));
      }
      if (!reducedMotion) Animated.sequence([
        Animated.timing(scaleAnim, { toValue: 1.3, duration: 80, useNativeDriver: Platform.OS !== "web" }),
        Animated.timing(scaleAnim, { toValue: 1, duration: 80, useNativeDriver: Platform.OS !== "web" }),
      ]).start();
    } catch {
      if (commentAccount.isCurrent()) showAppAlert("Could not update comment like", "Your like was not saved. Try again.");
    } finally {
      likePending.current = false;
      if (commentAccount.isCurrent()) setIsLiking(false);
    }
  }, [canUseLiveIdentity, comment.id, commentAccount, usesLiveDeletion, isLikeReadBlocked, likeCount, liked, liveCurrentUserId, postId, queryClient, scaleAnim, reducedMotion]);

  return (
    <View style={[styles.commentItem, isReply && styles.replyItem]}>
      <CommentAvatar uri={comment.userAvatar} name={comment.userName} isReply={isReply} />
      <View style={styles.commentContent}>
        <MemberTranslationField kind="comment" id={comment.id} parentId={postId} field="body"
          memberId={liveCurrentUserId} original={comment.text}
          eligible={usesLiveDeletion && canUseLiveIdentity && !comment.isSynthetic && !isPendingLiveComment}
          isAccessible={() => commentAccount.isCurrent() && isTranslationCurrent()}>
          {(ordinaryText) => (
            <AiPostMemberCommentTranslation id={comment.id} parentId={postId} ownerId={comment.userId}
              memberId={liveCurrentUserId} original={comment.text} displayText={ordinaryText}
              eligible={usesLiveDeletion && canUseLiveIdentity && !comment.isSynthetic && !isPendingLiveComment}
              isAccessible={() => commentAccount.isCurrent() && isTranslationCurrent()}>
              {(memberText) => (
                <SyntheticPostTranslation type="post_comment" id={comment.id} parentId={postId} ownerId={comment.userId}
                  memberId={liveCurrentUserId} original={comment.text} displayText={memberText}
                  eligible={usesLiveDeletion && canUseLiveIdentity && comment.isSynthetic === true && !isPendingLiveComment}
                  isAccessible={() => commentAccount.isCurrent() && isTranslationCurrent()}>
                  {(text) => (
                    <Pressable
                      style={({ pressed }) => [
                        styles.commentBody,
                        pressed && availableAction ? { backgroundColor: colors.secondary } : null,
                      ]}
                      disabled={!availableAction}
                      accessibilityState={{ disabled: !availableAction }}
                      aria-disabled={!availableAction}
                      delayLongPress={450}
                      onLongPress={handleLongPress}
                      accessibilityRole={availableAction ? "button" : undefined}
                      accessibilityLabel={`${comment.userName}: ${getCommentA11ySummary({ ...comment, text })}`}
                      accessibilityHint={availableAction ? `Long press to ${availableAction} this comment` : undefined}
                      accessibilityActions={availableAction ? [{ name: "longpress", label: `Open ${availableAction} action` }] : undefined}
                      onAccessibilityAction={(event) => {
                        if (event.nativeEvent.actionName === "longpress") handleLongPress();
                      }}
                      testID={availableAction ? `comment-hold-${availableAction}-${comment.id}` : undefined}
                    >
                      <Text translate={false} style={[styles.commentText, { color: colors.textSecondary }]}>
                        <Text translate={false} style={[styles.commentUser, { color: colors.foreground }]}>{comment.userName}</Text>{" "}
                        {text}
                      </Text>
                    </Pressable>
                  )}
                </SyntheticPostTranslation>
              )}
            </AiPostMemberCommentTranslation>
          )}
        </MemberTranslationField>
        <View style={styles.commentActions}>
          <Text style={[styles.commentTime, { color: colors.mutedForeground }]}>{comment.timeAgo}</Text>
          <TouchableOpacity style={styles.commentMetaButton} onPress={handleLike} activeOpacity={0.6} disabled={!canUseLiveIdentity || isLiking || isLikeReadBlocked} testID={`comment-like-${comment.id}`} accessibilityRole="button" accessibilityLabel={getCommentLikeLabel(comment, liked)} accessibilityState={{ disabled: !canUseLiveIdentity || isLiking || isLikeReadBlocked, busy: isLiking, selected: isLikeReadBlocked ? undefined : liked }} aria-disabled={!canUseLiveIdentity || isLiking || isLikeReadBlocked}>
            <View style={styles.commentLikeRow}>
              <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
                <Heart size={12} color={liked ? colors.primary : colors.mutedForeground} fill={liked ? colors.primary : "none"} />
              </Animated.View>
              <Text style={[styles.commentLikeCount, { color: liked ? colors.primary : colors.mutedForeground }]}>{isLikeReadBlocked ? "..." : likeCount}</Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.commentMetaButton, isReplyDisabled && styles.disabledAction]}
            activeOpacity={isReplyDisabled ? 1 : 0.6}
            accessibilityRole="button"
            accessibilityLabel={`Reply to ${comment.userName}`}
            accessibilityState={{ disabled: isReplyDisabled, busy: isReplyDisabled }}
            aria-disabled={isReplyDisabled}
            disabled={isReplyDisabled}
            onPress={() => onReply(comment)}
          >
            <Text style={[styles.commentReplyBtn, { color: colors.mutedForeground }]}>Reply</Text>
          </TouchableOpacity>
        </View>
        {comment.replies.length > 0 && !isReply && (
          <View>
            {!showReplies ? (
              <TouchableOpacity onPress={() => setShowReplies(true)} accessibilityRole="button" accessibilityLabel={`View ${comment.replies.length} ${comment.replies.length === 1 ? "reply" : "replies"}`} style={styles.viewRepliesBtn} activeOpacity={0.7}>
                <CornerDownRight size={12} color={colors.accent} />
                <Text style={[styles.viewRepliesText, { color: colors.accent }]}>View {comment.replies.length} {comment.replies.length === 1 ? "reply" : "replies"}</Text>
              </TouchableOpacity>
            ) : (
              comment.replies.map((reply) => <CommentItem key={reply.id} comment={reply} postId={postId} usesLiveDeletion={usesLiveDeletion} isReadOnly={Boolean(reply.isSynthetic)} isReply isReplyDisabled={isReplyDisabled} isLikeReadBlocked={isLikeReadBlocked} isTranslationCurrent={isTranslationCurrent} onReply={onReply} onOpenActions={onOpenActions} />)
            )}
          </View>
        )}
      </View>
    </View>
  );
}

export default React.memo(function CommentsSheet(props: CommentsSheetProps) {
  const { authUserId, dataSourceMode } = useAppAccess();
  const { currentUser } = useAppData();
  const threadKey = JSON.stringify([authUserId, dataSourceMode, currentUser.id, props.postId, props.postSource]);
  return <CommentsThread key={threadKey} {...props} />;
});

function CommentsThread({ visible, onClose, postId, postSource, totalCount = 0, onCommentCountChange, onComposerFocus }: CommentsSheetProps) {
  const inputRef = useRef<NativeTextInput>(null);
  const { colors } = useTheme();
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError } = useAppData();
  const { dataSourceMode, authUserId } = useAppAccess();
  const router = useRouter();
  const queryClient = useQueryClient();
  const usingLiveComments = dataSourceMode === "live" && !isLocalPostId(postId, postSource);
  const liveCurrentUserId = dataSourceMode === "live" && isSupabaseAuthEnabled() ? authUserId ?? "" : toLiveUserId(currentUser.id);
  const threadAccount = useSettingsAccount(liveCurrentUserId, JSON.stringify([dataSourceMode, postId, visible]));
  const sendPending = useRef<typeof threadAccount | null>(null);
  const deletePending = useRef(new Set<string>());
  const [isLocalSending, setIsLocalSending] = useState(false);
  const [inputText, setInputText] = useState("");
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [commentAction, setCommentAction] = useState<CommentActionSelection | null>(null);
  const [sendNotice, setSendNotice] = useState<string | null>(null);
  const pendingCommentSubmissionRef = useRef<LiveCommentSubmission | null>(null);
  const pendingLocalCommentRef = useRef<LocalPostComment | null>(null);
  const [visibleCommentCount, setVisibleCommentCount] = useState(INITIAL_INLINE_COMMENT_COUNT);
  useEffect(() => {
    setIsLocalSending(false);
    if (visible) {
      setVisibleCommentCount(INITIAL_INLINE_COMMENT_COUNT);
    } else {
      setCommentAction(null);
      pendingCommentSubmissionRef.current = null;
    }
  }, [postId, visible]);
  const commentsQuery = useQuery({
    queryKey: queryKeys.feed.comments(postId, liveCurrentUserId),
    queryFn: async ({ signal }) => {
      if (!threadAccount.isCurrent() || signal.aborted) throw new Error("Could not load comments");
      const comments = await fetchLivePostComments(postId, liveCurrentUserId, signal);
      if (!threadAccount.isCurrent() || signal.aborted) throw new Error("Could not load comments");
      return comments;
    },
    enabled: visible && usingLiveComments && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 10_000,
    retry: 1,
  });
  const localCommentsQuery = useQuery({
    queryKey: queryKeys.feed.localComments(postId),
    queryFn: ({ signal }) => fetchLocalPostComments(postId, signal),
    enabled: visible && !usingLiveComments && Boolean(liveCurrentUserId),
    refetchOnMount: "always",
    retry: false,
  });
  const localCommentLikesQuery = useQuery({
    queryKey: queryKeys.feed.localCommentLikes(liveCurrentUserId, postId),
    queryFn: async ({ signal }) => {
      if (!threadAccount.isCurrent() || signal.aborted) throw new Error("Could not load your reactions on this device.");
      const likes = await fetchLocalCommentLikes(liveCurrentUserId, postId);
      if (!threadAccount.isCurrent() || signal.aborted) throw new Error("Could not load your reactions on this device.");
      return likes;
    },
    enabled: visible && !usingLiveComments && Boolean(liveCurrentUserId),
    refetchOnMount: "always",
    retry: false,
  });
  const localCommentLikesReadBlocked = !usingLiveComments && !localCommentLikesQuery.isSuccess;
  const handleRetryCommentLikes = () => {
    if (!threadAccount.isCurrent() || !visible || !liveCurrentUserId || localCommentLikesQuery.isFetching) return;
    void localCommentLikesQuery.refetch().catch(() => {});
  };

  const liveCommentData = commentsQuery.data ?? [];
  const activeCommentsQuery = usingLiveComments ? commentsQuery : localCommentsQuery;
  const handleRetryComments = useCallback(() => {
    if (!threadAccount.isCurrent() || activeCommentsQuery.isFetching) return;
    void activeCommentsQuery.refetch().catch(() => {});
  }, [activeCommentsQuery, threadAccount]);
  const visibleComments = usingLiveComments
    ? liveCommentData.map((comment) => mapLiveComment(comment, currentUser, liveCurrentUserId))
    : applyLocalCommentLikes(localCommentsQuery.data?.map(mapLocalComment) ?? [], localCommentLikesQuery.data ?? []);
  const canShowComment = useCallback((comment: Comment) => {
    if (
      isSameLiveUserId(comment.userId, currentUser.id)
      || isSameLiveUserId(comment.userId, liveCurrentUserId)
    ) {
      return true;
    }

    if (usingLiveComments) {
      return true;
    }

    const profile = profiles.find((item) => isSameLiveUserId(item.id, comment.userId));
    return Boolean(profile && isPublicProfile(profile));
  }, [currentUser.id, liveCurrentUserId, profiles, usingLiveComments]);
  const publicVisibleComments = filterPublicComments(visibleComments, canShowComment);
  const inlineComments = publicVisibleComments.slice(0, visibleCommentCount);
  const hiddenCommentCount = Math.max(0, publicVisibleComments.length - inlineComments.length);
  const displayedTotalCount = Math.max(totalCount, publicVisibleComments.length);
  const isSending = isLocalSending;

  const handleSend = useCallback(async () => {
    if (!visible || !threadAccount.isCurrent() || sendPending.current === threadAccount || isSending) return;
    if (!inputText.trim()) return;
    if (!liveCurrentUserId || (usingLiveComments && (isCurrentUserLoading || isCurrentUserError || !isSameLiveUserId(currentUser.id, liveCurrentUserId)))) {
      setSendNotice("Wait for your profile to finish loading before commenting.");
      return;
    }
    const trimmedInput = inputText.trim();
    const replyMention = replyTo ? `@${replyTo.userName}` : "";
    const replyBody = replyTo && trimmedInput.toLowerCase().startsWith(replyMention.toLowerCase())
      ? trimmedInput.slice(replyMention.length).trim()
      : trimmedInput;
    if (replyTo && !replyBody) {
      setSendNotice("Write a reply before sending.");
      return;
    }
    const body = replyTo ? `${replyMention} ${replyBody}`.trim() : trimmedInput;
    sendPending.current = threadAccount;
    setIsLocalSending(true);
    setSendNotice(null);
    try {
      const commentsKey = usingLiveComments ? queryKeys.feed.comments(postId, liveCurrentUserId) : queryKeys.feed.localComments(postId);
      await queryClient.cancelQueries({ queryKey: commentsKey });
      if (!threadAccount.isCurrent()) return;
      if (usingLiveComments) {
        const previousSubmission = pendingCommentSubmissionRef.current;
        const submission = previousSubmission?.body === body ? previousSubmission : { body, clientActionId: Crypto.randomUUID() };
        pendingCommentSubmissionRef.current = submission;
        const createdComment = await createLivePostComment(postId, body, liveCurrentUserId, submission.clientActionId);
        if (!threadAccount.isCurrent()) return;
        await queryClient.cancelQueries({ queryKey: commentsKey });
        if (!threadAccount.isCurrent()) return;
        queryClient.setQueryData<LivePostComment[]>(commentsKey, (previous = []) => (
          previous.some((comment) => comment.id === createdComment.id) ? previous : [createdComment, ...previous]
        ));
        queryClient.setQueryData<LiveFeedPost>(queryKeys.feed.detail(postId), (previous) => (previous ? incrementPostCommentCount(previous) : previous));
        pendingCommentSubmissionRef.current = null;
        void queryClient.invalidateQueries({ queryKey: commentsKey }).catch(() => {});
      } else {
        const previousComment = pendingLocalCommentRef.current;
        const newComment: LocalPostComment = previousComment?.text === body ? previousComment : {
          id: `local-comment-${postId}-${Crypto.randomUUID()}`, postId, userId: liveCurrentUserId,
          userName: currentUser.name, userAvatar: currentUser.avatar, text: body, timeAgo: "Now",
          likes: 0, liked: false, replies: [], createdAt: new Date().toISOString(),
        };
        pendingLocalCommentRef.current = newComment;
        const nextComments = await prependLocalPostComment(newComment);
        if (!threadAccount.isCurrent()) return;
        const confirmed = findLocalPostComment(nextComments, newComment.id);
        if (!confirmed || confirmed.postId !== postId || confirmed.userId !== liveCurrentUserId || confirmed.text !== body) {
          throw new Error("LOCAL_COMMENT_CONFIRMATION_INVALID");
        }
        try {
          await queryClient.cancelQueries({ queryKey: commentsKey });
          if (!threadAccount.isCurrent()) return;
          queryClient.setQueryData(commentsKey, nextComments);
        } catch {
          // Cache maintenance cannot turn a confirmed save into a failed submission.
        }
        if (!threadAccount.isCurrent()) return;
        if (pendingLocalCommentRef.current === newComment) pendingLocalCommentRef.current = null;
        void Promise.resolve().then(() => {
          if (threadAccount.isCurrent()) return queryClient.invalidateQueries({ queryKey: commentsKey });
        }).catch(() => {});
      }
      setInputText("");
      setReplyTo(null);
      if (usingLiveComments) onCommentCountChange?.(1);
    } catch {
      if (threadAccount.isCurrent()) setSendNotice(usingLiveComments
        ? "Could not post comment. Your draft is still here."
        : "Could not save comment. Your draft is still here.");
    } finally {
      if (sendPending.current === threadAccount) sendPending.current = null;
      if (threadAccount.isCurrent()) setIsLocalSending(false);
    }
  }, [currentUser.avatar, currentUser.id, currentUser.name, inputText, isCurrentUserError, isCurrentUserLoading, isSending, liveCurrentUserId, onCommentCountChange, postId, queryClient, replyTo, threadAccount, usingLiveComments, visible]);

  const handleReply = useCallback((comment: Comment) => {
    if (isSending) return;
    setReplyTo(comment);
    setInputText((value) => value || `@${comment.userName} `);
    setSendNotice(null);
  }, [isSending]);

  const handleCancelReply = useCallback(() => {
    if (isSending) return;
    setReplyTo(null);
    setInputText("");
    setSendNotice(null);
  }, [isSending]);

  const handleReport = useCallback((comment: Comment) => {
    if (!threadAccount.isCurrent() || !visible) return;
    onClose();
    router.push({ pathname: "/report", params: { targetType: "comment", targetId: comment.id, postId } });
  }, [onClose, postId, router, threadAccount, visible]);

  const deleteCommentAfterConfirmation = useCallback(async (comment: Comment) => {
    if (!visible || !threadAccount.isCurrent() || deletePending.current.has(comment.id)
      || !isSameLiveUserId(comment.userId, liveCurrentUserId)) return;
    if (usingLiveComments && (!liveCurrentUserId || isCurrentUserLoading || isCurrentUserError)) {
      setSendNotice("Wait for your profile to finish loading before deleting this comment.");
      return;
    }
    if (!usingLiveComments && !comment.id.startsWith("local-comment-")) {
      setSendNotice("Only your locally created comments can be removed here.");
      return;
    }
    deletePending.current.add(comment.id);
    setSendNotice(null);
    try {
      const commentsKey = usingLiveComments ? queryKeys.feed.comments(postId, liveCurrentUserId) : queryKeys.feed.localComments(postId);
      await queryClient.cancelQueries({ queryKey: commentsKey });
      if (!threadAccount.isCurrent()) return;
      if (usingLiveComments) {
        await deleteLivePostComment(postId, comment.id, liveCurrentUserId);
        if (!threadAccount.isCurrent()) return;
        await queryClient.cancelQueries({ queryKey: commentsKey });
        if (!threadAccount.isCurrent()) return;
        queryClient.setQueryData<LivePostComment[]>(commentsKey, (previous = []) => previous.filter((item) => item.id !== comment.id));
        queryClient.setQueryData<LiveFeedPost>(queryKeys.feed.detail(postId), (previous) => (
          previous ? { ...previous, comments: Math.max(0, previous.comments - 1) } : previous
        ));
        void queryClient.invalidateQueries({ queryKey: commentsKey }).catch(() => {});
      } else {
        const nextComments = await removeLocalPostComment(postId, comment.id, liveCurrentUserId);
        if (!threadAccount.isCurrent()) return;
        if (!Array.isArray(nextComments) || findLocalPostComment(nextComments, comment.id)
          || nextComments.some((item) => item.postId !== postId)) throw new Error("LOCAL_COMMENT_CONFIRMATION_INVALID");
        try {
          await queryClient.cancelQueries({ queryKey: commentsKey });
          if (!threadAccount.isCurrent()) return;
          queryClient.setQueryData(commentsKey, nextComments);
        } catch {
          // The deletion is confirmed even if updating the query cache fails.
        }
        if (!threadAccount.isCurrent()) return;
        void Promise.resolve().then(() => {
          if (threadAccount.isCurrent()) return queryClient.invalidateQueries({ queryKey: commentsKey });
        }).catch(() => {});
      }
      setSendNotice("Comment deleted");
      if (usingLiveComments) onCommentCountChange?.(-1);
    } catch {
      if (threadAccount.isCurrent()) setSendNotice("Could not delete comment. Try again.");
    } finally {
      deletePending.current.delete(comment.id);
    }
  }, [isCurrentUserError, isCurrentUserLoading, liveCurrentUserId, onCommentCountChange, postId, queryClient, threadAccount, usingLiveComments, visible]);

  const handleDelete = useCallback((comment: Comment) => {
    const isLiveComment = usingLiveComments && !comment.id.startsWith("local-comment-");
    confirmAppAction(
      "Delete comment?",
      isLiveComment ? "This removes your comment from the live post." : "This removes your local comment from this device.",
      "Delete",
      () => {
        void deleteCommentAfterConfirmation(comment);
      },
    );
  }, [deleteCommentAfterConfirmation, usingLiveComments]);

  const handleOpenCommentActions = useCallback((comment: Comment, kind: CommentActionKind) => {
    setCommentAction({ comment, kind });
  }, []);

  const handleSelectedCommentAction = useCallback(() => {
    if (!commentAction) return;
    const selectedAction = commentAction;
    setCommentAction(null);
    if (selectedAction.kind === "delete") {
      handleDelete(selectedAction.comment);
      return;
    }
    handleReport(selectedAction.comment);
  }, [commentAction, handleDelete, handleReport]);

  if (!visible) return null;

  return (
    <View style={[styles.inlineThread, { borderTopColor: colors.border, backgroundColor: colors.card }]} testID="comments-inline">
      <View style={styles.inlineHeader}>
        <Text style={[styles.inlineTitle, { color: colors.foreground }]} testID="comments-count">
          {`${displayedTotalCount} ${displayedTotalCount === 1 ? "comment" : "comments"}`}
        </Text>
        <TouchableOpacity onPress={onClose} style={styles.collapseBtn} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Hide comments" testID="comments-close-button">
          <ChevronUp size={20} color={colors.mutedForeground} />
        </TouchableOpacity>
      </View>

      <View style={styles.commentsList}>
        {activeCommentsQuery.isError ? (
          <View style={styles.loadError} testID="comments-load-error">
            <Text accessibilityRole="alert" style={[styles.emptyText, { color: colors.destructive, flex: 1 }]}>Could not load comments</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Try again" testID="comments-retry"
              accessibilityState={{ disabled: activeCommentsQuery.isFetching, busy: activeCommentsQuery.isFetching }}
              disabled={activeCommentsQuery.isFetching} onPress={handleRetryComments} style={styles.retryButton}>
              <RefreshCw size={18} color={colors.primary} />
            </TouchableOpacity>
          </View>
        ) : null}
        {!usingLiveComments && localCommentLikesQuery.isError ? (
          <View style={styles.loadError} testID="comment-likes-load-error">
            <Text accessibilityRole="alert" style={[styles.emptyText, { color: colors.destructive, flex: 1 }]}>Could not load your reactions on this device.</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Retry loading reactions" testID="comment-likes-retry"
              accessibilityState={{ disabled: localCommentLikesQuery.isFetching, busy: localCommentLikesQuery.isFetching }}
              disabled={localCommentLikesQuery.isFetching} onPress={handleRetryCommentLikes} style={styles.retryButton}>
              <RefreshCw size={18} color={colors.primary} />
            </TouchableOpacity>
          </View>
        ) : null}
        {inlineComments.map((comment) => (
          <CommentItem key={comment.id} comment={comment} postId={postId} usesLiveDeletion={usingLiveComments} isReadOnly={Boolean(comment.isSynthetic)} isReplyDisabled={isSending} isLikeReadBlocked={localCommentLikesReadBlocked}
            isTranslationCurrent={() => threadAccount.isCurrent() && visible && !activeCommentsQuery.isError && !activeCommentsQuery.isFetching && deletePending.current.size === 0}
            onReply={handleReply} onOpenActions={handleOpenCommentActions} />
        ))}
        {publicVisibleComments.length === 0 && !activeCommentsQuery.isError ? (
          <View style={styles.emptyState}>
            <Text style={[styles.emptyText, { color: colors.foreground }]}>{activeCommentsQuery.isLoading ? "Loading comments..." : "No comments yet"}</Text>
            {!activeCommentsQuery.isLoading ? (
              <Text style={[styles.emptySubtext, { color: colors.mutedForeground }]}>Be the first to comment</Text>
            ) : null}
          </View>
        ) : null}
        {hiddenCommentCount > 0 ? (
          <TouchableOpacity
            style={styles.moreCommentsButton}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Show ${Math.min(hiddenCommentCount, INLINE_COMMENT_BATCH_SIZE)} more comments`}
            testID="comments-show-more"
            onPress={() => setVisibleCommentCount((count) => count + INLINE_COMMENT_BATCH_SIZE)}
          >
            <Text style={[styles.moreCommentsText, { color: colors.mutedForeground }]}>View {Math.min(hiddenCommentCount, INLINE_COMMENT_BATCH_SIZE)} more comments</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={[styles.inputSection, { borderTopColor: colors.border }]}>
        {replyTo && (
          <View style={styles.replyComposerRow}>
            <Text style={[styles.replyComposerText, { color: colors.mutedForeground }]}>Replying to <Text translate={false}>{replyTo.userName}</Text></Text>
            <TouchableOpacity style={[styles.replyCancelButton, isSending && styles.disabledAction]} accessibilityRole="button" accessibilityLabel="Cancel reply" accessibilityState={{ disabled: isSending, busy: isSending }} aria-disabled={isSending} disabled={isSending} activeOpacity={isSending ? 1 : 0.7} onPress={handleCancelReply}>
              <X size={14} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>
        )}
        {sendNotice ? <Text style={[styles.sendNotice, { color: colors.destructive }]}>{sendNotice}</Text> : null}
        <View style={styles.inputRow}>
          <CommentAvatar uri={currentUser.avatar} name={currentUser.name} isReply />
          <TextInput
            ref={inputRef}
            onFocus={() => onComposerFocus?.(inputRef.current)}
            onContentSizeChange={() => onComposerFocus?.(inputRef.current)}
            testID="comment-input"
            accessibilityLabel="Add a comment"
            accessibilityState={{ disabled: isSending, busy: isSending }}
            aria-disabled={isSending}
            editable={!isSending}
            style={[styles.textInput, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.cardBorder }, isSending && styles.disabledAction, WEB_TEXT_INPUT_RESET]}
            placeholder="Add a comment..."
            placeholderTextColor={colors.mutedForeground}
            value={inputText}
            onChangeText={isSending ? () => {} : setInputText}
            multiline
            maxLength={1000}
          />
          <TouchableOpacity
            style={[styles.sendBtn, { backgroundColor: inputText.trim() && !isSending && !(usingLiveComments && (isCurrentUserLoading || isCurrentUserError)) ? colors.primary : colors.card }]}
            onPress={handleSend}
            activeOpacity={0.7}
            disabled={!inputText.trim() || isSending || (usingLiveComments && (isCurrentUserLoading || isCurrentUserError))}
            testID="comment-send-button"
            accessibilityRole="button"
            accessibilityLabel="Send comment"
            accessibilityState={{ disabled: !inputText.trim() || isSending || (usingLiveComments && (isCurrentUserLoading || isCurrentUserError)), busy: isSending }}
            aria-disabled={!inputText.trim() || isSending || (usingLiveComments && (isCurrentUserLoading || isCurrentUserError))}
          >
            <Send size={16} color={inputText.trim() && !isSending && !(usingLiveComments && (isCurrentUserLoading || isCurrentUserError)) ? colors.primaryButtonText : colors.mutedForeground} />
          </TouchableOpacity>
        </View>
      </View>

      {commentAction ? <Modal
        transparent
        visible={Boolean(commentAction)}
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setCommentAction(null)}
      >
        <CommentActionFrame>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel="Close comment actions"
            onPress={() => setCommentAction(null)}
          />
          <View style={[styles.actionSheet, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={[styles.actionHandle, { backgroundColor: colors.border }]} />
            <View style={styles.actionPreview}>
              <Text translate={false} style={[styles.actionPreviewName, { color: colors.foreground }]}>{commentAction?.comment.userName}</Text>
              <Text translate={false} numberOfLines={2} style={[styles.actionPreviewText, { color: colors.textSecondary }]}>{commentAction?.comment.text}</Text>
            </View>
            <TouchableOpacity
              style={[styles.actionChoice, { borderTopColor: colors.border }]}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={commentAction?.kind === "delete" ? "Delete comment" : "Report comment"}
              testID={commentAction?.kind === "delete" ? "comment-action-delete" : "comment-action-report"}
              onPress={handleSelectedCommentAction}
            >
              {commentAction?.kind === "delete" ? (
                <Trash2 size={20} color={colors.destructive} />
              ) : (
                <Flag size={20} color={colors.destructive} />
              )}
              <View style={styles.actionChoiceCopy}>
                <Text style={[styles.actionChoiceTitle, { color: colors.destructive }]}>
                  {commentAction?.kind === "delete" ? "Delete comment" : "Report comment"}
                </Text>
                <Text style={[styles.actionChoiceDescription, { color: colors.mutedForeground }]}>
                  {commentAction?.kind === "delete"
                    ? "Remove your comment from this post."
                    : "Send this comment to the safety team for review."}
                </Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.actionCancel, { borderTopColor: colors.border }]}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Cancel comment action"
              testID="comment-action-cancel"
              onPress={() => setCommentAction(null)}
            >
              <Text style={[styles.actionCancelText, { color: colors.foreground }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </CommentActionFrame>
      </Modal> : null}
    </View>
  );
}

function CommentActionFrame({ children }: React.PropsWithChildren) {
  const insets = useSafeAreaInsets();
  return <View style={[styles.actionModalRoot, { paddingBottom: insets.bottom + 12, paddingTop: insets.top + 12 }]} testID="comment-action-sheet">{children}</View>;
}

const styles = StyleSheet.create({
  inlineThread: { borderTopWidth: StyleSheet.hairlineWidth },
  inlineHeader: { minHeight: 44, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingLeft: 14, paddingRight: 6 },
  inlineTitle: { fontSize: 13, fontWeight: "800" as const },
  collapseBtn: { width: 44, height: 44, justifyContent: "center", alignItems: "center" },
  commentsList: { paddingHorizontal: 14, paddingTop: 4, paddingBottom: 2 },
  commentItem: { flexDirection: "row", marginBottom: 10 },
  replyItem: { marginTop: 10, marginLeft: 8 },
  commentAvatar: { width: 32, height: 32, borderRadius: 16, marginRight: 10 },
  replyAvatar: { width: 28, height: 28, borderRadius: 14, marginRight: 8 },
  avatarFallback: { alignItems: "center", justifyContent: "center" },
  avatarInitials: { fontSize: 11, fontWeight: "900" as const },
  commentContent: { flex: 1 },
  commentBody: { minHeight: 48, justifyContent: "center", paddingVertical: 3, paddingHorizontal: 4, marginStart: -4, borderRadius: 6 },
  commentUser: { fontSize: 13, fontWeight: "800" as const },
  commentText: { fontSize: 13, lineHeight: 19 },
  commentActions: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 48, flexWrap: "wrap" },
  commentTime: { fontSize: 11 },
  commentMetaButton: { minHeight: 48, minWidth: 48, justifyContent: "center", alignItems: "center", paddingHorizontal: 4 },
  commentLikeRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  commentLikeCount: { fontSize: 11, fontWeight: "600" as const },
  commentReplyBtn: { fontSize: 11, fontWeight: "600" as const },
  viewRepliesBtn: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 5, marginTop: 6, paddingLeft: 4 },
  viewRepliesText: { fontSize: 12, fontWeight: "600" as const },
  moreCommentsButton: { minHeight: 44, justifyContent: "center", paddingLeft: 42 },
  moreCommentsText: { fontSize: 12, fontWeight: "700" as const },
  loadError: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 42 },
  retryButton: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  emptyState: { alignItems: "flex-start", paddingVertical: 12, paddingLeft: 42 },
  emptyText: { fontSize: 13, fontWeight: "700" as const },
  emptySubtext: { fontSize: 13, marginTop: 4 },
  inputSection: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 12 },
  replyComposerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 4, paddingBottom: 8 },
  replyCancelButton: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  replyComposerText: { fontSize: 12, fontWeight: "700" as const, flexShrink: 1 },
  sendNotice: { fontSize: 12, fontWeight: "800" as const, paddingHorizontal: 4, paddingBottom: 8 },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  textInput: { flex: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, maxHeight: 80, borderWidth: StyleSheet.hairlineWidth },
  sendBtn: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  actionModalRoot: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.46)", padding: 12, paddingBottom: Platform.OS === "ios" ? 24 : 12 },
  actionSheet: { width: "100%", maxWidth: 560, alignSelf: "center", borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, overflow: "hidden" },
  actionHandle: { width: 36, height: 4, borderRadius: 2, alignSelf: "center", marginTop: 9, marginBottom: 7 },
  actionPreview: { paddingHorizontal: 18, paddingTop: 5, paddingBottom: 14 },
  actionPreviewName: { fontSize: 13, fontWeight: "800" as const, marginBottom: 4 },
  actionPreviewText: { fontSize: 13, lineHeight: 18 },
  actionChoice: { minHeight: 64, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingVertical: 10 },
  actionChoiceCopy: { flex: 1 },
  actionChoiceTitle: { fontSize: 15, fontWeight: "800" as const },
  actionChoiceDescription: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  actionCancel: { minHeight: 52, borderTopWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  actionCancelText: { fontSize: 14, fontWeight: "800" as const },
  disabledAction: { opacity: 0.55 },
});
