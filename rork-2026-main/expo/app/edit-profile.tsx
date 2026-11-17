import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { View, StyleSheet, ScrollView, Platform, useWindowDimensions, type ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedActivityIndicator as ActivityIndicator } from "@/components/LocalizedText";
import { Stack, router } from "expo-router";
import { Image } from "expo-image";
import { Camera, ChevronDown, Heart, ImagePlus, Languages, RefreshCcw, Save, Shield, Sparkles, Star, Trash2, UserRound, UserRoundX, X } from "lucide-react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import HeaderBackButton from "@/components/HeaderBackButton";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { ChoiceGrid, DropdownChoicePicker } from "@/components/ProfileChoiceControls";
import { useAppAccess } from "@/contexts/AppAccessContext";
import type { DatingInfo, KurdishCultureInfo, UserProfile } from "@/types/domain";
import { fetchLiveProfileOptionGroups, profileInterestGroupsFromMasterData, profileOptionsForGroup } from "@/lib/api/profileOptions";
import { fetchLiveCurrentUser, updateLiveCurrentUserProfile } from "@/lib/api/profiles";
import type { LiveUserPreference } from "@/lib/api/settings";
import { updateLiveProfileVisibility } from "@/lib/api/profileVisibility";
import { queryKeys } from "@/lib/api/queryKeys";
import { confirmAppAction, showAppAlert } from "@/lib/ui/alerts";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { saveLocalCurrentUser } from "@/lib/profiles/localCurrentUser";
import { pickImageUris } from "@/lib/media/imagePicker";
import { createPickedImageLease } from "@/lib/media/pickedImageLease";
import { usePickedImageDraft } from "@/lib/media/usePickedImageDraft";
import { uploadImageReferences } from "@/lib/media/uploadMedia";
import { createProfilePhotoRetryState, replaceSupabaseProfilePhotos } from "@/lib/supabase/profilePhotos";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { updateLocalUserPreferences } from "@/lib/settings/localPreferences";
import { useSettingsAccount, type SettingsAccount } from "@/lib/settings/useSettingsAccount";
import { editProfileDraftKey, getEditablePhotos, getEditProfileDraft, renewEditableProfilePhoto } from "@/lib/profile/editProfileDraft";
import { loadCurrentProfile } from "@/lib/profiles/currentProfileLoad";
import { useUnsavedChanges } from "@/lib/ui/useUnsavedChanges";
import { BODY_TYPE_OPTIONS, EDUCATION_OPTIONS, HOMELAND_CONNECTION_OPTIONS, KURDISH_DANCE_OPTIONS, KURDISH_DIALECT_OPTIONS, KURDISH_HOMETOWN_OPTIONS, KURDISH_MUSIC_OPTIONS, KURDISH_REGION_OPTIONS, KURDISH_TRIBE_OPTIONS, LANGUAGE_OPTIONS, LOVE_LANGUAGE_OPTIONS, OCCUPATION_OPTIONS, PROFILE_INTEREST_GROUPS, RELIGION_OPTIONS } from "@/lib/profile/profileOptions";

const MAX_PROFILE_PHOTOS = 6;

function EditableProfilePhoto({ uri, account, backgroundColor }: { uri: string; account: SettingsAccount; backgroundColor: string }) {
  const [previewUri, setPreviewUri] = useState(uri);
  const attempted = useRef(false);
  const active = useRef(true);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      controller.current?.abort();
    };
  }, []);
  const renewPreview = useCallback(() => {
    if (attempted.current || account.mode !== "live" || !active.current || !account.isCurrent()) return;
    attempted.current = true;
    const request = new AbortController();
    controller.current = request;
    const isCurrent = () => active.current && !request.signal.aborted && account.isCurrent();
    void renewEditableProfilePhoto(uri, account.userId, isCurrent,
      () => loadCurrentProfile(fetchLiveCurrentUser, request.signal)).then((freshUri) => {
      if (freshUri && isCurrent()) setPreviewUri(freshUri);
    }).catch(() => {
      // A failed renewal never replaces the draft or starts an automatic loop.
    });
  }, [account, uri]);
  return <Image source={{ uri: previewUri }} onError={renewPreview} style={[styles.photoImg, { backgroundColor }]} contentFit="cover" />;
}

function EditProfileHeaderTitle({ children, tintColor }: { children: string; tintColor?: ColorValue }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Native custom titles need an explicit limit to leave both 48-point actions clear.
  const maxWidth = Math.max(1, width - insets.left - insets.right - 160);
  return (
    <Text
      testID="edit-profile-header-title"
      accessibilityRole="header"
      accessibilityLabel={children}
      numberOfLines={1}
      ellipsizeMode="tail"
      style={{ maxWidth, color: tintColor ?? colors.foreground, fontSize: 17, fontWeight: "700" }}
    >
      {children}
    </Text>
  );
}

type EditProfileSectionKey = "photos" | "about" | "kurdish" | "dating" | "interests" | "account";
type EditProfileSectionProps = {
  title: string;
  description: string;
  expanded: boolean;
  icon: React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
  onToggle: () => void;
  testID: string;
  children: React.ReactNode;
};

