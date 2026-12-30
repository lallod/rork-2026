import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, View, StyleSheet, ScrollView, Platform } from "react-native";
import KeyboardAvoidingFrame from "@/components/KeyboardAvoidingFrame";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text, LocalizedTextInput as TextInput } from "@/components/LocalizedText";
import { Stack, router } from "expo-router";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Check, ChevronRight, ImagePlus, MapPin, Plus, Sparkles, X } from "lucide-react-native";
import BackIcon from "@/components/BackIcon";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";
import { serviceCategories, type ServiceCategory, type ServiceCategoryId } from "@/constants/serviceCategories";
import type { ServiceProvider } from "@/types/domain";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { createLiveServiceProfile, retryLiveServiceProfile, fetchLiveServiceProvider, fetchLiveServiceCategories, type CreateServiceProfilePayload, type LiveServiceCategory } from "@/lib/api/services";
import { queryKeys } from "@/lib/api/queryKeys";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { toLiveUserId } from "@/lib/api/userIds";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { showAppAlert } from "@/lib/ui/alerts";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalServiceProviders, prependLocalServiceProvider } from "@/lib/services/localServices";
import { pickImageUris } from "@/lib/media/imagePicker";
import { createPickedImageLease } from "@/lib/media/pickedImageLease";
import { usePickedImageDraft } from "@/lib/media/usePickedImageDraft";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { uploadComposerImage } from "@/lib/media/composerImageUpload";
import { reuseDraftUpload, type DraftUploadedImage } from "@/lib/media/draftUploadCache";
import { serviceListingPolicyQuery } from "@/lib/api/serviceListing";
import { hasConfiguredServiceListingPaymentProvider } from "@/lib/payments/config";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { useUnsavedChanges } from "@/lib/ui/useUnsavedChanges";
import { publicationAttemptId } from "@/lib/api/publicationAttempt";
import { EventRecoveryGate, type EventRecoveryStore } from "@/components/LocalEventRecoveryGate";
import { clearLiveServiceRecovery, InvalidLiveServiceRecoveryError, readLiveServiceRecovery, requireLiveServiceRecovery, retainLiveServiceRecovery, type LiveServiceRecovery, type PendingServiceImage } from "@/lib/services/liveServiceRecovery";
import { prepareServiceImageRecovery, resumeServiceImages } from "@/lib/services/serviceImageRecovery";
import { LocalEventStorageAccessError } from "@/lib/events/localEventStorageLock";

const serviceRecoveryStore: EventRecoveryStore<LiveServiceRecovery> = {
  kind: "service", namespace: "live-service-recovery", read: readLiveServiceRecovery, clear: clearLiveServiceRecovery,
  title: record => record.submission.businessName,
  needsHelp: error => error instanceof InvalidLiveServiceRecoveryError || error instanceof LocalEventStorageAccessError,
};

type ListingPeriod = "day" | "week" | "month" | "year";
type ServiceDraft = { id: string; name: string; price: string; duration: string };

const LISTING_PERIODS: { id: ListingPeriod; label: string; price: string }[] = [
  { id: "day", label: "Day", price: "49 NOK" },
  { id: "week", label: "Week", price: "149 NOK" },
  { id: "month", label: "Month", price: "399 NOK" },
  { id: "year", label: "Year", price: "2490 NOK" },
];
const MAX_SERVICE_GALLERY_IMAGES = 8;
const MAX_SERVICE_OFFERINGS = 20;
const MAX_SHORT_TEXT_LENGTH = 160;
const MAX_LONG_TEXT_LENGTH = 4000;
const DEFAULT_SERVICE_CATEGORY_ID: ServiceCategoryId = "wellness";
const DEFAULT_SERVICE_SUBCATEGORIES = serviceCategories
  .find((category) => category.id === DEFAULT_SERVICE_CATEGORY_ID)
  ?.subcategories.slice(0, 1) ?? [];

function attachServiceCategoryIcons(categories: LiveServiceCategory[]): ServiceCategory[] {
  return categories.map((category) => {
    const fallback = serviceCategories.find((item) => item.id === category.id)
      ?? serviceCategories.find((item) => item.label.toLowerCase() === category.label.toLowerCase())
      ?? serviceCategories[0];
    return {
      ...category,
      icon: fallback.icon ?? Sparkles,
      subcategories: category.subcategories ?? [],
      audience: category.audience ?? fallback.audience ?? "all",
    };
  });
}

function getSelectableSubcategories(category?: Pick<ServiceCategory, "label" | "subcategories">): string[] {
  if (!category) return [];
  return category.subcategories.length > 0 ? category.subcategories : [category.label];
}
const SERVICE_STEPS = [
  {
    label: "Basics",
    eyebrow: "Provider",
    title: "Build your service identity.",
    body: "Name, location, pricing signal, and the short story people need before they contact you.",
    image: require("@/assets/images/welcome-services-market-function.jpg"),
  },
  {
    label: "Services",
    eyebrow: "Offerings",
    title: "Show what people can book.",
    body: "Add each service with clear names, prices, and duration so the listing feels complete.",
    image: require("@/assets/images/welcome-services-function.jpg"),
  },
  {
    label: "Category",
    eyebrow: "Marketplace",
    title: "Place it in the right search.",
    body: "Choose the main category and exact subcategories so nearby users can find you faster.",
    image: require("@/assets/images/welcome-search-function.jpg"),
  },
  {
    label: "Listing",
    eyebrow: "Promotion",
    title: "Choose how it should appear.",
    body: "Choose how long your listing should be visible after approval.",
    image: require("@/assets/images/welcome-premium-function.jpg"),
  },
  {
    label: "Images",
    eyebrow: "Portfolio",
    title: "Make the profile visual.",
    body: "Upload logo, cover, and gallery photos from your device only. No URLs are needed.",
    image: require("@/assets/images/welcome-user-community-music.jpg"),
  },
  {
    label: "Review",
    eyebrow: "Ready",
    title: "Review and create.",
    body: "Check the preview, confirm the essentials, and create the service profile.",
    image: require("@/assets/images/welcome-community-card.png"),
  },
] as const;

function formatServiceCount(count: number) {
  return `${count} ${count === 1 ? "service" : "services"}`;
}

export default function CreateServiceProfileScreen() {
  const { authUserId, dataSourceMode } = useAppAccess();
  if (dataSourceMode === "live" && authUserId && isSupabaseAuthEnabled()) {
    return <><Stack.Screen options={{ headerShown: false }} /><EventRecoveryGate key={`${dataSourceMode}:${authUserId}`} ownerId={authUserId} store={serviceRecoveryStore}>
      {recovery => <CreateServiceProfileForm recovery={recovery} />}
    </EventRecoveryGate></>;
  }
  return <CreateServiceProfileForm key={`${dataSourceMode}:${authUserId ?? "guest"}`} />;
}

