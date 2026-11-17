import { useState } from "react";
import { router } from "expo-router";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { createPost } from "@/services/mock-api";
import { pickImageFromLibrary } from "@/services/media";
import { appQueryClient } from "@/services/query-client";
import { useAppStore } from "@/store/app-store";
import { showAppAlert } from "@/lib/ui-alerts";
import { validateOptionalImageUrl } from "@/lib/media-input";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function useCreatePost() {
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const addDraftPost = useAppStore((state) => state.addDraftPost);
  const [caption, setCaption] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [imageBase64, setImageBase64] = useState<string | undefined>();
  const [imageMimeType, setImageMimeType] = useState<string | undefined>();
  const [isPickingImage, setIsPickingImage] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [didSucceed, setDidSucceed] = useState(false);

  const hasCaption = caption.trim().length > 8;
  const hasImage = Boolean(imageUrl.trim() || imageBase64);
  const canSubmit = !isSubmitting && (hasCaption || hasImage);

  async function submitPost() {
    if (!canSubmit) {
      return;
    }
    if (!imageBase64 && !validateOptionalImageUrl(imageUrl)) {
      return;
    }

    setIsSubmitting(true);

    try {
      const post = await createPost({
        caption: caption.trim(),
        mediaUrl: imageUrl.trim() || undefined,
        mediaBase64: imageBase64,
        mediaMimeType: imageMimeType
      });
      if (ALLOW_LOCAL_DATA_FALLBACK) {
        addDraftPost(post);
      }
      await Promise.all([
        appQueryClient.invalidateQueries({ queryKey: ["home"] }),
        appQueryClient.invalidateQueries({ queryKey: ["notifications"] })
      ]);
      setDidSucceed(true);
      await delay(700);
      router.replace("/");
    } catch (error) {
      showAppAlert("Could not publish story", error instanceof Error && error.message.trim() ? error.message : "Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function chooseImage() {
    if (isPickingImage) {
      return;
    }

    setIsPickingImage(true);
    try {
      const asset = await pickImageFromLibrary();
      if (asset?.uri) {
        setImageUrl(asset.uri);
        setImageBase64(asset.base64 ?? undefined);
        setImageMimeType(asset.mimeType ?? undefined);
      }
    } finally {
      setIsPickingImage(false);
    }
  }

  function updateImageUrl(value: string) {
    setImageUrl(value);
    setImageBase64(undefined);
    setImageMimeType(undefined);
  }

  return {
    canSubmit,
    chooseImage,
    caption,
    city,
    country,
    didSucceed,
    imageUrl,
    isPickingImage,
    isSubmitting,
    setCaption,
    setImageUrl: updateImageUrl,
    submitPost
  };
}
