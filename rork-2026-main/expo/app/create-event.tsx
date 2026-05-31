import React, { useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, router } from "expo-router";
import { Image } from "expo-image";
import { ArrowLeft, Calendar, Camera, Check, ChevronRight, Clock, MapPin, Sparkles, Ticket } from "lucide-react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { createLiveEvent } from "@/lib/api/events";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { showAppAlert } from "@/lib/ui/alerts";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalEvents, prependLocalEvent } from "@/lib/events/localEvents";
import type { Event } from "@/mocks/events";
import { isHttpUrl } from "@/lib/validation/urls";

const CATEGORIES = ["Cultural", "Film", "Food", "Music", "Art", "Community"];
const SAMPLE_COVER = "https://images.unsplash.com/photo-1511795409834-ef04bbd61622?w=900&h=540&fit=crop";

function parseDateParts(dateValue: string) {
  const value = dateValue.trim();
  if (!value) return undefined;

  const isoMatch = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    return { year: Number(isoMatch[1]), month: Number(isoMatch[2]), day: Number(isoMatch[3]) };
  }

  const regionalMatch = value.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (regionalMatch) {
    return { year: Number(regionalMatch[3]), month: Number(regionalMatch[2]), day: Number(regionalMatch[1]) };
  }

  const monthNameValue = value.replace(/^([a-z]+)\s+(\d{1,2})\s+(\d{4})$/i, "$1 $2, $3");
  const parsed = new Date(`${monthNameValue} 12:00`);
  if (Number.isNaN(parsed.getTime())) return undefined;

  return { year: parsed.getFullYear(), month: parsed.getMonth() + 1, day: parsed.getDate() };
}

function parseTimeParts(timeValue: string) {
  const value = timeValue.trim().toLowerCase().replace(/\./g, "");
  if (!value) return undefined;

  const match = value.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (!match) return undefined;

  let hour = Number(match[1]);
  const minute = Number(match[2] ?? "0");
  const meridiem = match[3];
  if (hour > 23 || minute > 59) return undefined;
  if (meridiem && (hour < 1 || hour > 12)) return undefined;
  if (meridiem === "pm" && hour < 12) hour += 12;
  if (meridiem === "am" && hour === 12) hour = 0;

  return { hour, minute };
}

