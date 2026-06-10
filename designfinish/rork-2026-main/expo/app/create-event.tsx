import React, { useCallback, useMemo, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, router } from "expo-router";
import { Image } from "expo-image";
import { ArrowLeft, Calendar, Camera, Check, ChevronRight, Clock, ImagePlus, MapPin, Sparkles, Ticket } from "lucide-react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { createLiveEvent } from "@/lib/api/events";
import { queryKeys } from "@/lib/api/queryKeys";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { showAppAlert } from "@/lib/ui/alerts";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalEvents, prependLocalEvent } from "@/lib/events/localEvents";
import type { Event } from "@/mocks/events";
import { isImageReference } from "@/lib/validation/urls";
import { pickImageUris } from "@/lib/media/imagePicker";
import { uploadImageReference } from "@/lib/media/uploadMedia";

const CATEGORIES = ["Cultural", "Film", "Food", "Music", "Art", "Community"];
const SAMPLE_COVER = "https://images.unsplash.com/photo-1511795409834-ef04bbd61622?w=900&h=540&fit=crop";
const DATE_PICKER_DAYS = 365;
const TIME_PICKER_INTERVAL_MINUTES = 30;
const MAX_SHORT_TEXT_LENGTH = 160;
const MAX_LONG_TEXT_LENGTH = 4000;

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

function getTimeOptions() {
  const stepsPerDay = (24 * 60) / TIME_PICKER_INTERVAL_MINUTES;
  return Array.from({ length: stepsPerDay }, (_, index) => {
    const minutes = index * TIME_PICKER_INTERVAL_MINUTES;
    const hour = Math.floor(minutes / 60);
    const minute = minutes % 60;
    const value = `${padNumber(hour)}:${padNumber(minute)}`;
    return { value, label: formatEventTime(value) };
  });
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

  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(parsed);
}

function formatEventTime(timeValue: string) {
  const match = timeValue.match(/^(\d{2}):(\d{2})$/);
  if (!match) return "";

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return "";

  const suffix = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 || 12;
  return `${displayHour}:${padNumber(minute)} ${suffix}`;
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
  ) {
    return undefined;
  }

  return parsed.toISOString();
}

