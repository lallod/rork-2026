import React, { useEffect, useRef, useState, useCallback } from "react";
import { View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView } from "react-native";
import { Stack, router } from "expo-router";
import { Image } from "expo-image";
import { X, Plus } from "lucide-react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { UserProfile } from "@/mocks/users";
import { updateLiveCurrentUserProfile } from "@/lib/api/profiles";
import { queryKeys } from "@/lib/api/queryKeys";
import { showAppAlert } from "@/lib/ui/alerts";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { saveLocalCurrentUser } from "@/lib/profiles/localCurrentUser";

const ALL_INTERESTS = ["Poetry", "Hiking", "Photography", "Cooking", "Music", "Travel", "Art", "Film", "Dance", "Fitness", "Reading", "Gaming", "Yoga", "Fashion", "History", "Science", "Language", "Culture", "Sports", "Technology"];
const GENDER_OPTIONS: { label: string; value: UserProfile["gender"] }[] = [
  { label: "Woman", value: "female" },
  { label: "Man", value: "male" },
  { label: "Non-binary", value: "non-binary" },
];

export default function EditProfileScreen() {
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, updateCurrentUser } = useAppData();
  const queryClient = useQueryClient();
  const syncedUserIdRef = useRef(currentUser.id);
  const [name, setName] = useState(currentUser.name);
  const [age, setAge] = useState(String(currentUser.age));
  const [bio, setBio] = useState(currentUser.bio);
  const [aboutMe, setAboutMe] = useState(currentUser.aboutMe ?? "");
  const [occupation, setOccupation] = useState(currentUser.occupation);
  const [education, setEducation] = useState(currentUser.education);
  const [location, setLocation] = useState(currentUser.location);
  const [region, setRegion] = useState(currentUser.region);
  const [hometown, setHometown] = useState(currentUser.hometown ?? "");
  const [gender, setGender] = useState<UserProfile["gender"]>(currentUser.gender);
  const [interests, setInterests] = useState<string[]>(currentUser.interests);
  const [photos, setPhotos] = useState<string[]>(currentUser.photos);
  const [newPhotoUrl, setNewPhotoUrl] = useState("");
  const parsedAge = Number.parseInt(age, 10);
  const hasValidAge = Number.isFinite(parsedAge) && parsedAge >= 18 && parsedAge <= 100;
  const canSave = name.trim().length > 0 && hasValidAge && interests.length >= 3 && photos.length > 0;
  const saveIssues = [
    !name.trim() ? "Add your name" : null,
    !hasValidAge ? "Enter an age from 18 to 100" : null,
    interests.length < 3 ? "Select at least 3 interests" : null,
    photos.length === 0 ? "Add at least one profile photo" : null,
  ].filter((item): item is string => Boolean(item));

  useEffect(() => {
    if (syncedUserIdRef.current === currentUser.id) {
      return;
    }

    syncedUserIdRef.current = currentUser.id;
    setName(currentUser.name);
    setAge(String(currentUser.age));
    setBio(currentUser.bio);
    setAboutMe(currentUser.aboutMe ?? "");
    setOccupation(currentUser.occupation);
    setEducation(currentUser.education);
    setLocation(currentUser.location);
    setRegion(currentUser.region);
    setHometown(currentUser.hometown ?? "");
    setGender(currentUser.gender);
    setInterests(currentUser.interests);
    setPhotos(currentUser.photos);
    setNewPhotoUrl("");
  }, [currentUser]);

  const toggleInterest = useCallback((interest: string) => { setInterests((prev) => prev.includes(interest) ? prev.filter((i) => i !== interest) : [...prev, interest]); }, []);
  const removePhoto = useCallback((photo: string) => {
    setPhotos((prev) => prev.length <= 1 ? prev : prev.filter((item) => item !== photo));
  }, []);
  const addPhoto = useCallback(() => {
    const trimmedUrl = newPhotoUrl.trim();
    if (!trimmedUrl) {
      showAppAlert("Missing photo URL", "Paste an image URL before adding a profile photo.");
      return;
    }
    if (!/^https?:\/\/\S+$/i.test(trimmedUrl)) {
      showAppAlert("Invalid photo URL", "Use a full image URL that starts with http:// or https://.");
      return;
    }
    if (photos.includes(trimmedUrl)) {
      showAppAlert("Photo already added", "This photo URL is already in your profile.");
      return;
    }
    setPhotos((prev) => [...prev, trimmedUrl]);
    setNewPhotoUrl("");
  }, [newPhotoUrl, photos]);
  const handleSave = useCallback(async () => {
    if (!name.trim()) { showAppAlert("Error", "Name is required"); return; }
    if (!hasValidAge) { showAppAlert("Check age", "Enter an age between 18 and 100 before saving."); return; }
    if (interests.length < 3) { showAppAlert("Add interests", "Select at least 3 interests before saving your profile."); return; }
    if (photos.length === 0) { showAppAlert("Add a photo", "Add at least one profile photo before saving."); return; }

    const updates = {
      name: name.trim(),
      age: parsedAge,
      bio: bio.trim(),
      aboutMe: aboutMe.trim(),
      occupation: occupation.trim(),
      education: education.trim(),
      location: location.trim(),
      region: region.trim(),
      hometown: hometown.trim(),
      gender,
      interests,
      photos,
      avatar: photos[0] ?? currentUser.avatar,
    };

    if (dataSourceMode === "live") {
      try {
        const savedUser = await updateLiveCurrentUserProfile(updates);
        queryClient.setQueryData(queryKeys.profiles.currentUser, savedUser);
        void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.live });
        updateCurrentUser(savedUser);
      } catch {
        showAppAlert("Could not save", "The profile update was not saved to the API. Your local edits were not applied.");
        return;
      }
    } else {
      const savedUser = { ...currentUser, ...updates };
      try {
        await saveLocalCurrentUser(savedUser);
        queryClient.setQueryData(queryKeys.profiles.localCurrentUser, savedUser);
        updateCurrentUser(savedUser);
      } catch {
        showAppAlert("Could not save", "The profile update was not saved locally. Your edits are still here.");
        return;
      }
    }

    router.replace("/profile");
  }, [name, hasValidAge, parsedAge, bio, aboutMe, occupation, education, location, region, hometown, gender, interests, photos, currentUser, dataSourceMode, queryClient, updateCurrentUser]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        title: "Edit Profile", headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground, headerShadowVisible: false, headerTitleStyle: { fontWeight: "700" as const, fontSize: 17 },
        headerRight: () => (
          <TouchableOpacity
            style={[styles.saveBtn, { backgroundColor: canSave ? colors.primary : colors.border }]}
            onPress={handleSave}
            activeOpacity={0.7}
            testID="edit-profile-save"
            accessibilityLabel="Save profile"
            accessibilityState={{ disabled: !canSave }}
            disabled={!canSave}
          >
            <Text style={[styles.saveBtnText, { color: canSave ? colors.primaryButtonText : colors.mutedForeground }]}>Save</Text>
          </TouchableOpacity>
        ),
      }} />
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.brandRow}>
          <AppBrandBadge />
        </View>
        {!canSave ? (
          <View testID="edit-profile-save-requirements" style={[styles.requirementsCard, { backgroundColor: colors.warning + "14", borderColor: colors.warning + "33" }]}>
            <Text style={[styles.requirementsTitle, { color: colors.foreground }]}>Complete before saving</Text>
            <Text style={[styles.requirementsText, { color: colors.mutedForeground }]}>{saveIssues.join("; ")}</Text>
          </View>
        ) : null}
        <View style={styles.photosSection}>
          <Text style={[styles.sectionLabel, { color: colors.foreground }]}>Photos</Text>
          <View style={styles.photosGrid}>
            {photos.map((photo, idx) => (
              <View key={`${photo}-${idx}`} style={styles.photoWrapper}>
                <Image source={{ uri: photo }} style={[styles.photoImg, { backgroundColor: colors.secondary }]} contentFit="cover" />
                <TouchableOpacity style={[styles.photoRemove, photos.length <= 1 && styles.photoRemoveDisabled]} activeOpacity={0.7} accessibilityLabel="Remove profile photo" onPress={() => removePhoto(photo)} disabled={photos.length <= 1}><X size={12} color="#FFFFFF" /></TouchableOpacity>
                {idx === 0 && <View style={[styles.primaryLabel, { backgroundColor: colors.primary + "D9" }]}><Text style={styles.primaryLabelText}>Primary</Text></View>}
              </View>
            ))}
          </View>
          <View style={[styles.photoUrlRow, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <TextInput
              testID="edit-profile-photo-url"
              style={[styles.photoUrlInput, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]}
              value={newPhotoUrl}
              onChangeText={setNewPhotoUrl}
              placeholder="Paste image URL"
              placeholderTextColor={colors.mutedForeground}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TouchableOpacity testID="edit-profile-add-photo" style={[styles.photoUrlButton, { backgroundColor: colors.primary }]} activeOpacity={0.7} onPress={addPhoto} accessibilityLabel="Add profile photo from URL">
              <Plus size={17} color={colors.primaryButtonText} />
              <Text style={[styles.photoUrlButtonText, { color: colors.primaryButtonText }]}>Add</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.fieldSection}>
          <Text style={[styles.sectionLabel, { color: colors.foreground }]}>Basic Info</Text>
          <View style={[styles.fieldCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            {[
              { label: "Name", value: name, setter: setName, testID: "edit-profile-name" },
              { label: "Age", value: age, setter: setAge, maxLength: 3, testID: "edit-profile-age" },
              { label: "Bio", value: bio, setter: setBio, multiline: true, maxLength: 300, testID: "edit-profile-bio" },
              { label: "About me", value: aboutMe, setter: setAboutMe, multiline: true, maxLength: 600, testID: "edit-profile-about-me" },
              { label: "Occupation", value: occupation, setter: setOccupation, testID: "edit-profile-occupation" },
              { label: "Education", value: education, setter: setEducation, testID: "edit-profile-education" },
              { label: "Location", value: location, setter: setLocation, testID: "edit-profile-location" },
              { label: "Kurdish region", value: region, setter: setRegion, testID: "edit-profile-region" },
              { label: "Hometown", value: hometown, setter: setHometown, testID: "edit-profile-hometown" },
            ].map((field, idx, arr) => (
              <View key={field.label}>
                <View style={styles.field}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{field.label}</Text>
                  <TextInput testID={field.testID} style={[styles.fieldInput, { color: colors.foreground }, field.multiline && styles.fieldInputMultiline, WEB_TEXT_INPUT_RESET]} value={field.value} onChangeText={field.setter} multiline={field.multiline} maxLength={field.maxLength} keyboardType={field.label === "Age" ? "number-pad" : undefined} placeholderTextColor={colors.mutedForeground} />
                  {field.maxLength && field.label !== "Age" && <Text style={[styles.charHint, { color: colors.mutedForeground }]}>{field.value.length}/{field.maxLength}</Text>}
                </View>
                {idx < arr.length - 1 && <View style={[styles.fieldDivider, { backgroundColor: colors.border }]} />}
              </View>
            ))}
          </View>
          <View style={[styles.genderCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Gender</Text>
            <View style={styles.genderRow}>
              {GENDER_OPTIONS.map((option) => {
                const selected = option.value === gender;
                return (
                  <TouchableOpacity key={option.value} testID={`edit-profile-gender-${option.value}`} style={[styles.genderOption, { backgroundColor: selected ? colors.primary + "1F" : colors.secondary, borderColor: selected ? colors.primary + "59" : colors.border }]} activeOpacity={0.75} onPress={() => setGender(option.value)}>
                    <Text style={[styles.genderText, { color: selected ? colors.primary : colors.mutedForeground }]}>{option.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>

        <View style={styles.interestsSection}>
          <Text style={[styles.sectionLabel, { color: colors.foreground }]}>Interests</Text>
          <Text style={[styles.interestsHint, { color: interests.length >= 3 ? colors.mutedForeground : colors.warning }]}>Select at least 3 interests ({interests.length}/3)</Text>
          <View style={styles.interestsGrid}>
            {ALL_INTERESTS.map((interest) => {
              const selected = interests.includes(interest);
              return (
                <TouchableOpacity key={interest} style={[styles.interestChip, { backgroundColor: colors.card, borderColor: colors.cardBorder }, selected && { backgroundColor: colors.primary + "1F", borderColor: colors.primary + "59" }]} onPress={() => toggleInterest(interest)} activeOpacity={0.7}>
                  <Text style={[styles.interestChipText, { color: colors.mutedForeground }, selected && { color: colors.primary, fontWeight: "600" as const }]}>{interest}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
        <View style={styles.bottomSpacer} />
      </ScrollView>
      <AppBottomNav active="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, scrollContent: { paddingBottom: 130 },
  brandRow: { alignItems: "center", paddingTop: 8, paddingBottom: 8 },
  requirementsCard: { marginHorizontal: 16, marginTop: 4, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10 },
  requirementsTitle: { fontSize: 13, fontWeight: "800" as const },
  requirementsText: { fontSize: 12, lineHeight: 17, marginTop: 3 },
  saveBtn: { paddingHorizontal: 20, paddingVertical: 8, borderRadius: 20 },
  saveBtnText: { fontSize: 14, fontWeight: "700" as const },
  photosSection: { paddingHorizontal: 16, paddingTop: 12 },
  sectionLabel: { fontSize: 16, fontWeight: "700" as const, marginBottom: 10 },
  photosGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  photoWrapper: { width: 100, height: 130, borderRadius: 14, overflow: "hidden", position: "relative" },
  photoImg: { width: "100%", height: "100%" },
  photoRemove: { position: "absolute", top: 6, right: 6, width: 22, height: 22, borderRadius: 11, backgroundColor: "rgba(239,68,68,0.85)", justifyContent: "center", alignItems: "center" },
  photoRemoveDisabled: { opacity: 0.35 },
  primaryLabel: { position: "absolute", bottom: 6, left: 6, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  primaryLabelText: { color: "#FFFFFF", fontSize: 9, fontWeight: "700" as const },
  photoUrlRow: { minHeight: 50, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12, paddingHorizontal: 12, paddingVertical: 8 },
  photoUrlInput: { flex: 1, minHeight: 36, fontSize: 14, fontWeight: "600" as const },
  photoUrlButton: { minHeight: 36, borderRadius: 18, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  photoUrlButtonText: { fontSize: 13, fontWeight: "800" as const },
  fieldSection: { paddingHorizontal: 16, paddingTop: 22 },
  fieldCard: { borderRadius: 16, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth },
  genderCard: { marginTop: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 16 },
  genderRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  genderOption: { flexGrow: 1, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10, alignItems: "center" },
  genderText: { fontSize: 13, fontWeight: "800" as const },
  field: { paddingHorizontal: 16, paddingVertical: 12 },
  fieldDivider: { height: StyleSheet.hairlineWidth },
  fieldLabel: { fontSize: 12, fontWeight: "600" as const, marginBottom: 6, textTransform: "uppercase" as const, letterSpacing: 0.5 },
  fieldInput: { fontSize: 15, padding: 0 },
  fieldInputMultiline: { minHeight: 60, textAlignVertical: "top" },
  charHint: { fontSize: 11, marginTop: 4, alignSelf: "flex-end" },
  interestsSection: { paddingHorizontal: 16, paddingTop: 22 },
  interestsHint: { fontSize: 12, marginBottom: 12, marginTop: -8 },
  interestsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  interestChip: { borderRadius: 20, paddingHorizontal: 16, paddingVertical: 9, borderWidth: 1 },
  interestChipText: { fontSize: 13, fontWeight: "500" as const },
  bottomSpacer: { height: 90 },
});
