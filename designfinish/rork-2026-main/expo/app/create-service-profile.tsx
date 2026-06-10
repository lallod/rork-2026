import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Platform } from "react-native";
import { Stack, router } from "expo-router";
import { Image } from "expo-image";
import { ArrowLeft, BadgeCheck, Camera, Check, ChevronRight, ImagePlus, MapPin, Plus, Sparkles, X } from "lucide-react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { serviceCategories, ServiceCategoryId, type ServiceProvider } from "@/mocks/services";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { createLiveServiceProfile, type CreateServiceProfilePayload } from "@/lib/api/services";
import { queryKeys } from "@/lib/api/queryKeys";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { toLiveUserId } from "@/lib/api/userIds";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { showAppAlert } from "@/lib/ui/alerts";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalServiceProviders, prependLocalServiceProvider } from "@/lib/services/localServices";
import { isImageReference, splitUrlLines } from "@/lib/validation/urls";
import { pickImageUris } from "@/lib/media/imagePicker";
import { uploadImageReference, uploadImageReferences } from "@/lib/media/uploadMedia";
import { hasConfiguredPaymentProvider } from "@/lib/payments/config";

type ListingPeriod = "day" | "week" | "month" | "year";
type ServiceDraft = { id: string; name: string; price: string; duration: string };

const LISTING_PERIODS: { id: ListingPeriod; label: string; price: string }[] = [
  { id: "day", label: "Day", price: "49 NOK" },
  { id: "week", label: "Week", price: "149 NOK" },
  { id: "month", label: "Month", price: "399 NOK" },
  { id: "year", label: "Year", price: "2490 NOK" },
];
const SAMPLE_COVER = "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=900&h=540&fit=crop";
const SAMPLE_LOGO = "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=240&h=240&fit=crop&crop=face";
const MAX_SERVICE_GALLERY_IMAGES = 8;
const MAX_SERVICE_OFFERINGS = 20;
const MAX_SHORT_TEXT_LENGTH = 160;
const MAX_LONG_TEXT_LENGTH = 4000;
const DEFAULT_SERVICE_CATEGORY_ID: ServiceCategoryId = "wellness";
const DEFAULT_SERVICE_SUBCATEGORIES = serviceCategories
  .find((category) => category.id === DEFAULT_SERVICE_CATEGORY_ID)
  ?.subcategories.slice(0, 1) ?? [];

function formatServiceCount(count: number) {
  return `${count} ${count === 1 ? "service" : "services"}`;
}

