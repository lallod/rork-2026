import { useState } from "react";
import { router } from "expo-router";
import { createEvent } from "@/services/mock-api";
import { appQueryClient } from "@/services/query-client";
import { useAppStore } from "@/store/app-store";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function useCreateEvent() {
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const addDraftEvent = useAppStore((state) => state.addDraftEvent);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [didSucceed, setDidSucceed] = useState(false);

  const canSubmit = !isSubmitting && title.trim().length > 4 && description.trim().length > 10;

  async function submitEvent() {
    if (!canSubmit) {
      return;
    }

    setIsSubmitting(true);

    try {
      const createdEvent = await createEvent({
        title: title.trim(),
        description: description.trim(),
        category: "Community"
      });

      if (createdEvent.id.startsWith("draft-")) {
        addDraftEvent({
          ...createdEvent,
          city,
          country
        });
      }
      await Promise.all([
        appQueryClient.invalidateQueries({ queryKey: ["events"] }),
        appQueryClient.invalidateQueries({ queryKey: ["home"] }),
        appQueryClient.invalidateQueries({ queryKey: ["notifications"] })
      ]);
      setDidSucceed(true);
      await delay(700);
      router.replace("/(tabs)/events");
    } finally {
      setIsSubmitting(false);
    }
  }

  return {
    canSubmit,
    city,
    country,
    didSucceed,
    description,
    isSubmitting,
    setDescription,
    setTitle,
    submitEvent,
    title
  };
}
