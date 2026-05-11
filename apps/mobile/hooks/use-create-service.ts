import { useState } from "react";
import { router } from "expo-router";
import { createService } from "@/services/mock-api";
import { appQueryClient } from "@/services/query-client";
import { useAppStore } from "@/store/app-store";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function useCreateService() {
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const addDraftService = useAppStore((state) => state.addDraftService);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("Community");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [didSucceed, setDidSucceed] = useState(false);

  const canSubmit = !isSubmitting && name.trim().length > 3 && description.trim().length > 10;

  async function submitService() {
    if (!canSubmit) {
      return;
    }

    setIsSubmitting(true);

    try {
      const createdService = await createService({
        name: name.trim(),
        description: description.trim(),
        category: category.trim() || "Community"
      });

      if (createdService.id.startsWith("draft-")) {
        addDraftService({
          ...createdService,
          city,
          country
        });
      }
      await Promise.all([
        appQueryClient.invalidateQueries({ queryKey: ["services"] }),
        appQueryClient.invalidateQueries({ queryKey: ["home"] }),
        appQueryClient.invalidateQueries({ queryKey: ["notifications"] })
      ]);
      setDidSucceed(true);
      await delay(700);
      router.replace("/(tabs)/services");
    } finally {
      setIsSubmitting(false);
    }
  }

  return {
    canSubmit,
    category,
    city,
    country,
    didSucceed,
    description,
    isSubmitting,
    name,
    setCategory,
    setDescription,
    setName,
    submitService
  };
}