export default function CreateServiceProfileScreen() {
  const { colors } = useTheme();
  const { currentUser, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const { dataSourceMode } = useAppAccess();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const queryClient = useQueryClient();
  const [businessName, setBusinessName] = useState("");
  const [location, setLocation] = useState("");
  const [price, setPrice] = useState("");
  const [bio, setBio] = useState("");
  const [profileImageUrl, setProfileImageUrl] = useState("");
  const [coverImageUrl, setCoverImageUrl] = useState("");
  const [galleryUrls, setGalleryUrls] = useState("");
  const [servicesOffered, setServicesOffered] = useState<ServiceDraft[]>([
    { id: "service-1", name: "", price: "", duration: "" },
  ]);
  const [selectedCategory, setSelectedCategory] = useState<ServiceCategoryId>(DEFAULT_SERVICE_CATEGORY_ID);
  const [selectedSubcategories, setSelectedSubcategories] = useState<string[]>(DEFAULT_SERVICE_SUBCATEGORIES);
  const [selectedPeriod, setSelectedPeriod] = useState<ListingPeriod>("week");
  const [isSaving, setIsSaving] = useState(false);
  const [isPickingImage, setIsPickingImage] = useState<"profile" | "cover" | "gallery" | null>(null);
  const scrollViewRef = useRef<ScrollView>(null);
  const imagesSectionY = useRef(0);

  const categoryOptions = useMemo(() => serviceCategories.filter((category) => category.id !== "all"), []);
  const selectedCategoryData = categoryOptions.find((category) => category.id === selectedCategory) ?? categoryOptions[0];
  const trimmedProfileImageUrl = profileImageUrl.trim();
  const trimmedCoverImageUrl = coverImageUrl.trim();
  const galleryImageUrls = splitUrlLines(galleryUrls);
  const previewProfileImageUrl = trimmedProfileImageUrl && isImageReference(trimmedProfileImageUrl) ? trimmedProfileImageUrl : SAMPLE_LOGO;
  const previewCoverImageUrl = trimmedCoverImageUrl && isImageReference(trimmedCoverImageUrl) ? trimmedCoverImageUrl : SAMPLE_COVER;
  const hasNamedService = servicesOffered.some((service) => service.name.trim().length > 0);
  const canCreate = Boolean(businessName.trim() && location.trim() && bio.trim() && selectedSubcategories.length > 0 && hasNamedService);
  const hasListingPaymentProvider = hasConfiguredPaymentProvider();

  useEffect(() => {
    setSelectedSubcategories((current) => {
      const available = selectedCategoryData?.subcategories ?? [];
      const retained = current.filter((subcategory) => available.includes(subcategory));
      if (retained.length > 0 || available.length === 0) {
        return retained;
      }
      return [available[0]];
    });
  }, [selectedCategoryData]);

  const toggleSubcategory = (subcategory: string) => {
    setSelectedSubcategories((current) => current.includes(subcategory)
      ? current.filter((item) => item !== subcategory)
      : [...current, subcategory]);
  };

  const updateServiceDraft = (id: string, field: keyof Omit<ServiceDraft, "id">, value: string) => {
    setServicesOffered((current) => current.map((service) => service.id === id ? { ...service, [field]: value } : service));
  };

  const addServiceDraft = () => {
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
    setServicesOffered((current) => current.length <= 1 ? current : current.filter((service) => service.id !== id));
  };

  const pickProviderImage = useCallback(async (target: "profile" | "cover" | "gallery") => {
    if (isPickingImage || isSaving) return;
    if (target === "gallery") {
      const remainingSlots = MAX_SERVICE_GALLERY_IMAGES - splitUrlLines(galleryUrls).length;
      if (remainingSlots <= 0) {
        showAppAlert("Gallery limit reached", `You can add up to ${MAX_SERVICE_GALLERY_IMAGES} gallery images.`);
        return;
      }
    }

    setIsPickingImage(target);
    try {
      const remainingGallerySlots = MAX_SERVICE_GALLERY_IMAGES - splitUrlLines(galleryUrls).length;
      const pickedUris = await pickImageUris({
        allowsEditing: target !== "gallery",
        allowsMultipleSelection: target === "gallery",
        aspect: target === "profile" ? [1, 1] : [16, 9],
        errorMessage: "Could not open your photo library. You can still paste image URLs.",
        errorTitle: "Could not choose image",
        permissionMessage: "Allow photo access to choose service images from your device. You can still paste image URLs.",
        selectionLimit: target === "gallery" ? remainingGallerySlots : 1,
      });
      if (pickedUris.length === 0) return;

      if (target === "profile") {
        setProfileImageUrl(pickedUris[0]);
        return;
      }
      if (target === "cover") {
        setCoverImageUrl(pickedUris[0]);
        return;
      }

      setGalleryUrls((current) => {
        const existing = splitUrlLines(current);
        const next = Array.from(new Set([...existing, ...pickedUris])).slice(0, MAX_SERVICE_GALLERY_IMAGES);
        return next.join("\n");
      });
    } finally {
      setIsPickingImage(null);
    }
  }, [galleryUrls, isPickingImage, isSaving]);

  if (usingLiveData && (isCurrentUserLoading || isCurrentUserError)) {
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} />
      </>
    );
  }

  const handleSave = async () => {
    if (isSaving) {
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
    const normalizedGalleryImageUrls = splitUrlLines(galleryUrls).slice(0, MAX_SERVICE_GALLERY_IMAGES);
    if (splitUrlLines(galleryUrls).length > MAX_SERVICE_GALLERY_IMAGES) {
      showAppAlert("Too many gallery images", `Keep the gallery to ${MAX_SERVICE_GALLERY_IMAGES} images before saving.`);
      return;
    }
    const invalidImageUrl = [
      normalizedProfileImageUrl,
      normalizedCoverImageUrl,
      ...normalizedGalleryImageUrls,
    ].filter(Boolean).find((value) => !isImageReference(value));
    if (invalidImageUrl) {
      showAppAlert("Invalid image", `Use a valid image URL, or choose an image from your device.\n\nCheck: ${invalidImageUrl}`);
      return;
    }
    let serviceProfileImageUrl = normalizedProfileImageUrl;
    let serviceCoverImageUrl = normalizedCoverImageUrl;
    let serviceGalleryImageUrls = normalizedGalleryImageUrls;
    setIsSaving(true);
    if (dataSourceMode === "live") {
      try {
        serviceProfileImageUrl = normalizedProfileImageUrl ? await uploadImageReference(normalizedProfileImageUrl) : "";
        serviceCoverImageUrl = normalizedCoverImageUrl ? await uploadImageReference(normalizedCoverImageUrl) : "";
        serviceGalleryImageUrls = normalizedGalleryImageUrls.length > 0 ? await uploadImageReferences(normalizedGalleryImageUrls) : [];
        setProfileImageUrl(serviceProfileImageUrl);
        setCoverImageUrl(serviceCoverImageUrl);
        setGalleryUrls(serviceGalleryImageUrls.join("\n"));
      } catch (error) {
        showAppAlert("Could not upload images", error instanceof Error ? error.message : "The selected service images could not be uploaded. Try another image or paste public URLs.");
        setIsSaving(false);
        return;
      }
    }
    const payload: CreateServiceProfilePayload = {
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
    if (serviceProfileImageUrl) {
      payload.profileImageUrl = serviceProfileImageUrl;
    }
    if (serviceCoverImageUrl) {
      payload.coverImageUrl = serviceCoverImageUrl;
    }
    if (serviceGalleryImageUrls.length > 0) {
      payload.galleryImageUrls = serviceGalleryImageUrls;
    }

    if (dataSourceMode !== "live") {
      try {
        const fallbackCoverImage = normalizedCoverImageUrl || SAMPLE_COVER;
        const provider: ServiceProvider = {
          id: `local-service-${Date.now()}`,
          ownerId: liveCurrentUserId,
          businessName: payload.businessName,
          category: selectedCategory,
          subcategories: selectedSubcategories,
          location: payload.location,
          bio: payload.bio,
          profileImage: normalizedProfileImageUrl || SAMPLE_LOGO,
          coverImage: fallbackCoverImage,
          gallery: normalizedGalleryImageUrls.length > 0 ? normalizedGalleryImageUrls : [fallbackCoverImage],
          servicesOffered: normalizedServices,
          reviewHighlights: [],
          priceIndication: payload.priceIndication || normalizedServices[0]?.price || "Contact provider",
          listingPeriod: selectedPeriod,
          listingStatus: "pending_payment",
          rating: 0,
          reviews: 0,
          verified: currentUser.verified,
          featured: false,
          trending: false,
          tags: payload.tags ?? [],
          audience: selectedCategoryData?.audience ?? "all",
        };
        await prependLocalServiceProvider(provider);
        const visibleLocalProviders = await fetchLocalServiceProviders();
        queryClient.setQueryData<ServiceProvider[]>(queryKeys.services.localDrafts, visibleLocalProviders);
        queryClient.setQueryData(queryKeys.services.localProvider(provider.id), provider);
        router.replace({ pathname: "/service-profile", params: { providerId: provider.id } });
      } catch {
        showAppAlert("Could not save", "The service profile was not saved. Try again.");
      } finally {
        setIsSaving(false);
      }
      return;
    }

    try {
      const provider = await createLiveServiceProfile(payload);
      await queryClient.cancelQueries({ queryKey: queryKeys.services.providers });
      queryClient.setQueryData(queryKeys.services.provider(provider.id), provider);
      void queryClient.invalidateQueries({ queryKey: queryKeys.services.providers });
      router.replace({ pathname: "/service-profile", params: { providerId: provider.id } });
    } catch {
      showAppAlert("Could not save", "The service profile was not saved. Check your connection and try again.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to services" style={[styles.headerButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/services")}>
          <ArrowLeft size={20} color={colors.foreground} />
        </TouchableOpacity>
        <View style={styles.headerTitleWrap}>
          <AppBrandBadge />
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Create Service Profile</Text>
          <Text style={[styles.headerSubtitle, { color: colors.mutedForeground }]}>Provider marketplace listing</Text>
        </View>
        <View style={styles.headerButtonPlaceholder} />
      </View>

      <ScrollView ref={scrollViewRef} style={styles.formFrame} showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <View style={[styles.previewCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Image source={{ uri: previewCoverImageUrl }} style={[styles.previewCover, { backgroundColor: colors.secondary }]} contentFit="cover" />
          <View style={styles.previewBody}>
            <Image source={{ uri: previewProfileImageUrl }} style={[styles.previewLogo, { backgroundColor: colors.secondary, borderColor: colors.card }]} contentFit="cover" />
            <View style={styles.previewCopy}>
              <View style={styles.previewNameRow}>
                <Text style={[styles.previewName, { color: colors.foreground }]} numberOfLines={1}>{businessName || "Business name"}</Text>
                <BadgeCheck size={16} color={colors.info} />
              </View>
              <Text style={[styles.previewCategory, { color: colors.mutedForeground }]} numberOfLines={1}>{selectedCategoryData?.label ?? "Category"} / {formatServiceCount(servicesOffered.length)} / {price || "Price indication"}</Text>
              <View style={styles.previewMeta}>
                <MapPin size={12} color={colors.accent} />
                <Text style={[styles.previewMetaText, { color: colors.textSecondary }]}>{location || "Location"}</Text>
              </View>
            </View>
          </View>
        </View>

        <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Provider details</Text>
          <Field testID="create-service-business-name" label="Business or provider name" value={businessName} onChangeText={isSaving ? () => {} : setBusinessName} placeholder="Lana Hair Studio" maxLength={MAX_SHORT_TEXT_LENGTH} disabled={isSaving} />
          <Field testID="create-service-location" label="Location" value={location} onChangeText={isSaving ? () => {} : setLocation} placeholder="Oslo, Norway or online" maxLength={MAX_SHORT_TEXT_LENGTH} disabled={isSaving} />
          <Field testID="create-service-price" label="Price indication" value={price} onChangeText={isSaving ? () => {} : setPrice} placeholder="From 650 NOK" maxLength={80} disabled={isSaving} />
          <Field testID="create-service-bio" label="About" value={bio} onChangeText={isSaving ? () => {} : setBio} placeholder="Describe your style, experience and who the service is for" maxLength={MAX_LONG_TEXT_LENGTH} multiline disabled={isSaving} />
        </View>

        <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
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
                  style={[styles.removeServiceButton, { backgroundColor: colors.secondary }, (servicesOffered.length <= 1 || isSaving) && { opacity: 0.45 }]}
                  activeOpacity={isSaving ? 1 : 0.75}
                  accessibilityState={{ disabled: servicesOffered.length <= 1 || isSaving, busy: isSaving }}
                  aria-disabled={servicesOffered.length <= 1 || isSaving}
                  disabled={servicesOffered.length <= 1 || isSaving}
                  onPress={() => removeServiceDraft(service.id)}
                >
                  <X size={14} color={colors.primary} />
                </TouchableOpacity>
              </View>
              <Field testID={`create-service-offered-name-${index}`} label="Service name" value={service.name} onChangeText={isSaving ? () => {} : (value) => updateServiceDraft(service.id, "name", value)} placeholder="Deep facial cleanse" maxLength={120} disabled={isSaving} />
              <Field testID={`create-service-offered-price-${index}`} label="Service price" value={service.price} onChangeText={isSaving ? () => {} : (value) => updateServiceDraft(service.id, "price", value)} placeholder="From 650 NOK" maxLength={80} disabled={isSaving} />
              <Field testID={`create-service-offered-duration-${index}`} label="Duration" value={service.duration} onChangeText={isSaving ? () => {} : (value) => updateServiceDraft(service.id, "duration", value)} placeholder="60 min" maxLength={40} disabled={isSaving} />
            </View>
          ))}
          <TouchableOpacity testID="create-service-add-service" accessibilityRole="button" accessibilityLabel="Add another service" accessibilityState={{ disabled: servicesOffered.length >= MAX_SERVICE_OFFERINGS || isSaving, busy: isSaving }} aria-disabled={servicesOffered.length >= MAX_SERVICE_OFFERINGS || isSaving} disabled={servicesOffered.length >= MAX_SERVICE_OFFERINGS || isSaving} style={[styles.addServiceButton, { backgroundColor: servicesOffered.length >= MAX_SERVICE_OFFERINGS || isSaving ? colors.border : colors.secondary }, isSaving && styles.disabledControl]} activeOpacity={isSaving ? 1 : 0.75} onPress={addServiceDraft}>
            <Plus size={16} color={servicesOffered.length >= MAX_SERVICE_OFFERINGS ? colors.mutedForeground : colors.primary} />
            <Text style={[styles.addServiceText, { color: servicesOffered.length >= MAX_SERVICE_OFFERINGS ? colors.mutedForeground : colors.primary }]}>{servicesOffered.length >= MAX_SERVICE_OFFERINGS ? "Service limit reached" : "Add another service"}</Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Category</Text>
            <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>All categories stay accessible</Text>
          </View>
          <View style={styles.categoryGrid}>
            {categoryOptions.map((category) => {
              const selected = selectedCategory === category.id;
              const Icon = category.icon;
              return (
                <TouchableOpacity key={category.id} testID={`create-service-category-${category.id}`} accessibilityRole="radio" accessibilityLabel={`Choose ${category.label} category`} accessibilityState={{ checked: selected, disabled: isSaving, busy: isSaving }} aria-checked={selected} aria-disabled={isSaving} disabled={isSaving} style={[styles.categoryChip, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }, selected && { backgroundColor: colors.primary, borderColor: colors.primary }, isSaving && styles.disabledControl]} activeOpacity={isSaving ? 1 : 0.75} onPress={() => setSelectedCategory(category.id)}>
                  <Icon size={14} color={selected ? colors.primaryButtonText : colors.primary} />
                  <Text style={[styles.categoryText, { color: selected ? colors.primaryButtonText : colors.foreground }]}>{category.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <View style={styles.subcategoryWrap}>
            {selectedCategoryData?.subcategories.map((subcategory) => {
              const selected = selectedSubcategories.includes(subcategory);
              return (
                <TouchableOpacity key={subcategory} testID={`create-service-subcategory-${normalizeTestIdValue(subcategory)}`} accessibilityRole="checkbox" accessibilityLabel={`Toggle ${subcategory} service subcategory`} accessibilityState={{ checked: selected, disabled: isSaving, busy: isSaving }} aria-checked={selected} aria-disabled={isSaving} disabled={isSaving} style={[styles.subcategoryPill, { backgroundColor: colors.secondary }, selected && { backgroundColor: colors.accent + "18" }, isSaving && styles.disabledControl]} activeOpacity={isSaving ? 1 : 0.75} onPress={() => toggleSubcategory(subcategory)}>
                  <Text style={[styles.subcategoryText, { color: selected ? colors.accent : colors.mutedForeground }]}>{subcategory}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Listing period</Text>
            <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>Controls how long the service profile is promoted.</Text>
          </View>
          <View style={styles.periodGrid}>
            {LISTING_PERIODS.map((period) => {
              const selected = selectedPeriod === period.id;
              const periodPriceLabel = hasListingPaymentProvider ? period.price : "Billing later";
              return (
                <TouchableOpacity key={period.id} testID={`create-service-period-${period.id}`} accessibilityRole="radio" accessibilityLabel={`Choose ${period.label} service promotion period`} accessibilityState={{ checked: selected, disabled: isSaving, busy: isSaving }} aria-checked={selected} aria-disabled={isSaving} disabled={isSaving} style={[styles.periodCard, { borderColor: colors.cardBorder, backgroundColor: colors.background }, selected && { borderColor: colors.primary, backgroundColor: colors.primary + "0F" }, isSaving && styles.disabledControl]} activeOpacity={isSaving ? 1 : 0.75} onPress={() => setSelectedPeriod(period.id)}>
                  <View style={styles.periodTop}>
                    <Text style={[styles.periodLabel, { color: selected ? colors.primary : colors.foreground }]}>{period.label}</Text>
                    {selected ? <Check size={14} color={colors.primary} /> : null}
                  </View>
                  <Text style={[styles.periodPrice, { color: hasListingPaymentProvider ? colors.foreground : colors.mutedForeground }]}>{periodPriceLabel}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={[styles.billingNote, { color: colors.mutedForeground }]}>
            {hasListingPaymentProvider
              ? "Choose how long this service should be promoted. Listing confirmation is required before it goes live."
              : "Payment collection is not active yet. Listings can still be created now, and billing can be connected later."}
          </Text>
        </View>

        <TouchableOpacity
          testID="create-service-open-images"
          accessibilityRole="button"
          accessibilityLabel="Open image and gallery fields"
          accessibilityState={{ disabled: isSaving, busy: isSaving }}
          aria-disabled={isSaving}
          disabled={isSaving}
          style={[styles.mediaPanel, { backgroundColor: colors.secondary }, isSaving && styles.disabledControl]}
          activeOpacity={isSaving ? 1 : 0.75}
          onPress={() => scrollViewRef.current?.scrollTo({ y: Math.max(imagesSectionY.current - 12, 0), animated: true })}
        >
          <View style={[styles.mediaIcon, { backgroundColor: colors.card }]}>
            <Camera size={19} color={colors.primary} />
          </View>
          <View style={styles.mediaCopy}>
            <Text style={[styles.mediaTitle, { color: colors.foreground }]}>Gallery and portfolio</Text>
            <Text style={[styles.mediaText, { color: colors.mutedForeground }]}>Choose images from your device, or paste URLs for logo, cover and gallery.</Text>
          </View>
          <Plus size={19} color={colors.primary} />
        </TouchableOpacity>

        <View
          style={[styles.section, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
          onLayout={(event) => {
            imagesSectionY.current = event.nativeEvent.layout.y;
          }}
        >
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Images</Text>
          <View style={styles.imagePickerRow}>
            <ImagePickButton
              label={isPickingImage === "profile" ? "Opening..." : "Choose logo"}
              testID="create-service-pick-profile-image"
              disabled={Boolean(isPickingImage) || isSaving}
              onPress={() => pickProviderImage("profile")}
            />
            <ImagePickButton
              label={isPickingImage === "cover" ? "Opening..." : "Choose cover"}
              testID="create-service-pick-cover-image"
              disabled={Boolean(isPickingImage) || isSaving}
              onPress={() => pickProviderImage("cover")}
            />
            <ImagePickButton
              label={isPickingImage === "gallery" ? "Opening..." : galleryImageUrls.length >= MAX_SERVICE_GALLERY_IMAGES ? "Gallery full" : "Choose gallery"}
              testID="create-service-pick-gallery-images"
              disabled={Boolean(isPickingImage) || isSaving || galleryImageUrls.length >= MAX_SERVICE_GALLERY_IMAGES}
              onPress={() => pickProviderImage("gallery")}
            />
          </View>
          <Field testID="create-service-profile-image" label="Logo / profile image" value={profileImageUrl} onChangeText={isPickingImage || isSaving ? () => {} : setProfileImageUrl} placeholder="https://example.com/logo.jpg" maxLength={MAX_LONG_TEXT_LENGTH} disabled={Boolean(isPickingImage) || isSaving} />
          <Field testID="create-service-cover-image" label="Cover image" value={coverImageUrl} onChangeText={isPickingImage || isSaving ? () => {} : setCoverImageUrl} placeholder="https://example.com/cover.jpg" maxLength={MAX_LONG_TEXT_LENGTH} disabled={Boolean(isPickingImage) || isSaving} />
          <Field testID="create-service-gallery-images" label={`Gallery images (${galleryImageUrls.length}/${MAX_SERVICE_GALLERY_IMAGES})`} value={galleryUrls} onChangeText={isPickingImage || isSaving ? () => {} : setGalleryUrls} placeholder="Add one image URL per line" maxLength={MAX_LONG_TEXT_LENGTH} multiline disabled={Boolean(isPickingImage) || isSaving} />
        </View>

        <View style={[styles.submitCard, { backgroundColor: colors.background, borderTopColor: colors.border }]}>
          <TouchableOpacity testID="create-service-submit" accessibilityRole="button" accessibilityLabel="Create service profile" style={[styles.footerButton, { backgroundColor: isSaving || !canCreate ? colors.border : colors.primary }, (isSaving || !canCreate) && { opacity: 0.72 }]} activeOpacity={isSaving || !canCreate ? 1 : 0.75} onPress={handleSave} disabled={isSaving || !canCreate} accessibilityState={{ disabled: isSaving || !canCreate, busy: isSaving }} aria-disabled={isSaving || !canCreate}>
            <Sparkles size={17} color={isSaving || !canCreate ? colors.mutedForeground : colors.primaryButtonText} />
            <Text style={[styles.footerButtonText, { color: isSaving || !canCreate ? colors.mutedForeground : colors.primaryButtonText }]}>{isSaving ? "Saving..." : "Create service profile"}</Text>
            <ChevronRight size={17} color={isSaving || !canCreate ? colors.mutedForeground : colors.primaryButtonText} />
          </TouchableOpacity>
        </View>
      </ScrollView>
      <AppBottomNav active="feed" />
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

function ImagePickButton({ label, testID, disabled, onPress }: { label: string; testID: string; disabled: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy: disabled }}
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

function normalizeTestIdValue(value: string) {
  return value.trim().toLowerCase().replace(/^#+/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "value";
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  formFrame: { flex: 1, marginBottom: 76 },
  header: { flexDirection: "row", alignItems: "center", paddingTop: Platform.OS === "web" ? 16 : 52, paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  headerButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  headerButtonPlaceholder: { width: 38 },
  headerTitleWrap: { flex: 1, alignItems: "center" },
  headerTitle: { fontSize: 16, fontWeight: "900" as const, marginTop: 5 },
  headerSubtitle: { fontSize: 11, fontWeight: "700" as const, marginTop: 2 },
  content: { padding: 16, paddingBottom: 24 },
  previewCard: { borderRadius: 22, borderWidth: 1, overflow: "hidden", marginBottom: 14 },
  previewCover: { width: "100%", height: 142 },
  previewBody: { flexDirection: "row", alignItems: "center", gap: 11, padding: 13 },
  previewLogo: { width: 54, height: 54, borderRadius: 18, borderWidth: 2 },
  previewCopy: { flex: 1 },
  previewNameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  previewName: { flex: 1, fontSize: 17, fontWeight: "900" as const },
  previewCategory: { fontSize: 12, fontWeight: "700" as const, marginTop: 3 },
  previewMeta: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 6 },
  previewMetaText: { fontSize: 12, fontWeight: "700" as const },
  section: { borderRadius: 20, borderWidth: 1, padding: 14, marginBottom: 14 },
  sectionHeader: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 10, marginBottom: 10 },
  sectionTitle: { fontSize: 16, fontWeight: "900" as const },
  sectionHint: { fontSize: 11, fontWeight: "700" as const },
  field: { marginTop: 11 },
  fieldLabelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 },
  fieldLabel: { fontSize: 11, fontWeight: "800" as const },
  fieldCounter: { fontSize: 10, fontWeight: "800" as const },
  fieldInput: { minHeight: 44, borderRadius: 15, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, fontSize: 14, fontWeight: "600" as const },
  fieldInputMultiline: { minHeight: 92, paddingTop: 11, lineHeight: 20 },
  serviceDraftCard: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, padding: 12, marginTop: 10 },
  serviceDraftHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  serviceDraftTitle: { fontSize: 13, fontWeight: "900" as const },
  removeServiceButton: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  addServiceButton: { minHeight: 42, borderRadius: 21, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, marginTop: 12 },
  addServiceText: { fontSize: 13, fontWeight: "900" as const },
  categoryGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  categoryChip: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  categoryText: { fontSize: 12, fontWeight: "800" as const },
  disabledControl: { opacity: 0.58 },
  subcategoryWrap: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 12 },
  subcategoryPill: { minHeight: 40, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, justifyContent: "center" },
  subcategoryText: { fontSize: 11, fontWeight: "800" as const },
  periodGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  periodCard: { width: "48.8%", borderRadius: 16, borderWidth: 1, padding: 12 },
  periodTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  periodLabel: { fontSize: 13, fontWeight: "900" as const },
  periodPrice: { fontSize: 18, fontWeight: "900" as const, marginTop: 7 },
  billingNote: { fontSize: 11, lineHeight: 16, fontWeight: "700" as const, marginTop: 10 },
  mediaPanel: { flexDirection: "row", alignItems: "center", gap: 11, borderRadius: 18, padding: 14 },
  mediaIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  mediaCopy: { flex: 1 },
  mediaTitle: { fontSize: 14, fontWeight: "900" as const },
  mediaText: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  imagePickerRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  imagePickButton: { minHeight: 42, borderRadius: 21, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  imagePickButtonText: { fontSize: 12, fontWeight: "900" as const },
  submitCard: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 2, paddingTop: 12 },
  footerButton: { minHeight: 50, borderRadius: 25, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8 },
  footerButtonText: { fontSize: 14, fontWeight: "900" as const },
});