function EditProfileSection({ title, description, expanded, icon: SectionIcon, onToggle, testID, children }: EditProfileSectionProps) {
  const { colors } = useTheme();
  const { t } = useLanguage();

  return (
    <View style={[styles.section, { borderBottomColor: colors.border }]}>
      <TouchableOpacity
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${t(title)}. ${t(description)}`}
        accessibilityState={{ expanded }}
        style={styles.sectionToggle}
        onPress={onToggle}
        activeOpacity={0.72}
      >
        <View style={[styles.sectionIcon, { backgroundColor: colors.primary + "12" }]}>
          <SectionIcon size={18} strokeWidth={1.8} color={colors.primary} />
        </View>
        <View style={styles.sectionHeading}>
          <Text style={[styles.sectionLabel, { color: colors.foreground }]}>{title}</Text>
          <Text style={[styles.sectionDescription, { color: colors.mutedForeground }]}>{description}</Text>
        </View>
        <ChevronDown size={18} strokeWidth={1.8} color={colors.mutedForeground} style={expanded ? styles.sectionChevronExpanded : undefined} />
      </TouchableOpacity>
      {expanded ? <View style={styles.sectionBody}>{children}</View> : null}
    </View>
  );
}

type ProfileActionRowProps = {
  title: string;
  description: string;
  icon: React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
  onPress: () => void;
  testID: string;
  disabled?: boolean;
  destructive?: boolean;
};

function ProfileActionRow({ title, description, icon: ActionIcon, onPress, testID, disabled = false, destructive = false }: ProfileActionRowProps) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const actionColor = destructive ? colors.destructive : colors.primary;

  return (
    <TouchableOpacity
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${t(title)}. ${t(description)}`}
      accessibilityState={{ disabled }}
      aria-disabled={disabled}
      disabled={disabled}
      style={[styles.profileAction, { borderColor: colors.border }, disabled && styles.disabledControl]}
      onPress={onPress}
      activeOpacity={disabled ? 1 : 0.72}
    >
      <View style={[styles.profileActionIcon, { backgroundColor: actionColor + "12" }]}>
        <ActionIcon size={17} strokeWidth={1.8} color={actionColor} />
      </View>
      <View style={styles.profileActionCopy}>
        <Text style={[styles.profileActionTitle, { color: destructive ? colors.destructive : colors.foreground }]}>{title}</Text>
        <Text style={[styles.profileActionDescription, { color: colors.mutedForeground }]}>{description}</Text>
      </View>
      <ChevronDown size={16} strokeWidth={1.8} color={colors.mutedForeground} style={styles.profileActionArrow} />
    </TouchableOpacity>
  );
}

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
const normalizeTestIdValue = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const listToText = (items: string[] | undefined) => (items ?? []).join(", ");
const textToList = (value: string) => Array.from(new Set(value.split(",").map((item) => item.trim()).filter(Boolean)));
const getEditableProfileSyncKey = (user: UserProfile) => editProfileDraftKey(getEditProfileDraft(user));

export default function EditProfileScreen() {
  const { currentUser, isCurrentUserError, errorMessage } = useAppData();
  const { dataSourceMode, authUserId, hasLiveAuthSession } = useAppAccess();
  if (dataSourceMode === "live" && (!hasLiveAuthSession || authUserId !== currentUser.id)) {
    return <LiveCurrentUserState
      activeTab="profile"
      showBottomNav={false}
      isError={hasLiveAuthSession && isCurrentUserError}
      errorMessage={hasLiveAuthSession ? errorMessage : null}
    />;
  }
  // A new account gets a new editor, with no previous photos, drafts or dialogs.
  return <EditProfileForm key={`${dataSourceMode}:${authUserId}:${hasLiveAuthSession}:${currentUser.id}`} />;
}

