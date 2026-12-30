import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { publicationAttemptId } from "@/lib/api/publicationAttempt";
import { Keyboard, Modal, Platform, ScrollView, StyleSheet, View } from "react-native";
import KeyboardAvoidingFrame from "@/components/KeyboardAvoidingFrame";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text, LocalizedTextInput as TextInput } from "@/components/LocalizedText";

import { Stack, router } from "expo-router";
import LocalEventCoverPreview from "@/components/LocalEventCoverPreview";
import { Calendar, Camera, Check, ChevronRight, Clock, ImagePlus, MapPin, Sparkles, Ticket, X } from "lucide-react-native";
import BackIcon from "@/components/BackIcon";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { createLiveEvent, retryLiveEventPublication, fetchLiveEventCategories, getDefaultEventCategoryLabels } from "@/lib/api/events";
import { queryKeys } from "@/lib/api/queryKeys";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { showAppAlert } from "@/lib/ui/alerts";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalEvent, fetchLocalEvents, prependLocalEvent } from "@/lib/events/localEvents";
import { parseEventCapacity } from "@/lib/events/capacity";
import type { Event } from "@/types/domain";
import { isHttpUrl, isImageReference } from "@/lib/validation/urls";
import { pickImageUris } from "@/lib/media/imagePicker";
import { createPickedImageLease } from "@/lib/media/pickedImageLease";
import { usePickedImageDraft } from "@/lib/media/usePickedImageDraft";
import { uploadImageReference } from "@/lib/media/uploadMedia";
import { uploadComposerImage } from "@/lib/media/composerImageUpload";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { toLiveUserId } from "@/lib/api/userIds";
import { formatAppDate, formatAppNumber, formatAppTime } from "@/lib/i18n";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { useUnsavedChanges } from "@/lib/ui/useUnsavedChanges";
import { reuseDraftUpload, type DraftUploadedImage } from "@/lib/media/draftUploadCache";
import { PublishedContentReadError } from "@/lib/api/publicationResult";
import LocalEventRecoveryGate, { EventRecoveryGate, type EventRecoveryStore } from "@/components/LocalEventRecoveryGate";
import { clearLocalEventRecovery, retainLocalEventRecovery, type LocalEventRecovery } from "@/lib/events/localEventRecovery";
import { prepareLocalEventCover } from "@/lib/events/localEventCover";
import { useLocalEventCoverDraft } from "@/lib/events/useLocalEventCoverDraft";
import { readLiveEventRecovery, retainLiveEventRecovery, requireLiveEventRecovery, clearLiveEventRecovery, InvalidLiveEventRecoveryError, type LiveEventRecovery } from "@/lib/events/liveEventRecovery";
import { LocalEventStorageAccessError } from "@/lib/events/localEventStorageLock";

const liveRecoveryStore: EventRecoveryStore<LiveEventRecovery> = {
  namespace: "live-event-recovery", read: readLiveEventRecovery, clear: clearLiveEventRecovery,
  title: record => record.submission.title,
  needsHelp: error => error instanceof InvalidLiveEventRecoveryError || error instanceof LocalEventStorageAccessError,
};

const DEFAULT_CATEGORIES = getDefaultEventCategoryLabels();
const DATE_PICKER_DAYS = 365;
const TIME_PICKER_INTERVAL_MINUTES = 30;
const MAX_SHORT_TEXT_LENGTH = 160;
const MAX_LONG_TEXT_LENGTH = 4000;
const MAX_EVENT_CAPACITY = 10_000;

function padNumber(value: number) {
  return String(value).padStart(2, "0");
}

function toInputDate(date: Date) {
  return `${date.getFullYear()}-${padNumber(date.getMonth() + 1)}-${padNumber(date.getDate())}`;
}

function getTodayInputDate() {
  return toInputDate(new Date());
}

function getDateOptions() {
  const today = new Date();
  today.setHours(12, 0, 0, 0);

  return Array.from({ length: DATE_PICKER_DAYS }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() + index);
    const value = toInputDate(date);
    return { value, label: formatEventDate(value) };
  });
}

function getTimeOptions(dateValue?: string) {
  const stepsPerDay = (24 * 60) / TIME_PICKER_INTERVAL_MINUTES;
  return Array.from({ length: stepsPerDay }, (_, index) => {
    const minutes = index * TIME_PICKER_INTERVAL_MINUTES;
    const hour = Math.floor(minutes / 60);
    const minute = minutes % 60;
    const value = `${padNumber(hour)}:${padNumber(minute)}`;
    return { value, label: formatEventTime(value) };
  }).filter((option) => !dateValue || buildStartsAt(dateValue, option.value) !== undefined);
}

function formatEventDate(dateValue: string) {
  const match = dateValue.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";

  const parsed = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
  if (
    Number.isNaN(parsed.getTime())
    || parsed.getFullYear() !== Number(match[1])
    || parsed.getMonth() !== Number(match[2]) - 1
    || parsed.getDate() !== Number(match[3])
  ) {
    return "";
  }

  return formatAppDate(parsed, { month: "short", day: "numeric", year: "numeric" });
}

function formatEventTime(timeValue: string) {
  const match = timeValue.match(/^(\d{2}):(\d{2})$/);
  if (!match) return "";

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return "";

  return formatAppTime(new Date(2000, 0, 1, hour, minute), { hour: "numeric", minute: "2-digit" });
}

