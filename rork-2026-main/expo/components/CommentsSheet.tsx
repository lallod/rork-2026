import React, { useState, useCallback, useRef } from "react";
import { View, Text, StyleSheet, TouchableOpacity, TextInput, FlatList, Modal, Animated, KeyboardAvoidingView, Platform, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { Heart, Send, X, CornerDownRight } from "lucide-react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { createLivePostComment, fetchLivePostComments, likeLivePostComment, LivePostComment } from "@/lib/api/social";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalPostComments, prependLocalPostComment, type LocalPostComment } from "@/lib/feed/localComments";
import { fetchLocalCommentLikes, saveLocalCommentLike, type LocalCommentLike } from "@/lib/feed/localCommentLikes";

const WEB_APP_MAX_WIDTH = 430;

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
}

const MOCK_COMMENTS: Comment[] = [
  { id: "cm1", userId: "4", userName: "Naz Barzani", userAvatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&h=200&fit=crop&crop=face", text: "This is absolutely beautiful! The golden hour light on the citadel is magical \u2728", timeAgo: "1h", likes: 24, liked: true, replies: [{ id: "cm1r1", userId: "2", userName: "Lana Barwari", userAvatar: "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=200&h=200&fit=crop&crop=face", text: "Right? I could stare at this all day", timeAgo: "45m", likes: 8, liked: false, replies: [] }] },
  { id: "cm2", userId: "1", userName: "Dara Hawrami", userAvatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f?w=200&h=200&fit=crop&crop=face", text: "6,000 years of history in one frame. Our ancestors built something truly remarkable.", timeAgo: "2h", likes: 31, liked: false, replies: [] },
  { id: "cm3", userId: "5", userName: "Karwan Soran", userAvatar: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=200&h=200&fit=crop&crop=face", text: "Makes me miss home so much \uD83C\uDFD4\uFE0F", timeAgo: "3h", likes: 15, liked: false, replies: [{ id: "cm3r1", userId: "3", userName: "Rezan Khalid", userAvatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop&crop=face", text: "Same here brother. We need to plan a trip back!", timeAgo: "2h", likes: 5, liked: false, replies: [] }] },
];