function CreateServiceProfileForm({ recovery = null }: { recovery?: LiveServiceRecovery | null } = {}) {
  const { t } = useLanguage();
  const reducedMotion = useReducedMotion();
  const { topInset, bottomNavHeight } = useMobileLayout();
  const { colors } = useTheme();
  const { currentUser, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const { dataSourceMode, authUserId } = useAppAccess();
  const account = useSettingsAccount(authUserId ?? "", dataSourceMode);
  const submitPending = useRef(false);
  const pickerPending = useRef(false);
  const uploadedImages = useRef(new Map<string, DraftUploadedImage>());
  const uploadAttempts = useRef(new Map<string, string>());
  const publicationAttempts = useRef(new Map<string, string>());
  const liveServiceAttempt = useRef<LiveServiceRecovery | null>(recovery);
  const servicePendingImages = useRef<PendingServiceImage[] | undefined>(recovery?.pendingImages);
  const serviceSubmission = useRef<CreateServiceProfilePayload | null>(recovery?.submission ?? null);
  const savedExitPending = useRef(false);
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const queryClient = useQueryClient();
  const [businessName, setBusinessName] = useState(recovery?.submission.businessName ?? "");
  const [location, setLocation] = useState(recovery?.submission.location ?? "");
  const [price, setPrice] = useState(recovery?.submission.priceIndication ?? "");
  const [bio, setBio] = useState(recovery?.submission.bio ?? "");
  const [profileImageUrl, setProfileImageUrl] = useState(recovery?.pendingImages?.find(image => image.slot === "logo")?.uri ?? recovery?.submission.profileImageUrl ?? "");
  const [coverImageUrl, setCoverImageUrl] = useState(recovery?.pendingImages?.find(image => image.slot === "cover")?.uri ?? recovery?.submission.coverImageUrl ?? "");
  const [galleryUrls, setGalleryUrls] = useState<string[]>(recovery?.pendingImages?.filter(image => image.slot === "gallery").map(image => image.uri) ?? recovery?.submission.galleryImageUrls?.filter(Boolean) ?? []);
  const serviceImages = usePickedImageDraft([profileImageUrl.trim(), coverImageUrl.trim(), ...galleryUrls], account);
  const [servicesOffered, setServicesOffered] = useState<ServiceDraft[]>(recovery?.submission.servicesOffered?.map((service, index) => ({ ...service, id: `service-${index}`, duration: service.duration ?? "" })) ?? [
    { id: "service-1", name: "", price: "", duration: "" },
  ]);
  const [selectedCategory, setSelectedCategory] = useState<ServiceCategoryId>((recovery?.submission.category as ServiceCategoryId) ?? DEFAULT_SERVICE_CATEGORY_ID);
  const [selectedSubcategories, setSelectedSubcategories] = useState<string[]>(recovery?.submission.subcategories ?? DEFAULT_SERVICE_SUBCATEGORIES);
  const [selectedPeriod, setSelectedPeriod] = useState<ListingPeriod>(recovery?.submission.listingPeriod ?? "week");
  const [isSaving, setIsSaving] = useState(false);
  const [isServicePending, setIsServicePending] = useState(Boolean(recovery));
  const formLocked = isSaving || isServicePending;
  const [isPickingImage, setIsPickingImage] = useState<"profile" | "cover" | "gallery" | null>(null);
  const [activeStep, setActiveStep] = useState(recovery ? 5 : 0);
  const stepAnim = useRef(new Animated.Value(1)).current;
  const activeStepMeta = SERVICE_STEPS[activeStep];
  const liveServiceCategoriesQuery = useQuery({
    queryKey: queryKeys.services.categories,
    queryFn: fetchLiveServiceCategories,
    enabled: isLiveMode,
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const liveServiceCategories = useMemo(() => (
    isLiveMode && liveServiceCategoriesQuery.data?.length
      ? attachServiceCategoryIcons(liveServiceCategoriesQuery.data)
      : serviceCategories
  ), [isLiveMode, liveServiceCategoriesQuery.data]);
  const categoryOptions = useMemo(() => liveServiceCategories.filter((category) => category.id !== "all"), [liveServiceCategories]);
  const selectedCategoryData = categoryOptions.find((category) => category.id === selectedCategory) ?? categoryOptions[0];
  const selectableSubcategories = useMemo(() => getSelectableSubcategories(selectedCategoryData), [selectedCategoryData]);
  const defaultCategory = categoryOptions.find((item) => item.id === DEFAULT_SERVICE_CATEGORY_ID) ?? categoryOptions[0];
  const defaultSubcategories = getSelectableSubcategories(defaultCategory).slice(0, 1);
  const hasDraft = !isServicePending && Boolean(businessName || location || price || bio || profileImageUrl || coverImageUrl || galleryUrls.length
    || servicesOffered.length !== 1 || servicesOffered.some((item) => item.name || item.price || item.duration)
    || selectedCategory !== (defaultCategory?.id ?? DEFAULT_SERVICE_CATEGORY_ID) || selectedPeriod !== "week"
    || JSON.stringify(selectedSubcategories) !== JSON.stringify(defaultSubcategories));
  const draftNavigation = useUnsavedChanges(hasDraft, isSaving || Boolean(isPickingImage), account.isCurrent, { kind: "draft", isBusy: () => submitPending.current || pickerPending.current });
  const trimmedProfileImageUrl = profileImageUrl.trim();
  const trimmedCoverImageUrl = coverImageUrl.trim();
  const galleryImageUrls = galleryUrls;
  const previewProfileImageUrl = trimmedProfileImageUrl;
  const previewCoverImageUrl = trimmedCoverImageUrl;
  const hasNamedService = servicesOffered.some((service) => service.name.trim().length > 0);
  const canCreate = !isPickingImage && Boolean(businessName.trim() && location.trim() && bio.trim() && selectedSubcategories.length > 0 && hasNamedService);
  const policy = useQuery({
    ...serviceListingPolicyQuery(liveCurrentUserId),
    enabled: isLiveMode && isSupabaseAuthEnabled() && Boolean(liveCurrentUserId) && activeStep >= 3,
  });
  const mode = !isLiveMode ? "free" : policy.isSuccess && !policy.isFetching ? policy.data : undefined;
  const hasListingPaymentProvider = mode === "paid" && hasConfiguredServiceListingPaymentProvider();
  const stepProgress = (activeStep + 1) / SERVICE_STEPS.length;
  const stepCompletion = useMemo(() => [
    Boolean(businessName.trim() && location.trim() && bio.trim()),
    hasNamedService,
    selectedSubcategories.length > 0,
    Boolean(selectedPeriod),
    true,
    canCreate,
  ], [bio, businessName, canCreate, hasNamedService, location, selectedPeriod, selectedSubcategories.length]);

  useEffect(() => {
    if (formLocked) return;
    if (categoryOptions.length > 0 && !categoryOptions.some((category) => category.id === selectedCategory)) {
      setSelectedCategory(categoryOptions[0].id);
      return;
    }

    setSelectedSubcategories((current) => {
      const available = selectableSubcategories;
      const retained = current.filter((subcategory) => available.includes(subcategory));
      if (retained.length > 0 || available.length === 0) {
        return retained;
      }
      return [available[0]];
    });
  }, [categoryOptions, selectableSubcategories, selectedCategory, formLocked]);

  const toggleSubcategory = (subcategory: string) => {
    if (submitPending.current || serviceSubmission.current || !account.isCurrent()) return;
    setSelectedSubcategories((current) => current.includes(subcategory)
      ? current.filter((item) => item !== subcategory)
      : [...current, subcategory]);
  };

  const updateServiceDraft = (id: string, field: keyof Omit<ServiceDraft, "id">, value: string) => {
    if (submitPending.current || serviceSubmission.current || !account.isCurrent()) return;
    setServicesOffered((current) => current.map((service) => service.id === id ? { ...service, [field]: value } : service));
  };

  const addServiceDraft = () => {
    if (submitPending.current || serviceSubmission.current || !account.isCurrent()) return;
    if (servicesOffered.length >= MAX_SERVICE_OFFERINGS) {
      showAppAlert("Service limit reached", `You can add up to ${MAX_SERVICE_OFFERINGS} services to one profile.`);
      return;
    }
    setServicesOffered((current) => [
      ...current,
      { id: `service-${Date.now()}`, name: "", price: price.trim(), duration: "" },
    ]);
  };

  const removeServiceDraft = (id: string) => {
    if (submitPending.current || serviceSubmission.current || !account.isCurrent()) return;
    setServicesOffered((current) => current.length <= 1 ? current : current.filter((service) => service.id !== id));
  };

  const transitionToStep = useCallback((nextStep: number) => {
    if (submitPending.current || !account.isCurrent()) return;
    if (nextStep < 0 || nextStep >= SERVICE_STEPS.length || nextStep === activeStep) return;
    if (reducedMotion) { stepAnim.setValue(1); setActiveStep(nextStep); return; }
    Animated.sequence([
      Animated.timing(stepAnim, {
        toValue: 0,
        duration: 150,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== "web",
      }),
      Animated.timing(stepAnim, {
        toValue: 1,
        duration: 260,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== "web",
      }),
    ]).start();
    setActiveStep(nextStep);
  }, [account, activeStep, stepAnim, reducedMotion]);

  const goToNextStep = useCallback(() => {
    if (activeStep >= SERVICE_STEPS.length - 1) return;
    transitionToStep(activeStep + 1);
  }, [activeStep, transitionToStep]);

  const pickProviderImage = useCallback(async (target: "profile" | "cover" | "gallery") => {
    if (pickerPending.current || submitPending.current || serviceSubmission.current || !account.isCurrent()) return;
    if (target === "gallery") {
      const remainingSlots = MAX_SERVICE_GALLERY_IMAGES - galleryUrls.length;
      if (remainingSlots <= 0) {
        showAppAlert("Gallery limit reached", `You can add up to ${MAX_SERVICE_GALLERY_IMAGES} gallery images.`);
        return;
      }
    }

    pickerPending.current = true;
    setIsPickingImage(target);
    const imageLease = createPickedImageLease();
    try {
      const remainingGallerySlots = MAX_SERVICE_GALLERY_IMAGES - galleryUrls.length;
      const pickedUris = await pickImageUris({
        lease: imageLease,
        isCurrent: account.isCurrent,
        allowsEditing: target !== "gallery",
        allowsMultipleSelection: target === "gallery",
        aspect: target === "profile" ? [1, 1] : [16, 9],
        errorMessage: "Could not open your photo library. Try again or choose another image.",
        errorTitle: "Could not choose image",
        permissionMessage: "Allow photo access to choose service images from your device.",
        selectionLimit: target === "gallery" ? remainingGallerySlots : 1,
      });
      if (!account.isCurrent() || pickedUris.length === 0) return;
      if (!serviceImages.hold(imageLease, target === "gallery" ? pickedUris : [pickedUris[0]])) return;

      if (target === "profile") {
        setProfileImageUrl(pickedUris[0]);
        return;
      }
      if (target === "cover") {
        setCoverImageUrl(pickedUris[0]);
        return;
      }

      setGalleryUrls((current) => Array.from(new Set([...current, ...pickedUris])).slice(0, MAX_SERVICE_GALLERY_IMAGES));
    } finally {
      imageLease.release();
      pickerPending.current = false;
      if (account.isCurrent()) setIsPickingImage(null);
    }
  }, [account, galleryUrls, serviceImages]);

  if (usingLiveData && (isCurrentUserLoading || isCurrentUserError)) {
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} />
      </>
    );
  }

  const openSavedService = (providerId: string) => {
    if (!account.isCurrent()) return;
    savedExitPending.current = true;
    try {
      draftNavigation.allowSavedExit();
      router.replace({ pathname: "/service-profile", params: { providerId } });
    } catch (error) { savedExitPending.current = false; throw error; }
  };

  const publishService = async (payload: CreateServiceProfilePayload) => {
    let savedProviderId: string | undefined;
    if (isSupabaseAuthEnabled()) {
      // Keep the exact first submission even if storage acknowledges its write late.
      serviceSubmission.current ??= JSON.parse(JSON.stringify(payload)) as CreateServiceProfilePayload;
      setIsServicePending(true);
      try {
        const submission = serviceSubmission.current;
        if (submission.userId !== liveCurrentUserId || !submission.clientActionId || !account.isCurrent()) return;
        liveServiceAttempt.current ??= await retainLiveServiceRecovery({ ownerId: liveCurrentUserId,
          submission: { ...submission, clientActionId: submission.clientActionId },
          ...(servicePendingImages.current?.length ? { pendingImages: servicePendingImages.current } : {}) }, account.isCurrent);
        await requireLiveServiceRecovery(liveServiceAttempt.current, account.isCurrent);
        if (!account.isCurrent()) return;
        payload = liveServiceAttempt.current.submission;
      } catch {
        if (account.isCurrent()) showAppAlert("Could not save service draft", "The saved attempt could not be verified. Nothing new was submitted. Try again.");
        return;
      }
    }
    try {
      const imageRecovery = liveServiceAttempt.current?.pendingImages?.length ? liveServiceAttempt.current : null;
      const createdProvider = imageRecovery
        ? await retryLiveServiceProfile(payload, () => resumeServiceImages(imageRecovery, account.isCurrent))
        : await createLiveServiceProfile(payload);
      savedProviderId = createdProvider.id;
      if (!account.isCurrent()) return;
      if (liveServiceAttempt.current) await clearLiveServiceRecovery(liveCurrentUserId, liveServiceAttempt.current);
      if (!account.isCurrent()) return;
      const provider = isSupabaseAuthEnabled() ? await fetchLiveServiceProvider(createdProvider.id) : createdProvider;
      if (!account.isCurrent()) return;
      await queryClient.cancelQueries({ queryKey: queryKeys.services.providers });
      if (!account.isCurrent()) return;
      queryClient.setQueryData(queryKeys.services.provider(provider.id), provider);
      queryClient.setQueryData<ServiceProvider[]>(queryKeys.services.ownProviders(liveCurrentUserId), (previous = []) => [provider, ...previous.filter((item) => item.id !== provider.id)]);
      void queryClient.invalidateQueries({ queryKey: queryKeys.services.providers });
      void queryClient.invalidateQueries({ queryKey: queryKeys.services.ownProviders(liveCurrentUserId) });
      openSavedService(provider.id);
    } catch {
      if (!account.isCurrent()) return;
      if (savedProviderId) openSavedService(savedProviderId);
      else showAppAlert("Could not confirm publication", "Your service profile may have been saved. Check your services before creating it again. Your draft is still here.");
    }
  };

  const handleSave = async () => {
    if (submitPending.current || pickerPending.current || !account.isCurrent()) {
      return;
    }

    if (dataSourceMode === "live" && serviceSubmission.current) {
      submitPending.current = true; setIsSaving(true);
      try { await publishService(serviceSubmission.current); }
      finally {
        if (!savedExitPending.current) { submitPending.current = false; if (account.isCurrent()) setIsSaving(false); }
      }
      return;
    }

    if (!businessName.trim() || !location.trim() || !bio.trim()) {
      showAppAlert("Missing details", "Add provider name, location and about text before saving.");
      return;
    }
    if (selectedSubcategories.length === 0) {
      showAppAlert("Missing subcategory", "Choose at least one service subcategory before saving.");
      return;
    }
    const fallbackServicePrice = price.trim() || "Contact provider";
    const normalizedServices = servicesOffered
      .map((service) => ({
        name: service.name.trim(),
        price: service.price.trim() || fallbackServicePrice,
        duration: service.duration.trim() || undefined,
      }))
      .filter((service) => service.name.length > 0);
    if (normalizedServices.length === 0) {
      showAppAlert("Missing service", "Add at least one service with a clear name.");
      return;
    }

    const normalizedProfileImageUrl = profileImageUrl.trim();
    const normalizedCoverImageUrl = coverImageUrl.trim();
    const normalizedGalleryImageUrls = galleryUrls.slice(0, MAX_SERVICE_GALLERY_IMAGES);
    if (galleryUrls.length > MAX_SERVICE_GALLERY_IMAGES) {
      showAppAlert("Too many gallery images", `Keep the gallery to ${MAX_SERVICE_GALLERY_IMAGES} images before saving.`);
      return;
    }
    let serviceProfileImageUrl = normalizedProfileImageUrl;
    let serviceCoverImageUrl = normalizedCoverImageUrl;
    let serviceGalleryImageUrls = normalizedGalleryImageUrls;
    let serviceProfileMediaAssetId: string | undefined;
    let serviceCoverMediaAssetId: string | undefined;
    let serviceGalleryMediaAssetIds: string[] = [];
    submitPending.current = true;
    setIsSaving(true);
    const imageReader = serviceImages.retain([normalizedProfileImageUrl, normalizedCoverImageUrl, ...normalizedGalleryImageUrls]);
    try {
      const payload: CreateServiceProfilePayload = {
        userId: liveCurrentUserId,
        clientActionId: dataSourceMode === "live" && isSupabaseAuthEnabled()
          ? publicationAttemptId(publicationAttempts.current, "service-profile") : undefined,
        businessName: businessName.trim(),
        category: selectedCategory,
        subcategories: selectedSubcategories,
        location: location.trim(),
        bio: bio.trim(),
        priceIndication: price.trim() || normalizedServices[0]?.price || fallbackServicePrice,
        listingPeriod: selectedPeriod,
        servicesOffered: normalizedServices,
        tags: selectedSubcategories.map((item) => `#${item.toLowerCase().replace(/[^a-z0-9]+/g, "")}`).filter((item) => item.length > 1),
      };
      if (dataSourceMode === "live" && isSupabaseAuthEnabled() && Platform.OS !== "web"
        && (normalizedProfileImageUrl || normalizedCoverImageUrl || normalizedGalleryImageUrls.length)) {
        let prepared: Awaited<ReturnType<typeof prepareServiceImageRecovery>> | undefined;
        try {
          prepared = await prepareServiceImageRecovery(payload, { logo: normalizedProfileImageUrl,
            cover: normalizedCoverImageUrl, gallery: normalizedGalleryImageUrls }, account.isCurrent);
          if (!account.isCurrent()) return;
          servicePendingImages.current = prepared.pendingImages;
          await publishService(prepared.submission);
        } catch {
          if (account.isCurrent()) showAppAlert("Could not save service draft", "The saved attempt could not be verified. Nothing new was submitted. Try again.");
        } finally { await prepared?.release(); }
        return;
      }
      if (dataSourceMode === "live") {
        try {
          if (isSupabaseAuthEnabled()) {
            const uploadedLogo = normalizedProfileImageUrl ? await reuseDraftUpload(uploadedImages.current, `logo:${normalizedProfileImageUrl}`,
              () => uploadComposerImage({ attempts: uploadAttempts.current, ownerId: liveCurrentUserId,
                uri: normalizedProfileImageUrl, bucket: "service-media", slot: "logo", isCurrent: account.isCurrent }), account.isCurrent) : null;
            if (!account.isCurrent()) return;
            const uploadedCover = normalizedCoverImageUrl ? await reuseDraftUpload(uploadedImages.current, `cover:${normalizedCoverImageUrl}`,
              () => uploadComposerImage({ attempts: uploadAttempts.current, ownerId: liveCurrentUserId,
                uri: normalizedCoverImageUrl, bucket: "service-media", slot: "cover", isCurrent: account.isCurrent }), account.isCurrent) : null;
            if (!account.isCurrent()) return;
            const uploadedGallery: DraftUploadedImage[] = [];
            for (const uri of normalizedGalleryImageUrls) {
              uploadedGallery.push(await reuseDraftUpload(uploadedImages.current, `gallery:${uri}`,
                () => uploadComposerImage({ attempts: uploadAttempts.current, ownerId: liveCurrentUserId,
                  uri, bucket: "service-media", slot: "gallery", isCurrent: account.isCurrent }), account.isCurrent));
            }
            serviceProfileImageUrl = uploadedLogo?.url ?? "";
            serviceCoverImageUrl = uploadedCover?.url ?? "";
            serviceGalleryImageUrls = uploadedGallery.map((image) => image.url);
            serviceProfileMediaAssetId = uploadedLogo?.id;
            serviceCoverMediaAssetId = uploadedCover?.id;
            serviceGalleryMediaAssetIds = uploadedGallery.map((image) => image.id);
          }
          if (!account.isCurrent()) return;
        } catch {
          if (account.isCurrent()) showAppAlert("Could not upload images", "Could not confirm photo upload. Try again with the same photos. Your draft is still here.");
          return;
        }
      }
      if (serviceProfileImageUrl) {
        payload.profileImageUrl = serviceProfileImageUrl;
      }
      if (serviceCoverImageUrl) {
        payload.coverImageUrl = serviceCoverImageUrl;
      }
      if (serviceGalleryImageUrls.length > 0) {
        payload.galleryImageUrls = serviceGalleryImageUrls;
      }
      if (serviceProfileMediaAssetId) {
        payload.profileMediaAssetId = serviceProfileMediaAssetId;
      }
      if (serviceCoverMediaAssetId) {
        payload.coverMediaAssetId = serviceCoverMediaAssetId;
      }
      if (serviceGalleryMediaAssetIds.length > 0) {
        payload.galleryMediaAssetIds = serviceGalleryMediaAssetIds;
      }

      if (dataSourceMode !== "live") {
        let savedProviderId: string | undefined;
        try {
          const provider: ServiceProvider = {
            id: `local-service-${Date.now()}`,
            ownerId: liveCurrentUserId,
            businessName: payload.businessName,
            category: selectedCategory,
            subcategories: selectedSubcategories,
            location: payload.location,
            bio: payload.bio,
            profileImage: normalizedProfileImageUrl,
            coverImage: normalizedCoverImageUrl,
            gallery: normalizedGalleryImageUrls,
            servicesOffered: normalizedServices,
            reviewHighlights: [],
            priceIndication: payload.priceIndication || normalizedServices[0]?.price || "Contact provider",
            listingPeriod: selectedPeriod,
            listingStatus: "draft",
            rating: 0,
            reviews: 0,
            verified: currentUser.verified,
            featured: false,
            trending: false,
            tags: payload.tags ?? [],
            audience: selectedCategoryData?.audience ?? "all",
          };
          imageReader.preserve([provider.profileImage, provider.coverImage, ...provider.gallery]);
          await prependLocalServiceProvider(provider);
          savedProviderId = provider.id;
          if (!account.isCurrent()) return;
          const visibleLocalProviders = await fetchLocalServiceProviders();
          if (!account.isCurrent()) return;
          queryClient.setQueryData<ServiceProvider[]>(queryKeys.services.localDrafts, visibleLocalProviders);
          queryClient.setQueryData(queryKeys.services.localProvider(provider.id), provider);
          draftNavigation.allowSavedExit();
          router.replace({ pathname: "/service-profile", params: { providerId: provider.id } });
        } catch {
          if (!account.isCurrent()) return;
          if (savedProviderId) {
            draftNavigation.allowSavedExit();
            router.replace({ pathname: "/service-profile", params: { providerId: savedProviderId } });
          } else {
            showAppAlert("Could not confirm publication", "Your service profile may have been saved. Check your services before creating it again. Your draft is still here.");
          }
        }
        return;
      }

      imageReader.preserve([
        ...(serviceProfileMediaAssetId ? [] : [serviceProfileImageUrl]),
        ...(serviceCoverMediaAssetId ? [] : [serviceCoverImageUrl]),
        ...(serviceGalleryMediaAssetIds.length ? [] : serviceGalleryImageUrls),
      ]);
      await publishService(payload);
    } finally {
      imageReader.release();
      if (!savedExitPending.current) { submitPending.current = false; if (account.isCurrent()) setIsSaving(false); }
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <KeyboardAvoidingFrame style={[styles.formFrame, { marginBottom: bottomNavHeight }]}>
        <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={[styles.content, { paddingTop: topInset + 16 }]} keyboardShouldPersistTaps="handled">
          <View style={styles.cinematicTopBar}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to services" style={[styles.headerButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => draftNavigation.requestLeave(() => goBackOrReplace("/services"))}>
              <BackIcon size={20} color={colors.foreground} />
            </TouchableOpacity>
            <AppBrandBadge compact />
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Go to services start page" style={[styles.startButton, { borderColor: colors.cardBorder, backgroundColor: colors.card }]} activeOpacity={0.75} onPress={() => draftNavigation.requestLeave(() => router.replace("/services"))}>
              <Text style={[styles.startButtonText, { color: colors.primary }]}>Services</Text>
            </TouchableOpacity>
          </View>

          <Animated.View
            style={[
              styles.sceneAnimatedWrap,
              {
                opacity: stepAnim,
                transform: [
                  {
                    translateY: stepAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [18, 0],
                    }),
                  },
                  {
                    scale: stepAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.98, 1],
                    }),
                  },
                ],
              },
            ]}
          >
            <View style={styles.serviceHero}>
              <Image source={activeStepMeta.image} accessibilityLabel={t(activeStepMeta.title)} style={styles.serviceHeroImage} contentFit="cover" />
              <LinearGradient colors={["rgba(16,23,19,0.18)", "rgba(16,23,19,0.74)", "rgba(16,23,19,0.94)"]} style={StyleSheet.absoluteFill} />
              <View style={styles.heroContent}>
                <View style={styles.heroMetaRow}>
                  <Text style={styles.heroCounter}>{String(activeStep + 1).padStart(2, "0")} / {String(SERVICE_STEPS.length).padStart(2, "0")}</Text>
                  <Text style={styles.heroEyebrow}>{activeStepMeta.eyebrow}</Text>
                </View>
                <Text style={styles.heroTitle}>{activeStepMeta.title}</Text>
                <Text style={styles.heroBody}>{activeStepMeta.body}</Text>
                <View style={styles.heroProgressTrack}>
                  <View style={[styles.heroProgressFill, { width: `${stepProgress * 100}%` }]} />
                </View>
              </View>
            </View>

            <View style={[styles.sceneStepper, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              {SERVICE_STEPS.map((step, index) => {
                const selected = activeStep === index;
                const accessible = index <= activeStep || stepCompletion[Math.max(index - 1, 0)];
                return (
                  <TouchableOpacity
                    key={step.label}
                    accessibilityRole="button"
                    accessibilityLabel={`Go to ${step.label} step`}
                    accessibilityState={{ selected, disabled: !accessible || isSaving }}
                    disabled={!accessible || isSaving}
                    style={styles.stepperItem}
                    activeOpacity={0.75}
                    onPress={() => transitionToStep(index)}
                  >
                    <View style={[styles.stepperDot, { backgroundColor: selected ? colors.primary : colors.secondary }]}>
                      <Text style={[styles.stepperDotText, { color: selected ? colors.primaryButtonText : colors.primary }]}>{index + 1}</Text>
                    </View>
                    <Text style={[styles.stepperLabel, { color: selected ? colors.foreground : colors.mutedForeground }]}>{step.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <ServiceSceneCard title={activeStepMeta.label} counter={`${String(activeStep + 1).padStart(2, "0")} / ${String(SERVICE_STEPS.length).padStart(2, "0")}`}>
              {activeStep === 0 ? (
                <>
                  <Field testID="create-service-business-name" label="Business or provider name" value={businessName} onChangeText={formLocked ? () => {} : setBusinessName} placeholder="Lana Hair Studio" maxLength={MAX_SHORT_TEXT_LENGTH} disabled={formLocked} />
                  <Field testID="create-service-location" label="Location" value={location} onChangeText={formLocked ? () => {} : setLocation} placeholder="City, country or online" maxLength={MAX_SHORT_TEXT_LENGTH} disabled={formLocked} />
                  <Field testID="create-service-price" label="Price indication" value={price} onChangeText={formLocked ? () => {} : setPrice} placeholder="From 650 NOK" maxLength={80} disabled={formLocked} />
                  <Field testID="create-service-bio" label="About" value={bio} onChangeText={formLocked ? () => {} : setBio} placeholder="Describe your style, experience and who the service is for" maxLength={MAX_LONG_TEXT_LENGTH} multiline disabled={formLocked} />
                </>
              ) : null}

              {activeStep === 1 ? (
                <>
                  <View style={styles.sectionHeader}>
                    <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Services offered</Text>
                    <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>{servicesOffered.length}/{MAX_SERVICE_OFFERINGS} listed</Text>
                  </View>
                  {servicesOffered.map((service, index) => (
                    <View key={service.id} style={[styles.serviceDraftCard, { backgroundColor: colors.background, borderColor: colors.border }]}>
                      <View style={styles.serviceDraftHeader}>
                        <Text style={[styles.serviceDraftTitle, { color: colors.foreground }]}>Service {index + 1}</Text>
                        <TouchableOpacity
                          testID={`create-service-remove-service-${index}`}
                          accessibilityRole="button"
                          accessibilityLabel={`Remove service ${index + 1}`}
                          style={[styles.removeServiceButton, { backgroundColor: colors.secondary }, (servicesOffered.length <= 1 || formLocked) && { opacity: 0.45 }]}
                          activeOpacity={formLocked ? 1 : 0.75}
                          accessibilityState={{ disabled: servicesOffered.length <= 1 || formLocked, busy: isSaving }}
                          aria-disabled={servicesOffered.length <= 1 || formLocked}
                          disabled={servicesOffered.length <= 1 || formLocked}
                          onPress={() => removeServiceDraft(service.id)}
                        >
                          <X size={14} color={colors.primary} />
                        </TouchableOpacity>
                      </View>
                      <Field testID={`create-service-offered-name-${index}`} label="Service name" value={service.name} onChangeText={formLocked ? () => {} : (value) => updateServiceDraft(service.id, "name", value)} placeholder="Deep facial cleanse" maxLength={120} disabled={formLocked} />
                      <Field testID={`create-service-offered-price-${index}`} label="Service price" value={service.price} onChangeText={formLocked ? () => {} : (value) => updateServiceDraft(service.id, "price", value)} placeholder="From 650 NOK" maxLength={80} disabled={formLocked} />
                      <Field testID={`create-service-offered-duration-${index}`} label="Duration" value={service.duration} onChangeText={formLocked ? () => {} : (value) => updateServiceDraft(service.id, "duration", value)} placeholder="60 min" maxLength={40} disabled={formLocked} />
                    </View>
                  ))}
                  <TouchableOpacity testID="create-service-add-service" accessibilityRole="button" accessibilityLabel="Add another service" accessibilityState={{ disabled: servicesOffered.length >= MAX_SERVICE_OFFERINGS || formLocked, busy: isSaving }} aria-disabled={servicesOffered.length >= MAX_SERVICE_OFFERINGS || formLocked} disabled={servicesOffered.length >= MAX_SERVICE_OFFERINGS || formLocked} style={[styles.addServiceButton, { backgroundColor: servicesOffered.length >= MAX_SERVICE_OFFERINGS || formLocked ? colors.border : colors.secondary }, formLocked && styles.disabledControl]} activeOpacity={formLocked ? 1 : 0.75} onPress={addServiceDraft}>
                    <Plus size={16} color={servicesOffered.length >= MAX_SERVICE_OFFERINGS ? colors.mutedForeground : colors.primary} />
                    <Text style={[styles.addServiceText, { color: servicesOffered.length >= MAX_SERVICE_OFFERINGS ? colors.mutedForeground : colors.primary }]}>{servicesOffered.length >= MAX_SERVICE_OFFERINGS ? "Service limit reached" : "Add another service"}</Text>
                  </TouchableOpacity>
                </>
              ) : null}

              {activeStep === 2 ? (
                <>
                  <View style={styles.sectionHeader}>
                    <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Category</Text>
                    <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>{selectedCategoryData?.subcategories.length ? "Choose one or more specialties" : "This broad category can be used as-is"}</Text>
                  </View>
                  <View style={styles.categoryGrid}>
                    {categoryOptions.map((category) => {
                      const selected = selectedCategory === category.id;
                      const Icon = category.icon;
                      return (
                        <TouchableOpacity key={category.id} testID={`create-service-category-${category.id}`} accessibilityRole="radio" accessibilityLabel={`Choose ${category.label} category`} accessibilityState={{ checked: selected, disabled: formLocked, busy: isSaving }} aria-checked={selected} aria-disabled={formLocked} disabled={formLocked} style={[styles.categoryChip, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }, selected && { backgroundColor: colors.primary, borderColor: colors.primary }, formLocked && styles.disabledControl]} activeOpacity={formLocked ? 1 : 0.75} onPress={() => setSelectedCategory(category.id)}>
                          <Icon size={14} color={selected ? colors.primaryButtonText : colors.primary} />
                          <Text style={[styles.categoryText, { color: selected ? colors.primaryButtonText : colors.foreground }]}>{category.label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <View style={styles.subcategoryWrap}>
                    {selectableSubcategories.map((subcategory) => {
                      const selected = selectedSubcategories.includes(subcategory);
                      return (
                        <TouchableOpacity key={subcategory} testID={`create-service-subcategory-${normalizeTestIdValue(subcategory)}`} accessibilityRole="checkbox" accessibilityLabel={`Toggle ${subcategory} service subcategory`} accessibilityState={{ checked: selected, disabled: formLocked, busy: isSaving }} aria-checked={selected} aria-disabled={formLocked} disabled={formLocked} style={[styles.subcategoryPill, { backgroundColor: colors.secondary }, selected && { backgroundColor: colors.accent + "18" }, formLocked && styles.disabledControl]} activeOpacity={formLocked ? 1 : 0.75} onPress={() => toggleSubcategory(subcategory)}>
                          <Text style={[styles.subcategoryText, { color: selected ? colors.accent : colors.mutedForeground }]}>{subcategory}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              ) : null}

              {activeStep === 3 ? (
                <>
                  <View style={styles.sectionHeader}>
                    <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Listing period</Text>
                    <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>Controls promotion length.</Text>
                  </View>
                  <View style={styles.periodGrid}>
                    {LISTING_PERIODS.map((period) => {
                      const selected = selectedPeriod === period.id;
                      const periodPriceLabel = mode === "free" ? "Free" : hasListingPaymentProvider ? period.price : mode === "paid" ? "Payment pending" : "—";
                      return (
                        <TouchableOpacity key={period.id} testID={`create-service-period-${period.id}`} accessibilityRole="radio" accessibilityLabel={`${t(`Choose ${period.label} service promotion period`)} · ${t(periodPriceLabel)}`} accessibilityState={{ checked: selected, disabled: formLocked, busy: isSaving }} aria-checked={selected} aria-disabled={formLocked} disabled={formLocked} style={[styles.periodCard, { borderColor: colors.cardBorder, backgroundColor: colors.background }, selected && { borderColor: colors.primary, backgroundColor: colors.primary + "0F" }, formLocked && styles.disabledControl]} activeOpacity={formLocked ? 1 : 0.75} onPress={() => setSelectedPeriod(period.id)}>
                          <View style={styles.periodTop}>
                            <Text style={[styles.periodLabel, { color: selected ? colors.primary : colors.foreground }]}>{period.label}</Text>
                            {selected ? <Check size={14} color={colors.primary} /> : null}
                          </View>
                          <Text style={[styles.periodPrice, { color: mode === "free" ? colors.primary : hasListingPaymentProvider ? colors.foreground : colors.mutedForeground }]}>{periodPriceLabel}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <Text style={[styles.billingNote, { color: colors.mutedForeground }]}>
                    {mode === "free" ? "Listing is free. Your period starts after approval."
                      : !mode ? "Listing terms could not be confirmed. No payment will be taken."
                      : hasListingPaymentProvider
                       ? "Choose how long this service should be promoted. Listing confirmation is required before it goes live."
                      : "Payment collection is not active yet. The profile will be saved as payment pending and will not be promoted publicly."}
                  </Text>
                </>
              ) : null}

              {activeStep === 4 ? (
                <>
                  <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>Device upload only. JPG, PNG, HEIC, or WebP images work best.</Text>
                  <View style={styles.imagePickerRow}>
                    <ImagePickButton label={isPickingImage === "profile" ? "Opening..." : "Choose logo"} testID="create-service-pick-profile-image" busy={isPickingImage === "profile"} disabled={Boolean(isPickingImage) || formLocked} onPress={() => pickProviderImage("profile")} />
                    <ImagePickButton label={isPickingImage === "cover" ? "Opening..." : "Choose cover"} testID="create-service-pick-cover-image" busy={isPickingImage === "cover"} disabled={Boolean(isPickingImage) || formLocked} onPress={() => pickProviderImage("cover")} />
                    <ImagePickButton label={isPickingImage === "gallery" ? "Opening..." : galleryImageUrls.length >= MAX_SERVICE_GALLERY_IMAGES ? "Gallery full" : "Choose gallery"} testID="create-service-pick-gallery-images" busy={isPickingImage === "gallery"} disabled={Boolean(isPickingImage) || formLocked || galleryImageUrls.length >= MAX_SERVICE_GALLERY_IMAGES} onPress={() => pickProviderImage("gallery")} />
                  </View>
                  <View style={styles.serviceImagePreviewGrid}>
                    {trimmedProfileImageUrl ? <ImagePreview uri={trimmedProfileImageUrl} label="Logo" onRemove={() => setProfileImageUrl("")} disabled={Boolean(isPickingImage) || formLocked} /> : null}
                    {trimmedCoverImageUrl ? <ImagePreview uri={trimmedCoverImageUrl} label="Cover" onRemove={() => setCoverImageUrl("")} disabled={Boolean(isPickingImage) || formLocked} /> : null}
                    {galleryImageUrls.map((uri, index) => (
                      <ImagePreview key={`${uri}-${index}`} uri={uri} label={`Gallery ${index + 1}`} onRemove={() => setGalleryUrls((current) => current.filter((_, itemIndex) => itemIndex !== index))} disabled={Boolean(isPickingImage) || formLocked} />
                    ))}
                  </View>
                </>
              ) : null}

              {activeStep === 5 ? (
                <View style={[styles.previewCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                  {previewCoverImageUrl ? (
                    <Image source={{ uri: previewCoverImageUrl }} accessibilityLabel={t("Service cover preview")} style={[styles.previewCover, { backgroundColor: colors.secondary }]} contentFit="cover" />
                  ) : (
                    <View style={[styles.previewCover, styles.emptyPreviewCover, { backgroundColor: colors.secondary }]}>
                      <ImagePlus size={26} color={colors.mutedForeground} />
                      <Text style={[styles.emptyPreviewText, { color: colors.mutedForeground }]}>{recovery?.submission.coverMediaAssetId ? "Uploaded cover" : "No cover selected"}</Text>
                    </View>
                  )}
                  <View style={styles.previewBody}>
                    {previewProfileImageUrl ? (
                      <Image source={{ uri: previewProfileImageUrl }} accessibilityLabel={t("Service logo preview")} style={[styles.previewLogo, { backgroundColor: colors.secondary, borderColor: colors.card }]} contentFit="cover" />
                    ) : (
                      <View style={[styles.previewLogo, styles.emptyPreviewLogo, { backgroundColor: colors.secondary, borderColor: colors.card }]}>
                        <ImagePlus size={18} color={colors.mutedForeground} />
                      </View>
                    )}
                    <View style={styles.previewCopy}>
                      <View style={styles.previewNameRow}>
                        <Text translate={!businessName} style={[styles.previewName, { color: colors.foreground }]} numberOfLines={1}>{businessName || "Business name"}</Text>
                      </View>
                      <Text translate={false} style={[styles.previewCategory, { color: colors.mutedForeground }]} numberOfLines={1}>{t(selectedCategoryData?.label ?? "Category")} / {t(formatServiceCount(servicesOffered.length))} / {price || t("Price indication")}</Text>
                      <View style={styles.previewMeta}>
                        <MapPin size={12} color={colors.accent} />
                        <Text translate={!location} style={[styles.previewMetaText, { color: colors.textSecondary }]}>{location || "Location"}</Text>
                      </View>
                    </View>
                  </View>
                </View>
              ) : null}

              {recovery && !recovery.pendingImages?.length && (recovery.submission.profileMediaAssetId || recovery.submission.coverMediaAssetId || recovery.submission.galleryMediaAssetIds?.length) ? <Text style={[styles.billingNote, { color: colors.textSecondary }]}>Uploaded photos are kept with this submission.</Text> : null}
              {isServicePending ? <Text testID="service-submission-pending" style={[styles.billingNote, { color: colors.textSecondary }]}>Submission needs confirmation. Check the saved service before submitting again.</Text> : null}
              <View style={styles.sceneActions}>
                {activeStep > 0 ? (
                  <TouchableOpacity accessibilityRole="button" accessibilityLabel="Go back one step" accessibilityState={{ disabled: isSaving, busy: isSaving }} aria-disabled={isSaving} style={[styles.backAction, { borderColor: colors.cardBorder, backgroundColor: colors.card }]} activeOpacity={0.75} disabled={isSaving} onPress={() => transitionToStep(activeStep - 1)}>
                    <Text style={[styles.backActionText, { color: colors.foreground }]}>Back</Text>
                  </TouchableOpacity>
                ) : null}
                {activeStep < SERVICE_STEPS.length - 1 ? (
                  <TouchableOpacity testID="create-service-next-step" accessibilityRole="button" accessibilityLabel="Continue to next service profile step" accessibilityState={{ disabled: !stepCompletion[activeStep] || isSaving, busy: isSaving }} aria-disabled={!stepCompletion[activeStep] || isSaving} style={[styles.nextAction, { backgroundColor: stepCompletion[activeStep] ? colors.primary : colors.border }, !stepCompletion[activeStep] && { opacity: 0.72 }]} activeOpacity={stepCompletion[activeStep] ? 0.75 : 1} disabled={!stepCompletion[activeStep] || isSaving} onPress={goToNextStep}>
                    <Text style={[styles.nextActionText, { color: stepCompletion[activeStep] ? colors.primaryButtonText : colors.mutedForeground }]}>Continue</Text>
                    <ChevronRight size={18} color={stepCompletion[activeStep] ? colors.primaryButtonText : colors.mutedForeground} />
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity testID="create-service-submit" accessibilityRole="button" accessibilityLabel={isServicePending ? "Try again" : "Create service profile"} style={[styles.nextAction, { backgroundColor: isSaving || !canCreate ? colors.border : colors.primary }, (isSaving || !canCreate) && { opacity: 0.72 }]} activeOpacity={isSaving || !canCreate ? 1 : 0.75} onPress={handleSave} disabled={isSaving || !canCreate} accessibilityState={{ disabled: isSaving || !canCreate, busy: isSaving }} aria-disabled={isSaving || !canCreate}>
                    <Sparkles size={17} color={isSaving || !canCreate ? colors.mutedForeground : colors.primaryButtonText} />
                    <Text style={[styles.nextActionText, { color: isSaving || !canCreate ? colors.mutedForeground : colors.primaryButtonText }]}>{isSaving ? "Saving..." : isServicePending ? "Try again" : "Create service profile"}</Text>
                    <ChevronRight size={17} color={isSaving || !canCreate ? colors.mutedForeground : colors.primaryButtonText} />
                  </TouchableOpacity>
                )}
              </View>
            </ServiceSceneCard>
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingFrame>
      <AppBottomNav active="feed" />
    </View>
  );
}

function ServiceSceneCard({ title, counter, children }: { title: string; counter: string; children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.sceneCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
      <View style={styles.sceneCardHeader}>
        <View>
          <Text style={[styles.sceneCounter, { color: colors.primary }]}>{counter}</Text>
          <Text style={[styles.sceneCardTitle, { color: colors.foreground }]}>{title}</Text>
        </View>
        <View style={[styles.sceneIconBubble, { backgroundColor: colors.secondary }]}>
          <Sparkles size={17} color={colors.primary} />
        </View>
      </View>
      {children}
    </View>
  );
}

function Field({ label, value, onChangeText, placeholder, multiline = false, testID, disabled = false, maxLength }: { label: string; value: string; onChangeText: (value: string) => void; placeholder: string; multiline?: boolean; testID?: string; disabled?: boolean; maxLength?: number }) {
  const { colors } = useTheme();
  return (
    <View style={styles.field}>
      <View style={styles.fieldLabelRow}>
        <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{label}</Text>
        {maxLength ? <Text style={[styles.fieldCounter, { color: colors.mutedForeground }]}>{value.length}/{maxLength}</Text> : null}
      </View>
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        accessibilityState={{ disabled, busy: disabled }}
        aria-disabled={disabled}
        editable={!disabled}
        style={[styles.fieldInput, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border }, multiline && styles.fieldInputMultiline, disabled && styles.disabledControl, WEB_TEXT_INPUT_RESET]}
        value={value}
        onChangeText={onChangeText}
        maxLength={maxLength}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedForeground}
        multiline={multiline}
        textAlignVertical={multiline ? "top" : "center"}
      />
    </View>
  );
}

function ImagePickButton({ label, testID, disabled, busy, onPress }: { label: string; testID: string; disabled: boolean; busy: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy }}
      aria-disabled={disabled}
      style={[styles.imagePickButton, { backgroundColor: colors.secondary }, disabled && { opacity: 0.58 }]}
      activeOpacity={disabled ? 1 : 0.75}
      disabled={disabled}
      onPress={onPress}
    >
      <ImagePlus size={15} color={colors.primary} />
      <Text style={[styles.imagePickButtonText, { color: colors.primary }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function ImagePreview({ uri, label, disabled, onRemove }: { uri: string; label: string; disabled: boolean; onRemove: () => void }) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  return (
    <View style={[styles.serviceImagePreview, { backgroundColor: colors.background, borderColor: colors.border }]}>
      <Image source={{ uri }} accessibilityLabel={t(`${label} preview`)} style={styles.serviceImagePreviewImage} contentFit="cover" />
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`Remove ${label}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        style={[styles.serviceImageRemove, { backgroundColor: colors.destructive }, disabled && styles.disabledControl]}
        activeOpacity={disabled ? 1 : 0.75}
        onPress={onRemove}
      >
        <X size={13} color="#FFFFFF" />
      </TouchableOpacity>
      <Text style={[styles.serviceImagePreviewLabel, { color: colors.foreground }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

function normalizeTestIdValue(value: string) {
  return value.trim().toLowerCase().replace(/^#+/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "value";
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  formFrame: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingTop: Platform.OS === "web" ? 16 : 52, paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  headerButton: { width: 48, height: 48, flexShrink: 0, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  headerButtonPlaceholder: { width: 38 },
  headerTitleWrap: { flex: 1, alignItems: "center" },
  headerTitle: { fontSize: 16, fontWeight: "700" as const, marginTop: 5 },
  headerSubtitle: { fontSize: 12, fontWeight: "700" as const, marginTop: 2 },
  content: { padding: 16, paddingBottom: 112 },
  cinematicTopBar: { minHeight: 64, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  startButton: { minWidth: 0, flexShrink: 1, minHeight: 48, borderRadius: 999, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8, alignItems: "center", justifyContent: "center" },
  startButtonText: { maxWidth: "100%", textAlign: "center", fontSize: 13, fontWeight: "700" as const },
  sceneAnimatedWrap: { gap: 14 },
  serviceHero: { minHeight: 160, borderRadius: 8, overflow: "hidden", justifyContent: "flex-end", marginTop: 8, backgroundColor: "#101713" },
  serviceHeroImage: { ...StyleSheet.absoluteFill, width: "100%", height: "100%" },
  heroContent: { padding: 16, gap: 8 },
  heroMetaRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  heroCounter: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" as const, letterSpacing: 0 },
  heroEyebrow: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" as const, letterSpacing: 0, textTransform: "uppercase" as const },
  heroTitle: { color: "#FFFFFF", fontSize: 22, lineHeight: 28, fontWeight: "700" as const },
  heroBody: { color: "rgba(255,255,255,0.92)", fontSize: 13, lineHeight: 19, fontWeight: "500" as const },
  heroProgressTrack: { height: 5, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.28)", overflow: "hidden", marginTop: 4 },
  heroProgressFill: { height: "100%", borderRadius: 999, backgroundColor: "#FFFFFF" },
  sceneStepper: { borderRadius: 8, borderWidth: 1, paddingVertical: 10, paddingHorizontal: 4, flexDirection: "row", justifyContent: "space-between", gap: 2 },
  stepperItem: { flex: 1, minWidth: 0, minHeight: 68, alignItems: "center", gap: 6 },
  stepperDot: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  stepperDotText: { fontSize: 13, fontWeight: "700" as const },
  stepperLabel: { fontSize: 12, lineHeight: 17, textAlign: "center", fontWeight: "700" as const, alignSelf: "stretch" },
  sceneCard: { borderRadius: 20, borderWidth: 1, padding: 18, overflow: "hidden" },
  sceneCardHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 4 },
  sceneCounter: { fontSize: 12, fontWeight: "700" as const, letterSpacing: 0 },
  sceneCardTitle: { fontSize: 24, fontWeight: "800" as const, marginTop: 6 },
  sceneIconBubble: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  sceneActions: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 18 },
  backAction: { minHeight: 56, minWidth: 92, borderRadius: 999, borderWidth: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 18 },
  backActionText: { fontSize: 14, fontWeight: "700" as const },
  nextAction: { flex: 1, minHeight: 56, borderRadius: 999, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8, paddingHorizontal: 16 },
  nextActionText: { flexShrink: 1, minWidth: 0, textAlign: "center", fontSize: 15, fontWeight: "700" as const },
  previewCard: { borderRadius: 20, borderWidth: 1, overflow: "hidden", marginBottom: 14 },
  previewCover: { width: "100%", height: 142 },
  emptyPreviewCover: { alignItems: "center", justifyContent: "center", gap: 8 },
  emptyPreviewText: { fontSize: 12, fontWeight: "700" as const },
  previewBody: { flexDirection: "row", alignItems: "center", gap: 11, padding: 13 },
  previewLogo: { width: 54, height: 54, borderRadius: 8, borderWidth: 2 },
  emptyPreviewLogo: { alignItems: "center", justifyContent: "center" },
  previewCopy: { flex: 1 },
  previewNameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  previewName: { flex: 1, fontSize: 17, fontWeight: "700" as const },
  previewCategory: { fontSize: 12, fontWeight: "700" as const, marginTop: 3 },
  previewMeta: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 6 },
  previewMetaText: { fontSize: 12, fontWeight: "700" as const },
  section: { borderRadius: 8, borderWidth: 1, padding: 14, marginBottom: 14 },
  sectionHeader: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 10, marginBottom: 10 },
  sectionTitle: { fontSize: 16, fontWeight: "700" as const },
  sectionHint: { fontSize: 12, fontWeight: "700" as const },
  field: { marginTop: 11 },
  fieldLabelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 },
  fieldLabel: { fontSize: 12, fontWeight: "700" as const },
  fieldCounter: { fontSize: 12, fontWeight: "700" as const },
  fieldInput: { minHeight: 44, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, fontSize: 14, fontWeight: "600" as const },
  fieldInputMultiline: { minHeight: 92, paddingTop: 11, lineHeight: 20 },
  serviceDraftCard: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, padding: 12, marginTop: 10 },
  serviceDraftHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  serviceDraftTitle: { fontSize: 13, fontWeight: "700" as const },
  removeServiceButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  addServiceButton: { minHeight: 44, borderRadius: 999, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, marginTop: 12 },
  addServiceText: { fontSize: 13, fontWeight: "700" as const },
  categoryGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  categoryChip: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  categoryText: { fontSize: 12, fontWeight: "700" as const },
  disabledControl: { opacity: 0.58 },
  subcategoryWrap: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 12 },
  subcategoryPill: { minHeight: 44, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, justifyContent: "center" },
  subcategoryText: { fontSize: 12, fontWeight: "700" as const },
  periodGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  periodCard: { width: "48.8%", borderRadius: 20, borderWidth: 1, padding: 12 },
  periodTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  periodLabel: { fontSize: 13, fontWeight: "700" as const },
  periodPrice: { fontSize: 18, fontWeight: "700" as const, marginTop: 7 },
  billingNote: { fontSize: 12, lineHeight: 16, fontWeight: "700" as const, marginTop: 10 },
  mediaPanel: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 11, borderRadius: 8, padding: 14 },
  mediaIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  mediaCopy: { flex: 1 },
  mediaTitle: { fontSize: 14, fontWeight: "700" as const },
  mediaText: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  imagePickerRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  imagePickButton: { minHeight: 44, borderRadius: 999, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  imagePickButtonText: { fontSize: 12, fontWeight: "700" as const },
  serviceImagePreviewGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 12 },
  serviceImagePreview: { width: 96, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, padding: 6, gap: 6, position: "relative" },
  serviceImagePreviewImage: { width: "100%", aspectRatio: 1, borderRadius: 8 },
  serviceImageRemove: { position: "absolute", right: 4, top: 4, width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  serviceImagePreviewLabel: { fontSize: 12, fontWeight: "700" as const, textAlign: "center" as const },
  submitCard: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 2, paddingTop: 12 },
  footerButton: { minHeight: 50, borderRadius: 999, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8 },
  footerButtonText: { fontSize: 14, fontWeight: "700" as const },
});
