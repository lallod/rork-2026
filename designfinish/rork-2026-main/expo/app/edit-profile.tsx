import React, { useEffect, useRef, useState, useCallback } from "react";
import { ActivityIndicator, View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView } from "react-native";
import { Stack, router } from "expo-router";
import { Image } from "expo-image";
import { ImagePlus, X, Plus } from "lucide-react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { DatingInfo, KurdishCultureInfo, UserProfile } from "@/mocks/users";
import { updateLiveCurrentUserProfile } from "@/lib/api/profiles";
import { queryKeys } from "@/lib/api/queryKeys";
import { showAppAlert } from "@/lib/ui/alerts";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { saveLocalCurrentUser } from "@/lib/profiles/localCurrentUser";
import { pickImageUris } from "@/lib/media/imagePicker";
import { isImageReference } from "@/lib/validation/urls";
import { uploadImageReferences } from "@/lib/media/uploadMedia";

const ALL_INTERESTS = ["Community", "Poetry", "Hiking", "Photography", "Cooking", "Music", "Travel", "Art", "Film", "Dance", "Fitness", "Reading", "Gaming", "Yoga", "Fashion", "History", "Science", "Language", "Culture", "Sports", "Technology"];
const MAX_PROFILE_PHOTOS = 6;
const DEFAULT_PROFILE_AVATAR_URL = "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=800&q=80";
const GENDER_OPTIONS: { label: string; value: UserProfile["gender"] }[] = [
  { label: "Woman", value: "female" },
  { label: "Man", value: "male" },
  { label: "Non-binary", value: "non-binary" },
];
const LOOKING_FOR_OPTIONS: { label: string; value: DatingInfo["lookingFor"] }[] = [
  { label: "Serious", value: "serious" },
  { label: "Marriage", value: "marriage" },
  { label: "Friendship", value: "friendship" },
  { label: "Casual", value: "casual" },
  { label: "Open", value: "open" },
];
const RELATIONSHIP_OPTIONS: { label: string; value: DatingInfo["relationshipStatus"] }[] = [
  { label: "Single", value: "single" },
  { label: "Divorced", value: "divorced" },
  { label: "Widowed", value: "widowed" },
];
const TONGUE_OPTIONS: { label: string; value: KurdishCultureInfo["motherTongueLevel"] }[] = [
  { label: "Native", value: "native" },
  { label: "Fluent", value: "fluent" },
  { label: "Conversational", value: "conversational" },
  { label: "Basic", value: "basic" },
  { label: "Learning", value: "learning" },
];
const CHILDREN_OPTIONS: { label: string; value: DatingInfo["wantsChildren"] }[] = [
  { label: "Yes", value: "yes" },
  { label: "Maybe", value: "maybe" },
  { label: "No", value: "no" },
  { label: "Have, want more", value: "have_and_want_more" },
  { label: "Have, done", value: "have_and_done" },
];
const normalizeAgeValue = (value: string) => value.replace(/\D/g, "").slice(0, 3);
const getEditableAgeValue = (age: number) => (Number.isFinite(age) && age >= 18 && age <= 100 ? String(age) : "");
const normalizeTestIdValue = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const listToText = (items: string[] | undefined) => (items ?? []).join(", ");
const textToList = (value: string) => Array.from(new Set(value.split(",").map((item) => item.trim()).filter(Boolean)));
const isEditablePhotoUri = (value?: string) => Boolean(value && isImageReference(value));
const isDefaultProfileAvatar = (value?: string) => value?.trim() === DEFAULT_PROFILE_AVATAR_URL;
const getEditablePhotos = (user: UserProfile) => {
  const photos = Array.from(new Set(user.photos.map((photo) => photo.trim()).filter(isEditablePhotoUri)));
  if (photos.length > 0) {
    return photos;
  }

  return isEditablePhotoUri(user.avatar) && !isDefaultProfileAvatar(user.avatar) ? [user.avatar.trim()] : [];
};
const getEditableProfileSyncKey = (user: UserProfile) => JSON.stringify({
  id: user.id,
  name: user.name,
  age: user.age,
  bio: user.bio,
  aboutMe: user.aboutMe,
  occupation: user.occupation,
  education: user.education,
  location: user.location,
  region: user.region,
  hometown: user.hometown,
  gender: user.gender,
  interests: user.interests,
  photos: getEditablePhotos(user),
  kurdishCulture: user.kurdishCulture,
  dating: user.dating,
});

