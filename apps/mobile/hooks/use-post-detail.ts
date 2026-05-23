import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { isBlockedComment, isBlockedFeedPost } from "@/lib/blocked-content";
import { handleTogglePostLike } from "@/services/actions";
import { createFeedPostComment, fetchFeedPostComments, fetchFeedPostDetail } from "@/services/mock-api";
import { appQueryClient } from "@/services/query-client";
import { useAppStore } from "@/store/app-store";

export function usePostDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const profile = useAppStore((state) => state.profile);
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

  const post = postQuery.data && !isBlockedFeedPost(blockedUserIds, postQuery.data) ? postQuery.data : undefined;
  const comments = useMemo(() => {
    const local = draftedPostComments.filter((item) => item.postId === id);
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
  const isLiked = post ? likedPostIds.includes(post.id) : false;
  const visibleLikes = post ? post.likes + (isLiked ? 1 : 0) : 0;
  const localCommentCount = post ? draftedPostComments.filter((item) => item.postId === post.id).length : 0;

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
      addDraftPostComment({
        ...comment,
        author: profile
      });
      await Promise.all([
        appQueryClient.invalidateQueries({ queryKey: ["post-comments", post.id] }),
        appQueryClient.invalidateQueries({ queryKey: ["post-detail", post.id] }),
        appQueryClient.invalidateQueries({ queryKey: ["home"] }),
        appQueryClient.invalidateQueries({ queryKey: ["notifications"] })
      ]);
      setCommentBody("");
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
    localCommentCount,
    post,
    postQuery,
    reportPost,
    setCommentBody,
    submitComment,
    toggleLikePost,
    visibleLikes
  };
}
