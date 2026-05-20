import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text } from "react-native";
import { CreateSubmitBar } from "@/components/common/CreateSubmitBar";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { FormField } from "@/components/common/FormField";
import { Screen } from "@/components/common/Screen";
import { SuccessStateCard } from "@/components/common/SuccessStateCard";
import { useAppStore } from "@/store/app-store";
import { useTheme } from "@/hooks/use-theme";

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
  const [didSucceed, setDidSucceed] = useState(false);

  const canSave = name.trim().length > 1 && city.trim().length > 1 && country.trim().length > 1;

  return (
    <Screen title="Edit Profile" subtitle="Keep your identity and local context up to date.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <FormField
            label="Name"
            value={name}
            onChangeText={setName}
            placeholder="Your name"
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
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
          />
          <FormField
            label="City"
            value={city}
            onChangeText={setCity}
            placeholder="Oslo"
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
          />
          <FormField
            label="Country"
            value={country}
            onChangeText={setCountry}
            placeholder="Norway"
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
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
          label="Save Changes"
          disabled={!canSave}
          accentColor={colors.accent}
          borderColor={colors.border}
          onPress={() => {
            void (async () => {
              setDidSucceed(true);
              updateProfile({
                name: name.trim(),
                bio: bio.trim(),
                city: city.trim(),
                country: country.trim()
              });
              setLocation(city.trim(), country.trim());
              await delay(700);
              router.replace("/(tabs)/profile");
            })();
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
  }
});