function buildStartsAt(dateValue: string, timeValue: string) {
  const dateParts = parseDateParts(dateValue);
  const timeParts = parseTimeParts(timeValue);
  if (!dateParts || !timeParts) {
    return undefined;
  }

  const parsed = new Date(
    dateParts.year,
    dateParts.month - 1,
    dateParts.day,
    timeParts.hour,
    timeParts.minute,
  );
  if (
    Number.isNaN(parsed.getTime())
    || parsed.getFullYear() !== dateParts.year
    || parsed.getMonth() !== dateParts.month - 1
    || parsed.getDate() !== dateParts.day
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
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [city, setCity] = useState(currentUser.location?.split(",")[0] || "Oslo");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [coverImageUrl, setCoverImageUrl] = useState("");
  const [category, setCategory] = useState("Cultural");
  const [isSaving, setIsSaving] = useState(false);
  const startsAt = useMemo(() => buildStartsAt(date, time), [date, time]);
  const hasDateAndTime = Boolean(date.trim() && time.trim());
  const canPublish = Boolean(title.trim() && description.trim() && city.trim() && hasDateAndTime);
  const previewDate = date.trim() || "Date";
  const previewTime = time.trim() || "Time";
  const previewCity = city.trim() || "City";
  const trimmedCoverImageUrl = coverImageUrl.trim();
  const previewCoverImageUrl = trimmedCoverImageUrl && isHttpUrl(trimmedCoverImageUrl) ? trimmedCoverImageUrl : SAMPLE_COVER;
  const footerContentColor = canPublish && !isSaving ? colors.primaryButtonText : colors.mutedForeground;

  if (usingLiveData && (isCurrentUserLoading || isCurrentUserError)) {
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} />
      </>
    );
  }

  const handleSave = async () => {
    if (!title.trim() || !description.trim() || !city.trim()) {
      showAppAlert("Missing details", "Add title, description and city before publishing.");
      return;
    }
    if (!startsAt) {
      showAppAlert("Invalid date or time", "Use a clear date and time, for example June 14, 2026 and 7:00 PM.");
      return;
    }
    if (new Date(startsAt).getTime() <= Date.now()) {
      showAppAlert("Event date must be in the future", "Choose a future date and time before publishing.");
      return;
    }
    const normalizedCoverImageUrl = coverImageUrl.trim();
    if (normalizedCoverImageUrl && !isHttpUrl(normalizedCoverImageUrl)) {
      showAppAlert("Invalid cover image URL", "Use a full image URL that starts with http:// or https://.");
      return;
    }

    setIsSaving(true);
    if (dataSourceMode !== "live") {
      try {
        const localEvent: Event = {
          id: `local-event-${Date.now()}`,
          title: title.trim(),
          description: description.trim(),
          cover: normalizedCoverImageUrl || SAMPLE_COVER,
          date: date.trim(),
          time: time.trim(),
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
      const event = await createLiveEvent({
        userId: liveCurrentUserId,
        title: title.trim(),
        description: description.trim(),
        category,
        city: city.trim(),
        country: "Norway",
        language: "english",
        coverImageUrl: normalizedCoverImageUrl || undefined,
        startsAt,
      });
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
            <Field label="Title" value={title} onChangeText={setTitle} placeholder="Event title" testID="create-event-title" />
            <Field label="Description" value={description} onChangeText={setDescription} placeholder="Describe the event" multiline testID="create-event-description" />
            <Field label="City" value={city} onChangeText={setCity} placeholder="Oslo" testID="create-event-city" />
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
                  <TouchableOpacity key={item} testID={`create-event-category-${item.toLowerCase()}`} accessibilityRole="radio" accessibilityLabel={`Choose ${item} event category`} accessibilityState={{ checked: selected }} aria-checked={selected} style={[styles.categoryChip, { backgroundColor: selected ? colors.primary : colors.secondary, borderColor: selected ? colors.primary : colors.cardBorder }]} activeOpacity={0.75} onPress={() => setCategory(item)}>
                    {selected ? <Check size={13} color={colors.primaryButtonText} /> : <Sparkles size={13} color={colors.primary} />}
                    <Text style={[styles.categoryText, { color: selected ? colors.primaryButtonText : colors.foreground }]}>{item}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Time and media</Text>
            <Field label="Date" value={date} onChangeText={setDate} placeholder="June 14, 2026" icon="date" testID="create-event-date" />
            <Field label="Time" value={time} onChangeText={setTime} placeholder="7:00 PM" icon="time" testID="create-event-time" />
            <Field label="Cover image URL" value={coverImageUrl} onChangeText={setCoverImageUrl} placeholder="https://..." icon="image" testID="create-event-cover" />
          </View>

          <View style={[styles.submitCard, { backgroundColor: colors.background, borderTopColor: colors.border }]}>
            <TouchableOpacity testID="create-event-submit" accessibilityRole="button" accessibilityLabel="Publish event" accessibilityState={{ disabled: isSaving || !canPublish }} aria-disabled={isSaving || !canPublish} style={[styles.footerButton, { backgroundColor: canPublish && !isSaving ? colors.primary : colors.border }]} activeOpacity={0.75} onPress={handleSave} disabled={isSaving || !canPublish}>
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

function Field({ label, value, onChangeText, placeholder, multiline = false, icon, testID }: { label: string; value: string; onChangeText: (value: string) => void; placeholder: string; multiline?: boolean; icon?: "date" | "time" | "image"; testID?: string }) {
  const { colors } = useTheme();
  const Icon = icon === "date" ? Calendar : icon === "time" ? Clock : icon === "image" ? Camera : MapPin;
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <View style={[styles.fieldInputWrap, { backgroundColor: colors.background, borderColor: colors.border }, multiline && styles.fieldInputMultilineWrap]}>
        {!multiline ? <Icon size={15} color={colors.primary} /> : null}
        <TextInput
          testID={testID}
          accessibilityLabel={label}
          style={[styles.fieldInput, { color: colors.foreground }, multiline && styles.fieldInputMultiline, WEB_TEXT_INPUT_RESET]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.mutedForeground}
          multiline={multiline}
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
  fieldLabel: { fontSize: 11, fontWeight: "800" as const, marginBottom: 6 },
  fieldInputWrap: { minHeight: 44, borderRadius: 15, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  fieldInputMultilineWrap: { minHeight: 98, alignItems: "flex-start", paddingTop: 10 },
  fieldInput: { flex: 1, minHeight: 40, fontSize: 14, fontWeight: "600" as const },
  fieldInputMultiline: { minHeight: 82, lineHeight: 20 },
  categoryGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  categoryChip: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  categoryText: { fontSize: 12, fontWeight: "800" as const },
  submitCard: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 2, paddingTop: 12 },
  footerButton: { minHeight: 48, borderRadius: 24, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  footerButtonText: { fontSize: 14, fontWeight: "900" as const },
});
