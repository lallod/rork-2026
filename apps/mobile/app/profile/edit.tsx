import { router } from "expo-router";
import { useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { CreateSubmitBar } from "@/components/common/CreateSubmitBar";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { FormField } from "@/components/common/FormField";
import { Screen } from "@/components/common/Screen";
import { SuccessStateCard } from "@/components/common/SuccessStateCard";
import { pickImageFromLibrary } from "@/services/media";
import { uploadMediaInApi } from "@/services/api";
import { useAppStore } from "@/store/app-store";
import { useTheme } from "@/hooks/use-theme";
import { showAppAlert } from "@/lib/ui-alerts";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export default function EditProfileScreen() {
  const { colors } = useTheme();
  const profile = useAppStore((state) => state.profile);
  const updateProfile = useAppStore((state) => state.updateProfile);
  const setLocation = useAppStore((state) => state.setLocation);
  const [name, setName] = useState(profile.name);
  const [bio, setBio] = useState(profile.bio);
  const [city, setCity] = useState(profile.city);
  const [country, setCountry] = useState(profile.country);
  const [avatar, setAvatar] = useState(profile.avatar);
  const [avatarBase64, setAvatarBase64] = useState<string | undefined>();
  const [avatarMimeType, setAvatarMimeType] = useState<string | undefined>();
  const [isPickingAvatar, setIsPickingAvatar] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [didSucceed, setDidSucceed] = useState(false);

  const canSave = !isSaving && name.trim().length > 1 && city.trim().length > 1 && country.trim().length > 1;

  async function saveProfile() {
    if (!canSave) {
      return;
    }

    setIsSaving(true);
    try {
      let savedAvatar = avatar;
      if (avatarBase64) {
        try {
          const uploadedAvatar = await uploadMediaInApi({
            base64: avatarBase64,
            mimeType: avatarMimeType
          });
          savedAvatar = uploadedAvatar.url;
        } catch (error) {
          savedAvatar = avatar;
          showAppAlert("Profile photo not synced", error instanceof Error && error.message.trim() ? error.message : "The profile changes were saved on this device, but the selected photo was not uploaded.");
        }
      }

      setDidSucceed(true);
      updateProfile({
        name: name.trim(),
        bio: bio.trim(),
        city: city.trim(),
        country: country.trim(),
        avatar: savedAvatar
      });
      setLocation(city.trim(), country.trim());
      await delay(700);
      router.replace("/profile");
    } catch (error) {
      showAppAlert("Could not save profile", error instanceof Error && error.message.trim() ? error.message : "Check your profile details and try again.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Screen title="Edit Profile" subtitle="Keep your identity and local context up to date.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <View style={styles.avatarSection}>
            <Image source={{ uri: avatar }} style={[styles.avatarPreview, { borderColor: colors.border }]} />
            <View style={styles.avatarCopy}>
              <Text style={[styles.avatarTitle, { color: colors.text }]}>Profile photo</Text>
              <Text style={[styles.avatarMeta, { color: colors.muted }]}>Choose a photo from your device for feed, questions, and profile cards.</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Choose profile photo"
                accessibilityState={{ disabled: isPickingAvatar || isSaving, busy: isPickingAvatar || isSaving }}
                aria-disabled={isPickingAvatar || isSaving}
                disabled={isPickingAvatar || isSaving}
                onPress={() => {
                  void (async () => {
                    if (isPickingAvatar || isSaving) return;
                    setIsPickingAvatar(true);
                    try {
                      const asset = await pickImageFromLibrary();
                      if (asset?.uri) {
                        setAvatar(asset.uri);
                        setAvatarBase64(asset.base64 ?? undefined);
                        setAvatarMimeType(asset.mimeType ?? undefined);
                      }
                    } finally {
                      setIsPickingAvatar(false);
                    }
                  })();
                }}
                style={({ pressed }) => [
                  styles.avatarButton,
                  { backgroundColor: colors.accent, opacity: isPickingAvatar || isSaving ? 0.62 : pressed ? 0.82 : 1 }
                ]}
              >
                <Text style={styles.avatarButtonText}>{isPickingAvatar ? "Opening photos..." : "Choose photo"}</Text>
              </Pressable>
            </View>
          </View>
          <FormField
            label="Name"
            value={name}
            onChangeText={setName}
            placeholder="Your name"
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
            maxLength={160}
            disabled={isSaving}
          />
          <FormField
            label="Bio"
            value={bio}
            onChangeText={setBio}
            placeholder="Tell the community a little about yourself."
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
            multiline
            maxLength={4000}
            disabled={isSaving}
          />
          <FormField
            label="City"
            value={city}
            onChangeText={setCity}
            placeholder="Oslo"
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
            maxLength={160}
            disabled={isSaving}
          />
          <FormField
            label="Country"
            value={country}
            onChangeText={setCountry}
            placeholder="Norway"
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
            maxLength={160}
            disabled={isSaving}
          />
          <Text style={[styles.meta, { color: colors.muted }]}>
            Updating location helps KurdLove keep your people, services, events, and questions locally relevant.
          </Text>
        </DetailSectionCard>

        {didSucceed ? (
          <SuccessStateCard
            title="Profile updated"
            description={`Your profile now reflects ${city.trim()}, ${country.trim()} and is ready for more local recommendations.`}
          />
        ) : null}

        <CreateSubmitBar
          label={isSaving ? "Saving..." : "Save Changes"}
          disabled={!canSave || isSaving}
          busy={isSaving}
          accentColor={colors.accent}
          borderColor={colors.border}
          onPress={() => {
            void saveProfile();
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
  avatarSection: {
    flexDirection: "row",
    gap: 14,
    alignItems: "center"
  },
  avatarPreview: {
    width: 92,
    height: 92,
    borderRadius: 46,
    borderWidth: 2
  },
  avatarCopy: {
    flex: 1,
    gap: 7
  },
  avatarTitle: {
    fontSize: 15,
    fontWeight: "800"
  },
  avatarMeta: {
    fontSize: 12,
    lineHeight: 17
  },
  avatarButton: {
    minHeight: 42,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    alignSelf: "flex-start"
  },
  avatarButtonText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800"
  },
  meta: {
    fontSize: 13,
    lineHeight: 18
  }
});
