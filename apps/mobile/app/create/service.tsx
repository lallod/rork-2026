import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { CreateSubmitBar } from "@/components/common/CreateSubmitBar";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { FormField } from "@/components/common/FormField";
import { Screen } from "@/components/common/Screen";
import { SuccessStateCard } from "@/components/common/SuccessStateCard";
import { serviceCategories } from "@/constants/mock-data";
import { useCreateService } from "@/hooks/use-create-service";
import { useTheme } from "@/hooks/use-theme";

const MAX_SHORT_TEXT_LENGTH = 160;
const MAX_LONG_TEXT_LENGTH = 4000;

export default function CreateServiceScreen() {
  const { colors } = useTheme();
  const {
    canSubmit,
    category,
    chooseCoverImage,
    chooseProfileImage,
    city,
    country,
    coverImageUrl,
    description,
    didSucceed,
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
    setCoverImageUrl,
    setDescription,
    setDuration,
    setListingPeriod,
    setName,
    setPriceIndication,
    setProfileImageUrl,
    setServiceName,
    submitService
  } = useCreateService();

  return (
    <Screen title="Create Service" subtitle="Add a trusted service for your local Kurdish community.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <FormField
            label="Business name"
            value={name}
            onChangeText={setName}
            placeholder="Amed Barber Studio"
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
            disabled={isSubmitting}
            maxLength={MAX_SHORT_TEXT_LENGTH}
          />
          <FormField
            label="Service name"
            value={serviceName}
            onChangeText={setServiceName}
            placeholder="Haircut and beard trim"
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
            disabled={isSubmitting}
            maxLength={MAX_SHORT_TEXT_LENGTH}
          />
          <View style={styles.optionGroup}>
            <Text style={[styles.optionLabel, { color: colors.text }]}>Category</Text>
            <View style={styles.optionRow}>
              {serviceCategories.map((item) => {
                const selected = item.label === category;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Select service category ${item.label}`}
                    accessibilityState={{ selected, disabled: isSubmitting }}
                    disabled={isSubmitting}
                    onPress={() => setCategory(item.label)}
                    style={[styles.optionPill, { borderColor: colors.border }, selected ? { backgroundColor: colors.accent, borderColor: colors.accent } : null, isSubmitting && styles.disabledControl]}
                  >
                    <Text style={[styles.optionText, { color: selected ? "#FFFFFF" : colors.text }]}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <FormField
            label="Description"
            value={description}
            onChangeText={setDescription}
            placeholder="What makes this service useful for the community?"
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
            multiline
            disabled={isSubmitting}
            maxLength={MAX_LONG_TEXT_LENGTH}
          />
          <FormField
            label="Price indication"
            value={priceIndication}
            onChangeText={setPriceIndication}
            placeholder="From 650 NOK"
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
            disabled={isSubmitting}
            maxLength={80}
          />
          <FormField
            label="Typical duration"
            value={duration}
            onChangeText={setDuration}
            placeholder="45 min"
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
            disabled={isSubmitting}
            maxLength={40}
          />
          <View style={styles.mediaGrid}>
            <View style={[styles.mediaPanel, { borderColor: colors.border }]}>
              {profileImageUrl ? <Image source={{ uri: profileImageUrl }} style={styles.logoPreview} /> : null}
              <FormField
                label="Logo"
                value={profileImageUrl}
                onChangeText={setProfileImageUrl}
                placeholder="Choose logo or paste https://..."
                textColor={colors.text}
                mutedColor={colors.muted}
                borderColor={colors.border}
                disabled={isPickingProfileImage || isSubmitting}
                maxLength={MAX_LONG_TEXT_LENGTH}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Choose service logo from device"
                accessibilityState={{ disabled: isPickingProfileImage || isSubmitting, busy: isPickingProfileImage || isSubmitting }}
                aria-disabled={isPickingProfileImage || isSubmitting}
                disabled={isPickingProfileImage || isSubmitting}
                onPress={() => {
                  void chooseProfileImage();
                }}
                style={({ pressed }) => [
                  styles.imageButton,
                  { backgroundColor: colors.accent, opacity: isPickingProfileImage || isSubmitting ? 0.62 : pressed ? 0.82 : 1 }
                ]}
              >
                <Text style={styles.imageButtonText}>{isPickingProfileImage ? "Opening photos..." : "Choose logo"}</Text>
              </Pressable>
            </View>
            <View style={[styles.mediaPanel, { borderColor: colors.border }]}>
              {coverImageUrl ? <Image source={{ uri: coverImageUrl }} style={styles.coverPreview} /> : null}
              <FormField
                label="Cover image"
                value={coverImageUrl}
                onChangeText={setCoverImageUrl}
                placeholder="Choose cover or paste https://..."
                textColor={colors.text}
                mutedColor={colors.muted}
                borderColor={colors.border}
                disabled={isPickingCoverImage || isSubmitting}
                maxLength={MAX_LONG_TEXT_LENGTH}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Choose service cover image from device"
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
                <Text style={styles.imageButtonText}>{isPickingCoverImage ? "Opening photos..." : "Choose cover"}</Text>
              </Pressable>
            </View>
          </View>
          <View style={styles.optionGroup}>
            <Text style={[styles.optionLabel, { color: colors.text }]}>Listing period</Text>
            <View style={styles.optionRow}>
              {(["day", "week", "month", "year"] as const).map((item) => {
                const selected = item === listingPeriod;
                return (
                  <Pressable
                    key={item}
                    accessibilityRole="button"
                    accessibilityLabel={`Select listing period ${item}`}
                    accessibilityState={{ selected, disabled: isSubmitting }}
                    disabled={isSubmitting}
                    onPress={() => setListingPeriod(item)}
                    style={[styles.optionPill, { borderColor: colors.border }, selected ? { backgroundColor: colors.accent, borderColor: colors.accent } : null, isSubmitting && styles.disabledControl]}
                  >
                    <Text style={[styles.optionText, { color: selected ? "#FFFFFF" : colors.text }]}>{item}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <Text style={[styles.meta, { color: colors.muted }]}>
            This service will show up in {city}, {country}. Listing period is saved for future paid promotion, but payment collection is not active yet.
          </Text>
        </DetailSectionCard>

        {didSucceed ? (
          <SuccessStateCard
            title="Service published"
            description={`Your service is now being added to local discovery in ${city}, ${country}.`}
          />
        ) : null}

        <CreateSubmitBar
          label={isSubmitting ? "Publishing..." : "Publish Service"}
          disabled={!canSubmit || isSubmitting}
          busy={isSubmitting}
          accentColor={colors.accent}
          borderColor={colors.border}
          onPress={() => {
            void submitService();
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
  mediaGrid: {
    gap: 12
  },
  mediaPanel: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 12,
    gap: 10
  },
  logoPreview: {
    width: 78,
    height: 78,
    borderRadius: 22
  },
  coverPreview: {
    width: "100%",
    height: 150,
    borderRadius: 16
  },
  imageButton: {
    minHeight: 44,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center"
  },
  imageButtonText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800"
  }
});