function buildStartsAt(dateValue: string, timeValue: string) {
  const dateMatch = dateValue.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const timeMatch = timeValue.match(/^(\d{2}):(\d{2})$/);
  if (!dateMatch || !timeMatch) {
    return undefined;
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  if (hour > 23 || minute > 59) return undefined;

  const parsed = new Date(
    year,
    month - 1,
    day,
    hour,
    minute,
  );
  if (
    Number.isNaN(parsed.getTime())
    || parsed.getFullYear() !== year
    || parsed.getMonth() !== month - 1
    || parsed.getDate() !== day
    // Date normalizes nonexistent local times during the spring DST jump.
    || parsed.getHours() !== hour
    || parsed.getMinutes() !== minute
  ) {
    return undefined;
  }

  return parsed.toISOString();
}

export default function CreateEventScreen() {
  const { authUserId, dataSourceMode } = useAppAccess();
  const { currentUser } = useAppData();
  if (dataSourceMode === "live") {
    if (!authUserId || !isSupabaseAuthEnabled()) return <CreateEventForm key={`${dataSourceMode}:${authUserId ?? "guest"}`} />;
    return <><Stack.Screen options={{ headerShown: false }} /><EventRecoveryGate key={`${dataSourceMode}:${authUserId}`} ownerId={authUserId} store={liveRecoveryStore}>
      {liveRecovery => <CreateEventForm liveRecovery={liveRecovery} />}
    </EventRecoveryGate></>;
  }
  const ownerId = toLiveUserId(currentUser.id);
  return <><Stack.Screen options={{ headerShown: false }} /><LocalEventRecoveryGate key={`${dataSourceMode}:${authUserId ?? "guest"}:${ownerId}`} ownerId={ownerId}>
    {recovery => <CreateEventForm recovery={recovery} />}
  </LocalEventRecoveryGate></>;
}

function CreateEventForm({ recovery = null, liveRecovery = null }: { recovery?: LocalEventRecovery | null; liveRecovery?: LiveEventRecovery | null } = {}) {
  const { topInset, bottomInset, bottomNavHeight } = useMobileLayout();
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { currentUser, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const { dataSourceMode, authUserId } = useAppAccess();
  const account = useSettingsAccount(authUserId ?? "", dataSourceMode);
  const submitPending = useRef(false);
  const savedExitPending = useRef(false);
  const pickerPending = useRef(false);
  const uploadedImages = useRef(new Map<string, DraftUploadedImage>());
  const uploadAttempts = useRef(new Map<string, string>());
  const publicationAttempts = useRef(new Map<string, string>(recovery ? [["local-event", recovery.event.id.slice("local-event-".length)]] : []));
  const localEventAttempt = useRef<Event | undefined>(recovery ? Object.freeze({ ...recovery.event }) : undefined);
  const liveEventAttempt = useRef<LiveEventRecovery | null>(liveRecovery);
  const liveCurrentUserId = dataSourceMode === "live" && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(liveRecovery?.submission.title ?? recovery?.event.title ?? "");
  const [description, setDescription] = useState(liveRecovery?.submission.description ?? recovery?.event.description ?? "");
  const [city, setCity] = useState(liveRecovery?.cityInput ?? recovery?.event.city ?? "");
  const [date, setDate] = useState(liveRecovery?.dateInput ?? recovery?.dateInput ?? "");
  const [time, setTime] = useState(liveRecovery?.timeInput ?? recovery?.timeInput ?? "");
  const [capacity, setCapacity] = useState(String(liveRecovery?.submission.capacity ?? recovery?.event.maxAttendees ?? 50));
  const [coverImageUrl, setCoverImageUrl] = useState(liveRecovery?.coverPreview ?? recovery?.event.cover ?? "");
  const eventImages = usePickedImageDraft([coverImageUrl.trim()], account);
  const localCoverDraft = useLocalEventCoverDraft(coverImageUrl.trim(), account);
  const [category, setCategory] = useState(liveRecovery?.submission.category ?? recovery?.event.category ?? "Cultural");
  const [isSaving, setIsSaving] = useState(false);
  const [isPickingCover, setIsPickingCover] = useState(false);
  const [isLocalEventPending, setIsLocalEventPending] = useState(Boolean(recovery));
  const [isLiveEventPending, setIsLiveEventPending] = useState(Boolean(liveRecovery));
  const formLocked = isSaving || isLocalEventPending || isLiveEventPending;
  const liveEventCategoriesQuery = useQuery({
    queryKey: queryKeys.events.categories,
    queryFn: fetchLiveEventCategories,
    enabled: dataSourceMode === "live",
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const categories = useMemo(() => {
    const liveCategories = liveEventCategoriesQuery.data ?? [];
    return dataSourceMode === "live" && liveCategories.length > 0 ? liveCategories : DEFAULT_CATEGORIES;
  }, [dataSourceMode, liveEventCategoriesQuery.data]);
  const defaultCategory = categories.includes("Cultural") ? "Cultural" : (categories[0] ?? "Cultural");
  const hasDraft = !isLiveEventPending && Boolean(isLocalEventPending || title || description || city || date || time || coverImageUrl || capacity !== "50" || category !== defaultCategory);
  const draftNavigation = useUnsavedChanges(hasDraft, isSaving || isPickingCover, account.isCurrent, { kind: "draft", isBusy: () => submitPending.current || pickerPending.current });
  useEffect(() => {
    if (!formLocked && categories.length > 0 && !categories.includes(category)) {
      setCategory(categories[0]);
    }
  }, [categories, category, formLocked]);
  const startsAt = useMemo(() => buildStartsAt(date, time), [date, time]);
  const capacityValue = parseEventCapacity(capacity);
  const hasValidCapacity = Number.isInteger(capacityValue) && capacityValue >= 1 && capacityValue <= MAX_EVENT_CAPACITY;
  const canPublish = !isPickingCover && (isLocalEventPending || isLiveEventPending || Boolean(title.trim() && description.trim() && city.trim() && startsAt && hasValidCapacity));
  const eventSubmitLabel = isSaving ? "Please wait..." : isLocalEventPending ? "Check saved event" : isLiveEventPending ? "Try again" : "Submit Event";
  const previewDate = formatEventDate(date) || "Date";
  const previewTime = formatEventTime(time) || "Time";
  const previewCity = city.trim() || "City";
  const trimmedCoverImageUrl = coverImageUrl.trim();
  const previewCoverImageUrl = trimmedCoverImageUrl && isImageReference(trimmedCoverImageUrl) ? trimmedCoverImageUrl : "";
  const hasSelectedCover = Boolean(previewCoverImageUrl && !isHttpUrl(previewCoverImageUrl));
  const footerContentColor = canPublish && !isSaving ? colors.primaryButtonText : colors.mutedForeground;

  const pickCoverImage = useCallback(async () => {
    if (pickerPending.current || submitPending.current || localEventAttempt.current || liveEventAttempt.current || !account.isCurrent()) {
      return;
    }

    pickerPending.current = true;
    setIsPickingCover(true);
    const imageLease = createPickedImageLease();
    try {
      const pickedUris = await pickImageUris({
        lease: imageLease,
        isCurrent: account.isCurrent,
        allowsEditing: true,
        aspect: [16, 9],
        errorMessage: "Could not open your photo library. Paste a public cover image URL if you want to continue.",
        errorTitle: "Could not choose cover",
        permissionMessage: "Allow photo access to choose an event cover from your device. You can still paste a cover image URL.",
      });
      if (account.isCurrent() && pickedUris[0]) {
        if (!eventImages.hold(imageLease, [pickedUris[0]])) return;
        setCoverImageUrl(pickedUris[0]);
      }
    } finally {
      imageLease.release();
      pickerPending.current = false;
      if (account.isCurrent()) setIsPickingCover(false);
    }
  }, [account, eventImages]);

  const clearCoverImage = useCallback(() => {
    if (pickerPending.current || submitPending.current || localEventAttempt.current || liveEventAttempt.current || !account.isCurrent()) return;
    setCoverImageUrl("");
  }, [account]);

  if (usingLiveData && (isCurrentUserLoading || isCurrentUserError)) {
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} />
      </>
    );
  }

  const openSavedEvent = (eventId: string) => {
    if (!account.isCurrent()) return;
    // Keep the outgoing native tree stable during the stack removal transition.
    savedExitPending.current = true;
    try {
      draftNavigation.allowSavedExit();
      router.replace({ pathname: "/event-detail", params: { eventId } });
    } catch (error) {
      savedExitPending.current = false;
      throw error;
    }
  };

  const openConfirmedLocalEvent = async (event: Event) => {
    if (!account.isCurrent()) return;
    await clearLocalEventRecovery(liveCurrentUserId, event);
    if (!account.isCurrent()) return;
    try {
      const visibleLocalEvents = await fetchLocalEvents();
      if (!account.isCurrent()) return;
      queryClient.setQueryData<Event[]>(queryKeys.events.localDrafts, visibleLocalEvents);
      queryClient.setQueryData(queryKeys.events.localDetail(event.id), event);
    } catch {
      // Display refresh failure must not turn a confirmed write into a new submission.
      if (!account.isCurrent()) return;
    }
    openSavedEvent(event.id);
  };

  const handleSave = async () => {
    if (submitPending.current || pickerPending.current || !account.isCurrent()) {
      return;
    }

    if (dataSourceMode === "live" && liveEventAttempt.current) {
      const attempt = liveEventAttempt.current;
      let savedEventId: string | undefined;
      submitPending.current = true; setIsSaving(true);
      try {
        if (attempt.ownerId !== liveCurrentUserId) throw new Error("Could not confirm publication");
        await requireLiveEventRecovery(attempt, account.isCurrent);
        if (!account.isCurrent()) return;
        const event = await retryLiveEventPublication(attempt.submission, attempt.pendingCover ? async () => {
          const cover = attempt.pendingCover;
          if (!cover || !account.isCurrent()) throw new Error("Could not confirm publication");
          const uri = await prepareLocalEventCover(cover.uri, { ownerId: liveCurrentUserId, isCurrent: account.isCurrent, onPrepared: localCoverDraft.hold });
          if (!account.isCurrent()) throw new Error("Could not confirm publication");
          if (uri !== cover.uri) throw new Error("Could not restore event draft");
          uploadAttempts.current.set(JSON.stringify([liveCurrentUserId, "event-media", uri]), cover.assetId);
          const uploaded = await uploadComposerImage({ attempts: uploadAttempts.current, ownerId: liveCurrentUserId,
            uri, bucket: "event-media", isCurrent: account.isCurrent });
          if (!account.isCurrent()) throw new Error("Could not confirm publication");
          if (uploaded.id !== cover.assetId) throw new Error("Could not confirm publication");
          await requireLiveEventRecovery(attempt, account.isCurrent);
          if (!account.isCurrent()) throw new Error("Could not confirm publication");
        } : undefined);
        savedEventId = event.id;
        if (!account.isCurrent()) return;
        await clearLiveEventRecovery(liveCurrentUserId, attempt);
        if (!account.isCurrent()) return;
        void queryClient.invalidateQueries({ queryKey: queryKeys.events.own(liveCurrentUserId) });
        queryClient.setQueryData(queryKeys.events.detail(event.id, liveCurrentUserId), event);
        openSavedEvent(event.id);
      } catch (error) {
        if (!account.isCurrent()) return;
        const existingEventId = error instanceof PublishedContentReadError ? error.contentId : savedEventId;
        if (existingEventId) openSavedEvent(existingEventId);
        else showAppAlert(t("Could not confirm publication"), t("Your event may have been saved. Check your events before submitting again. Your draft is still here."));
      } finally {
        if (!savedExitPending.current) { submitPending.current = false; if (account.isCurrent()) setIsSaving(false); }
      }
      return;
    }

    if (dataSourceMode !== "live" && localEventAttempt.current) {
      const attempt = localEventAttempt.current;
      submitPending.current = true;
      setIsSaving(true);
      try {
        if (attempt.organizerId !== liveCurrentUserId) throw new Error("LOCAL_EVENT_PUBLICATION_OWNER_CHANGED");
        const saved = await fetchLocalEvent(attempt.id);
        if (!account.isCurrent()) return;
        if (!saved) {
          await clearLocalEventRecovery(liveCurrentUserId, attempt);
          if (!account.isCurrent()) return;
          localEventAttempt.current = undefined;
          setIsLocalEventPending(false);
          showAppAlert(t("Event not saved on this device"), t("Your draft is still here. Review it and submit again when ready."));
          return;
        }
        if (saved.organizerId !== liveCurrentUserId || JSON.stringify(saved) !== JSON.stringify(attempt)) {
          throw new Error("LOCAL_EVENT_PUBLICATION_CONFLICT");
        }
        await openConfirmedLocalEvent(saved);
      } catch {
        if (account.isCurrent()) showAppAlert(t("Could not confirm publication"), t("Your event may have been saved. Check the saved event again. Your draft is still here."));
      } finally {
        if (!savedExitPending.current) {
          submitPending.current = false;
          if (account.isCurrent()) setIsSaving(false);
        }
      }
      return;
    }

    if (!title.trim() || !description.trim() || !city.trim()) {
      showAppAlert(t("Missing details"), t("Add title, description and city before submitting."));
      return;
    }
    if (!startsAt) {
      showAppAlert(t("Invalid date or time"), t("Choose a valid date and time before submitting."));
      return;
    }
    if (!hasValidCapacity) {
      showAppAlert(t("Invalid capacity"), t(`Enter a capacity between 1 and ${formatAppNumber(MAX_EVENT_CAPACITY)}.`));
      return;
    }
    if (new Date(startsAt).getTime() <= Date.now()) {
      showAppAlert(t("Event date must be in the future"), t("Choose a future date and time before publishing."));
      return;
    }
    const normalizedCoverImageUrl = coverImageUrl.trim();
    if (normalizedCoverImageUrl && !isImageReference(normalizedCoverImageUrl)) {
      showAppAlert(t("Invalid cover image"), t("Use a valid image URL or choose a cover from your device."));
      return;
    }
    submitPending.current = true;
    setIsSaving(true);
    const imageReader = eventImages.retain([normalizedCoverImageUrl]);
    try {
      let eventCoverImageUrl = normalizedCoverImageUrl;
      let eventCoverMediaAssetId: string | undefined;
      if (dataSourceMode === "live" && normalizedCoverImageUrl) {
        try {
          if (isSupabaseAuthEnabled()) {
            let uploadUri = normalizedCoverImageUrl;
            if (Platform.OS !== "web" && !isHttpUrl(uploadUri)) {
              uploadUri = await prepareLocalEventCover(uploadUri, { ownerId: liveCurrentUserId, isCurrent: account.isCurrent, onPrepared: localCoverDraft.hold });
              if (!account.isCurrent()) return;
              const assetId = publicationAttemptId(uploadAttempts.current, JSON.stringify([liveCurrentUserId, "event-media", uploadUri]));
              const [eventCity, eventCountry] = city.trim().split(",").map(part => part.trim());
              // Retain the exact upload identity and owned image before any remote write.
              const retained = await retainLiveEventRecovery({ ownerId: liveCurrentUserId, dateInput: date, timeInput: time,
                cityInput: city.trim(), coverPreview: uploadUri, pendingCover: { uri: uploadUri, assetId },
                submission: { userId: liveCurrentUserId, title: title.trim(), description: description.trim(), category,
                  city: eventCity || city.trim(), country: eventCountry || undefined, startsAt, capacity: capacityValue,
                  coverMediaAssetId: assetId, clientActionId: publicationAttemptId(publicationAttempts.current, `live-event-cover:${assetId}`) },
              }, account.isCurrent);
              if (!account.isCurrent()) return;
              liveEventAttempt.current = retained; setIsLiveEventPending(true); setCoverImageUrl(uploadUri);
            }
            const uploadedCover = await reuseDraftUpload(uploadedImages.current, `cover:${uploadUri}`,
              () => uploadComposerImage({ attempts: uploadAttempts.current, ownerId: liveCurrentUserId,
                uri: uploadUri, bucket: "event-media", isCurrent: account.isCurrent }), account.isCurrent);
            if (liveEventAttempt.current?.pendingCover && uploadedCover.id !== liveEventAttempt.current.pendingCover.assetId) throw new Error("Could not confirm publication");
            eventCoverImageUrl = uploadedCover.url;
            eventCoverMediaAssetId = uploadedCover.id;
          } else {
            eventCoverImageUrl = await uploadImageReference(normalizedCoverImageUrl);
          }
          if (!account.isCurrent()) return;
        } catch {
          if (account.isCurrent()) showAppAlert(t("Could not upload cover"), t("Could not confirm photo upload. Try again with the same photos. Your draft is still here."));
          return;
        }
      }

      if (dataSourceMode !== "live") {
        try {
          eventCoverImageUrl = await prepareLocalEventCover(normalizedCoverImageUrl, { ownerId: liveCurrentUserId, isCurrent: account.isCurrent, onPrepared: localCoverDraft.hold });
          if (!account.isCurrent()) return;
          if (eventCoverImageUrl !== normalizedCoverImageUrl) setCoverImageUrl(eventCoverImageUrl);
        } catch {
          if (account.isCurrent()) showAppAlert(t("Could not save cover"), t("Choose the cover photo again. Your event has not been submitted."));
          return;
        }
        try {
          const localEvent: Event = {
            id: `local-event-${publicationAttemptId(publicationAttempts.current, "local-event")}`,
            title: title.trim(),
            description: description.trim(),
            cover: eventCoverImageUrl,
            startsAt,
            date: formatEventDate(date),
            time: formatEventTime(time),
            location: city.trim(),
            city: city.trim(),
            attendees: 1,
            maxAttendees: capacityValue,
            organizerId: liveCurrentUserId,
            organizer: currentUser.name,
            organizerAvatar: currentUser.avatar,
            category,
            isRsvp: true,
            price: "Free",
            status: "published",
          };
          // Retain the exact submitted payload before storage can return an uncertain result.
          localEventAttempt.current = Object.freeze(localEvent);
          setIsLocalEventPending(true);
          imageReader.preserve([localEvent.cover]);
          await retainLocalEventRecovery(liveCurrentUserId, localEvent, date, time);
          if (!account.isCurrent()) return;
          await prependLocalEvent(localEvent);
          if (!account.isCurrent()) return;
          await openConfirmedLocalEvent(localEvent);
        } catch {
          if (!account.isCurrent()) return;
          showAppAlert(t("Could not confirm publication"), t("Your event may have been saved. Check the saved event again. Your draft is still here."));
        }
        return;
      }

      let savedEventId: string | undefined;
      try {
        const [eventCityRaw, eventCountryRaw] = city.trim().split(",").map((part) => part.trim());
        const submission = {
          userId: liveCurrentUserId,
          title: title.trim(),
          description: description.trim(),
          category,
          city: eventCityRaw || city.trim(),
          country: eventCountryRaw || undefined,
          coverImageUrl: eventCoverImageUrl || undefined,
          coverMediaAssetId: eventCoverMediaAssetId,
          startsAt,
          capacity: capacityValue,
        };
        const clientActionId = liveEventAttempt.current?.submission.clientActionId ?? publicationAttemptId(publicationAttempts.current,
          JSON.stringify({ ...submission, coverImageUrl: eventCoverMediaAssetId ? undefined : submission.coverImageUrl }));
        if (liveEventAttempt.current) {
          await requireLiveEventRecovery(liveEventAttempt.current, account.isCurrent);
          if (!account.isCurrent()) return;
        } else if (isSupabaseAuthEnabled()) {
          const retained = await retainLiveEventRecovery({ ownerId: liveCurrentUserId, dateInput: date, timeInput: time,
            cityInput: city.trim(), coverPreview: eventCoverImageUrl,
            submission: { ...submission, coverImageUrl: eventCoverMediaAssetId ? undefined : submission.coverImageUrl, clientActionId },
          }, account.isCurrent);
          if (!account.isCurrent()) return;
          liveEventAttempt.current = retained; setIsLiveEventPending(true);
        }
        if (!eventCoverMediaAssetId) imageReader.preserve([eventCoverImageUrl]);
        const event = await createLiveEvent({
          ...submission,
          clientActionId,
        });
        savedEventId = event.id;
        if (!account.isCurrent()) return;
        if (liveEventAttempt.current) await clearLiveEventRecovery(liveCurrentUserId, liveEventAttempt.current);
        if (!account.isCurrent()) return;
        await queryClient.cancelQueries({ queryKey: queryKeys.events.account(liveCurrentUserId) });
        if (!account.isCurrent()) return;
        void queryClient.invalidateQueries({ queryKey: queryKeys.events.account(liveCurrentUserId) });
        queryClient.setQueryData<Event[]>(queryKeys.events.own(liveCurrentUserId), (previous = []) => [event, ...previous.filter((item) => item.id !== event.id)]);
        void queryClient.invalidateQueries({ queryKey: queryKeys.events.own(liveCurrentUserId) });
        queryClient.setQueryData(queryKeys.events.detail(event.id, liveCurrentUserId), event);
        openSavedEvent(event.id);
      } catch (error) {
        if (!account.isCurrent()) return;
        const existingEventId = error instanceof PublishedContentReadError ? error.contentId : savedEventId;
        if (existingEventId) {
          openSavedEvent(existingEventId);
        } else {
          showAppAlert(t("Could not confirm publication"), t("Your event may have been saved. Check your events before submitting again. Your draft is still here."));
        }
      }
    } finally {
      imageReader.release();
      if (!savedExitPending.current) {
        submitPending.current = false;
        if (account.isCurrent()) setIsSaving(false);
      }
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: topInset + 16, backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to events" style={[styles.headerButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => draftNavigation.requestLeave(() => goBackOrReplace("/events"))}>
          <BackIcon size={20} color={colors.foreground} />
        </TouchableOpacity>
        <View style={styles.headerTitleWrap}>
          <AppBrandBadge />
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Create Event</Text>
          <Text style={[styles.headerSubtitle, { color: colors.mutedForeground }]}>Submit a community event for review</Text>
        </View>
        <View style={styles.headerButtonPlaceholder} />
      </View>

      <KeyboardAvoidingFrame
        behavior={Platform.OS === "android" ? "padding" : undefined}
        style={[styles.formFrame, { marginBottom: Math.max(bottomNavHeight, bottomInset) }]}
      >
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={[styles.previewCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            {previewCoverImageUrl ? (
              <LocalEventCoverPreview uri={previewCoverImageUrl} style={[styles.previewCover, { backgroundColor: colors.secondary }]} />
            ) : (
              <View style={[styles.previewCover, styles.emptyPreviewCover, { backgroundColor: colors.secondary }]}>
                <ImagePlus size={26} color={colors.mutedForeground} />
                <Text style={[styles.emptyPreviewText, { color: colors.mutedForeground }]}>No cover selected</Text>
              </View>
            )}
            <View style={styles.previewBody}>
              <View style={[styles.previewIcon, { backgroundColor: colors.primary + "18" }]}>
                <Calendar size={19} color={colors.primary} />
              </View>
              <View style={styles.previewCopy}>
                <Text style={[styles.previewTitle, { color: colors.foreground }]} numberOfLines={1}>{title || "Event title"}</Text>
                <Text style={[styles.previewMeta, { color: colors.mutedForeground }]} numberOfLines={1}>{previewDate} / {previewTime} / {previewCity}</Text>
              </View>
              <View style={[styles.pricePill, { backgroundColor: colors.success + "18" }]}>
                <Ticket size={12} color={colors.success} />
                <Text style={[styles.priceText, { color: colors.success }]}>Free</Text>
              </View>
            </View>
          </View>

          <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Event details</Text>
            <Field label="Title" value={title} onChangeText={formLocked ? () => {} : setTitle} placeholder="Community dinner" testID="create-event-title" disabled={formLocked} maxLength={MAX_SHORT_TEXT_LENGTH} />
            <Field label="Description" value={description} onChangeText={formLocked ? () => {} : setDescription} placeholder="Share what people can expect at the event" multiline testID="create-event-description" disabled={formLocked} maxLength={MAX_LONG_TEXT_LENGTH} />
            <Field label="City" value={city} onChangeText={formLocked ? () => {} : setCity} placeholder="City or City, Country" testID="create-event-city" disabled={formLocked} maxLength={MAX_SHORT_TEXT_LENGTH} />
          </View>

          <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Category</Text>
              <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>Used for event filters</Text>
            </View>
            <View style={styles.categoryGrid}>
              {categories.map((item) => {
                const selected = item === category;
                return (
                  <TouchableOpacity key={item} testID={`create-event-category-${item.toLowerCase()}`} accessibilityRole="radio" accessibilityLabel={`Choose ${item} event category`} accessibilityState={{ checked: selected, disabled: formLocked, busy: formLocked }} aria-checked={selected} aria-disabled={formLocked} disabled={formLocked} style={[styles.categoryChip, { backgroundColor: selected ? colors.primary : colors.secondary, borderColor: selected ? colors.primary : colors.cardBorder }, formLocked && styles.disabledControl]} activeOpacity={formLocked ? 1 : 0.75} onPress={() => { if (!submitPending.current && !localEventAttempt.current && !liveEventAttempt.current) setCategory(item); }}>
                    {selected ? <Check size={13} color={colors.primaryButtonText} /> : <Sparkles size={13} color={colors.primary} />}
                    <Text style={[styles.categoryText, { color: selected ? colors.primaryButtonText : colors.foreground }]}>{item}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Time and media</Text>
            <PickerField label="Date" value={date} onChangeText={setDate} placeholder="Choose date" mode="date" testID="create-event-date" disabled={formLocked} />
            <PickerField label="Time" value={time} onChangeText={setTime} placeholder="Choose time" mode="time" dateValue={date} testID="create-event-time" disabled={formLocked} />
            {date && time && !startsAt ? <Text accessibilityRole="alert" testID="create-event-invalid-time" style={[styles.sectionHint, { color: colors.destructive, marginTop: 8 }]}>Choose a valid date and time before submitting.</Text> : null}
            <Field label="Capacity" value={capacity} onChangeText={formLocked ? () => {} : setCapacity} placeholder="50" testID="create-event-capacity" disabled={formLocked} maxLength={5} keyboardType="number-pad" />
            <TouchableOpacity testID="create-event-pick-cover" accessibilityRole="button" accessibilityLabel="Choose event cover from device" accessibilityState={{ disabled: isPickingCover || formLocked, busy: isPickingCover }} aria-disabled={isPickingCover || formLocked} style={[styles.pickCoverButton, { backgroundColor: colors.primary }, (isPickingCover || formLocked) && { opacity: 0.62 }]} activeOpacity={isPickingCover || formLocked ? 1 : 0.75} onPress={pickCoverImage} disabled={isPickingCover || formLocked}>
              <ImagePlus size={17} color={colors.primaryButtonText} />
              <Text style={[styles.pickCoverButtonText, { color: colors.primaryButtonText }]}>{isPickingCover ? "Opening..." : "Choose cover"}</Text>
            </TouchableOpacity>
            <Field label="Cover image" value={hasSelectedCover ? "" : coverImageUrl} onChangeText={isPickingCover || formLocked ? () => {} : setCoverImageUrl} placeholder={hasSelectedCover ? "Selected photo" : "Paste an image URL"} icon="image" testID="create-event-cover" disabled={isPickingCover || formLocked} maxLength={MAX_LONG_TEXT_LENGTH} hideCounter={hasSelectedCover} onClear={hasSelectedCover ? clearCoverImage : undefined} />
          </View>

          <View style={[styles.submitCard, { backgroundColor: colors.background, borderTopColor: colors.border }]}>
            {(isLocalEventPending || isLiveEventPending) && !isSaving ? <Text accessibilityRole="alert" testID="create-event-pending" style={[styles.sectionHint, { color: colors.textSecondary, marginBottom: 12 }]}>Submission needs confirmation. Check the saved event before submitting again.</Text> : null}
            <TouchableOpacity testID="create-event-submit" accessibilityRole="button" accessibilityLabel={isLocalEventPending ? "Check saved event" : isLiveEventPending ? "Try again" : "Submit event for review"} accessibilityState={{ disabled: isSaving || !canPublish, busy: isSaving }} aria-disabled={isSaving || !canPublish} style={[styles.footerButton, { backgroundColor: canPublish && !isSaving ? colors.primary : colors.border }, (isSaving || !canPublish) && { opacity: 0.72 }]} activeOpacity={isSaving || !canPublish ? 1 : 0.75} onPress={handleSave} disabled={isSaving || !canPublish}>
              <Calendar size={17} color={footerContentColor} />
              <Text style={[styles.footerButtonText, { color: footerContentColor }]}>{eventSubmitLabel}</Text>
              <ChevronRight size={17} color={footerContentColor} />
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingFrame>

      <AppBottomNav active="feed" />
    </View>
  );
}

function PickerField({ label, value, onChangeText, placeholder, mode, dateValue, testID, disabled = false }: { label: string; value: string; onChangeText: (value: string) => void; placeholder: string; mode: "date" | "time"; dateValue?: string; testID: string; disabled?: boolean }) {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const { bottomInset } = useMobileLayout();
  const [isOpen, setIsOpen] = useState(false);
  const Icon = mode === "date" ? Calendar : Clock;
  const displayValue = mode === "date" ? formatEventDate(value) : formatEventTime(value);
  const options = useMemo(() => (mode === "date" ? getDateOptions() : getTimeOptions(dateValue)), [mode, dateValue, language]);
  const handleWebValueChange = (event: { currentTarget?: { value?: string }; target?: { value?: string } }) => {
    if (disabled) return;
    onChangeText(event.currentTarget?.value ?? event.target?.value ?? "");
  };

  if (Platform.OS === "web") {
    return (
      <View style={styles.field}>
        <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{label}</Text>
        <View style={[styles.fieldInputWrap, { backgroundColor: colors.background, borderColor: colors.border }, disabled && styles.disabledControl]}>
          <Icon size={15} color={colors.primary} />
          {React.createElement("input", {
            "aria-label": t(label),
            "aria-disabled": disabled,
            "data-testid": testID,
            disabled,
            min: mode === "date" ? getTodayInputDate() : undefined,
            onChange: handleWebValueChange,
            onInput: handleWebValueChange,
            placeholder,
            style: {
              background: "transparent",
              border: 0,
              color: colors.foreground,
              flex: 1,
              fontSize: 14,
              fontWeight: 600,
              minHeight: 40,
              outline: "none",
              width: "100%",
            },
            type: mode,
            value,
          })}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <TouchableOpacity
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled, busy: disabled }}
        aria-disabled={disabled}
        disabled={disabled}
        style={[styles.fieldInputWrap, { backgroundColor: colors.background, borderColor: colors.border }, disabled && styles.disabledControl]}
        activeOpacity={disabled ? 1 : 0.75}
        onPress={() => {
          if (disabled) return;
          Keyboard.dismiss();
          setIsOpen(true);
        }}
      >
        <Icon size={15} color={colors.primary} />
        <Text style={[styles.pickerValue, { color: displayValue ? colors.foreground : colors.mutedForeground }]}>{displayValue || placeholder}</Text>
      </TouchableOpacity>
      <Modal visible={isOpen} transparent animationType="fade" onRequestClose={() => setIsOpen(false)}>
        <View style={[styles.pickerOverlay, { paddingBottom: bottomInset + 16 }]}>
          <View style={[styles.pickerCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.pickerHeader}>
              <Text style={[styles.pickerTitle, { color: colors.foreground }]}>{label}</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Close ${label} picker`} onPress={() => setIsOpen(false)} activeOpacity={0.75}>
                <Text style={[styles.pickerClose, { color: colors.primary }]}>Done</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.pickerList} showsVerticalScrollIndicator>
              {options.map((option) => {
                const selected = option.value === value;
                return (
                  <TouchableOpacity
                    key={option.value}
                    accessibilityRole="button"
                    accessibilityLabel={`Choose ${option.label}`}
                    accessibilityState={{ selected, disabled, busy: disabled }}
                    aria-disabled={disabled}
                    disabled={disabled}
                    style={[styles.pickerOption, { backgroundColor: selected ? colors.primary + "16" : colors.background, borderColor: selected ? colors.primary : colors.border }, disabled && styles.disabledControl]}
                    activeOpacity={disabled ? 1 : 0.75}
                    onPress={() => {
                      onChangeText(option.value);
                      setIsOpen(false);
                    }}
                  >
                    <Text style={[styles.pickerOptionText, { color: selected ? colors.primary : colors.foreground }]}>{option.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Field({ label, value, onChangeText, placeholder, multiline = false, icon, testID, disabled = false, maxLength, hideCounter = false, onClear, keyboardType = "default" }: { label: string; value: string; onChangeText: (value: string) => void; placeholder: string; multiline?: boolean; icon?: "date" | "time" | "image"; testID?: string; disabled?: boolean; maxLength?: number; hideCounter?: boolean; onClear?: () => void; keyboardType?: "default" | "number-pad" }) {
  const { colors } = useTheme();
  const Icon = icon === "date" ? Calendar : icon === "time" ? Clock : icon === "image" ? Camera : MapPin;
  return (
    <View style={styles.field}>
      <View style={styles.fieldLabelRow}>
        <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{label}</Text>
        {maxLength && !hideCounter ? <Text style={[styles.fieldCounter, { color: colors.mutedForeground }]}>{value.length}/{maxLength}</Text> : null}
      </View>
      <View style={[styles.fieldInputWrap, { backgroundColor: colors.background, borderColor: colors.border }, multiline && styles.fieldInputMultilineWrap, disabled && styles.disabledControl]}>
        {!multiline ? <Icon size={15} color={colors.primary} /> : null}
        <TextInput
          testID={testID}
          accessibilityLabel={label}
          accessibilityState={{ disabled, busy: disabled }}
          aria-disabled={disabled}
          editable={!disabled}
          style={[styles.fieldInput, { color: colors.foreground }, multiline && styles.fieldInputMultiline, WEB_TEXT_INPUT_RESET]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.mutedForeground}
          multiline={multiline}
          maxLength={maxLength}
          keyboardType={keyboardType}
          textAlignVertical={multiline ? "top" : "center"}
        />
        {onClear ? <TouchableOpacity testID={`${testID}-clear`} accessibilityRole="button" accessibilityLabel="Remove cover image" accessibilityState={{ disabled }} aria-disabled={disabled} disabled={disabled} onPress={onClear} style={styles.clearCoverButton}>
          <X size={18} color={colors.mutedForeground} />
        </TouchableOpacity> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  clearCoverButton: { width: 48, height: 48, flexShrink: 0, alignItems: "center", justifyContent: "center" },
  screen: { flex: 1 },
  formFrame: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  headerButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  headerButtonPlaceholder: { width: 38 },
  headerTitleWrap: { flex: 1, alignItems: "center" },
  headerTitle: { fontSize: 16, fontWeight: "700" as const, marginTop: 5 },
  headerSubtitle: { fontSize: 12, fontWeight: "700" as const, marginTop: 2 },
  content: { padding: 16, paddingBottom: 24 },
  previewCard: { borderRadius: 20, borderWidth: 1, overflow: "hidden", marginBottom: 14 },
  previewCover: { width: "100%", height: 150 },
  emptyPreviewCover: { alignItems: "center", justifyContent: "center", gap: 8 },
  emptyPreviewText: { fontSize: 12, fontWeight: "700" as const },
  previewBody: { flexDirection: "row", alignItems: "center", gap: 11, padding: 13 },
  previewIcon: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  previewCopy: { flex: 1 },
  previewTitle: { fontSize: 17, fontWeight: "700" as const },
  previewMeta: { fontSize: 12, fontWeight: "700" as const, marginTop: 3 },
  pricePill: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 6 },
  priceText: { fontSize: 12, fontWeight: "700" as const },
  section: { borderRadius: 8, borderWidth: 1, padding: 14, marginBottom: 14 },
  sectionHeader: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 10, marginBottom: 10 },
  sectionTitle: { fontSize: 16, fontWeight: "700" as const },
  sectionHint: { fontSize: 12, fontWeight: "700" as const },
  field: { marginTop: 11 },
  fieldLabelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 },
  fieldLabel: { fontSize: 12, fontWeight: "700" as const },
  fieldCounter: { fontSize: 12, fontWeight: "700" as const },
  fieldInputWrap: { minHeight: 44, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  fieldInputMultilineWrap: { minHeight: 98, alignItems: "flex-start", paddingTop: 10 },
  fieldInput: { flex: 1, minWidth: 0, minHeight: 48, fontSize: 16, fontWeight: "600" as const },
  fieldInputMultiline: { minHeight: 82, lineHeight: 20 },
  pickerValue: { flex: 1, fontSize: 14, fontWeight: "600" as const },
  pickerOverlay: { flex: 1, backgroundColor: "rgba(16, 23, 19, 0.48)", justifyContent: "flex-end" },
  pickerCard: { borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, maxHeight: "72%", padding: 16 },
  pickerHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  pickerTitle: { fontSize: 16, fontWeight: "700" as const },
  pickerClose: { fontSize: 14, fontWeight: "700" as const },
  pickerList: { maxHeight: 420 },
  pickerOption: { minHeight: 44, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, justifyContent: "center", marginBottom: 8, paddingHorizontal: 13 },
  pickerOptionText: { fontSize: 14, fontWeight: "700" as const },
  categoryGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  categoryChip: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  categoryText: { fontSize: 12, fontWeight: "700" as const },
  disabledControl: { opacity: 0.58 },
  pickCoverButton: { minHeight: 44, borderRadius: 999, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 12 },
  pickCoverButtonText: { fontSize: 13, fontWeight: "700" as const },
  submitCard: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 2, paddingTop: 12 },
  footerButton: { minHeight: 48, borderRadius: 999, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  footerButtonText: { fontSize: 14, fontWeight: "700" as const },
});
