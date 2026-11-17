import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { CreateSubmitBar } from "@/components/common/CreateSubmitBar";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { FormField } from "@/components/common/FormField";
import { Screen } from "@/components/common/Screen";
import { SuccessStateCard } from "@/components/common/SuccessStateCard";
import { useCreateEvent } from "@/hooks/use-create-event";
import { useTheme } from "@/hooks/use-theme";

const eventCategories = ["Community", "Culture", "Business", "Family"];
const dateOptions = [
  { label: "Tomorrow", days: 1 },
  { label: "This weekend", days: 5 },
  { label: "Next week", days: 7 },
  { label: "Next month", days: 30 }
];
const timeOptions = [
  { label: "12:00", value: "12:00" },
  { label: "17:00", value: "17:00" },
  { label: "19:00", value: "19:00" },
  { label: "21:00", value: "21:00" }
];
const MAX_SHORT_TEXT_LENGTH = 160;
const MAX_LONG_TEXT_LENGTH = 4000;

export default function CreateEventScreen() {
  const { colors } = useTheme();
  const {
    canSubmit,
    category,
    chooseCoverImage,
    city,
    country,
    coverImageUrl,
    dateOffsetDays,
    description,
    didSucceed,
    isPickingCoverImage,
    isSubmitting,
    setCategory,
    setCoverImageUrl,
    setDateOffsetDays,
    setDescription,
    setTime,
    setTitle,
    submitEvent,
    time,
    title
  } = useCreateEvent();

  return (
    <Screen title="Create Event" subtitle="Add a community event for your local Kurdish network.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <FormField
            label="Event title"
            value={title}
            onChangeText={setTitle}
            placeholder="Kurdish Summer Festival"
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
            disabled={isSubmitting}
            maxLength={MAX_SHORT_TEXT_LENGTH}
          />
          <FormField
            label="Description"
            value={description}
            onChangeText={setDescription}
            placeholder="Describe the event, atmosphere, and who it is for."
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
            multiline
            disabled={isSubmitting}
            maxLength={MAX_LONG_TEXT_LENGTH}
          />
          <FormField
            label="Cover image"
            value={coverImageUrl}
            onChangeText={setCoverImageUrl}
            placeholder="Choose from device or paste https://..."
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
            disabled={isPickingCoverImage || isSubmitting}
            maxLength={MAX_LONG_TEXT_LENGTH}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Choose event cover image from device"
            accessibilityState={{ disabled: isPickingCoverImage || isSubmitting, busy: isPickingCoverImage || isSubmitting }}
            aria-disabled={isPickingCoverImage || isSubmitting}
            disabled={isPickingCoverImage || isSubmitting}
            onPress={() => {
              void chooseCoverImage();
            }}
            style={({ pressed }) => [
              styles.imageButton,
              { backgroundColor: colors.accent, opacity: isPickingCoverImage || isSubmitting ? 0.62 : pressed ? 0.82 : 1 }
            ]}
          >
            <Text style={styles.imageButtonText}>{isPickingCoverImage ? "Opening photos..." : "Choose cover image"}</Text>
          </Pressable>
          {coverImageUrl ? (
            <View style={[styles.previewCard, { borderColor: colors.border }]}>
              <Image source={{ uri: coverImageUrl }} style={styles.previewImage} />
              <Text style={[styles.previewText, { color: colors.muted }]} numberOfLines={1}>
                {coverImageUrl.startsWith("http") ? "Public cover URL attached" : "Device cover image selected"}
              </Text>
            </View>
          ) : null}
          <View style={styles.optionGroup}>
            <Text style={[styles.optionLabel, { color: colors.text }]}>Category</Text>
            <View style={styles.optionRow}>
              {eventCategories.map((item) => {
                const selected = item === category;
                return (
                  <Pressable
                    key={item}
                    accessibilityRole="button"
                    accessibilityLabel={`Select event category ${item}`}
                    accessibilityState={{ selected, disabled: isSubmitting }}
                    disabled={isSubmitting}
                    onPress={() => setCategory(item)}
                    style={[styles.optionPill, { borderColor: colors.border }, selected ? { backgroundColor: colors.accent, borderColor: colors.accent } : null, isSubmitting && styles.disabledControl]}
                  >
                    <Text style={[styles.optionText, { color: selected ? "#FFFFFF" : colors.text }]}>{item}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View style={styles.optionGroup}>
            <Text style={[styles.optionLabel, { color: colors.text }]}>Date</Text>
            <View style={styles.optionRow}>
              {dateOptions.map((item) => {
                const selected = item.days === dateOffsetDays;
                return (
                  <Pressable
                    key={item.days}
                    accessibilityRole="button"
                    accessibilityLabel={`Select event date ${item.label}`}
                    accessibilityState={{ selected, disabled: isSubmitting }}
                    disabled={isSubmitting}
                    onPress={() => setDateOffsetDays(item.days)}
                    style={[styles.optionPill, { borderColor: colors.border }, selected ? { backgroundColor: colors.accent, borderColor: colors.accent } : null, isSubmitting && styles.disabledControl]}
                  >
                    <Text style={[styles.optionText, { color: selected ? "#FFFFFF" : colors.text }]}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View style={styles.optionGroup}>
            <Text style={[styles.optionLabel, { color: colors.text }]}>Time</Text>
            <View style={styles.optionRow}>
              {timeOptions.map((item) => {
                const selected = item.value === time;
                return (
                  <Pressable
                    key={item.value}
                    accessibilityRole="button"
                    accessibilityLabel={`Select event time ${item.label}`}
                    accessibilityState={{ selected, disabled: isSubmitting }}
                    disabled={isSubmitting}
                    onPress={() => setTime(item.value)}
                    style={[styles.optionPill, { borderColor: colors.border }, selected ? { backgroundColor: colors.accent, borderColor: colors.accent } : null, isSubmitting && styles.disabledControl]}
                  >
                    <Text style={[styles.optionText, { color: selected ? "#FFFFFF" : colors.text }]}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <Text style={[styles.meta, { color: colors.muted }]}>This event will appear in {city}, {country} and be prioritized for local discovery.</Text>
        </DetailSectionCard>

        {didSucceed ? (
          <SuccessStateCard
            title="Event published"
            description={`Your event is now being added to the local events flow for ${city}, ${country}.`}
          />
        ) : null}

        <CreateSubmitBar
          label={isSubmitting ? "Publishing..." : "Publish Event"}
          disabled={!canSubmit || isSubmitting}
          busy={isSubmitting}
          accentColor={colors.accent}
          borderColor={colors.border}
          onPress={() => {
            void submitEvent();
          }}
        />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingBottom: 120,
    gap: 16
  },
  meta: {
    fontSize: 13,
    lineHeight: 18
  },
  optionGroup: {
    gap: 8
  },
  optionLabel: {
    fontSize: 14,
    fontWeight: "700"
  },
  optionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8
  },
  optionPill: {
    borderWidth: 1,
    borderRadius: 999,
    minHeight: 38,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center"
  },
  optionText: {
    fontSize: 13,
    fontWeight: "700"
  },
  disabledControl: {
    opacity: 0.62
  },
  imageButton: {
    minHeight: 48,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 12
  },
  imageButtonText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800"
  },
  previewCard: {
    marginTop: 12,
    borderWidth: 1,
    borderRadius: 18,
    overflow: "hidden"
  },
  previewImage: {
    width: "100%",
    height: 180
  },
  previewText: {
    padding: 12,
    fontSize: 12,
    fontWeight: "700"
  }
});