export default function EditProfileScreen() {
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, updateCurrentUser, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const syncedUserKeyRef = useRef(getEditableProfileSyncKey(currentUser));
  const [name, setName] = useState(currentUser.name);
  const [age, setAge] = useState(getEditableAgeValue(currentUser.age));
  const [bio, setBio] = useState(currentUser.bio);
  const [aboutMe, setAboutMe] = useState(currentUser.aboutMe ?? "");
  const [occupation, setOccupation] = useState(currentUser.occupation);
  const [education, setEducation] = useState(currentUser.education);
  const [location, setLocation] = useState(currentUser.location);
  const [region, setRegion] = useState(currentUser.region);
  const [hometown, setHometown] = useState(currentUser.hometown ?? "");
  const [gender, setGender] = useState<UserProfile["gender"]>(currentUser.gender);
  const [interests, setInterests] = useState<string[]>(currentUser.interests);
  const [dialect, setDialect] = useState(currentUser.kurdishCulture.dialect);
  const [motherTongueLevel, setMotherTongueLevel] = useState<KurdishCultureInfo["motherTongueLevel"]>(currentUser.kurdishCulture.motherTongueLevel);
  const [tribe, setTribe] = useState(currentUser.kurdishCulture.tribe ?? "");
  const [traditionalDance, setTraditionalDance] = useState(listToText(currentUser.kurdishCulture.traditionalDance));
  const [favoriteKurdishFood, setFavoriteKurdishFood] = useState(listToText(currentUser.kurdishCulture.favoriteKurdishFood));
  const [favoriteKurdishMusic, setFavoriteKurdishMusic] = useState(listToText(currentUser.kurdishCulture.favoriteKurdishMusic));
  const [kurdishValues, setKurdishValues] = useState(listToText(currentUser.kurdishCulture.kurdishValues));
  const [otherLanguages, setOtherLanguages] = useState(listToText(currentUser.kurdishCulture.otherLanguages));
  const [newrozCelebration, setNewrozCelebration] = useState(currentUser.kurdishCulture.newrozCelebration ?? "");
  const [connectionToHomeland, setConnectionToHomeland] = useState(currentUser.kurdishCulture.connectionToHomeland ?? "");
  const [lookingFor, setLookingFor] = useState<DatingInfo["lookingFor"]>(currentUser.dating.lookingFor);
  const [relationshipStatus, setRelationshipStatus] = useState<DatingInfo["relationshipStatus"]>(currentUser.dating.relationshipStatus);
  const [height, setHeight] = useState(currentUser.dating.height ?? "");
  const [bodyType, setBodyType] = useState(currentUser.dating.bodyType ?? "");
  const [religion, setReligion] = useState(currentUser.dating.religion);
  const [loveLanguage, setLoveLanguage] = useState(currentUser.dating.loveLanguage);
  const [wantsChildren, setWantsChildren] = useState<DatingInfo["wantsChildren"]>(currentUser.dating.wantsChildren);
  const [idealDate, setIdealDate] = useState(currentUser.dating.idealDate ?? "");
  const [greenFlags, setGreenFlags] = useState(listToText(currentUser.dating.greenFlags));
  const [dealbreakers, setDealbreakers] = useState(listToText(currentUser.dating.dealbreakers));
  const [photos, setPhotos] = useState<string[]>(() => getEditablePhotos(currentUser));
  const [newPhotoUrl, setNewPhotoUrl] = useState("");
  const [isPickingPhoto, setIsPickingPhoto] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const parsedAge = Number.parseInt(age, 10);
  const hasValidName = name.trim().length >= 2;
  const hasValidAge = Number.isFinite(parsedAge) && parsedAge >= 18 && parsedAge <= 100;
  const canSave = hasValidName && hasValidAge && interests.length >= 3 && photos.length > 0 && !isPickingPhoto && !isSaving;
  const saveIssues = [
    !hasValidName ? "Name must be at least 2 characters" : null,
    !hasValidAge ? "Enter an age from 18 to 100" : null,
    interests.length < 3 ? "Select at least 3 interests" : null,
    photos.length === 0 ? "Add at least one profile photo" : null,
  ].filter((item): item is string => Boolean(item));
  const isPhotoEditingDisabled = isPickingPhoto || isSaving;
  const isAddPhotoDisabled = isPhotoEditingDisabled || photos.length >= MAX_PROFILE_PHOTOS || newPhotoUrl.trim().length === 0;

  useEffect(() => {
    const currentUserKey = getEditableProfileSyncKey(currentUser);
    if (syncedUserKeyRef.current === currentUserKey) {
      return;
    }

    syncedUserKeyRef.current = currentUserKey;
    setName(currentUser.name);
    setAge(getEditableAgeValue(currentUser.age));
    setBio(currentUser.bio);
    setAboutMe(currentUser.aboutMe ?? "");
    setOccupation(currentUser.occupation);
    setEducation(currentUser.education);
    setLocation(currentUser.location);
    setRegion(currentUser.region);
    setHometown(currentUser.hometown ?? "");
    setGender(currentUser.gender);
    setInterests(currentUser.interests);
    setDialect(currentUser.kurdishCulture.dialect);
    setMotherTongueLevel(currentUser.kurdishCulture.motherTongueLevel);
    setTribe(currentUser.kurdishCulture.tribe ?? "");
    setTraditionalDance(listToText(currentUser.kurdishCulture.traditionalDance));
    setFavoriteKurdishFood(listToText(currentUser.kurdishCulture.favoriteKurdishFood));
    setFavoriteKurdishMusic(listToText(currentUser.kurdishCulture.favoriteKurdishMusic));
    setKurdishValues(listToText(currentUser.kurdishCulture.kurdishValues));
    setOtherLanguages(listToText(currentUser.kurdishCulture.otherLanguages));
    setNewrozCelebration(currentUser.kurdishCulture.newrozCelebration ?? "");
    setConnectionToHomeland(currentUser.kurdishCulture.connectionToHomeland ?? "");
    setLookingFor(currentUser.dating.lookingFor);
    setRelationshipStatus(currentUser.dating.relationshipStatus);
    setHeight(currentUser.dating.height ?? "");
    setBodyType(currentUser.dating.bodyType ?? "");
    setReligion(currentUser.dating.religion);
    setLoveLanguage(currentUser.dating.loveLanguage);
    setWantsChildren(currentUser.dating.wantsChildren);
    setIdealDate(currentUser.dating.idealDate ?? "");
    setGreenFlags(listToText(currentUser.dating.greenFlags));
    setDealbreakers(listToText(currentUser.dating.dealbreakers));
    setPhotos(getEditablePhotos(currentUser));
    setNewPhotoUrl("");
    setIsPickingPhoto(false);
    setIsSaving(false);
  }, [currentUser]);

  const toggleInterest = useCallback((interest: string) => {
    if (isSaving) return;
    setInterests((prev) => prev.includes(interest) ? prev.filter((i) => i !== interest) : [...prev, interest]);
  }, [isSaving]);
  const handleAgeChange = useCallback((value: string) => {
    if (isSaving) return;
    setAge(normalizeAgeValue(value));
  }, [isSaving]);
  const removePhoto = useCallback((photo: string) => {
    if (isPhotoEditingDisabled) {
      return;
    }
    setPhotos((prev) => prev.length <= 1 ? prev : prev.filter((item) => item !== photo));
  }, [isPhotoEditingDisabled]);
  const addPhoto = useCallback(() => {
    if (isPhotoEditingDisabled) {
      return;
    }
    const trimmedUrl = newPhotoUrl.trim();
    if (!trimmedUrl) {
      showAppAlert("Missing photo URL", "Paste an image URL before adding a profile photo.");
      return;
    }
    if (photos.length >= MAX_PROFILE_PHOTOS) {
      showAppAlert("Photo limit reached", `You can add up to ${MAX_PROFILE_PHOTOS} profile photos.`);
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
    setPhotos((prev) => prev.length >= MAX_PROFILE_PHOTOS ? prev : [...prev, trimmedUrl]);
    setNewPhotoUrl("");
  }, [isPhotoEditingDisabled, newPhotoUrl, photos]);
  const pickProfilePhotos = useCallback(async () => {
    if (isPickingPhoto || isSaving) {
      return;
    }
    const remainingSlots = MAX_PROFILE_PHOTOS - photos.length;
    if (remainingSlots <= 0) {
      showAppAlert("Photo limit reached", `You can add up to ${MAX_PROFILE_PHOTOS} profile photos.`);
      return;
    }

    setIsPickingPhoto(true);
    try {
      const pickedUris = await pickImageUris({
        allowsMultipleSelection: true,
        errorMessage: "Could not open your photo library. Paste a profile photo URL if you want to continue on web.",
        errorTitle: "Could not choose photo",
        permissionMessage: "Allow photo access to choose profile photos from your device. You can still paste an image URL.",
        selectionLimit: remainingSlots,
      });
      if (pickedUris.length === 0) {
        return;
      }

      setPhotos((prev) => {
        const next = [...prev];
        pickedUris.forEach((uri) => {
          if (next.length < MAX_PROFILE_PHOTOS && !next.includes(uri)) {
            next.push(uri);
          }
        });
        return next;
      });
      setNewPhotoUrl("");
    } finally {
      setIsPickingPhoto(false);
    }
  }, [isPickingPhoto, isSaving, photos.length]);
  const handleSave = useCallback(async () => {
    if (isSaving) return;
    if (!name.trim()) { showAppAlert("Error", "Name is required"); return; }
    if (!hasValidAge) { showAppAlert("Check age", "Enter an age between 18 and 100 before saving."); return; }
    if (interests.length < 3) { showAppAlert("Add interests", "Select at least 3 interests before saving your profile."); return; }
    if (photos.length === 0) { showAppAlert("Add a photo", "Add at least one profile photo before saving."); return; }

    setIsSaving(true);
    const uniquePhotos = Array.from(new Set(photos.map((photo) => photo.trim()).filter(Boolean)));
    let profilePhotos = uniquePhotos;
    if (dataSourceMode === "live") {
      try {
        profilePhotos = await uploadImageReferences(uniquePhotos);
        setPhotos(profilePhotos);
      } catch (error) {
        showAppAlert("Could not upload photos", error instanceof Error ? error.message : "The selected profile photos could not be uploaded. Try another image or paste public URLs.");
        setIsSaving(false);
        return;
      }
    }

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
      photos: profilePhotos,
      avatar: profilePhotos[0] ?? currentUser.avatar,
      kurdishCulture: {
        ...currentUser.kurdishCulture,
        dialect: dialect.trim(),
        motherTongueLevel,
        tribe: tribe.trim(),
        traditionalDance: textToList(traditionalDance),
        favoriteKurdishFood: textToList(favoriteKurdishFood),
        favoriteKurdishMusic: textToList(favoriteKurdishMusic),
        kurdishValues: textToList(kurdishValues),
        otherLanguages: textToList(otherLanguages),
        newrozCelebration: newrozCelebration.trim(),
        connectionToHomeland: connectionToHomeland.trim(),
      },
      dating: {
        ...currentUser.dating,
        lookingFor,
        relationshipStatus,
        height: height.trim(),
        bodyType: bodyType.trim(),
        religion: religion.trim(),
        loveLanguage: loveLanguage.trim(),
        wantsChildren,
        idealDate: idealDate.trim(),
        greenFlags: textToList(greenFlags),
        dealbreakers: textToList(dealbreakers),
      },
    };

    if (dataSourceMode === "live") {
      try {
        const savedUser = await updateLiveCurrentUserProfile(updates);
        queryClient.setQueryData(queryKeys.profiles.currentUser, savedUser);
        void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.live });
        updateCurrentUser(savedUser);
      } catch {
        showAppAlert("Could not save", "The profile update was not saved. Your edits were not applied.");
        setIsSaving(false);
        return;
      }
    } else {
      const savedUser = { ...currentUser, ...updates };
      try {
        await saveLocalCurrentUser(savedUser);
        queryClient.setQueryData(queryKeys.profiles.localCurrentUser, savedUser);
        updateCurrentUser(savedUser);
      } catch {
        showAppAlert("Could not save", "The profile update was not saved. Your edits are still here.");
        setIsSaving(false);
        return;
      }
    }

    router.replace("/profile");
  }, [name, hasValidAge, parsedAge, bio, aboutMe, occupation, education, location, region, hometown, gender, interests, photos, currentUser, dialect, motherTongueLevel, tribe, traditionalDance, favoriteKurdishFood, favoriteKurdishMusic, kurdishValues, otherLanguages, newrozCelebration, connectionToHomeland, lookingFor, relationshipStatus, height, bodyType, religion, loveLanguage, wantsChildren, idealDate, greenFlags, dealbreakers, dataSourceMode, isSaving, queryClient, updateCurrentUser]);

  if (usingLiveData && (isCurrentUserLoading || isCurrentUserError)) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{
          title: "Edit Profile",
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.foreground,
          headerShadowVisible: false,
          headerTitleStyle: { fontWeight: "700" as const, fontSize: 17 },
        }} />
        <View style={styles.stateContent}>
          <View style={[styles.stateCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            {isCurrentUserLoading ? <ActivityIndicator color={colors.primary} /> : null}
            <Text style={[styles.stateTitle, { color: colors.foreground }]}>
              {isCurrentUserLoading ? "Loading your profile" : "Could not load profile"}
            </Text>
            <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
              {isCurrentUserLoading ? "Waiting for your live account before opening profile edits." : errorMessage ?? "Sign in again before editing your live profile."}
            </Text>
          </View>
        </View>
        <AppBottomNav active="profile" />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        title: "Edit Profile", headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground, headerShadowVisible: false, headerTitleStyle: { fontWeight: "700" as const, fontSize: 17 },
        headerRight: () => (
          <TouchableOpacity
            accessibilityRole="button"
            style={[styles.saveBtn, { backgroundColor: canSave ? colors.primary : colors.border }]}
            onPress={handleSave}
            activeOpacity={!canSave ? 1 : 0.7}
            testID="edit-profile-save"
            accessibilityLabel="Save profile"
            accessibilityState={{ disabled: !canSave, busy: isSaving }}
            aria-disabled={!canSave}
            disabled={!canSave}
          >
            <Text style={[styles.saveBtnText, { color: canSave ? colors.primaryButtonText : colors.mutedForeground }]}>{isSaving ? "Saving..." : "Save"}</Text>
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
          <Text style={[styles.photoHint, { color: colors.mutedForeground }]}>Choose photos from your device, or paste a public image URL. {photos.length}/{MAX_PROFILE_PHOTOS} added.</Text>
          <View style={styles.photosGrid}>
            {photos.map((photo, idx) => (
              <View key={`${photo}-${idx}`} style={styles.photoWrapper}>
                <Image source={{ uri: photo }} style={[styles.photoImg, { backgroundColor: colors.secondary }]} contentFit="cover" />
                <TouchableOpacity testID={`edit-profile-remove-photo-${idx}`} accessibilityRole="button" style={[styles.photoRemove, (photos.length <= 1 || isPhotoEditingDisabled) && styles.photoRemoveDisabled]} activeOpacity={photos.length <= 1 || isPhotoEditingDisabled ? 1 : 0.7} accessibilityLabel={`Remove profile photo ${idx + 1}`} accessibilityState={{ disabled: photos.length <= 1 || isPhotoEditingDisabled, busy: isPhotoEditingDisabled }} aria-disabled={photos.length <= 1 || isPhotoEditingDisabled} onPress={() => removePhoto(photo)} disabled={photos.length <= 1 || isPhotoEditingDisabled}><X size={14} color="#FFFFFF" /></TouchableOpacity>
                {idx === 0 && <View style={[styles.primaryLabel, { backgroundColor: colors.primary + "D9" }]}><Text style={styles.primaryLabelText}>Primary</Text></View>}
              </View>
            ))}
          </View>
          <TouchableOpacity testID="edit-profile-pick-photo" accessibilityRole="button" accessibilityLabel="Choose profile photos from device" accessibilityState={{ disabled: isPickingPhoto || isSaving || photos.length >= MAX_PROFILE_PHOTOS, busy: isPickingPhoto }} aria-disabled={isPickingPhoto || isSaving || photos.length >= MAX_PROFILE_PHOTOS} style={[styles.pickPhotoButton, { backgroundColor: colors.primary }, (isPickingPhoto || isSaving || photos.length >= MAX_PROFILE_PHOTOS) && { opacity: 0.62 }]} activeOpacity={isPickingPhoto || isSaving || photos.length >= MAX_PROFILE_PHOTOS ? 1 : 0.75} onPress={pickProfilePhotos} disabled={isPickingPhoto || isSaving || photos.length >= MAX_PROFILE_PHOTOS}>
            <ImagePlus size={17} color={colors.primaryButtonText} />
            <Text style={[styles.pickPhotoButtonText, { color: colors.primaryButtonText }]}>{isPickingPhoto ? "Opening..." : photos.length >= MAX_PROFILE_PHOTOS ? "Limit reached" : "Choose photos"}</Text>
          </TouchableOpacity>
          <View style={[styles.photoUrlRow, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <TextInput
              testID="edit-profile-photo-url"
              accessibilityLabel="Optional public image URL"
              style={[styles.photoUrlInput, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]}
              value={newPhotoUrl}
              onChangeText={isPhotoEditingDisabled ? () => {} : setNewPhotoUrl}
              placeholder="Optional image URL"
              placeholderTextColor={colors.mutedForeground}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={4000}
              accessibilityState={{ disabled: isPhotoEditingDisabled }}
              aria-disabled={isPhotoEditingDisabled}
              editable={!isPhotoEditingDisabled}
            />
            <TouchableOpacity testID="edit-profile-add-photo" accessibilityRole="button" style={[styles.photoUrlButton, { backgroundColor: isAddPhotoDisabled ? colors.border : colors.primary }]} activeOpacity={isAddPhotoDisabled ? 1 : 0.7} onPress={addPhoto} accessibilityLabel="Add profile photo from URL" accessibilityState={{ disabled: isAddPhotoDisabled, busy: isPhotoEditingDisabled }} aria-disabled={isAddPhotoDisabled} disabled={isAddPhotoDisabled}>
              <Plus size={17} color={isAddPhotoDisabled ? colors.mutedForeground : colors.primaryButtonText} />
              <Text style={[styles.photoUrlButtonText, { color: isAddPhotoDisabled ? colors.mutedForeground : colors.primaryButtonText }]}>Add</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.fieldSection}>
          <Text style={[styles.sectionLabel, { color: colors.foreground }]}>Basic Info</Text>
          <View style={[styles.fieldCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            {[
              { label: "Name", value: name, setter: setName, testID: "edit-profile-name" },
              { label: "Age", value: age, setter: handleAgeChange, maxLength: 3, testID: "edit-profile-age" },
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
                  <TextInput testID={field.testID} accessibilityLabel={field.label} accessibilityState={{ disabled: isSaving, busy: isSaving }} aria-disabled={isSaving} editable={!isSaving} style={[styles.fieldInput, { color: colors.foreground }, field.multiline && styles.fieldInputMultiline, isSaving && styles.disabledControl, WEB_TEXT_INPUT_RESET]} value={field.value} onChangeText={isSaving ? () => {} : field.setter} multiline={field.multiline} maxLength={field.maxLength} keyboardType={field.label === "Age" ? "number-pad" : undefined} placeholderTextColor={colors.mutedForeground} />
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
                  <TouchableOpacity key={option.value} testID={`edit-profile-gender-${option.value}`} accessibilityRole="radio" accessibilityLabel={`Gender ${option.label}`} accessibilityState={{ checked: selected, disabled: isSaving, busy: isSaving }} aria-checked={selected} aria-disabled={isSaving} disabled={isSaving} style={[styles.genderOption, { backgroundColor: selected ? colors.primary + "1F" : colors.secondary, borderColor: selected ? colors.primary + "59" : colors.border }, isSaving && styles.disabledControl]} activeOpacity={isSaving ? 1 : 0.75} onPress={() => setGender(option.value)}>
                    <Text style={[styles.genderText, { color: selected ? colors.primary : colors.mutedForeground }]}>{option.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>

        <View style={styles.fieldSection}>
          <Text style={[styles.sectionLabel, { color: colors.foreground }]}>Kurdish Identity</Text>
          <View style={[styles.fieldCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            {[
              { label: "Dialect", value: dialect, setter: setDialect, testID: "edit-profile-kurdish-dialect" },
              { label: "Tribe / family identity", value: tribe, setter: setTribe, testID: "edit-profile-kurdish-tribe" },
              { label: "Other languages", value: otherLanguages, setter: setOtherLanguages, testID: "edit-profile-other-languages" },
              { label: "Traditional dance", value: traditionalDance, setter: setTraditionalDance, testID: "edit-profile-traditional-dance" },
              { label: "Favorite Kurdish food", value: favoriteKurdishFood, setter: setFavoriteKurdishFood, testID: "edit-profile-kurdish-food" },
              { label: "Favorite Kurdish music", value: favoriteKurdishMusic, setter: setFavoriteKurdishMusic, testID: "edit-profile-kurdish-music" },
              { label: "Kurdish values", value: kurdishValues, setter: setKurdishValues, testID: "edit-profile-kurdish-values" },
              { label: "Newroz celebration", value: newrozCelebration, setter: setNewrozCelebration, multiline: true, maxLength: 400, testID: "edit-profile-newroz" },
              { label: "Connection to homeland", value: connectionToHomeland, setter: setConnectionToHomeland, multiline: true, maxLength: 500, testID: "edit-profile-homeland" },
            ].map((field, idx, arr) => (
              <View key={field.label}>
                <View style={styles.field}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{field.label}</Text>
                  <TextInput testID={field.testID} accessibilityLabel={field.label} accessibilityState={{ disabled: isSaving, busy: isSaving }} aria-disabled={isSaving} editable={!isSaving} style={[styles.fieldInput, { color: colors.foreground }, field.multiline && styles.fieldInputMultiline, isSaving && styles.disabledControl, WEB_TEXT_INPUT_RESET]} value={field.value} onChangeText={isSaving ? () => {} : field.setter} multiline={field.multiline} maxLength={field.maxLength ?? 240} placeholderTextColor={colors.mutedForeground} />
                  {field.maxLength ? <Text style={[styles.charHint, { color: colors.mutedForeground }]}>{field.value.length}/{field.maxLength}</Text> : null}
                </View>
                {idx < arr.length - 1 && <View style={[styles.fieldDivider, { backgroundColor: colors.border }]} />}
              </View>
            ))}
          </View>
          <View style={[styles.genderCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Kurdish level</Text>
            <View style={styles.genderRow}>
              {TONGUE_OPTIONS.map((option) => {
                const selected = option.value === motherTongueLevel;
                return (
                  <TouchableOpacity key={option.value} testID={`edit-profile-kurdish-level-${option.value}`} accessibilityRole="radio" accessibilityLabel={`Kurdish level ${option.label}`} accessibilityState={{ checked: selected, disabled: isSaving, busy: isSaving }} aria-checked={selected} aria-disabled={isSaving} disabled={isSaving} style={[styles.genderOption, { backgroundColor: selected ? colors.primary + "1F" : colors.secondary, borderColor: selected ? colors.primary + "59" : colors.border }, isSaving && styles.disabledControl]} activeOpacity={isSaving ? 1 : 0.75} onPress={() => setMotherTongueLevel(option.value)}>
                    <Text style={[styles.genderText, { color: selected ? colors.primary : colors.mutedForeground }]}>{option.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>

        <View style={styles.fieldSection}>
          <Text style={[styles.sectionLabel, { color: colors.foreground }]}>Dating Profile</Text>
          <View style={[styles.genderCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Looking for</Text>
            <View style={styles.genderRow}>
              {LOOKING_FOR_OPTIONS.map((option) => {
                const selected = option.value === lookingFor;
                return (
                  <TouchableOpacity key={option.value} testID={`edit-profile-looking-for-${option.value}`} accessibilityRole="radio" accessibilityLabel={`Looking for ${option.label}`} accessibilityState={{ checked: selected, disabled: isSaving, busy: isSaving }} aria-checked={selected} aria-disabled={isSaving} disabled={isSaving} style={[styles.genderOption, { backgroundColor: selected ? colors.primary + "1F" : colors.secondary, borderColor: selected ? colors.primary + "59" : colors.border }, isSaving && styles.disabledControl]} activeOpacity={isSaving ? 1 : 0.75} onPress={() => setLookingFor(option.value)}>
                    <Text style={[styles.genderText, { color: selected ? colors.primary : colors.mutedForeground }]}>{option.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          <View style={[styles.genderCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Relationship status</Text>
            <View style={styles.genderRow}>
              {RELATIONSHIP_OPTIONS.map((option) => {
                const selected = option.value === relationshipStatus;
                return (
                  <TouchableOpacity key={option.value} testID={`edit-profile-relationship-${option.value}`} accessibilityRole="radio" accessibilityLabel={`Relationship status ${option.label}`} accessibilityState={{ checked: selected, disabled: isSaving, busy: isSaving }} aria-checked={selected} aria-disabled={isSaving} disabled={isSaving} style={[styles.genderOption, { backgroundColor: selected ? colors.primary + "1F" : colors.secondary, borderColor: selected ? colors.primary + "59" : colors.border }, isSaving && styles.disabledControl]} activeOpacity={isSaving ? 1 : 0.75} onPress={() => setRelationshipStatus(option.value)}>
                    <Text style={[styles.genderText, { color: selected ? colors.primary : colors.mutedForeground }]}>{option.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          <View style={[styles.genderCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Children</Text>
            <View style={styles.genderRow}>
              {CHILDREN_OPTIONS.map((option) => {
                const selected = option.value === wantsChildren;
                return (
                  <TouchableOpacity key={option.value} testID={`edit-profile-children-${option.value}`} accessibilityRole="radio" accessibilityLabel={`Children ${option.label}`} accessibilityState={{ checked: selected, disabled: isSaving, busy: isSaving }} aria-checked={selected} aria-disabled={isSaving} disabled={isSaving} style={[styles.genderOption, { backgroundColor: selected ? colors.primary + "1F" : colors.secondary, borderColor: selected ? colors.primary + "59" : colors.border }, isSaving && styles.disabledControl]} activeOpacity={isSaving ? 1 : 0.75} onPress={() => setWantsChildren(option.value)}>
                    <Text style={[styles.genderText, { color: selected ? colors.primary : colors.mutedForeground }]}>{option.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          <View style={[styles.fieldCard, { backgroundColor: colors.card, borderColor: colors.cardBorder, marginTop: 12 }]}>
            {[
              { label: "Height", value: height, setter: setHeight, testID: "edit-profile-height" },
              { label: "Body type", value: bodyType, setter: setBodyType, testID: "edit-profile-body-type" },
              { label: "Religion", value: religion, setter: setReligion, testID: "edit-profile-religion" },
              { label: "Love language", value: loveLanguage, setter: setLoveLanguage, testID: "edit-profile-love-language" },
              { label: "Ideal date", value: idealDate, setter: setIdealDate, multiline: true, maxLength: 500, testID: "edit-profile-ideal-date" },
              { label: "Green flags", value: greenFlags, setter: setGreenFlags, testID: "edit-profile-green-flags" },
              { label: "Dealbreakers", value: dealbreakers, setter: setDealbreakers, testID: "edit-profile-dealbreakers" },
            ].map((field, idx, arr) => (
              <View key={field.label}>
                <View style={styles.field}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{field.label}</Text>
                  <TextInput testID={field.testID} accessibilityLabel={field.label} accessibilityState={{ disabled: isSaving, busy: isSaving }} aria-disabled={isSaving} editable={!isSaving} style={[styles.fieldInput, { color: colors.foreground }, field.multiline && styles.fieldInputMultiline, isSaving && styles.disabledControl, WEB_TEXT_INPUT_RESET]} value={field.value} onChangeText={isSaving ? () => {} : field.setter} multiline={field.multiline} maxLength={field.maxLength ?? 240} placeholderTextColor={colors.mutedForeground} />
                  {field.maxLength ? <Text style={[styles.charHint, { color: colors.mutedForeground }]}>{field.value.length}/{field.maxLength}</Text> : null}
                </View>
                {idx < arr.length - 1 && <View style={[styles.fieldDivider, { backgroundColor: colors.border }]} />}
              </View>
            ))}
          </View>
        </View>

        <View style={styles.interestsSection}>
          <Text style={[styles.sectionLabel, { color: colors.foreground }]}>Interests</Text>
          <Text style={[styles.interestsHint, { color: interests.length >= 3 ? colors.mutedForeground : colors.warning }]}>Select at least 3 interests ({interests.length}/3)</Text>
          <View style={styles.interestsGrid}>
            {ALL_INTERESTS.map((interest) => {
              const selected = interests.includes(interest);
              return (
                <TouchableOpacity key={interest} testID={`edit-profile-interest-${normalizeTestIdValue(interest)}`} accessibilityRole="checkbox" accessibilityLabel={`Toggle interest ${interest}`} accessibilityState={{ checked: selected, disabled: isSaving, busy: isSaving }} aria-checked={selected} aria-disabled={isSaving} disabled={isSaving} style={[styles.interestChip, { backgroundColor: colors.card, borderColor: colors.cardBorder }, selected && { backgroundColor: colors.primary + "1F", borderColor: colors.primary + "59" }, isSaving && styles.disabledControl]} onPress={() => toggleInterest(interest)} activeOpacity={isSaving ? 1 : 0.7}>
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
  stateContent: { flex: 1, justifyContent: "center", paddingHorizontal: 18 },
  stateCard: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, padding: 18, alignItems: "center", gap: 10 },
  stateTitle: { fontSize: 17, fontWeight: "800" as const, textAlign: "center" as const },
  stateText: { fontSize: 13, lineHeight: 19, textAlign: "center" as const },
  brandRow: { alignItems: "center", paddingTop: 8, paddingBottom: 8 },
  requirementsCard: { marginHorizontal: 16, marginTop: 4, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10 },
  requirementsTitle: { fontSize: 13, fontWeight: "800" as const },
  requirementsText: { fontSize: 12, lineHeight: 17, marginTop: 3 },
  saveBtn: { minHeight: 44, justifyContent: "center", paddingHorizontal: 20, paddingVertical: 10, borderRadius: 22 },
  saveBtnText: { fontSize: 14, fontWeight: "700" as const },
  photosSection: { paddingHorizontal: 16, paddingTop: 12 },
  sectionLabel: { fontSize: 16, fontWeight: "700" as const, marginBottom: 10 },
  photoHint: { fontSize: 12, lineHeight: 17, marginTop: -6, marginBottom: 12 },
  photosGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  photoWrapper: { width: 100, height: 130, borderRadius: 14, overflow: "hidden", position: "relative" },
  photoImg: { width: "100%", height: "100%" },
  photoRemove: { position: "absolute", top: 6, right: 6, width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(239,68,68,0.85)", justifyContent: "center", alignItems: "center" },
  photoRemoveDisabled: { opacity: 0.35 },
  primaryLabel: { position: "absolute", bottom: 6, left: 6, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  primaryLabelText: { color: "#FFFFFF", fontSize: 9, fontWeight: "700" as const },
  pickPhotoButton: { minHeight: 44, borderRadius: 22, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, marginTop: 12 },
  pickPhotoButtonText: { fontSize: 13, fontWeight: "800" as const },
  photoUrlRow: { minHeight: 50, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12, paddingHorizontal: 12, paddingVertical: 8 },
  photoUrlInput: { flex: 1, minHeight: 44, fontSize: 14, fontWeight: "600" as const },
  photoUrlButton: { minHeight: 44, borderRadius: 22, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  photoUrlButtonText: { fontSize: 13, fontWeight: "800" as const },
  disabledControl: { opacity: 0.58 },
  fieldSection: { paddingHorizontal: 16, paddingTop: 22 },
  fieldCard: { borderRadius: 16, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth },
  genderCard: { marginTop: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 16 },
  genderRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  genderOption: { flexGrow: 1, minHeight: 44, borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 10, alignItems: "center", justifyContent: "center" },
  genderText: { fontSize: 13, fontWeight: "800" as const },
  field: { paddingHorizontal: 16, paddingVertical: 12 },
  fieldDivider: { height: StyleSheet.hairlineWidth },
  fieldLabel: { fontSize: 12, fontWeight: "600" as const, marginBottom: 6, textTransform: "uppercase" as const, letterSpacing: 0.5 },
  fieldInput: { minHeight: 44, fontSize: 15, padding: 0 },
  fieldInputMultiline: { minHeight: 60, textAlignVertical: "top" },
  charHint: { fontSize: 11, marginTop: 4, alignSelf: "flex-end" },
  interestsSection: { paddingHorizontal: 16, paddingTop: 22 },
  interestsHint: { fontSize: 12, marginBottom: 12, marginTop: -8 },
  interestsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  interestChip: { minHeight: 44, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, borderWidth: 1, justifyContent: "center" },
  interestChipText: { fontSize: 13, fontWeight: "500" as const },
  bottomSpacer: { height: 90 },
});