const MOCK_COMMENTS_BY_POST_ID: Record<string, Comment[]> = {
  p1: MOCK_COMMENTS,
  p2: [
    { id: "cm-p2-1", userId: "3", userName: "Rezan Khalid", userAvatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop&crop=face", text: "The tanbur with synth layers sounds like a strong direction. Share a preview when it is ready.", timeAgo: "38m", likes: 18, liked: false, replies: [] },
    { id: "cm-p2-2", userId: "4", userName: "Naz Barzani", userAvatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&h=200&fit=crop&crop=face", text: "This blend feels very KurdLove. Traditional roots, modern sound.", timeAgo: "1h", likes: 11, liked: true, replies: [] },
  ],
  p3: [
    { id: "cm-p3-1", userId: "2", userName: "Lana Barwari", userAvatar: "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=200&h=200&fit=crop&crop=face", text: "The arches and courtyard references are beautiful. This could become a whole design series.", timeAgo: "52m", likes: 21, liked: false, replies: [] },
    { id: "cm-p3-2", userId: "1", userName: "Dara Hawrami", userAvatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f?w=200&h=200&fit=crop&crop=face", text: "Honoring tradition without copying it is exactly the hard part. Great topic.", timeAgo: "2h", likes: 14, liked: false, replies: [] },
  ],
  p4: [
    { id: "cm-p4-1", userId: "2", userName: "Lana Barwari", userAvatar: "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=200&h=200&fit=crop&crop=face", text: "This looks incredible. I would try this immediately.", timeAgo: "24m", likes: 27, liked: true, replies: [] },
    { id: "cm-p4-2", userId: "4", userName: "Naz Barzani", userAvatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&h=200&fit=crop&crop=face", text: "Kurdish food deserves this kind of presentation. Well done.", timeAgo: "1h", likes: 19, liked: false, replies: [] },
  ],
};

function getMockCommentsForPost(postId: string) {
  const basePostId = postId.replace(/-page-\d+$/, "");
  return MOCK_COMMENTS_BY_POST_ID[basePostId] ?? [];
}

interface CommentsSheetProps { visible: boolean; onClose: () => void; postId: string; onCommentAdded?: () => void; }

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

function mapLiveComment(comment: LivePostComment, currentUser: ReturnType<typeof useAppData>["currentUser"]): Comment {
  const isCurrentUser = isSameLiveUserId(comment.authorId, currentUser.id);
  return {
    id: comment.id,
    userId: comment.authorId,
    userName: comment.author?.name ?? (isCurrentUser ? currentUser.name : "Community member"),
    userAvatar: comment.author?.avatar ?? (isCurrentUser ? currentUser.avatar : currentUser.avatar),
    text: comment.body,
    timeAgo: formatCommentTime(comment.createdAt),
    likes: comment.likes ?? 0,
    liked: false,
    replies: [],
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

function CommentItem({ comment, postId, isReply = false, onReply }: { comment: Comment; postId: string; isReply?: boolean; onReply: (comment: Comment) => void }) {
  const { colors } = useTheme();
  const { currentUser } = useAppData();
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const { dataSourceMode } = useAppAccess();
  const queryClient = useQueryClient();
  const [liked, setLiked] = useState(comment.liked);
  const [likeCount, setLikeCount] = useState(comment.likes);
  const [showReplies, setShowReplies] = useState(false);
  const scaleAnim = useRef(new Animated.Value(1)).current;

  const handleLike = useCallback(async () => {
    const previousLiked = liked;
    const previousLikeCount = likeCount;
    const nextLiked = !previousLiked;

    Animated.sequence([
      Animated.timing(scaleAnim, { toValue: 1.3, duration: 80, useNativeDriver: Platform.OS !== "web" }),
      Animated.timing(scaleAnim, { toValue: 1, duration: 80, useNativeDriver: Platform.OS !== "web" }),
    ]).start();
    setLiked(nextLiked);
    setLikeCount((prev) => (nextLiked ? prev + 1 : Math.max(0, prev - 1)));

    if (dataSourceMode !== "live") {
      try {
        const savedLike = await saveLocalCommentLike(liveCurrentUserId, postId, comment.id, nextLiked);
        queryClient.setQueryData<LocalCommentLike[]>(
          queryKeys.feed.localCommentLikes(liveCurrentUserId, postId),
          (previous = []) => [
            savedLike,
            ...previous.filter((item) => item.commentId !== comment.id),
          ],
        );
      } catch {
        setLiked(previousLiked);
        setLikeCount(previousLikeCount);
      }
      return;
    }

    if (comment.id.startsWith("local-comment-")) {
      return;
    }

    try {
      const synced = await likeLivePostComment(postId, comment.id, liveCurrentUserId, nextLiked);
      setLiked(synced.liked);
      setLikeCount(synced.likes);
      queryClient.setQueryData<LivePostComment[]>(queryKeys.feed.comments(postId), (previous = []) => previous.map((item) => (
        item.id === comment.id ? { ...item, likes: synced.likes } : item
      )));
    } catch {
      setLiked(previousLiked);
      setLikeCount(previousLikeCount);
    }
  }, [comment.id, dataSourceMode, likeCount, liked, liveCurrentUserId, postId, queryClient, scaleAnim]);

  return (
    <View style={[styles.commentItem, isReply && styles.replyItem]}>
      <Image source={{ uri: comment.userAvatar }} style={[isReply ? styles.replyAvatar : styles.commentAvatar, { backgroundColor: colors.secondary }]} contentFit="cover" />
      <View style={styles.commentContent}>
        <View style={[styles.commentBubble, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.commentUser, { color: colors.foreground }]}>{comment.userName}</Text>
          <Text style={[styles.commentText, { color: colors.textSecondary }]}>{comment.text}</Text>
        </View>
        <View style={styles.commentActions}>
          <Text style={[styles.commentTime, { color: colors.mutedForeground }]}>{comment.timeAgo}</Text>
          <TouchableOpacity onPress={handleLike} activeOpacity={0.6} testID={`comment-like-${comment.id}`} accessibilityLabel={liked ? "Unlike comment" : "Like comment"}>
            <View style={styles.commentLikeRow}>
              <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
                <Heart size={12} color={liked ? colors.primary : colors.mutedForeground} fill={liked ? colors.primary : "none"} />
              </Animated.View>
              <Text style={[styles.commentLikeCount, { color: liked ? colors.primary : colors.mutedForeground }]}>{likeCount}</Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity activeOpacity={0.6} onPress={() => onReply(comment)}>
            <Text style={[styles.commentReplyBtn, { color: colors.mutedForeground }]}>Reply</Text>
          </TouchableOpacity>
        </View>
        {comment.replies.length > 0 && !isReply && (
          <View>
            {!showReplies ? (
              <TouchableOpacity onPress={() => setShowReplies(true)} style={styles.viewRepliesBtn} activeOpacity={0.7}>
                <CornerDownRight size={12} color={colors.accent} />
                <Text style={[styles.viewRepliesText, { color: colors.accent }]}>View {comment.replies.length} {comment.replies.length === 1 ? "reply" : "replies"}</Text>
              </TouchableOpacity>
            ) : (
              comment.replies.map((reply) => <CommentItem key={reply.id} comment={reply} postId={postId} isReply onReply={onReply} />)
            )}
          </View>
        )}
      </View>
    </View>
  );
}

export default React.memo(function CommentsSheet({ visible, onClose, postId, onCommentAdded }: CommentsSheetProps) {
  const { colors } = useTheme();
  const { currentUser } = useAppData();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const { dataSourceMode } = useAppAccess();
  const queryClient = useQueryClient();
  const usingLiveComments = dataSourceMode === "live";
  const [inputText, setInputText] = useState("");
  const [comments, setComments] = useState<Comment[]>(() => getMockCommentsForPost(postId));
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [sendNotice, setSendNotice] = useState<string | null>(null);
  const commentsQuery = useQuery({
    queryKey: queryKeys.feed.comments(postId),
    queryFn: () => fetchLivePostComments(postId),
    enabled: visible && usingLiveComments,
    staleTime: 10_000,
    retry: 1,
  });
  const localCommentsQuery = useQuery({
    queryKey: queryKeys.feed.localComments(postId),
    queryFn: () => fetchLocalPostComments(postId),
    enabled: visible && !usingLiveComments,
    refetchOnMount: "always",
  });
  const localCommentLikesQuery = useQuery({
    queryKey: queryKeys.feed.localCommentLikes(liveCurrentUserId, postId),
    queryFn: () => fetchLocalCommentLikes(liveCurrentUserId, postId),
    enabled: visible && !usingLiveComments,
    refetchOnMount: "always",
  });
  const createCommentMutation = useMutation({
    mutationFn: (body: string) => createLivePostComment(postId, body, liveCurrentUserId),
    onSuccess: (createdComment) => {
      queryClient.setQueryData<LivePostComment[]>(queryKeys.feed.comments(postId), (previous = []) => (
        previous.some((comment) => comment.id === createdComment.id)
          ? previous
          : [createdComment, ...previous]
      ));
      void queryClient.invalidateQueries({ queryKey: queryKeys.feed.comments(postId) });
      onCommentAdded?.();
    },
  });

  const pendingLiveComments = comments.filter((comment) => comment.id.startsWith("local-comment-"));
  const visibleComments = usingLiveComments
    ? [...pendingLiveComments, ...(commentsQuery.data?.map((comment) => mapLiveComment(comment, currentUser)) ?? [])]
    : applyLocalCommentLikes([...(localCommentsQuery.data?.map(mapLocalComment) ?? []), ...comments], localCommentLikesQuery.data ?? []);
  const isSending = createCommentMutation.isPending;
  const webAvailableSheetHeight = Math.max(160, windowHeight - 16);
  const sheetMaxHeight = Platform.OS === "web"
    ? Math.min(webAvailableSheetHeight, 620)
    : windowHeight * 0.72;
  const sheetMinHeight = Platform.OS === "web"
    ? Math.min(Math.max(windowHeight * 0.72, 420), sheetMaxHeight)
    : Math.min(windowHeight * 0.62, 560);
  const sheetWidth = Platform.OS === "web"
    ? Math.min(WEB_APP_MAX_WIDTH, Math.max(320, windowWidth - 16))
    : "100%";

  const handleSend = useCallback(async () => {
    if (!inputText.trim()) return;
    const trimmedInput = inputText.trim();
    const previousReplyTo = replyTo;
    const replyMention = replyTo ? `@${replyTo.userName}` : "";
    const body = replyTo
      ? trimmedInput.toLowerCase().startsWith(replyMention.toLowerCase())
        ? trimmedInput
        : `${replyMention} ${trimmedInput}`
      : trimmedInput;
    setSendNotice(null);

    if (usingLiveComments) {
      const optimisticComment: Comment = {
        id: `local-comment-${postId}-${Date.now()}`,
        userId: currentUser.id,
        userName: currentUser.name,
        userAvatar: currentUser.avatar,
        text: body,
        timeAgo: "Now",
        likes: 0,
        liked: false,
        replies: [],
      };
      setComments((items) => [optimisticComment, ...items]);
      setInputText("");
      setReplyTo(null);
      try {
        await createCommentMutation.mutateAsync(body);
        setComments((items) => items.filter((item) => item.id !== optimisticComment.id));
      } catch {
        setComments((items) => items.filter((item) => item.id !== optimisticComment.id));
        setInputText(trimmedInput);
        setReplyTo(previousReplyTo);
        setSendNotice("Could not post comment. Your draft is still here.");
      }
      return;
    }

    const newComment: LocalPostComment = {
      id: `local-comment-${postId}-${Date.now()}`,
      postId,
      userId: currentUser.id,
      userName: currentUser.name,
      userAvatar: currentUser.avatar,
      text: body,
      timeAgo: "Now",
      likes: 0,
      liked: false,
      replies: [],
      createdAt: new Date().toISOString(),
    };
    try {
      const nextComments = await prependLocalPostComment(newComment);
      queryClient.setQueryData(queryKeys.feed.localComments(postId), nextComments);
      setInputText("");
      setReplyTo(null);
      onCommentAdded?.();
    } catch {
      setInputText(trimmedInput);
      setReplyTo(previousReplyTo);
      setSendNotice("Could not save comment locally. Your draft is still here.");
    }
  }, [createCommentMutation, currentUser.avatar, currentUser.id, currentUser.name, inputText, onCommentAdded, postId, queryClient, replyTo, usingLiveComments]);

  const handleReply = useCallback((comment: Comment) => {
    setReplyTo(comment);
    setInputText((value) => value || `@${comment.userName} `);
  }, []);

  return (
    <Modal visible={visible} animationType={Platform.OS === "web" ? "none" : "slide"} transparent onRequestClose={onClose}>
      <View style={[styles.overlay, Platform.OS === "web" && styles.webOverlay]}>
        <TouchableOpacity style={[styles.overlayBg, { backgroundColor: colors.isDark ? 'rgba(0,0,0,0.6)' : 'rgba(47,29,46,0.45)' }]} onPress={onClose} activeOpacity={1} />
        <KeyboardAvoidingView style={[styles.sheet, { backgroundColor: colors.background, width: sheetWidth, maxHeight: sheetMaxHeight, minHeight: sheetMinHeight }]} behavior={Platform.OS === "ios" ? "padding" : undefined} testID="comments-sheet">
          <View style={[styles.handle, { backgroundColor: colors.border }]} />
          <View style={[styles.sheetHeader, { borderBottomColor: colors.border }]}>
            <Text style={[styles.sheetTitle, { color: colors.foreground }]}>Comments</Text>
            <TouchableOpacity onPress={onClose} style={[styles.closeBtn, { backgroundColor: colors.card }]} activeOpacity={0.7} accessibilityLabel="Close comments" testID="comments-close-button">
              <X size={20} color={colors.foreground} />
            </TouchableOpacity>
          </View>
          <FlatList
            data={visibleComments}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => <CommentItem comment={item} postId={postId} onReply={handleReply} />}
            style={styles.commentsListWrap}
            contentContainerStyle={styles.commentsList}
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={
              <View style={styles.emptyState}>
                <Text style={[styles.emptyText, { color: colors.foreground }]}>{commentsQuery.isLoading ? "Loading comments..." : commentsQuery.isError ? "Could not load comments" : "No comments yet"}</Text>
                {!commentsQuery.isLoading && !commentsQuery.isError ? (
                  <Text style={[styles.emptySubtext, { color: colors.mutedForeground }]}>Be the first to comment</Text>
                ) : null}
              </View>
            }
          />
          <View style={[styles.inputSection, { borderTopColor: colors.border, backgroundColor: colors.secondary }]}>
            {replyTo && (
              <View style={styles.replyComposerRow}>
                <Text style={[styles.replyComposerText, { color: colors.mutedForeground }]}>Replying to {replyTo.userName}</Text>
                <TouchableOpacity activeOpacity={0.7} onPress={() => { setReplyTo(null); setInputText(""); }}>
                  <X size={14} color={colors.mutedForeground} />
                </TouchableOpacity>
              </View>
            )}
            {sendNotice ? <Text style={[styles.sendNotice, { color: colors.destructive }]}>{sendNotice}</Text> : null}
            <View style={styles.inputRow}>
              <TextInput
                testID="comment-input"
                accessibilityLabel="Add a comment"
                style={[styles.textInput, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.cardBorder }, WEB_TEXT_INPUT_RESET]}
                placeholder="Add a comment..."
                placeholderTextColor={colors.mutedForeground}
                value={inputText}
                onChangeText={setInputText}
                multiline
                maxLength={500}
              />
              <TouchableOpacity
                style={[styles.sendBtn, { backgroundColor: inputText.trim() ? colors.primary : colors.card }]}
                onPress={handleSend}
                activeOpacity={0.7}
                disabled={!inputText.trim() || isSending}
                testID="comment-send-button"
              >
                <Send size={16} color={inputText.trim() ? colors.primaryButtonText : colors.mutedForeground} />
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", alignItems: "center" },
  webOverlay: { position: "fixed" as "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 1000 },
  overlayBg: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  sheet: {
    maxWidth: WEB_APP_MAX_WIDTH,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    overflow: "hidden",
    alignSelf: "center",
  },
  handle: { width: 40, height: 4, borderRadius: 2, alignSelf: "center", marginTop: 10, marginBottom: 8 },
  sheetHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  sheetTitle: { fontSize: 17, fontWeight: "700" as const },
  closeBtn: { width: 32, height: 32, borderRadius: 16, justifyContent: "center", alignItems: "center" },
  commentsListWrap: { flex: 1 },
  commentsList: { paddingHorizontal: 14, paddingVertical: 12, paddingBottom: 18 },
  commentItem: { flexDirection: "row", marginBottom: 16 },
  replyItem: { marginTop: 10, marginLeft: 8 },
  commentAvatar: { width: 36, height: 36, borderRadius: 18, marginRight: 10 },
  replyAvatar: { width: 28, height: 28, borderRadius: 14, marginRight: 8 },
  commentContent: { flex: 1 },
  commentBubble: { borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, borderWidth: StyleSheet.hairlineWidth },
  commentUser: { fontSize: 13, fontWeight: "700" as const, marginBottom: 3 },
  commentText: { fontSize: 13, lineHeight: 19 },
  commentActions: { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 6, paddingLeft: 4 },
  commentTime: { fontSize: 11 },
  commentLikeRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  commentLikeCount: { fontSize: 11, fontWeight: "600" as const },
  commentReplyBtn: { fontSize: 11, fontWeight: "600" as const },
  viewRepliesBtn: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 8, paddingLeft: 4 },
  viewRepliesText: { fontSize: 12, fontWeight: "600" as const },
  emptyState: { alignItems: "center", paddingTop: 40 },
  emptyText: { fontSize: 16, fontWeight: "600" as const },
  emptySubtext: { fontSize: 13, marginTop: 4 },
  inputSection: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingTop: 10, paddingBottom: Platform.OS === "web" ? 12 : 30 },
  replyComposerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 4, paddingBottom: 8 },
  replyComposerText: { fontSize: 12, fontWeight: "700" as const },
  sendNotice: { fontSize: 12, fontWeight: "800" as const, paddingHorizontal: 4, paddingBottom: 8 },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  textInput: { flex: 1, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, fontSize: 14, maxHeight: 80, borderWidth: StyleSheet.hairlineWidth },
  sendBtn: { width: 38, height: 38, borderRadius: 19, justifyContent: "center", alignItems: "center" },
});
