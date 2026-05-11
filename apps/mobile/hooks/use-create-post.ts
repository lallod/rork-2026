import { useState } from "react";
import { router } from "expo-router";
import { createPost } from "@/services/mock-api";
import { appQueryClient } from "@/services/query-client";
import { useAppStore } from "@/store/app-store";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function useCreatePost() {
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const addDraftPost = useAppStore((state) => state.addDraftPost);
  const [caption, setCaption] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [didSucceed, setDidSucceed] = useState(false);

  const canSubmit = !isSubmitting && caption.trim().length > 8;

  async function submitPost() {
    if (!canSubmit) {
      return;
    }

    setIsSubmitting(true);

    try {
      const post = await createPost({
        caption: caption.trim(),
        mediaUrl: imageUrl.trim() || undefined
      });
      if (post.id.startsWith("draft-")) {
        addDraftPost(post);
      }
      await Promise.all([
        appQueryClient.invalidateQueries({ queryKey: ["home"] }),
        appQueryClient.invalidateQueries({ queryKey: ["notifications"] })
      ]);
      setDidSucceed(true);
      await delay(700);
      router.replace("/(tabs)");
    } finally {
      setIsSubmitting(false);
    }
  }

  return {
    canSubmit,
    caption,
    city,
    country,
    didSucceed,
    imageUrl,
    isSubmitting,
    setCaption,
    setImageUrl,
    submitPost
  };
}