function EditProfileForm() {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const account = useSettingsAccount(currentUser.id, dataSourceMode);
  const photoRetryState = useMemo(() => createProfilePhotoRetryState(account.userId), [account]);
  const isDemoMode = dataSourceMode === "local";
  const pendingAction = useRef(false);
  const queryClient = useQueryClient();
  const profileOptionGroupsQuery = useQuery({
    queryKey: queryKeys.profileOptions.groups,
    queryFn: fetchLiveProfileOptionGroups,
    initialData: [],
  });
  const profileOptionGroups = profileOptionGroupsQuery.data;
  const occupationOptions = useMemo(() => profileOptionsForGroup(profileOptionGroups, "occupation", OCCUPATION_OPTIONS), [profileOptionGroups]);
  const educationOptions = useMemo(() => profileOptionsForGroup(profileOptionGroups, "education", EDUCATION_OPTIONS), [profileOptionGroups]);
  const dialectOptions = useMemo(() => profileOptionsForGroup(profileOptionGroups, "dialect", KURDISH_DIALECT_OPTIONS), [profileOptionGroups]);
  const tribeOptions = useMemo(() => profileOptionsForGroup(profileOptionGroups, "tribe", KURDISH_TRIBE_OPTIONS), [profileOptionGroups]);
  const languageOptions = useMemo(() => profileOptionsForGroup(profileOptionGroups, "language", LANGUAGE_OPTIONS), [profileOptionGroups]);
  const kurdishDanceOptions = useMemo(() => profileOptionsForGroup(profileOptionGroups, "kurdish_dance", KURDISH_DANCE_OPTIONS), [profileOptionGroups]);
  const kurdishMusicOptions = useMemo(() => profileOptionsForGroup(profileOptionGroups, "kurdish_music", KURDISH_MUSIC_OPTIONS), [profileOptionGroups]);
  const homelandConnectionOptions = useMemo(() => profileOptionsForGroup(profileOptionGroups, "homeland_connection", HOMELAND_CONNECTION_OPTIONS), [profileOptionGroups]);
  const lookingForOptions = useMemo(() => profileOptionsForGroup(profileOptionGroups, "looking_for", LOOKING_FOR_OPTIONS, "value"), [profileOptionGroups]);
  const relationshipOptions = useMemo(() => profileOptionsForGroup(profileOptionGroups, "relationship_status", RELATIONSHIP_OPTIONS, "value"), [profileOptionGroups]);
  const tongueOptions = useMemo(() => profileOptionsForGroup(profileOptionGroups, "mother_tongue_level", TONGUE_OPTIONS, "value"), [profileOptionGroups]);
  const bodyTypeOptions = useMemo(() => profileOptionsForGroup(profileOptionGroups, "body_type", BODY_TYPE_OPTIONS), [profileOptionGroups]);
  const religionOptions = useMemo(() => profileOptionsForGroup(profileOptionGroups, "religion", RELIGION_OPTIONS), [profileOptionGroups]);
  const childrenOptions = useMemo(() => profileOptionsForGroup(profileOptionGroups, "wants_children", CHILDREN_OPTIONS, "value"), [profileOptionGroups]);
  const loveLanguageOptions = useMemo(() => profileOptionsForGroup(profileOptionGroups, "love_language", LOVE_LANGUAGE_OPTIONS), [profileOptionGroups]);
  const profileInterestGroups = useMemo(() => profileInterestGroupsFromMasterData(profileOptionGroups, PROFILE_INTEREST_GROUPS), [profileOptionGroups]);
  const syncedUserKeyRef = useRef(getEditableProfileSyncKey(currentUser));
  const [savedDraftKey, setSavedDraftKey] = useState(syncedUserKeyRef.current);
  const [bio, setBio] = useState(currentUser.bio);
  const [aboutMe, setAboutMe] = useState(currentUser.aboutMe ?? "");
  const [occupation, setOccupation] = useState(currentUser.occupation);
  const [education, setEducation] = useState(currentUser.education);
  const [region, setRegion] = useState(currentUser.region);
  const [hometown, setHometown] = useState(currentUser.hometown ?? "");
  const [interests, setInterests] = useState<string[]>(currentUser.interests);
  const [dialect, setDialect] = useState(currentUser.kurdishCulture.dialect);
  const [motherTongueLevel, setMotherTongueLevel] = useState<KurdishCultureInfo["motherTongueLevel"] | "">(currentUser.kurdishCulture.motherTongueLevel);
  const [tribe, setTribe] = useState(currentUser.kurdishCulture.tribe ?? "");
  const [traditionalDance, setTraditionalDance] = useState(listToText(currentUser.kurdishCulture.traditionalDance));
  const [favoriteKurdishMusic, setFavoriteKurdishMusic] = useState(listToText(currentUser.kurdishCulture.favoriteKurdishMusic));
  const [kurdishValues, setKurdishValues] = useState(listToText(currentUser.kurdishCulture.kurdishValues));
  const [otherLanguages, setOtherLanguages] = useState(listToText(currentUser.kurdishCulture.otherLanguages));
  const [newrozCelebration, setNewrozCelebration] = useState(currentUser.kurdishCulture.newrozCelebration ?? "");
  const [connectionToHomeland, setConnectionToHomeland] = useState(currentUser.kurdishCulture.connectionToHomeland ?? "");
  const [lookingFor, setLookingFor] = useState<DatingInfo["lookingFor"] | "">(currentUser.dating.lookingFor);
  const [relationshipStatus, setRelationshipStatus] = useState<DatingInfo["relationshipStatus"] | "">(currentUser.dating.relationshipStatus);
  const [height, setHeight] = useState(currentUser.dating.height ?? "");
  const [bodyType, setBodyType] = useState(currentUser.dating.bodyType ?? "");
  const [religion, setReligion] = useState(currentUser.dating.religion);
  const [loveLanguage, setLoveLanguage] = useState(currentUser.dating.loveLanguage);
  const [wantsChildren, setWantsChildren] = useState<DatingInfo["wantsChildren"] | "">(currentUser.dating.wantsChildren);
  const [idealDate, setIdealDate] = useState(currentUser.dating.idealDate ?? "");
  const [greenFlags, setGreenFlags] = useState(listToText(currentUser.dating.greenFlags));
  const [dealbreakers, setDealbreakers] = useState(listToText(currentUser.dating.dealbreakers));
  const [photos, setPhotos] = useState<string[]>(() => getEditablePhotos(currentUser));
  const profileImages = usePickedImageDraft(photos, account);
  const [isPickingPhoto, setIsPickingPhoto] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isProfileVisibilitySaving, setIsProfileVisibilitySaving] = useState(false);
  const [accountNotice, setAccountNotice] = useState("");
  const [expandedSection, setExpandedSection] = useState<EditProfileSectionKey | null>("photos");
  const draftKey = editProfileDraftKey({
    bio, aboutMe, occupation, education, region, hometown, interests, dialect, motherTongueLevel, tribe,
    traditionalDance, favoriteKurdishMusic, kurdishValues, otherLanguages, newrozCelebration, connectionToHomeland,
    lookingFor, relationshipStatus, height, bodyType, religion, loveLanguage, wantsChildren, idealDate,
    greenFlags, dealbreakers, photos,
  });
  const isDirty = draftKey !== savedDraftKey;
  const { requestLeave, allowSavedExit } = useUnsavedChanges(
    isDirty, isSaving || isProfileVisibilitySaving || isPickingPhoto, account.isCurrent,
  );
  const activeInterestValues = useMemo(
    () => new Set(profileInterestGroups.flatMap((group) => group.options.map((option) => option.value))),
    [profileInterestGroups],
  );
  const activeInterests = useMemo(
    () => interests.filter((interest) => activeInterestValues.has(interest)),
    [activeInterestValues, interests],
  );
  const canSave = bio.trim().length >= 12
    && aboutMe.trim().length >= 24
    && activeInterests.length >= 3
    && photos.length > 0
    && Boolean(motherTongueLevel)
    && Boolean(lookingFor)
    && Boolean(relationshipStatus)
    && Boolean(wantsChildren)
    && !isPickingPhoto
    && !isProfileVisibilitySaving
    && !isSaving;
  const saveIssues = [
    bio.trim().length < 12 ? "Short bio must be at least 12 characters" : null,
    aboutMe.trim().length < 24 ? "About me must be at least 24 characters" : null,
    activeInterests.length < 3 ? "Select at least 3 interests" : null,
    photos.length === 0 ? "Add at least one profile photo" : null,
    !motherTongueLevel ? "Choose your Kurdish level" : null,
    !lookingFor ? "Choose what you are looking for" : null,
    !relationshipStatus ? "Choose your relationship status" : null,
    !wantsChildren ? "Choose your preference about children" : null,
  ].filter((item): item is string => Boolean(item));
  const isPhotoEditingDisabled = isPickingPhoto || isSaving;
  const toggleSection = useCallback((section: EditProfileSectionKey) => {
    setExpandedSection((current) => current === section ? null : section);
  }, []);
  const isProfileDeactivated = currentUser.profileVisibility === "none";

  useEffect(() => {
    const currentUserKey = getEditableProfileSyncKey(currentUser);
    if (syncedUserKeyRef.current === currentUserKey || isDirty || pendingAction.current) {
      return;
    }

    syncedUserKeyRef.current = currentUserKey;
    setSavedDraftKey(currentUserKey);
    setBio(currentUser.bio);
    setAboutMe(currentUser.aboutMe ?? "");
    setOccupation(currentUser.occupation);
    setEducation(currentUser.education);
    setRegion(currentUser.region);
    setHometown(currentUser.hometown ?? "");
    setInterests(currentUser.interests);
    setDialect(currentUser.kurdishCulture.dialect);
    setMotherTongueLevel(currentUser.kurdishCulture.motherTongueLevel);
    setTribe(currentUser.kurdishCulture.tribe ?? "");
    setTraditionalDance(listToText(currentUser.kurdishCulture.traditionalDance));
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
    setIsPickingPhoto(false);
    setIsSaving(false);
  }, [currentUser, isDirty]);

  const toggleInterest = useCallback((interest: string) => {
    if (isSaving) return;
    setInterests((prev) => prev.includes(interest) ? prev.filter((i) => i !== interest) : [...prev, interest]);
  }, [isSaving]);
  const toggleOccupation = useCallback((option: string) => {
    if (isSaving) return;
    setOccupation((current) => {
      const currentValues = textToList(current);
      const nextValues = currentValues.includes(option) ? currentValues.filter((item) => item !== option) : [...currentValues, option];
      return listToText(nextValues);
    });
  }, [isSaving]);
  const toggleDelimitedChoice = useCallback((setter: React.Dispatch<React.SetStateAction<string>>, option: string) => {
    if (isSaving) return;
    setter((current) => {
      const currentValues = textToList(current);
      const nextValues = currentValues.includes(option) ? currentValues.filter((item) => item !== option) : [...currentValues, option];
      return listToText(nextValues);
    });
  }, [isSaving]);
  const makePrimaryPhoto = useCallback((photo: string) => {
    if (pendingAction.current || isPhotoEditingDisabled || !account.isCurrent()) return;
    setPhotos((prev) => {
      if (!account.isCurrent() || prev[0] === photo || !prev.includes(photo)) return prev;
      return [photo, ...prev.filter((item) => item !== photo)];
    });
  }, [account, isPhotoEditingDisabled]);

  const removePhoto = useCallback((photo: string) => {
    if (isPhotoEditingDisabled) {
      return;
    }
    setPhotos((prev) => prev.length <= 1 ? prev : prev.filter((item) => item !== photo));
  }, [isPhotoEditingDisabled]);
  const pickProfilePhotos = useCallback(async () => {
    if (pendingAction.current || !account.isCurrent()) {
      return;
    }
    const remainingSlots = MAX_PROFILE_PHOTOS - photos.length;
    if (remainingSlots <= 0) {
      showAppAlert("Photo limit reached", `You can add up to ${MAX_PROFILE_PHOTOS} profile photos.`);
      return;
    }

    pendingAction.current = true;
    setIsPickingPhoto(true);
    const imageLease = createPickedImageLease();
    try {
      const pickedUris = await pickImageUris({
        lease: imageLease,
        isCurrent: account.isCurrent,
        allowsMultipleSelection: true,
        errorMessage: "Could not open your photo library. Check the browser or device photo permission and try again.",
        errorTitle: "Could not choose photo",
        permissionMessage: "Allow photo access to choose profile photos from your device.",
        selectionLimit: remainingSlots,
      });
      if (!account.isCurrent() || pickedUris.length === 0) {
        return;
      }
      if (!profileImages.hold(imageLease, pickedUris)) return;

      setPhotos((prev) => {
        const next = [...prev];
        pickedUris.forEach((uri) => {
          if (next.length < MAX_PROFILE_PHOTOS && !next.includes(uri)) {
            next.push(uri);
          }
        });
        return next;
      });
    } finally {
      imageLease.release();
      pendingAction.current = false;
      if (account.isCurrent()) setIsPickingPhoto(false);
    }
  }, [account, photos.length, profileImages]);
  const startProfileOver = useCallback(() => {
    if (pendingAction.current || !account.isCurrent()) return;
    confirmAppAction(
      "Start profile over?",
      "This clears the editable profile draft on this screen, including photos, bios, interests, Kurdish details, and dating answers. Your name, birthday, gender, account, matches, messages, posts, and services stay unchanged. Nothing is saved until you complete the profile and press Save.",
      "Start Over",
      () => {
        if (pendingAction.current || !account.isCurrent()) return;
        setBio("");
        setAboutMe("");
        setOccupation("");
        setEducation("");
        setRegion("");
        setHometown("");
        setInterests([]);
        setDialect("");
        setMotherTongueLevel("");
        setTribe("");
        setTraditionalDance("");
        setFavoriteKurdishMusic("");
        setKurdishValues("");
        setOtherLanguages("");
        setNewrozCelebration("");
        setConnectionToHomeland("");
        setLookingFor("");
        setRelationshipStatus("");
        setHeight("");
        setBodyType("");
        setReligion("");
        setLoveLanguage("");
        setWantsChildren("");
        setIdealDate("");
        setGreenFlags("");
        setDealbreakers("");
        setPhotos([]);
        setAccountNotice("Editable fields cleared. Complete the profile and press Save to replace the current version.");
        setExpandedSection("photos");
      },
    );
  }, [account]);
  const changeProfileActivation = useCallback(async (nextVisibility: "everyone" | "none") => {
    if (pendingAction.current || !account.isCurrent()) {
      return;
    }

    pendingAction.current = true;
    setIsProfileVisibilitySaving(true);
    setAccountNotice("");
    try {
      const profileVisibility = dataSourceMode === "live"
        ? await updateLiveProfileVisibility(account.userId, nextVisibility, account.isCurrent)
        : (await updateLocalUserPreferences({ profileVisibility: nextVisibility }, account.userId)).profileVisibility;
      if (!account.isCurrent()) return;
      if (dataSourceMode === "local") await saveLocalCurrentUser({ ...currentUser, profileVisibility }, account.isCurrent);
      if (!account.isCurrent()) return;
      queryClient.setQueryData<LiveUserPreference>(queryKeys.settings.preferences(account.userId, dataSourceMode), (previous) => previous?.userId === account.userId
        ? { ...previous, profileVisibility }
        : previous);
      queryClient.setQueryData<UserProfile>(dataSourceMode === "live" ? queryKeys.profiles.currentUser : queryKeys.profiles.localCurrentUser, (previous) => previous?.id === account.userId
        ? { ...previous, profileVisibility }
        : previous);
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.preferences(account.userId, dataSourceMode) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.live });
      setAccountNotice(nextVisibility === "none"
        ? "Profile deactivated. You are hidden from public profiles and discovery until you reactivate it."
        : "Profile reactivated. You can be shown in public profiles and discovery again.");
    } catch {
      if (account.isCurrent()) setAccountNotice(nextVisibility === "none" ? "Could not deactivate profile. Try again." : "Could not reactivate profile. Try again.");
    } finally {
      pendingAction.current = false;
      if (account.isCurrent()) setIsProfileVisibilitySaving(false);
    }
  }, [account, currentUser, dataSourceMode, queryClient]);
  const toggleProfileActivation = useCallback(() => {
    if (isProfileDeactivated) {
      void changeProfileActivation("everyone");
      return;
    }

    confirmAppAction(
      "Deactivate profile?",
      "Your account and data remain. Your profile will be hidden from public profiles and discovery until you reactivate it. Existing conversations are not deleted.",
      "Deactivate",
      () => { void changeProfileActivation("none"); },
    );
  }, [changeProfileActivation, isProfileDeactivated]);
  const handleSave = useCallback(async () => {
    if (pendingAction.current || !account.isCurrent() || !canSave) return;
    if (activeInterests.length < 3) { showAppAlert("Add interests", "Select at least 3 interests before saving your profile."); return; }
    if (photos.length === 0) { showAppAlert("Add a photo", "Add at least one profile photo before saving."); return; }
    if (!motherTongueLevel || !lookingFor || !relationshipStatus || !wantsChildren) { showAppAlert("Complete your profile", "Choose your Kurdish level, relationship goal, relationship status, and preference about children before saving."); return; }

    pendingAction.current = true;
    setIsSaving(true);
    const uniquePhotos = Array.from(new Set(photos.map((photo) => photo.trim()).filter(Boolean)));
    const imageReader = profileImages.retain(uniquePhotos);
    try {
      let profilePhotos = uniquePhotos;
      if (dataSourceMode === "live") {
        try {
          profilePhotos = isSupabaseAuthEnabled()
            ? await replaceSupabaseProfilePhotos(currentUser.id, uniquePhotos, undefined, (retryPhotos) => {
                if (account.isCurrent()) setPhotos(retryPhotos);
              }, photoRetryState)
            : await uploadImageReferences(uniquePhotos);
          if (!account.isCurrent()) return;
          setPhotos(profilePhotos);
        } catch {
          if (!account.isCurrent()) return;
          showAppAlert("Could not upload photos", "The selected profile photos could not be uploaded. Your draft is still here. Please try again.");
          return;
        }
      }

      const updates = {
        bio: bio.trim(),
        aboutMe: aboutMe.trim(),
        occupation: occupation.trim(),
        education: education.trim(),
        region: region.trim(),
        hometown: hometown.trim(),
        interests: activeInterests,
        photos: profilePhotos,
        avatar: profilePhotos[0] ?? currentUser.avatar,
        kurdishCulture: {
          ...currentUser.kurdishCulture,
          dialect: dialect.trim(),
          motherTongueLevel: motherTongueLevel as KurdishCultureInfo["motherTongueLevel"],
          tribe: tribe.trim(),
          traditionalDance: textToList(traditionalDance),
          favoriteKurdishMusic: textToList(favoriteKurdishMusic),
          kurdishValues: textToList(kurdishValues),
          otherLanguages: textToList(otherLanguages),
          newrozCelebration: newrozCelebration.trim(),
          connectionToHomeland: connectionToHomeland.trim(),
        },
        dating: {
          ...currentUser.dating,
          lookingFor: lookingFor as DatingInfo["lookingFor"],
          relationshipStatus: relationshipStatus as DatingInfo["relationshipStatus"],
          height: height.trim(),
          bodyType: bodyType.trim(),
          religion: religion.trim(),
          loveLanguage: loveLanguage.trim(),
          wantsChildren: wantsChildren as DatingInfo["wantsChildren"],
          idealDate: idealDate.trim(),
          greenFlags: textToList(greenFlags),
          dealbreakers: textToList(dealbreakers),
        },
      };

      imageReader.preserve([...profilePhotos, updates.avatar]);
      if (dataSourceMode === "live") {
        try {
          const savedUser = await updateLiveCurrentUserProfile(updates, account.userId, account.isCurrent);
          if (!account.isCurrent()) return;
          queryClient.setQueryData(queryKeys.profiles.currentUser, savedUser);
          void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.live });
        } catch {
          if (!account.isCurrent()) return;
          showAppAlert("Could not save", "Some changes may already have been saved. Your draft is still here. Please try again.");
          return;
        }
      } else {
        const savedUser = { ...currentUser, ...updates };
        try {
          await saveLocalCurrentUser(savedUser, account.isCurrent);
          if (!account.isCurrent()) return;
          queryClient.setQueryData(queryKeys.profiles.localCurrentUser, savedUser);
        } catch {
          if (!account.isCurrent()) return;
          showAppAlert("Could not save", "The profile update was not saved. Your edits are still here.");
          return;
        }
      }

      allowSavedExit();
      router.replace("/profile");
    } finally {
      imageReader.release();
      pendingAction.current = false;
      if (account.isCurrent()) setIsSaving(false);
    }
  }, [account, allowSavedExit, canSave, bio, aboutMe, occupation, education, region, hometown, activeInterests, photos, profileImages, photoRetryState, currentUser, dialect, motherTongueLevel, tribe, traditionalDance, favoriteKurdishMusic, kurdishValues, otherLanguages, newrozCelebration, connectionToHomeland, lookingFor, relationshipStatus, height, bodyType, religion, loveLanguage, wantsChildren, idealDate, greenFlags, dealbreakers, dataSourceMode, queryClient]);

  if (usingLiveData && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="profile" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        headerLeft: () => <HeaderBackButton fallback="/profile" />,
        ...(Platform.OS !== "web" ? { headerTitle: (props) => <EditProfileHeaderTitle {...props} /> } : {}),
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
            {isSaving ? <ActivityIndicator color={colors.mutedForeground} /> : <Save size={21} color={canSave ? colors.primaryButtonText : colors.mutedForeground} />}
          </TouchableOpacity>
        ),
      }} />
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
        {saveIssues.length > 0 ? (
          <View testID="edit-profile-save-requirements" style={[styles.requirementsCard, { backgroundColor: colors.warning + "14", borderColor: colors.warning + "33" }]}>
            <Text style={[styles.requirementsTitle, { color: colors.foreground }]}>Complete before saving</Text>
            <Text style={[styles.requirementsText, { color: colors.mutedForeground }]}>{saveIssues.map((issue) => t(issue)).join("; ")}</Text>
          </View>
        ) : null}
        <EditProfileSection
          title="Photos"
          description={`Shown on your profile and dating cards. ${photos.length}/${MAX_PROFILE_PHOTOS} added.`}
          icon={Camera}
          expanded={expandedSection === "photos"}
          onToggle={() => toggleSection("photos")}
          testID="edit-profile-section-photos"
        >
          <View style={styles.photosGrid}>
            {photos.map((photo, idx) => (
              <View key={`${photo}-${idx}`} style={styles.photoWrapper}>
                <EditableProfilePhoto uri={photo} account={account} backgroundColor={colors.secondary} />
                <TouchableOpacity testID={`edit-profile-remove-photo-${idx}`} accessibilityRole="button" style={[styles.photoRemove, (photos.length <= 1 || isPhotoEditingDisabled) && styles.photoRemoveDisabled]} activeOpacity={photos.length <= 1 || isPhotoEditingDisabled ? 1 : 0.7} accessibilityLabel={`Remove profile photo ${idx + 1}`} accessibilityState={{ disabled: photos.length <= 1 || isPhotoEditingDisabled, busy: isPhotoEditingDisabled }} aria-disabled={photos.length <= 1 || isPhotoEditingDisabled} onPress={() => removePhoto(photo)} disabled={photos.length <= 1 || isPhotoEditingDisabled}><X size={14} color="#FFFFFF" /></TouchableOpacity>
                      <TouchableOpacity
                        testID={`edit-profile-primary-photo-${idx}`}
                        accessibilityRole="button"
                        accessibilityLabel={idx === 0 ? `Profile photo ${idx + 1}, primary` : `Make profile photo ${idx + 1} primary`}
                        accessibilityState={{ selected: idx === 0, disabled: isPhotoEditingDisabled, busy: isPhotoEditingDisabled }}
                        style={[styles.photoPrimary, { backgroundColor: idx === 0 ? colors.primary + "E6" : "rgba(0,0,0,0.65)" }]}
                        disabled={isPhotoEditingDisabled}
                        onPress={() => makePrimaryPhoto(photo)}
                      >
                        <Star size={16} color="#FFFFFF" fill={idx === 0 ? "#FFFFFF" : "transparent"} />
                        {idx === 0 && <Text style={styles.primaryLabelText} numberOfLines={1}>Primary</Text>}
                      </TouchableOpacity>
              </View>
            ))}
          </View>
          <TouchableOpacity testID="edit-profile-pick-photo" accessibilityRole="button" accessibilityLabel="Choose profile photos from device" accessibilityState={{ disabled: isPickingPhoto || isSaving || photos.length >= MAX_PROFILE_PHOTOS, busy: isPickingPhoto }} aria-disabled={isPickingPhoto || isSaving || photos.length >= MAX_PROFILE_PHOTOS} style={[styles.pickPhotoButton, { backgroundColor: colors.primary }, (isPickingPhoto || isSaving || photos.length >= MAX_PROFILE_PHOTOS) && { opacity: 0.62 }]} activeOpacity={isPickingPhoto || isSaving || photos.length >= MAX_PROFILE_PHOTOS ? 1 : 0.75} onPress={pickProfilePhotos} disabled={isPickingPhoto || isSaving || photos.length >= MAX_PROFILE_PHOTOS}>
            <ImagePlus size={17} color={colors.primaryButtonText} />
            <Text style={[styles.pickPhotoButtonText, { color: colors.primaryButtonText }]}>{isPickingPhoto ? "Opening..." : photos.length >= MAX_PROFILE_PHOTOS ? "Limit reached" : "Choose photos"}</Text>
          </TouchableOpacity>
        </EditProfileSection>

        <EditProfileSection
          title="About"
          description="Short bio appears in profile previews. About me appears on your full profile."
          icon={UserRound}
          expanded={expandedSection === "about"}
          onToggle={() => toggleSection("about")}
          testID="edit-profile-section-about"
        >
            {[
              { label: "Short bio", placement: "Shown below your name in profile previews and on your profile.", value: bio, setter: setBio, multiline: true, maxLength: 180, testID: "edit-profile-bio" },
              { label: "About me", placement: "Shown in the About section of your full profile.", value: aboutMe, setter: setAboutMe, multiline: true, maxLength: 800, testID: "edit-profile-about-me" },
            ].map((field, idx, arr) => (
              <View key={field.label}>
                <View style={styles.field}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{field.label}</Text>
                  <Text style={[styles.fieldPlacement, { color: colors.mutedForeground }]}>{field.placement}</Text>
                  <TextInput testID={field.testID} accessibilityLabel={field.label} accessibilityState={{ disabled: isSaving, busy: isSaving }} aria-disabled={isSaving} editable={!isSaving} style={[styles.fieldInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.cardBorder }, field.multiline && styles.fieldInputMultiline, isSaving && styles.disabledControl, WEB_TEXT_INPUT_RESET]} value={field.value} onChangeText={isSaving ? () => {} : field.setter} multiline={field.multiline} maxLength={field.maxLength} placeholderTextColor={colors.mutedForeground} />
                  {field.maxLength && <Text style={[styles.charHint, { color: colors.mutedForeground }]}>{field.label === "About me" ? "Minimum 24 characters · " : field.label === "Short bio" ? "Minimum 12 characters · " : ""}{field.value.length}/{field.maxLength}</Text>}
                </View>
                {idx < arr.length - 1 && <View style={[styles.fieldDivider, { backgroundColor: colors.border }]} />}
              </View>
            ))}
            <View style={[styles.fieldDivider, { backgroundColor: colors.border }]} />
            <View style={styles.field}>
              <DropdownChoicePicker label="Kurdish region / origin" value={region} options={KURDISH_REGION_OPTIONS} onChange={setRegion} placeholder="Choose Kurdish region" icon="map-pin" compact clearable disabled={isSaving} testIDPrefix="edit-profile-region" />
              <DropdownChoicePicker label="Hometown" value={hometown} options={KURDISH_HOMETOWN_OPTIONS} onChange={setHometown} placeholder="Choose or search hometown" icon="home" compact searchable clearable disabled={isSaving} testIDPrefix="edit-profile-hometown" />
              <ChoiceGrid label="Occupation" options={occupationOptions} values={textToList(occupation)} onToggle={toggleOccupation} defaultIcon="briefcase" compact disabled={isSaving} testIDPrefix="edit-profile-occupation" />
              <ChoiceGrid label="Education" options={educationOptions} value={education} onChange={setEducation} defaultIcon="book" compact clearable disabled={isSaving} testIDPrefix="edit-profile-education" />
            </View>
        </EditProfileSection>

        <EditProfileSection
          title="Kurdish identity"
          description="Shown in the Kurdish identity section of your full profile."
          icon={Languages}
          expanded={expandedSection === "kurdish"}
          onToggle={() => toggleSection("kurdish")}
          testID="edit-profile-section-kurdish"
        >
            <View style={styles.field}>
              <ChoiceGrid label="Kurdish dialects (choose all that apply)" options={dialectOptions} values={textToList(dialect)} onToggle={(option) => toggleDelimitedChoice(setDialect, option)} defaultIcon="language" compact disabled={isSaving} testIDPrefix="edit-profile-kurdish-dialect" />
              <ChoiceGrid label="Kurdish level" options={tongueOptions} value={motherTongueLevel} onChange={(value) => setMotherTongueLevel(value as KurdishCultureInfo["motherTongueLevel"])} defaultIcon="language" compact disabled={isSaving} testIDPrefix="edit-profile-kurdish-level" />
              <DropdownChoicePicker label="Tribe / family identity (optional)" value={tribe} options={tribeOptions} onChange={setTribe} placeholder="Choose or search family identity" icon="users" compact searchable clearable disabled={isSaving} testIDPrefix="edit-profile-kurdish-tribe" />
              <ChoiceGrid label="Other languages you speak (optional)" options={languageOptions} values={textToList(otherLanguages)} onToggle={(option) => toggleDelimitedChoice(setOtherLanguages, option)} defaultIcon="language" compact disabled={isSaving} testIDPrefix="edit-profile-other-languages" />
              <ChoiceGrid label="Traditional dance" options={kurdishDanceOptions} values={textToList(traditionalDance)} onToggle={(option) => toggleDelimitedChoice(setTraditionalDance, option)} defaultIcon="dance" compact disabled={isSaving} testIDPrefix="edit-profile-traditional-dance" />
              <ChoiceGrid label="Favorite Kurdish music styles" options={kurdishMusicOptions} values={textToList(favoriteKurdishMusic)} onToggle={(option) => toggleDelimitedChoice(setFavoriteKurdishMusic, option)} defaultIcon="music" compact disabled={isSaving} testIDPrefix="edit-profile-kurdish-music" />
            </View>
            <View style={[styles.fieldDivider, { backgroundColor: colors.border }]} />
            <View style={styles.field}>
              <ChoiceGrid label="Connection to homeland (optional)" options={homelandConnectionOptions} value={connectionToHomeland} onChange={setConnectionToHomeland} defaultIcon="home" compact clearable disabled={isSaving} testIDPrefix="edit-profile-homeland" />
            </View>
        </EditProfileSection>

        <EditProfileSection
          title="Dating"
          description="Shown in your dating profile and used for relevant discovery filters."
          icon={Heart}
          expanded={expandedSection === "dating"}
          onToggle={() => toggleSection("dating")}
          testID="edit-profile-section-dating"
        >
            <View style={styles.field}>
              <ChoiceGrid label="Looking for" options={lookingForOptions} value={lookingFor} onChange={(value) => setLookingFor(value as DatingInfo["lookingFor"])} defaultIcon="heart" compact disabled={isSaving} testIDPrefix="edit-profile-looking-for" />
              <ChoiceGrid label="Relationship status" options={relationshipOptions} value={relationshipStatus} onChange={(value) => setRelationshipStatus(value as DatingInfo["relationshipStatus"])} defaultIcon="heart" compact disabled={isSaving} testIDPrefix="edit-profile-relationship-status" />
              <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Height</Text>
              <TextInput testID="edit-profile-height" accessibilityLabel="Height" accessibilityState={{ disabled: isSaving, busy: isSaving }} aria-disabled={isSaving} editable={!isSaving} style={[styles.fieldInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.cardBorder }, isSaving && styles.disabledControl, WEB_TEXT_INPUT_RESET]} value={height} onChangeText={isSaving ? () => {} : setHeight} maxLength={240} placeholderTextColor={colors.mutedForeground} />
              <ChoiceGrid label="Body type" options={bodyTypeOptions} value={bodyType} onChange={setBodyType} defaultIcon="shirt" compact clearable disabled={isSaving} testIDPrefix="edit-profile-body-type" />
              <DropdownChoicePicker label="Religion" value={religion} options={religionOptions} onChange={setReligion} placeholder="Choose religion or preference" icon="sparkles" compact clearable disabled={isSaving} testIDPrefix="edit-profile-religion" />
              <ChoiceGrid label="Children" options={childrenOptions} value={wantsChildren} onChange={(value) => setWantsChildren(value as DatingInfo["wantsChildren"])} defaultIcon="users" compact disabled={isSaving} testIDPrefix="edit-profile-children" />
              <ChoiceGrid label="Love language" options={loveLanguageOptions} values={textToList(loveLanguage)} onToggle={(option) => toggleDelimitedChoice(setLoveLanguage, option)} defaultIcon="heart" compact disabled={isSaving} testIDPrefix="edit-profile-love-language" />
              <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Ideal date</Text>
              <Text style={[styles.fieldPlacement, { color: colors.mutedForeground }]}>Shown in the Dating section of your full profile.</Text>
              <TextInput testID="edit-profile-ideal-date" accessibilityLabel="Ideal date" accessibilityState={{ disabled: isSaving, busy: isSaving }} aria-disabled={isSaving} editable={!isSaving} style={[styles.fieldInput, styles.fieldInputMultiline, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.cardBorder }, isSaving && styles.disabledControl, WEB_TEXT_INPUT_RESET]} value={idealDate} onChangeText={isSaving ? () => {} : setIdealDate} multiline maxLength={500} placeholderTextColor={colors.mutedForeground} />
              <Text style={[styles.charHint, { color: colors.mutedForeground }]}>{idealDate.length}/500</Text>
            </View>
        </EditProfileSection>

        <EditProfileSection
          title="Interests"
          description="Shown as tags on your profile and used to improve discovery."
          icon={Sparkles}
          expanded={expandedSection === "interests"}
          onToggle={() => toggleSection("interests")}
          testID="edit-profile-section-interests"
        >
          <Text style={[styles.interestsHint, { color: activeInterests.length >= 3 ? colors.mutedForeground : colors.warning }]}>Select at least 3 interests ({activeInterests.length}/3)</Text>
          {profileInterestGroups.map((group) => (
            <ChoiceGrid key={group.title} label={group.title} options={[...group.options]} values={activeInterests} onToggle={toggleInterest} defaultIcon="sparkles" compact disabled={isSaving} testIDPrefix={`edit-profile-interest-${normalizeTestIdValue(group.title)}`} />
          ))}
        </EditProfileSection>

        <EditProfileSection
          title="Profile controls"
          description="Private account actions. These controls never appear on your public profile."
          icon={Shield}
          expanded={expandedSection === "account"}
          onToggle={() => toggleSection("account")}
          testID="edit-profile-section-account"
        >
          {accountNotice ? (
            <View testID="edit-profile-account-notice" style={[styles.accountNotice, { backgroundColor: colors.primary + "0D", borderColor: colors.primary + "26" }]}>
              <Text style={[styles.accountNoticeText, { color: colors.foreground }]}>{accountNotice}</Text>
            </View>
          ) : null}
          <ProfileActionRow
            title="Start profile over"
            description="Clear the editable draft and rebuild it here. Nothing changes until you press Save."
            icon={RefreshCcw}
            onPress={startProfileOver}
            testID="edit-profile-start-over"
            disabled={isSaving || isProfileVisibilitySaving}
          />
          <ProfileActionRow
            title={isProfileDeactivated ? "Reactivate profile" : "Deactivate profile"}
            description={isProfileDeactivated ? "Return your profile to public profiles and discovery." : "Hide from public profiles and discovery without deleting your data."}
            icon={UserRoundX}
            onPress={toggleProfileActivation}
            testID="edit-profile-toggle-activation"
            disabled={isSaving || isProfileVisibilitySaving}
          />
          <ProfileActionRow
            title="Delete profile and account"
            description={isDemoMode ? "Manage demo deletion requests and saved requests on this device. Your account will not be deleted." : "Open the permanent deletion flow with details and a final confirmation."}
            icon={Trash2}
            onPress={() => requestLeave(() => router.replace({ pathname: "/settings-detail", params: { section: "delete-account" } } as never))}
            testID="edit-profile-delete-account"
            disabled={isSaving || isProfileVisibilitySaving}
            destructive
          />
        </EditProfileSection>
        <View style={styles.bottomSpacer} />
      </ScrollView>
      <AppBottomNav active="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, scrollContent: { paddingBottom: 130 },
  requirementsCard: { marginHorizontal: 16, marginTop: 12, borderLeftWidth: 3, paddingLeft: 10, paddingVertical: 4 },
  requirementsTitle: { fontSize: 13, fontWeight: "800" as const },
  requirementsText: { fontSize: 12, lineHeight: 17, marginTop: 3 },
  saveBtn: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  saveBtnText: { fontSize: 14, fontWeight: "700" as const },
  section: { paddingHorizontal: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  sectionToggle: { minHeight: 62, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 },
  sectionIcon: { width: 34, height: 34, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  sectionHeading: { flex: 1, minWidth: 0 },
  sectionLabel: { fontSize: 14, lineHeight: 18, fontWeight: "800" as const },
  sectionDescription: { fontSize: 11, lineHeight: 15, marginTop: 2 },
  sectionChevronExpanded: { transform: [{ rotate: "180deg" }] },
  sectionBody: { gap: 2, paddingBottom: 14 },
  photosGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  photoWrapper: { width: 100, height: 130, borderRadius: 8, overflow: "hidden", position: "relative" },
  photoImg: { width: "100%", height: "100%" },
  photoRemove: { position: "absolute", top: 6, right: 6, width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(239,68,68,0.85)", justifyContent: "center", alignItems: "center" },
  photoRemoveDisabled: { opacity: 0.35 },
  photoPrimary: { position: "absolute", bottom: 6, left: 6, borderRadius: 6, minWidth: 44, maxWidth: 88, height: 44, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
  primaryLabelText: { color: "#FFFFFF", fontSize: 9, fontWeight: "700" as const },
  pickPhotoButton: { minHeight: 48, borderRadius: 8, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, marginTop: 10 },
  pickPhotoButtonText: { fontSize: 12, fontWeight: "800" as const },
  disabledControl: { opacity: 0.58 },
  field: { paddingVertical: 10 },
  fieldDivider: { height: StyleSheet.hairlineWidth },
  fieldLabel: { fontSize: 12, fontWeight: "600" as const, marginBottom: 6, textTransform: "uppercase" as const, letterSpacing: 0 },
  fieldPlacement: { fontSize: 11, lineHeight: 15, marginTop: -2, marginBottom: 7 },
  fieldInput: { minHeight: 44, borderRadius: 8, borderWidth: 1, fontSize: 15, paddingHorizontal: 12, paddingVertical: 10 },
  fieldInputMultiline: { minHeight: 76, textAlignVertical: "top" },
  charHint: { fontSize: 11, marginTop: 4, alignSelf: "flex-end" },
  accountNotice: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 9, marginBottom: 4 },
  accountNoticeText: { fontSize: 11, lineHeight: 16, fontWeight: "600" as const },
  profileAction: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 9 },
  profileActionIcon: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  profileActionCopy: { flex: 1, minWidth: 0 },
  profileActionTitle: { fontSize: 13, lineHeight: 17, fontWeight: "800" as const },
  profileActionDescription: { fontSize: 11, lineHeight: 15, marginTop: 2 },
  profileActionArrow: { transform: [{ rotate: "-90deg" }] },
  interestsHint: { fontSize: 11, marginBottom: 4, marginTop: 4 },
  interestsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  interestChip: { minHeight: 44, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, borderWidth: 1, justifyContent: "center" },
  interestChipText: { fontSize: 13, fontWeight: "500" as const },
  bottomSpacer: { height: 90 },
});
