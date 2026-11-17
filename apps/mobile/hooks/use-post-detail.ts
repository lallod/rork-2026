import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { isBlockedComment, isBlockedFeedPost } from "@/lib/blocked-content";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { showAppAlert } from "@/lib/ui-alerts";
import { handleTogglePostLike } from "@/services/actions";
import { createFeedPostComment, fetchFeedPostComments, fetchFeedPostDetail } from "@/services/mock-api";
import { appQueryClient } from "@/services/query-client";
import { useAppStore } from "@/store/app-store";

export function usePostDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const profile = useAppStore((state) => state.profile);
  const draftedPosts = useAppStore((state) => state.draftedPosts);
  const draftedPostComments = useAppStore((state) => state.draftedPostComments);
  const addDraftPostComment = useAppStore((state) => state.addDraftPostComment);
  const likedPostIds = useAppStore((state) => state.likedPostIds);
  const blockedUserIds = useAppStore((state) => state.blockedUserIds);
  const setModerationTarget = useAppStore((state) => state.setModerationTarget);
  const [commentBody, setCommentBody] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setCommentBody("");
    setIsSubmitting(false);
  }, [id]);

  const postQuery = useQuery({
    queryKey: ["post-detail", id],
    queryFn: () => fetchFeedPostDetail(id!),
    enabled: !!id
  });

  const commentsQuery = useQuery({
    queryKey: ["post-comments", id],
    queryFn: () => fetchFeedPostComments(id!),
    enabled: !!id
  });

  const localDraftPost = ALLOW_LOCAL_DATA_FALLBACK && id ? draftedPosts.find((item) => item.id === id) : undefined;
  const resolvedPost = localDraftPost ?? postQuery.data;
  const post = resolvedPost && !isBlockedFeedPost(blockedUserIds, resolvedPost) ? resolvedPost : undefined;
  const comments = useMemo(() => {
    const local = ALLOW_LOCAL_DATA_FALLBACK ? draftedPostComments.filter((item) => item.postId === id) : [];
    const remote = commentsQuery.data ?? [];
    const merged = [...local, ...remote];
    const seen = new Set<string>();
    return merged.filter((item) => {
      if (seen.has(item.id)) {
        return false;
      }
      seen.add(item.id);
      return !isBlockedComment(blockedUserIds, item);
    });
  }, [blockedUserIds, commentsQuery.data, draftedPostComments, id]);

  const canSubmitComment = commentBody.trim().length > 3 && !isSubmitting && !!post;
  const isLiked = Boolean(ALLOW_LOCAL_DATA_FALLBACK && post && likedPostIds.includes(post.id));
  const visibleLikes = post ? post.likes + (isLiked ? 1 : 0) : 0;
  const visibleCommentCount = comments.length;

  function toggleLikePost() {
    if (!post) {
      return;
    }

    void handleTogglePostLike(post.id);
  }

  async function submitComment() {
    if (!post || !canSubmitComment) {
      return;
    }

    setIsSubmitting(true);

    try {
      const comment = await createFeedPostComment(post.id, commentBody.trim());
      if (ALLOW_LOCAL_DATA_FALLBACK) {
        addDraftPostComment({
          ...comment,
          author: profile
        });
      }
      await Promise.all([
        appQueryClient.invalidateQueries({ queryKey: ["post-comments", post.id] }),
        appQueryClient.invalidateQueries({ queryKey: ["post-detail", post.id] }),
        appQueryClient.invalidateQueries({ queryKey: ["home"] }),
        appQueryClient.invalidateQueries({ queryKey: ["notifications"] })
      ]);
      setCommentBody("");
    } catch (error) {
      showAppAlert("Could not publish comment", error instanceof Error && error.message.trim() ? error.message : "Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function reportPost() {
    if (!post) {
      return;
    }

    setModerationTarget({ entityType: "post", entityId: post.id, label: post.caption.slice(0, 40) });
    router.push("/moderation/report");
  }

  return {
    canSubmitComment,
    commentBody,
    comments,
    commentsQuery,
    isLiked,
    isSubmitting,
    post,
    postQuery,
    reportPost,
    setCommentBody,
    submitComment,
    toggleLikePost,
    visibleCommentCount,
    visibleLikes
  };
}
