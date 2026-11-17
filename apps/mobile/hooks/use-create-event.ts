import { useState } from "react";
import { router } from "expo-router";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { createEvent } from "@/services/mock-api";
import { pickImageFromLibrary } from "@/services/media";
import { appQueryClient } from "@/services/query-client";
import { useAppStore } from "@/store/app-store";
import { showAppAlert } from "@/lib/ui-alerts";
import { validateOptionalImageUrl } from "@/lib/media-input";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function useCreateEvent() {
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const addDraftEvent = useAppStore((state) => state.addDraftEvent);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("Community");
  const [coverImageUrl, setCoverImageUrl] = useState("");
  const [coverImageBase64, setCoverImageBase64] = useState<string | undefined>();
  const [coverImageMimeType, setCoverImageMimeType] = useState<string | undefined>();
  const [dateOffsetDays, setDateOffsetDays] = useState(7);
  const [time, setTime] = useState("19:00");
  const [isPickingCoverImage, setIsPickingCoverImage] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [didSucceed, setDidSucceed] = useState(false);

  const canSubmit = !isSubmitting && title.trim().length > 4 && description.trim().length > 10;

  function getStartsAt() {
    const date = new Date();
    date.setDate(date.getDate() + dateOffsetDays);
    const [hours, minutes] = time.split(":").map((part) => Number(part));
    date.setHours(Number.isFinite(hours) ? hours : 19, Number.isFinite(minutes) ? minutes : 0, 0, 0);
    return date.toISOString();
  }

  async function submitEvent() {
    if (!canSubmit) {
      return;
    }
    if (!coverImageBase64 && !validateOptionalImageUrl(coverImageUrl, { label: "Invalid cover image URL" })) {
      return;
    }

    setIsSubmitting(true);

    try {
      const createdEvent = await createEvent({
        title: title.trim(),
        description: description.trim(),
        category,
        coverImageUrl: coverImageUrl.trim() || undefined,
        coverImageBase64,
        coverImageMimeType,
        startsAt: getStartsAt()
      });

      if (ALLOW_LOCAL_DATA_FALLBACK) {
        addDraftEvent({
          ...createdEvent,
          city: createdEvent.city || city,
          country: createdEvent.country || country
        });
      }
      await Promise.all([
        appQueryClient.invalidateQueries({ queryKey: ["events"] }),
        appQueryClient.invalidateQueries({ queryKey: ["home"] }),
        appQueryClient.invalidateQueries({ queryKey: ["notifications"] })
      ]);
      setDidSucceed(true);
      await delay(700);
      router.replace("/events");
    } catch (error) {
      showAppAlert("Could not publish event", error instanceof Error && error.message.trim() ? error.message : "Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function chooseCoverImage() {
    if (isPickingCoverImage) {
      return;
    }

    setIsPickingCoverImage(true);
    try {
      const asset = await pickImageFromLibrary();
      if (asset?.uri) {
        setCoverImageUrl(asset.uri);
        setCoverImageBase64(asset.base64 ?? undefined);
        setCoverImageMimeType(asset.mimeType ?? undefined);
      }
    } finally {
      setIsPickingCoverImage(false);
    }
  }

  function updateCoverImageUrl(value: string) {
    setCoverImageUrl(value);
    setCoverImageBase64(undefined);
    setCoverImageMimeType(undefined);
  }

  return {
    canSubmit,
    category,
    chooseCoverImage,
    city,
    country,
    coverImageUrl,
    dateOffsetDays,
    didSucceed,
    description,
    isPickingCoverImage,
    isSubmitting,
    setCategory,
    setCoverImageUrl: updateCoverImageUrl,
    setDateOffsetDays,
    setDescription,
    setTime,
    setTitle,
    submitEvent,
    time,
    title
  };
}