export default function CreateEventScreen() {
  const { colors } = useTheme();
  const { currentUser, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const { dataSourceMode } = useAppAccess();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [city, setCity] = useState(currentUser.location?.split(",")[0] || "Oslo");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [coverImageUrl, setCoverImageUrl] = useState("");
  const [category, setCategory] = useState("Cultural");
  const [isSaving, setIsSaving] = useState(false);
  const [isPickingCover, setIsPickingCover] = useState(false);
  const startsAt = useMemo(() => buildStartsAt(date, time), [date, time]);
  const canPublish = Boolean(title.trim() && description.trim() && city.trim() && startsAt);
  const previewDate = formatEventDate(date) || "Date";
  const previewTime = formatEventTime(time) || "Time";
  const previewCity = city.trim() || "City";
  const trimmedCoverImageUrl = coverImageUrl.trim();
  const previewCoverImageUrl = trimmedCoverImageUrl && isImageReference(trimmedCoverImageUrl) ? trimmedCoverImageUrl : SAMPLE_COVER;
  const footerContentColor = canPublish && !isSaving ? colors.primaryButtonText : colors.mutedForeground;

  const pickCoverImage = useCallback(async () => {
    if (isPickingCover || isSaving) {
      return;
    }

    setIsPickingCover(true);
    try {
      const pickedUris = await pickImageUris({
        allowsEditing: true,
        aspect: [16, 9],
        errorMessage: "Could not open your photo library. Paste a public cover image URL if you want to continue.",
        errorTitle: "Could not choose cover",
        permissionMessage: "Allow photo access to choose an event cover from your device. You can still paste a cover image URL.",
      });
      if (pickedUris[0]) {
        setCoverImageUrl(pickedUris[0]);
      }
    } finally {
      setIsPickingCover(false);
    }
  }, [isPickingCover, isSaving]);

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

    if (!title.trim() || !description.trim() || !city.trim()) {
      showAppAlert("Missing details", "Add title, description and city before publishing.");
      return;
    }
    if (!startsAt) {
      showAppAlert("Invalid date or time", "Choose a valid date and time before publishing.");
      return;
    }
    if (new Date(startsAt).getTime() <= Date.now()) {
      showAppAlert("Event date must be in the future", "Choose a future date and time before publishing.");
      return;
    }
    const normalizedCoverImageUrl = coverImageUrl.trim();
    if (normalizedCoverImageUrl && !isImageReference(normalizedCoverImageUrl)) {
      showAppAlert("Invalid cover image", "Use a valid image URL or choose a cover from your device.");
      return;
    }
    setIsSaving(true);
    let eventCoverImageUrl = normalizedCoverImageUrl;
    if (dataSourceMode === "live" && normalizedCoverImageUrl) {
      try {
        eventCoverImageUrl = await uploadImageReference(normalizedCoverImageUrl);
        setCoverImageUrl(eventCoverImageUrl);
      } catch (error) {
        showAppAlert("Could not upload cover", error instanceof Error ? error.message : "The selected cover image could not be uploaded. Try another image or paste a public URL.");
        setIsSaving(false);
        return;
      }
    }

    if (dataSourceMode !== "live") {
      try {
        const localEvent: Event = {
          id: `local-event-${Date.now()}`,
          title: title.trim(),
          description: description.trim(),
          cover: normalizedCoverImageUrl || SAMPLE_COVER,
          date: formatEventDate(date),
          time: formatEventTime(time),
          location: city.trim(),
          city: city.trim(),
          attendees: 1,
          maxAttendees: 120,
          organizerId: currentUser.id,
          organizer: currentUser.name,
          organizerAvatar: currentUser.avatar,
          category,
          isRsvp: true,
          price: "Free",
          status: "published",
        };
        await prependLocalEvent(localEvent);
        const visibleLocalEvents = await fetchLocalEvents();
        queryClient.setQueryData<Event[]>(queryKeys.events.localDrafts, visibleLocalEvents);
        queryClient.setQueryData(queryKeys.events.localDetail(localEvent.id), localEvent);
        queryClient.setQueryData(queryKeys.events.detail(localEvent.id), localEvent);
        router.replace({ pathname: "/event-detail", params: { eventId: localEvent.id } });
      } catch {
        showAppAlert("Could not publish", "The event was not saved. Try again.");
      } finally {
        setIsSaving(false);
      }
      return;
    }

    try {
      const [eventCityRaw, eventCountryRaw] = city.trim().split(",").map((part) => part.trim());
      const event = await createLiveEvent({
        title: title.trim(),
        description: description.trim(),
        category,
        city: eventCityRaw || city.trim(),
        country: eventCountryRaw || "Norway",
        language: "english",
        coverImageUrl: eventCoverImageUrl || undefined,
        startsAt,
      });
      await queryClient.cancelQueries({ queryKey: queryKeys.events.live });
      void queryClient.invalidateQueries({ queryKey: queryKeys.events.live });
      queryClient.setQueryData(queryKeys.events.detail(event.id), event);
      router.replace({ pathname: "/event-detail", params: { eventId: event.id } });
    } catch {
      showAppAlert("Could not publish", "The event was not saved. Check your connection and try again.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to events" style={[styles.headerButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/events")}>
          <ArrowLeft size={20} color={colors.foreground} />
        </TouchableOpacity>
        <View style={styles.headerTitleWrap}>
          <AppBrandBadge />
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Create Event</Text>
          <Text style={[styles.headerSubtitle, { color: colors.mutedForeground }]}>Publish a community event</Text>
        </View>
        <View style={styles.headerButtonPlaceholder} />
      </View>

      <KeyboardAvoidingView style={styles.formFrame} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={[styles.previewCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Image source={{ uri: previewCoverImageUrl }} style={[styles.previewCover, { backgroundColor: colors.secondary }]} contentFit="cover" />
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
            <Field label="Title" value={title} onChangeText={isSaving ? () => {} : setTitle} placeholder="Community dinner in Oslo" testID="create-event-title" disabled={isSaving} maxLength={MAX_SHORT_TEXT_LENGTH} />
            <Field label="Description" value={description} onChangeText={isSaving ? () => {} : setDescription} placeholder="Share what people can expect at the event" multiline testID="create-event-description" disabled={isSaving} maxLength={MAX_LONG_TEXT_LENGTH} />
            <Field label="City" value={city} onChangeText={isSaving ? () => {} : setCity} placeholder="Oslo, Norway" testID="create-event-city" disabled={isSaving} maxLength={MAX_SHORT_TEXT_LENGTH} />
          </View>

          <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Category</Text>
              <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>Used for event filters</Text>
            </View>
            <View style={styles.categoryGrid}>
              {CATEGORIES.map((item) => {
                const selected = item === category;
                return (
                  <TouchableOpacity key={item} testID={`create-event-category-${item.toLowerCase()}`} accessibilityRole="radio" accessibilityLabel={`Choose ${item} event category`} accessibilityState={{ checked: selected, disabled: isSaving, busy: isSaving }} aria-checked={selected} aria-disabled={isSaving} disabled={isSaving} style={[styles.categoryChip, { backgroundColor: selected ? colors.primary : colors.secondary, borderColor: selected ? colors.primary : colors.cardBorder }, isSaving && styles.disabledControl]} activeOpacity={isSaving ? 1 : 0.75} onPress={() => setCategory(item)}>
                    {selected ? <Check size={13} color={colors.primaryButtonText} /> : <Sparkles size={13} color={colors.primary} />}
                    <Text style={[styles.categoryText, { color: selected ? colors.primaryButtonText : colors.foreground }]}>{item}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Time and media</Text>
            <PickerField label="Date" value={date} onChangeText={setDate} placeholder="Choose date" mode="date" testID="create-event-date" disabled={isSaving} />
            <PickerField label="Time" value={time} onChangeText={setTime} placeholder="Choose time" mode="time" testID="create-event-time" disabled={isSaving} />
            <TouchableOpacity testID="create-event-pick-cover" accessibilityRole="button" accessibilityLabel="Choose event cover from device" accessibilityState={{ disabled: isPickingCover || isSaving, busy: isPickingCover }} aria-disabled={isPickingCover || isSaving} style={[styles.pickCoverButton, { backgroundColor: colors.primary }, (isPickingCover || isSaving) && { opacity: 0.62 }]} activeOpacity={isPickingCover || isSaving ? 1 : 0.75} onPress={pickCoverImage} disabled={isPickingCover || isSaving}>
              <ImagePlus size={17} color={colors.primaryButtonText} />
              <Text style={[styles.pickCoverButtonText, { color: colors.primaryButtonText }]}>{isPickingCover ? "Opening..." : "Choose cover"}</Text>
            </TouchableOpacity>
            <Field label="Cover image" value={coverImageUrl} onChangeText={isPickingCover || isSaving ? () => {} : setCoverImageUrl} placeholder="https://example.com/event-cover.jpg" icon="image" testID="create-event-cover" disabled={isPickingCover || isSaving} maxLength={MAX_LONG_TEXT_LENGTH} />
          </View>

          <View style={[styles.submitCard, { backgroundColor: colors.background, borderTopColor: colors.border }]}>
            <TouchableOpacity testID="create-event-submit" accessibilityRole="button" accessibilityLabel="Publish event" accessibilityState={{ disabled: isSaving || !canPublish, busy: isSaving }} aria-disabled={isSaving || !canPublish} style={[styles.footerButton, { backgroundColor: canPublish && !isSaving ? colors.primary : colors.border }, (isSaving || !canPublish) && { opacity: 0.72 }]} activeOpacity={isSaving || !canPublish ? 1 : 0.75} onPress={handleSave} disabled={isSaving || !canPublish}>
              <Calendar size={17} color={footerContentColor} />
              <Text style={[styles.footerButtonText, { color: footerContentColor }]}>{isSaving ? "Publishing..." : "Publish Event"}</Text>
              <ChevronRight size={17} color={footerContentColor} />
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <AppBottomNav active="feed" />
    </View>
  );
}

function PickerField({ label, value, onChangeText, placeholder, mode, testID, disabled = false }: { label: string; value: string; onChangeText: (value: string) => void; placeholder: string; mode: "date" | "time"; testID: string; disabled?: boolean }) {
  const { colors } = useTheme();
  const [isOpen, setIsOpen] = useState(false);
  const Icon = mode === "date" ? Calendar : Clock;
  const displayValue = mode === "date" ? formatEventDate(value) : formatEventTime(value);
  const options = useMemo(() => (mode === "date" ? getDateOptions() : getTimeOptions()), [mode]);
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
            "aria-label": label,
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
        onPress={() => setIsOpen(true)}
      >
        <Icon size={15} color={colors.primary} />
        <Text style={[styles.pickerValue, { color: displayValue ? colors.foreground : colors.mutedForeground }]}>{displayValue || placeholder}</Text>
      </TouchableOpacity>
      <Modal visible={isOpen} transparent animationType="fade" onRequestClose={() => setIsOpen(false)}>
        <View style={styles.pickerOverlay}>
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

function Field({ label, value, onChangeText, placeholder, multiline = false, icon, testID, disabled = false, maxLength }: { label: string; value: string; onChangeText: (value: string) => void; placeholder: string; multiline?: boolean; icon?: "date" | "time" | "image"; testID?: string; disabled?: boolean; maxLength?: number }) {
  const { colors } = useTheme();
  const Icon = icon === "date" ? Calendar : icon === "time" ? Clock : icon === "image" ? Camera : MapPin;
  return (
    <View style={styles.field}>
      <View style={styles.fieldLabelRow}>
        <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{label}</Text>
        {maxLength ? <Text style={[styles.fieldCounter, { color: colors.mutedForeground }]}>{value.length}/{maxLength}</Text> : null}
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
          textAlignVertical={multiline ? "top" : "center"}
        />
      </View>
    </View>
  );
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
  previewCover: { width: "100%", height: 150 },
  previewBody: { flexDirection: "row", alignItems: "center", gap: 11, padding: 13 },
  previewIcon: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  previewCopy: { flex: 1 },
  previewTitle: { fontSize: 17, fontWeight: "900" as const },
  previewMeta: { fontSize: 12, fontWeight: "700" as const, marginTop: 3 },
  pricePill: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 6 },
  priceText: { fontSize: 11, fontWeight: "900" as const },
  section: { borderRadius: 20, borderWidth: 1, padding: 14, marginBottom: 14 },
  sectionHeader: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 10, marginBottom: 10 },
  sectionTitle: { fontSize: 16, fontWeight: "900" as const },
  sectionHint: { fontSize: 11, fontWeight: "700" as const },
  field: { marginTop: 11 },
  fieldLabelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 },
  fieldLabel: { fontSize: 11, fontWeight: "800" as const },
  fieldCounter: { fontSize: 10, fontWeight: "800" as const },
  fieldInputWrap: { minHeight: 44, borderRadius: 15, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  fieldInputMultilineWrap: { minHeight: 98, alignItems: "flex-start", paddingTop: 10 },
  fieldInput: { flex: 1, minHeight: 40, fontSize: 14, fontWeight: "600" as const },
  fieldInputMultiline: { minHeight: 82, lineHeight: 20 },
  pickerValue: { flex: 1, fontSize: 14, fontWeight: "600" as const },
  pickerOverlay: { flex: 1, backgroundColor: "rgba(24, 18, 27, 0.42)", justifyContent: "flex-end" },
  pickerCard: { borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, maxHeight: "72%", padding: 16 },
  pickerHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  pickerTitle: { fontSize: 16, fontWeight: "900" as const },
  pickerClose: { fontSize: 14, fontWeight: "900" as const },
  pickerList: { maxHeight: 420 },
  pickerOption: { minHeight: 44, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, justifyContent: "center", marginBottom: 8, paddingHorizontal: 13 },
  pickerOptionText: { fontSize: 14, fontWeight: "800" as const },
  categoryGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  categoryChip: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  categoryText: { fontSize: 12, fontWeight: "800" as const },
  disabledControl: { opacity: 0.58 },
  pickCoverButton: { minHeight: 44, borderRadius: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 12 },
  pickCoverButtonText: { fontSize: 13, fontWeight: "900" as const },
  submitCard: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 2, paddingTop: 12 },
  footerButton: { minHeight: 48, borderRadius: 24, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  footerButtonText: { fontSize: 14, fontWeight: "900" as const },
});
