import { useState } from "react";
import { router } from "expo-router";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { createService } from "@/services/mock-api";
import { pickImageFromLibrary } from "@/services/media";
import { appQueryClient } from "@/services/query-client";
import { useAppStore } from "@/store/app-store";
import { showAppAlert } from "@/lib/ui-alerts";
import { validateOptionalImageUrl } from "@/lib/media-input";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function useCreateService() {
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const addDraftService = useAppStore((state) => state.addDraftService);
  const [name, setName] = useState("");
  const [serviceName, setServiceName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("Barber");
  const [profileImageUrl, setProfileImageUrl] = useState("");
  const [profileImageBase64, setProfileImageBase64] = useState<string | undefined>();
  const [profileImageMimeType, setProfileImageMimeType] = useState<string | undefined>();
  const [coverImageUrl, setCoverImageUrl] = useState("");
  const [coverImageBase64, setCoverImageBase64] = useState<string | undefined>();
  const [coverImageMimeType, setCoverImageMimeType] = useState<string | undefined>();
  const [priceIndication, setPriceIndication] = useState("");
  const [duration, setDuration] = useState("");
  const [listingPeriod, setListingPeriod] = useState<"day" | "week" | "month" | "year">("week");
  const [isPickingProfileImage, setIsPickingProfileImage] = useState(false);
  const [isPickingCoverImage, setIsPickingCoverImage] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [didSucceed, setDidSucceed] = useState(false);

  const canSubmit = !isSubmitting && name.trim().length > 3 && serviceName.trim().length > 2 && description.trim().length > 10 && priceIndication.trim().length > 1;

  async function submitService() {
    if (!canSubmit) {
      return;
    }
    if (!profileImageBase64 && !validateOptionalImageUrl(profileImageUrl, { label: "Invalid logo URL" })) {
      return;
    }
    if (!coverImageBase64 && !validateOptionalImageUrl(coverImageUrl, { label: "Invalid cover image URL" })) {
      return;
    }

    setIsSubmitting(true);

    try {
      const createdService = await createService({
        name: name.trim(),
        serviceName: serviceName.trim(),
        description: description.trim(),
        category: category.trim() || "Community",
        profileImageUrl: profileImageUrl.trim() || undefined,
        profileImageBase64,
        profileImageMimeType,
        coverImageUrl: coverImageUrl.trim() || undefined,
        coverImageBase64,
        coverImageMimeType,
        priceIndication: priceIndication.trim(),
        duration: duration.trim(),
        listingPeriod
      });

      if (ALLOW_LOCAL_DATA_FALLBACK) {
        addDraftService({
          ...createdService,
          city: createdService.city || city,
          country: createdService.country || country
        });
      }
      await Promise.all([
        appQueryClient.invalidateQueries({ queryKey: ["services"] }),
        appQueryClient.invalidateQueries({ queryKey: ["home"] }),
        appQueryClient.invalidateQueries({ queryKey: ["notifications"] })
      ]);
      setDidSucceed(true);
      await delay(700);
      router.replace("/services");
    } catch (error) {
      showAppAlert("Could not create service", error instanceof Error && error.message.trim() ? error.message : "Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function chooseProfileImage() {
    if (isPickingProfileImage) {
      return;
    }

    setIsPickingProfileImage(true);
    try {
      const asset = await pickImageFromLibrary();
      if (asset?.uri) {
        setProfileImageUrl(asset.uri);
        setProfileImageBase64(asset.base64 ?? undefined);
        setProfileImageMimeType(asset.mimeType ?? undefined);
      }
    } finally {
      setIsPickingProfileImage(false);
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

  function updateProfileImageUrl(value: string) {
    setProfileImageUrl(value);
    setProfileImageBase64(undefined);
    setProfileImageMimeType(undefined);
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
    chooseProfileImage,
    city,
    country,
    coverImageUrl,
    didSucceed,
    description,
    duration,
    isPickingCoverImage,
    isPickingProfileImage,
    isSubmitting,
    listingPeriod,
    name,
    priceIndication,
    profileImageUrl,
    serviceName,
    setCategory,
    setCoverImageUrl: updateCoverImageUrl,
    setDescription,
    setDuration,
    setListingPeriod,
    setName,
    setPriceIndication,
    setProfileImageUrl: updateProfileImageUrl,
    setServiceName,
    submitService
  };
}
