import { useState } from "react";
import { router } from "expo-router";
import { questionCategories } from "@/constants/mock-data";
import { createQuestion } from "@/services/mock-api";
import { appQueryClient } from "@/services/query-client";
import { useAppStore } from "@/store/app-store";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function useCreateQuestion() {
  const profile = useAppStore((state) => state.profile);
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const addDraftQuestion = useAppStore((state) => state.addDraftQuestion);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState(questionCategories[0]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [didSucceed, setDidSucceed] = useState(false);

  const canSubmit = !isSubmitting && title.trim().length > 4 && body.trim().length > 10;

  async function submitQuestion() {
    if (!canSubmit) {
      return;
    }

    setIsSubmitting(true);

    try {
      const createdQuestion = await createQuestion({
        title: title.trim(),
        body: body.trim(),
        categoryLabel: category.label
      });

      if (createdQuestion.id.startsWith("draft-")) {
        addDraftQuestion({
          ...createdQuestion,
          author: profile,
          city,
          country
        });
      }
      await Promise.all([
        appQueryClient.invalidateQueries({ queryKey: ["questions"] }),
        appQueryClient.invalidateQueries({ queryKey: ["home"] }),
        appQueryClient.invalidateQueries({ queryKey: ["notifications"] })
      ]);
      setDidSucceed(true);
      await delay(700);
      router.replace("/(tabs)/ask");
    } finally {
      setIsSubmitting(false);
    }
  }

  return {
    body,
    canSubmit,
    category,
    city,
    country,
    didSucceed,
    isSubmitting,
    setBody,
    setCategory,
    setTitle,
    submitQuestion,
    title
  };
}
