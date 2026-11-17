import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, View } from "react-native";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { LocalizedActivityIndicator as ActivityIndicator, LocalizedImage as Image, LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text, LocalizedTextInput as TextInput } from "@/components/LocalizedText";

import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { Stack, router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, BookHeart, Camera, Flag, Heart, MapPin, Pencil, Sparkles, X } from "lucide-react-native";
import AppBrandBadge from "@/components/AppBrandBadge";
import BirthdaySelector from "@/components/BirthdaySelector";
import OnboardingDraftCleanup from "@/components/OnboardingDraftCleanup";
import { ChoiceGrid, DropdownChoicePicker } from "@/components/ProfileChoiceControls";
import { KurdLoveBrand } from "@/constants/brand";
import { useTheme } from "@/contexts/ThemeContext";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { formatAppNumber } from "@/lib/i18n";
import { CITY_LOOKUP_UNAVAILABLE, LOCATION_DENIED, LOCATION_UNAVAILABLE, formatCityCountry, locatePhone, resolveCityCountry, resolveManualCityCountry, validCoordinates } from "@/lib/onboarding/cityLookup";
import { updateLiveCurrentUserProfile, fetchLiveCurrentUser } from "@/lib/api/profiles";
import { fetchLiveProfileOptionGroups, profileInterestGroupsFromMasterData, profileOptionsForGroup } from "@/lib/api/profileOptions";
import { queryKeys } from "@/lib/api/queryKeys";
import { pickImageUris } from "@/lib/media/imagePicker";
import { createPickedImageLease } from "@/lib/media/pickedImageLease";
import { usePickedImageDraft } from "@/lib/media/usePickedImageDraft";
import { uploadImageReferences } from "@/lib/media/uploadMedia";
import { createOnboardingDraftSession } from "@/lib/onboarding/onboardingDraft";
import { getProfileCompletionReport } from "@/lib/profiles/profileCompletion";
import { birthDateFromAge, calculateAgeFromBirthDate, isValidBirthDate } from "@/lib/profile/birthday";
import { DISPLAY_NAME_LOCK_NOTICE, DISPLAY_NAME_MODERATION_NOTICE, DISPLAY_NAME_MODERATION_NOTICE_KU } from "@/lib/profile/displayNamePolicy";
import { BODY_TYPE_OPTIONS, EDUCATION_OPTIONS, HEIGHT_OPTIONS, HOMELAND_CONNECTION_OPTIONS, KURDISH_DANCE_OPTIONS, KURDISH_DIALECT_OPTIONS, KURDISH_HOMETOWN_OPTIONS, KURDISH_MUSIC_OPTIONS, KURDISH_REGION_OPTIONS, KURDISH_TRIBE_OPTIONS, LANGUAGE_OPTIONS, LOVE_LANGUAGE_OPTIONS, OCCUPATION_OPTIONS, PROFILE_INTEREST_GROUPS, RELIGION_OPTIONS } from "@/lib/profile/profileOptions";
import { showAppAlert } from "@/lib/ui/alerts";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { createProfilePhotoRetryState, replaceSupabaseProfilePhotos } from "@/lib/supabase/profilePhotos";
import { getLaunchQaOnboardingChecklist, isLaunchQaModeEnabled, type LaunchQaChecklistItem } from "@/lib/launch/qaMode";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import type { DatingInfo, KurdishCultureInfo, UserProfile } from "@/types/domain";

type FieldProps = {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  writingPrompt?: string;
  profilePlacement?: string;
  multiline?: boolean;
  keyboardType?: "default" | "number-pad";
  maxLength?: number;
  minimumLength?: number;
  showCount?: boolean;
};

const LOOKING_FOR_OPTIONS: DatingInfo["lookingFor"][] = ["serious", "marriage", "friendship", "casual", "open"];
const RELATIONSHIP_OPTIONS: DatingInfo["relationshipStatus"][] = ["single", "divorced", "widowed"];
const GENDER_OPTIONS: { label: string; value: UserProfile["gender"] }[] = [
  { label: "Woman", value: "female" },
  { label: "Man", value: "male" },
];
const TONGUE_OPTIONS: KurdishCultureInfo["motherTongueLevel"][] = ["native", "fluent", "conversational", "basic", "learning"];
const CHILDREN_OPTIONS: DatingInfo["wantsChildren"][] = ["yes", "maybe", "no", "have_and_want_more", "have_and_done"];
const ONBOARDING_STEPS = ["About", "Kurdish", "Dating", "Finish"] as const;
const MAX_ONBOARDING_PHOTOS = 6;
// UI-only step copy: keeps the existing data model and validation while making each step feel like one focused onboarding question.
const STEP_META = [
  {
    eyebrow: "Identity",
    question: "Let’s build your real profile.",
    detail: "Complete your identity, birthday, work, and interests.",
    image: require("@/assets/images/welcome-kurdish-hero.png"),
  },
  {
    eyebrow: "Kurdish roots",
    question: "How do you carry your Kurdish identity?",
    detail: "Share your languages, traditions, and optional homeland connection.",
    image: require("@/assets/images/welcome-user-community-music.png"),
  },
  {
    eyebrow: "Dating intent",
    question: "What kind of connection are you open to?",
    detail: "Choose your connection goals, lifestyle details, and love language.",
    image: require("@/assets/images/welcome-user-love-event.png"),
  },
  {
    eyebrow: "Finish",
    question: "Show people who you are.",
    detail: "Add profile photos and write the introduction people will see.",
    image: require("@/assets/images/welcome-match-card.png"),
  },
] as const;

const EMPTY_KURDISH_CULTURE: UserProfile["kurdishCulture"] = {
  dialect: "",
  tribe: "",
  traditionalDance: [],
  favoriteKurdishFood: [],
  favoriteKurdishMusic: [],
  kurdishValues: [],
  otherLanguages: [],
  kurdishHeroes: [],
  motherTongueLevel: "" as KurdishCultureInfo["motherTongueLevel"],
  diasporaGeneration: undefined,
  newrozCelebration: "",
  connectionToHomeland: "",
};

const EMPTY_DATING: UserProfile["dating"] = {
  lookingFor: "" as DatingInfo["lookingFor"],
  relationshipStatus: "" as DatingInfo["relationshipStatus"],
  height: "",
  bodyType: "",
  smoking: "" as DatingInfo["smoking"],
  drinking: "" as DatingInfo["drinking"],
  religion: "",
  religiousLevel: "" as DatingInfo["religiousLevel"],
  wantsChildren: "" as DatingInfo["wantsChildren"],
  familyOriented: false,
  loveLanguage: "",
  dealbreakers: [],
  idealDate: "",
  greenFlags: [],
};

const EMPTY_ONBOARDING_PROFILE: UserProfile = {
  id: "",
  name: "",
  age: 0,
  birthDate: "",
  gender: "" as UserProfile["gender"],
  location: "",
  latitude: undefined,
  longitude: undefined,
  region: "",
  hometown: "",
  bio: "",
  aboutMe: "",
  occupation: "",
  education: "",
  verified: false,
  premium: false,
  online: false,
  lastActive: "",
  distance: "",
  compatibility: 0,
  profileVisibility: "everyone",
  role: "member",
  accountStatus: "active",
  zodiacSign: "",
  personalityType: "",
  interests: [],
  avatar: "",
  photos: [],
  kurdishCulture: EMPTY_KURDISH_CULTURE,
  dating: EMPTY_DATING,
};

function splitList(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((item, index, all) => all.indexOf(item) === index);
}

function joinList(value: string[] | undefined) {
  return (value ?? []).join(", ");
}

function firstValidPhoto(value: string, fallback: string) {
  return splitList(value)[0] ?? fallback;
}

function hasResolvedPublicLocation(location: string, latitude?: number, longitude?: number) {
  const parts = location.split(",").map((part) => part.trim()).filter(Boolean);
  return parts.length >= 2 && parts[0].length >= 2 && parts[1].length >= 2 && validCoordinates(latitude, longitude);
}

function profilePhotoUploadMessage(error: unknown) {
  const detail = error instanceof Error ? error.message : String(error ?? "");

  if (/too large|payload|file size|unsupported (file|image)|mime/i.test(detail)) {
    return "One of the photos is too large or uses an unsupported format. Choose a JPG, PNG, or WebP image and try again.";
  }
  if (/network|fetch|connection|offline|timeout/i.test(detail)) {
    return "The photo upload was interrupted by the connection. Your selected photos are still here; reconnect and try again.";
  }
  if (/is_primary|ambiguous|database|schema|function/i.test(detail)) {
    return "The photo service could not finish saving your photos. Your selected photos are still here; please try again shortly.";
  }

  return "Profile photos could not be saved. Your selected photos are still here; check the images and try again.";
}

function normalizeProfile(profile: UserProfile): UserProfile {
  const partialProfile = profile as Partial<UserProfile>;
  const partialKurdishCulture: Partial<UserProfile["kurdishCulture"]> = partialProfile.kurdishCulture ?? {};
  const partialDating: Partial<UserProfile["dating"]> = partialProfile.dating ?? {};

  return {
    ...EMPTY_ONBOARDING_PROFILE,
    ...partialProfile,
    id: partialProfile.id ?? EMPTY_ONBOARDING_PROFILE.id,
    name: partialProfile.name ?? EMPTY_ONBOARDING_PROFILE.name,
    age: typeof partialProfile.age === "number" ? partialProfile.age : EMPTY_ONBOARDING_PROFILE.age,
    birthDate: typeof partialProfile.birthDate === "string" ? partialProfile.birthDate : birthDateFromAge(partialProfile.age ?? 0),
    photos: Array.isArray(partialProfile.photos) ? partialProfile.photos : EMPTY_ONBOARDING_PROFILE.photos,
    interests: Array.isArray(partialProfile.interests) ? partialProfile.interests : EMPTY_ONBOARDING_PROFILE.interests,
    kurdishCulture: {
      ...EMPTY_KURDISH_CULTURE,
      ...partialKurdishCulture,
      traditionalDance: Array.isArray(partialKurdishCulture.traditionalDance) ? partialKurdishCulture.traditionalDance : EMPTY_KURDISH_CULTURE.traditionalDance,
      favoriteKurdishFood: Array.isArray(partialKurdishCulture.favoriteKurdishFood) ? partialKurdishCulture.favoriteKurdishFood : EMPTY_KURDISH_CULTURE.favoriteKurdishFood,
      favoriteKurdishMusic: Array.isArray(partialKurdishCulture.favoriteKurdishMusic) ? partialKurdishCulture.favoriteKurdishMusic : EMPTY_KURDISH_CULTURE.favoriteKurdishMusic,
      kurdishValues: Array.isArray(partialKurdishCulture.kurdishValues) ? partialKurdishCulture.kurdishValues : EMPTY_KURDISH_CULTURE.kurdishValues,
      otherLanguages: Array.isArray(partialKurdishCulture.otherLanguages) ? partialKurdishCulture.otherLanguages : EMPTY_KURDISH_CULTURE.otherLanguages,
      kurdishHeroes: Array.isArray(partialKurdishCulture.kurdishHeroes) ? partialKurdishCulture.kurdishHeroes : EMPTY_KURDISH_CULTURE.kurdishHeroes,
    },
    dating: {
      ...EMPTY_DATING,
      ...partialDating,
      dealbreakers: Array.isArray(partialDating.dealbreakers) ? partialDating.dealbreakers : EMPTY_DATING.dealbreakers,
      greenFlags: Array.isArray(partialDating.greenFlags) ? partialDating.greenFlags : EMPTY_DATING.greenFlags,
    },
  };
}

function draftString(fields: Record<string, unknown>, key: string, fallback: string) {
  const value = fields[key];
  return typeof value === "string" ? value : fallback;
}

function draftList(fields: Record<string, unknown>, key: string, fallback: string[]) {
  const value = fields[key];
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  }
  return typeof value === "string" ? splitList(value) : fallback;
}

function draftOption<T extends string>(fields: Record<string, unknown>, key: string, fallback: T, options: readonly T[]) {
  const value = fields[key];
  return typeof value === "string" && options.includes(value as T) ? value as T : fallback;
}

function firstIncompleteStep(profile: UserProfile) {
  const aboutComplete = profile.name.trim().length >= 2
    && isValidBirthDate(profile.birthDate ?? birthDateFromAge(profile.age))
    && Boolean(profile.gender)
    && profile.location.trim().length >= 2
    && profile.interests.length >= 3;
  if (!aboutComplete) {
    return 0;
  }
  if (!profile.dating.lookingFor || !profile.dating.relationshipStatus) {
    return 2;
  }
  if (profile.photos.length === 0 || profile.bio.trim().length < 12 || (profile.aboutMe ?? "").trim().length < 24) {
    return 3;
  }
  return 0;
}

export default function OnboardingProfileScreen() {
  const { authUserId, dataSourceMode } = useAppAccess();
  return <OnboardingProfileForm key={`${dataSourceMode}:${authUserId ?? "guest"}`} authUserId={authUserId} dataSourceMode={dataSourceMode} />;
}

function OnboardingProfileForm({ authUserId, dataSourceMode }: { authUserId: string | null; dataSourceMode: string }) {
  const reducedMotion = useReducedMotion();
  const { topInset, bottomInset } = useMobileLayout();
  const { colors } = useTheme();
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const currentUserQuery = useQuery({
    queryKey: queryKeys.profiles.currentUser,
    queryFn: ({ signal }) => fetchLiveCurrentUser(signal),
  });
  const profileOptionGroupsQuery = useQuery({
    queryKey: queryKeys.profileOptions.groups,
    queryFn: fetchLiveProfileOptionGroups,
    initialData: [],
  });
  const profile = useMemo(() => currentUserQuery.data && (dataSourceMode === "local" || currentUserQuery.data.id === authUserId)
    ? normalizeProfile(currentUserQuery.data) : EMPTY_ONBOARDING_PROFILE, [authUserId, currentUserQuery.data, dataSourceMode]);
  const account = useSettingsAccount(authUserId ?? profile.id, dataSourceMode);
  const photoRetryState = useMemo(() => createProfilePhotoRetryState(account.userId), [account]);
  const draftSession = useMemo(() => createOnboardingDraftSession(account), [account]);
  const draftStorageAvailable = useRef(true);
  const draftSnapshot = useRef<string | null>(null);
  const draftWritesPending = useRef(0);
  const profileSaved = useRef(false);
  const [draftWarning, setDraftWarning] = useState<string | null>(null);
  const [hasLegacyDraft, setHasLegacyDraft] = useState(false);
  const savePending = useRef(false);
  const pickerPending = useRef(false);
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
  const scrollRef = useRef<ScrollView | null>(null);
  const syncedProfileKeyRef = useRef<string | null>(null);
  const restoredDraftUserRef = useRef<string | null>(null);
  const autoLocationRequestedRef = useRef(false);
  const locationRequestIdRef = useRef(0);
  const locationBusyRef = useRef(false);
  const stepTransition = useRef(new Animated.Value(1)).current;
  const [activeStep, setActiveStep] = useState(0);
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);

  const [name, setName] = useState(profile.name);
  const [birthDate, setBirthDate] = useState(profile.birthDate ?? birthDateFromAge(profile.age));
  const [gender, setGender] = useState<UserProfile["gender"]>(profile.gender);
  const [location, setLocation] = useState(profile.location);
  const [manualLocation, setManualLocation] = useState(profile.location);
  const [latitude, setLatitude] = useState<number | undefined>(profile.latitude);
  const [longitude, setLongitude] = useState<number | undefined>(profile.longitude);
  const [region, setRegion] = useState(profile.region);
  const [hometown, setHometown] = useState(profile.hometown ?? "");
  const [bio, setBio] = useState(profile.bio);
  const [aboutMe, setAboutMe] = useState(profile.aboutMe ?? "");
  const [occupation, setOccupation] = useState(profile.occupation);
  const [education, setEducation] = useState(profile.education);
  const [interests, setInterests] = useState<string[]>(profile.interests);
  const [photos, setPhotos] = useState(joinList(profile.photos));
  const [dialect, setDialect] = useState(profile.kurdishCulture.dialect);
  const [motherTongueLevel, setMotherTongueLevel] = useState<KurdishCultureInfo["motherTongueLevel"]>(profile.kurdishCulture.motherTongueLevel);
  const [tribe, setTribe] = useState(profile.kurdishCulture.tribe ?? "");
  const [traditionalDance, setTraditionalDance] = useState(joinList(profile.kurdishCulture.traditionalDance));
  const [favoriteKurdishMusic, setFavoriteKurdishMusic] = useState(joinList(profile.kurdishCulture.favoriteKurdishMusic));
  const [kurdishValues, setKurdishValues] = useState(joinList(profile.kurdishCulture.kurdishValues));
  const [otherLanguages, setOtherLanguages] = useState(joinList(profile.kurdishCulture.otherLanguages));
  const [newrozCelebration, setNewrozCelebration] = useState(profile.kurdishCulture.newrozCelebration ?? "");
  const [connectionToHomeland, setConnectionToHomeland] = useState(profile.kurdishCulture.connectionToHomeland ?? "");
  const [lookingFor, setLookingFor] = useState<DatingInfo["lookingFor"]>(profile.dating.lookingFor);
  const [relationshipStatus, setRelationshipStatus] = useState<DatingInfo["relationshipStatus"]>(profile.dating.relationshipStatus);
  const [height, setHeight] = useState(profile.dating.height ?? "");
  const [bodyType, setBodyType] = useState(profile.dating.bodyType ?? "");
  const [religion, setReligion] = useState(profile.dating.religion);
  const [loveLanguage, setLoveLanguage] = useState(profile.dating.loveLanguage);
  const [wantsChildren, setWantsChildren] = useState<DatingInfo["wantsChildren"]>(profile.dating.wantsChildren);
  const [idealDate, setIdealDate] = useState(profile.dating.idealDate ?? "");
  const [greenFlags, setGreenFlags] = useState(joinList(profile.dating.greenFlags));
  const [dealbreakers, setDealbreakers] = useState(joinList(profile.dating.dealbreakers));
  const [isSaving, setIsSaving] = useState(false);
  const [isPickingPhotos, setIsPickingPhotos] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [showLocationFallback, setShowLocationFallback] = useState(false);
  const [isResolvingManualLocation, setIsResolvingManualLocation] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const [showAllInterestOptions, setShowAllInterestOptions] = useState(false);
  const statusIsError = Boolean(status && /could not|failed|interrupted|too large|unsupported|invalid|unavailable|try again/i.test(status));
  const activeInterestValues = useMemo(
    () => new Set(profileInterestGroups.flatMap((group) => group.options.map((option) => option.value))),
    [profileInterestGroups],
  );
  const activeInterests = useMemo(
    () => interests.filter((interest) => activeInterestValues.has(interest)),
    [activeInterestValues, interests],
  );

  const photoList = useMemo(() => splitList(photos).slice(0, MAX_ONBOARDING_PHOTOS), [photos]);
  const profileImages = usePickedImageDraft(photoList, account);
  const parsedAge = calculateAgeFromBirthDate(birthDate);
  const hasSavedAccountBasics = name.trim().length >= 2 && isValidBirthDate(birthDate) && Boolean(gender);
  const aboutMissingItems = useMemo(() => [
    name.trim().length < 2 ? "Name" : null,
    !isValidBirthDate(birthDate) ? "Birthday" : null,
    !gender ? "Woman or man" : null,
    !hasResolvedPublicLocation(location, latitude, longitude) ? "Current city and country" : null,
    activeInterests.length < 3 ? "3+ interests" : null,
  ].filter((item): item is string => Boolean(item)), [activeInterests.length, birthDate, gender, latitude, location, longitude, name]);
  const aboutStepComplete = name.trim().length >= 2
    && isValidBirthDate(birthDate)
    && Boolean(gender)
    && hasResolvedPublicLocation(location, latitude, longitude)
    && activeInterests.length >= 3;
  const datingStepComplete = Boolean(lookingFor) && Boolean(relationshipStatus);
  const finishStepComplete = photoList.length >= 1 && bio.trim().length >= 12 && aboutMe.trim().length >= 24;
  const stepComplete = [aboutStepComplete, true, datingStepComplete, finishStepComplete];
  const isLastStep = activeStep === ONBOARDING_STEPS.length - 1;
  const activeStepMeta = STEP_META[activeStep];
  const launchQaChecklist = useMemo(() => getLaunchQaOnboardingChecklist(activeStep), [activeStep]);
  const completionPercent = Math.round(((activeStep + 1) / ONBOARDING_STEPS.length) * 100);
  const stepCardAnimatedStyle = {
    opacity: stepTransition,
    transform: [
      {
        translateY: stepTransition.interpolate({
          inputRange: [0, 1],
          outputRange: [18, 0],
        }),
      },
      {
        scale: stepTransition.interpolate({
          inputRange: [0, 1],
          outputRange: [0.985, 1],
        }),
      },
    ],
  };

  useEffect(() => {
    if (!profile.id || !account.isCurrent()) {
      return;
    }

    const nextProfile = profile;
    if (restoredDraftUserRef.current === nextProfile.id) {
      return;
    }
    const nextKey = JSON.stringify({
      id: nextProfile.id,
      name: nextProfile.name,
      age: nextProfile.age,
      birthDate: nextProfile.birthDate,
      gender: nextProfile.gender,
      bio: nextProfile.bio,
      aboutMe: nextProfile.aboutMe,
      photos: nextProfile.photos,
      kurdishCulture: nextProfile.kurdishCulture,
      dating: nextProfile.dating,
    });
    if (syncedProfileKeyRef.current === nextKey) {
      return;
    }

    syncedProfileKeyRef.current = nextKey;
    setName(nextProfile.name);
    setBirthDate(nextProfile.birthDate ?? birthDateFromAge(nextProfile.age));
    setGender(nextProfile.gender);
    setLocation(nextProfile.location);
    setManualLocation(nextProfile.location);
    setLatitude(nextProfile.latitude);
    setLongitude(nextProfile.longitude);
    setRegion(nextProfile.region);
    setHometown(nextProfile.hometown ?? "");
    setBio(nextProfile.bio);
    setAboutMe(nextProfile.aboutMe ?? "");
    setOccupation(nextProfile.occupation);
    setEducation(nextProfile.education);
    setInterests(nextProfile.interests);
    setPhotos(joinList(nextProfile.photos));
    setDialect(nextProfile.kurdishCulture.dialect);
    setMotherTongueLevel(nextProfile.kurdishCulture.motherTongueLevel);
    setTribe(nextProfile.kurdishCulture.tribe ?? "");
    setTraditionalDance(joinList(nextProfile.kurdishCulture.traditionalDance));
    setFavoriteKurdishMusic(joinList(nextProfile.kurdishCulture.favoriteKurdishMusic));
    setKurdishValues(joinList(nextProfile.kurdishCulture.kurdishValues));
    setOtherLanguages(joinList(nextProfile.kurdishCulture.otherLanguages));
    setNewrozCelebration(nextProfile.kurdishCulture.newrozCelebration ?? "");
    setConnectionToHomeland(nextProfile.kurdishCulture.connectionToHomeland ?? "");
    setLookingFor(nextProfile.dating.lookingFor);
    setRelationshipStatus(nextProfile.dating.relationshipStatus);
    setHeight(nextProfile.dating.height ?? "");
    setBodyType(nextProfile.dating.bodyType ?? "");
    setReligion(nextProfile.dating.religion);
    setLoveLanguage(nextProfile.dating.loveLanguage);
    setWantsChildren(nextProfile.dating.wantsChildren);
    setIdealDate(nextProfile.dating.idealDate ?? "");
    setGreenFlags(joinList(nextProfile.dating.greenFlags));
    setDealbreakers(joinList(nextProfile.dating.dealbreakers));
  }, [account, profile]);

  useEffect(() => {
    if (reducedMotion) { stepTransition.setValue(1); return; }
    stepTransition.setValue(0);
    const animation = Animated.timing(stepTransition, {
      toValue: 1,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web",
    });
    animation.start();
    return () => animation.stop();
  }, [activeStep, stepTransition, reducedMotion]);

  useEffect(() => {
    if (!profile.id || restoredDraftUserRef.current === profile.id) {
      return;
    }

    let isMounted = true;
    let timedOut = false;
    setHasRestoredDraft(false);
    const finishRestore = () => {
      restoredDraftUserRef.current = profile.id;
      setHasRestoredDraft(true);
    };
    const restoreFailed = () => {
      draftStorageAvailable.current = false;
      setDraftWarning("Your saved draft could not be opened. You can continue, but changes will not be saved on this device. Existing drafts have not been replaced.");
      setActiveStep(firstIncompleteStep(profile));
      finishRestore();
    };
    const timeout = setTimeout(() => {
      if (!isMounted || !account.isCurrent()) return;
      timedOut = true;
      restoreFailed();
    }, 5000);

    void draftSession.load()
      .then(({ draft, hasLegacyDraft: legacy }) => {
        if (!isMounted || timedOut || !account.isCurrent()) {
          return;
        }
        setHasLegacyDraft(legacy);
        if (draft) {
          const fields = draft.fields;
          setName(profile.name);
          setBirthDate(profile.birthDate ?? birthDateFromAge(profile.age));
          setGender(profile.gender);
          const draftLocation = draftString(fields, "location", profile.location);
          setLocation(draftLocation);
          setManualLocation(draftLocation);
          const draftLatitude = fields.latitude;
          const draftLongitude = fields.longitude;
          setLatitude(typeof draftLatitude === "number" ? draftLatitude : draftLocation === profile.location ? profile.latitude : undefined);
          setLongitude(typeof draftLongitude === "number" ? draftLongitude : draftLocation === profile.location ? profile.longitude : undefined);
          setRegion(draftString(fields, "region", profile.region));
          setHometown(draftString(fields, "hometown", profile.hometown ?? ""));
          setBio(draftString(fields, "bio", profile.bio));
          setAboutMe(draftString(fields, "aboutMe", profile.aboutMe ?? ""));
          setOccupation(draftString(fields, "occupation", profile.occupation));
          setEducation(draftString(fields, "education", profile.education));
          setInterests(draftList(fields, "interests", profile.interests));
          setPhotos(joinList(profile.photos));
          setDialect(draftString(fields, "dialect", profile.kurdishCulture.dialect));
          setMotherTongueLevel(draftOption(fields, "motherTongueLevel", profile.kurdishCulture.motherTongueLevel, TONGUE_OPTIONS));
          setTribe(draftString(fields, "tribe", profile.kurdishCulture.tribe ?? ""));
          setTraditionalDance(draftString(fields, "traditionalDance", joinList(profile.kurdishCulture.traditionalDance)));
          setFavoriteKurdishMusic(draftString(fields, "favoriteKurdishMusic", joinList(profile.kurdishCulture.favoriteKurdishMusic)));
          setKurdishValues(draftString(fields, "kurdishValues", joinList(profile.kurdishCulture.kurdishValues)));
          setOtherLanguages(draftString(fields, "otherLanguages", joinList(profile.kurdishCulture.otherLanguages)));
          setNewrozCelebration(draftString(fields, "newrozCelebration", profile.kurdishCulture.newrozCelebration ?? ""));
          setConnectionToHomeland(draftString(fields, "connectionToHomeland", profile.kurdishCulture.connectionToHomeland ?? ""));
          setLookingFor(draftOption(fields, "lookingFor", profile.dating.lookingFor, LOOKING_FOR_OPTIONS));
          setRelationshipStatus(draftOption(fields, "relationshipStatus", profile.dating.relationshipStatus, RELATIONSHIP_OPTIONS));
          setHeight(draftString(fields, "height", profile.dating.height ?? ""));
          setBodyType(draftString(fields, "bodyType", profile.dating.bodyType ?? ""));
          setReligion(draftString(fields, "religion", profile.dating.religion));
          setLoveLanguage(draftString(fields, "loveLanguage", profile.dating.loveLanguage));
          setWantsChildren(draftOption(fields, "wantsChildren", profile.dating.wantsChildren, CHILDREN_OPTIONS));
          setIdealDate(draftString(fields, "idealDate", profile.dating.idealDate ?? ""));
          setGreenFlags(draftString(fields, "greenFlags", joinList(profile.dating.greenFlags)));
          setDealbreakers(draftString(fields, "dealbreakers", joinList(profile.dating.dealbreakers)));
          setActiveStep(draft.activeStep);
        } else {
          setActiveStep(firstIncompleteStep(profile));
        }

        finishRestore();
      })
      .catch(() => {
        if (isMounted && !timedOut && account.isCurrent()) restoreFailed();
      })
      .finally(() => clearTimeout(timeout));

    return () => {
      isMounted = false;
      clearTimeout(timeout);
    };
  }, [account, draftSession, profile]);

  const makePayload = useCallback((): Partial<UserProfile> => ({
    name: name.trim(),
    age: parsedAge,
    birthDate,
    gender,
    location: location.trim(),
    latitude,
    longitude,
    region: region.trim(),
    hometown: hometown.trim(),
    bio: bio.trim(),
    aboutMe: aboutMe.trim(),
    occupation: occupation.trim(),
    education: education.trim(),
    interests: activeInterests,
    photos: photoList,
    avatar: firstValidPhoto(photos, profile.avatar),
    kurdishCulture: {
      ...profile.kurdishCulture,
      dialect: dialect.trim(),
      tribe: tribe.trim(),
      motherTongueLevel,
      traditionalDance: splitList(traditionalDance),
      favoriteKurdishMusic: splitList(favoriteKurdishMusic),
      kurdishValues: splitList(kurdishValues),
      otherLanguages: splitList(otherLanguages),
      newrozCelebration: newrozCelebration.trim(),
      connectionToHomeland: connectionToHomeland.trim(),
    },
    dating: {
      ...profile.dating,
      lookingFor,
      relationshipStatus,
      height: height.trim(),
      bodyType: bodyType.trim(),
      religion: religion.trim(),
      loveLanguage: loveLanguage.trim(),
      wantsChildren,
      idealDate: idealDate.trim(),
      greenFlags: splitList(greenFlags),
      dealbreakers: splitList(dealbreakers),
    },
  }), [
    profile,
    name,
    parsedAge,
    birthDate,
    gender,
    location,
    latitude,
    longitude,
    region,
    hometown,
    bio,
    aboutMe,
    occupation,
    education,
    activeInterests,
    photos,
    dialect,
    tribe,
    motherTongueLevel,
    traditionalDance,
    favoriteKurdishMusic,
    kurdishValues,
    otherLanguages,
    newrozCelebration,
    connectionToHomeland,
    lookingFor,
    relationshipStatus,
    height,
    bodyType,
    religion,
    loveLanguage,
    wantsChildren,
    idealDate,
    greenFlags,
    dealbreakers,
    photoList,
  ]);
  const draftProfile = useMemo(() => ({ ...profile, ...makePayload() } as UserProfile), [makePayload, profile]);
  const completionReport = useMemo(() => getProfileCompletionReport(draftProfile), [draftProfile]);
  const canSave = completionReport.canUseSwipe;

  const draftFields = useMemo(() => ({
    location,
    latitude: hasResolvedPublicLocation(location, latitude, longitude) ? latitude : undefined,
    longitude: hasResolvedPublicLocation(location, latitude, longitude) ? longitude : undefined,
    region,
    hometown,
    bio,
    aboutMe,
    occupation,
    education,
    interests: activeInterests,
    dialect,
    motherTongueLevel,
    tribe,
    traditionalDance,
    favoriteKurdishMusic,
    kurdishValues,
    otherLanguages,
    newrozCelebration,
    connectionToHomeland,
    lookingFor,
    relationshipStatus,
    height,
    bodyType,
    religion,
    loveLanguage,
    wantsChildren,
    idealDate,
    greenFlags,
    dealbreakers,
  }), [
    location,
    latitude,
    longitude,
    region,
    hometown,
    bio,
    aboutMe,
    occupation,
    education,
    activeInterests,
    dialect,
    motherTongueLevel,
    tribe,
    traditionalDance,
    favoriteKurdishMusic,
    kurdishValues,
    otherLanguages,
    newrozCelebration,
    connectionToHomeland,
    lookingFor,
    relationshipStatus,
    height,
    bodyType,
    religion,
    loveLanguage,
    wantsChildren,
    idealDate,
    greenFlags,
    dealbreakers,
  ]);

  useEffect(() => {
    if (!profile.id || !hasRestoredDraft || isSaving || profileSaved.current || !draftStorageAvailable.current || !account.isCurrent()) {
      return;
    }
    const snapshot = JSON.stringify({ activeStep, fields: draftFields });
    if (draftSnapshot.current === null) { draftSnapshot.current = snapshot; return; }
    if (draftSnapshot.current === snapshot && draftWritesPending.current === 0) return;

    const timeout = setTimeout(() => {
      if (!account.isCurrent() || savePending.current || profileSaved.current || !draftStorageAvailable.current) return;
      draftWritesPending.current += 1;
      void draftSession.save({
        activeStep,
        updatedAt: new Date().toISOString(),
        fields: draftFields,
      }).then(() => { if (account.isCurrent()) draftSnapshot.current = snapshot; }).catch(() => {
        draftStorageAvailable.current = false;
        if (account.isCurrent()) setDraftWarning("Your latest changes could not be saved on this device. Keep this screen open and finish your profile. An existing draft will not be overwritten.");
      }).finally(() => { draftWritesPending.current -= 1; });
    }, 450);

    return () => clearTimeout(timeout);
  }, [account, activeStep, draftFields, draftSession, hasRestoredDraft, isSaving, profile.id]);

  const detectCurrentLocation = useCallback(async (options: { silent?: boolean } = {}) => {
    if (locationBusyRef.current || isSaving || !account.isCurrent()) {
      return;
    }

    const silent = options.silent ?? false;
    const requestId = ++locationRequestIdRef.current;
    locationBusyRef.current = true;
    setIsLocating(true);
    setShowLocationFallback(false);
    setLocationStatus(null);
    try {
      const coords = await locatePhone(() => locationRequestIdRef.current === requestId && account.isCurrent());
      if (!coords || locationRequestIdRef.current !== requestId || !account.isCurrent()) return;
      const nextLatitude = coords.latitude;
      const nextLongitude = coords.longitude;

      const resolvedLocation = await resolveCityCountry(nextLatitude, nextLongitude, () => locationRequestIdRef.current === requestId && account.isCurrent());
      if (locationRequestIdRef.current !== requestId || !account.isCurrent()) return;
      const nextLocation = formatCityCountry(resolvedLocation);

      setLatitude(nextLatitude);
      setLongitude(nextLongitude);
      if (nextLocation) {
        setLocation(nextLocation);
        setManualLocation(nextLocation);
        setShowLocationFallback(false);
        setLocationStatus(null);
      } else {
        setShowLocationFallback(true);
        if (!silent) {
          setLocationStatus("Your location was found, but the city lookup could not finish. Try again in a moment.");
        }
      }
    } catch (error) {
      if (locationRequestIdRef.current === requestId && account.isCurrent()) {
        setShowLocationFallback(true);
        if (!silent) {
          const message = error instanceof Error ? error.message : "";
          setLocationStatus([LOCATION_DENIED, LOCATION_UNAVAILABLE, CITY_LOOKUP_UNAVAILABLE].includes(message) ? message : LOCATION_UNAVAILABLE);
        }
      }
    } finally {
      if (locationRequestIdRef.current === requestId && account.isCurrent()) {
        locationBusyRef.current = false;
        setIsLocating(false);
      }
    }
  }, [account, isSaving]);

  const editCurrentLocation = useCallback(() => {
    if (isSaving || !account.isCurrent()) return;
    autoLocationRequestedRef.current = true;
    setShowLocationFallback(true);
    setLocationStatus(null);
  }, [account, isSaving]);

  const updateManualLocation = useCallback((value: string) => {
    autoLocationRequestedRef.current = true;
    locationRequestIdRef.current += 1;
    locationBusyRef.current = false;
    setIsLocating(false);
    setIsResolvingManualLocation(false);
    setManualLocation(value);
    setLocationStatus(null);
    if (value.trim() !== location.trim()) {
      setLocation("");
      setLatitude(undefined);
      setLongitude(undefined);
    }
  }, [location]);

  const findManualLocation = useCallback(async () => {
    if (locationBusyRef.current || isSaving || !account.isCurrent()) {
      return;
    }

    const requestId = ++locationRequestIdRef.current;
    setIsLocating(false);
    const query = manualLocation.trim();
    const parts = query.split(",").map((part) => part.trim()).filter(Boolean);
    if (parts.length !== 2) {
      setLocationStatus("Enter both city and country, for example Oslo, Norway.");
      return;
    }

    locationBusyRef.current = true;
    setIsResolvingManualLocation(true);
    setLocationStatus(null);
    try {
      const resolvedLocation = await resolveManualCityCountry(query, () => locationRequestIdRef.current === requestId && account.isCurrent());
      if (locationRequestIdRef.current !== requestId || !account.isCurrent()) return;
      if (!resolvedLocation) {
        setLocationStatus("Could not find that city and country. Check the spelling and try again.");
        return;
      }

      const nextLocation = formatCityCountry(resolvedLocation);
      setLocation(nextLocation);
      setManualLocation(nextLocation);
      setLatitude(resolvedLocation.latitude);
      setLongitude(resolvedLocation.longitude);
      setShowLocationFallback(false);
      setLocationStatus(null);
    } catch {
      if (locationRequestIdRef.current === requestId && account.isCurrent()) setLocationStatus(CITY_LOOKUP_UNAVAILABLE);
    } finally {
      if (locationRequestIdRef.current === requestId && account.isCurrent()) {
        locationBusyRef.current = false;
        setIsResolvingManualLocation(false);
      }
    }
  }, [account, isSaving, manualLocation]);

  const toggleInterest = useCallback((interest: string) => {
    if (isSaving) {
      return;
    }
    setInterests((current) => current.includes(interest) ? current.filter((item) => item !== interest) : [...current, interest]);
  }, [isSaving]);

  const toggleOccupation = useCallback((option: string) => {
    if (isSaving) {
      return;
    }
    setOccupation((current) => {
      const currentValues = splitList(current);
      const nextValues = currentValues.includes(option) ? currentValues.filter((item) => item !== option) : [...currentValues, option];
      return joinList(nextValues);
    });
  }, [isSaving]);

  const toggleDelimitedChoice = useCallback((setter: React.Dispatch<React.SetStateAction<string>>, option: string) => {
    if (isSaving) {
      return;
    }
    setter((current) => {
      const currentValues = splitList(current);
      const nextValues = currentValues.includes(option) ? currentValues.filter((item) => item !== option) : [...currentValues, option];
      return joinList(nextValues);
    });
  }, [isSaving]);

  useEffect(() => {
    if (!hasRestoredDraft || autoLocationRequestedRef.current || latitude !== undefined || longitude !== undefined) {
      return;
    }
    autoLocationRequestedRef.current = true;
    void detectCurrentLocation({ silent: true });
  }, [detectCurrentLocation, hasRestoredDraft, latitude, longitude]);

  const saveProfile = async () => {
    if (!canSave || isSaving || savePending.current || pickerPending.current || profileSaved.current || !account.isCurrent() || !authUserId || profile.id !== authUserId) return;
    savePending.current = true;
    setIsSaving(true);
    setStatus(null);
    const imageReader = profileImages.retain(photoList);
    try {
      let payload = makePayload();
      let uploadedPhotos: string[] = [];
      try {
        uploadedPhotos = isSupabaseAuthEnabled()
          ? await replaceSupabaseProfilePhotos(profile.id, photoList, (uploaded, total) => {
              if (account.isCurrent()) setStatus(`Uploaded ${uploaded}/${total} profile photos.`);
            }, (retryPhotos) => {
              if (account.isCurrent()) setPhotos(joinList(retryPhotos));
            }, photoRetryState)
          : await uploadImageReferences(photoList);
      } catch (error) {
        if (!account.isCurrent()) return;
        setActiveStep(3);
        setStatus(profilePhotoUploadMessage(error));
        return;
      }
      if (!account.isCurrent()) return;
      payload = {
        ...payload,
        photos: uploadedPhotos,
        avatar: uploadedPhotos[0] ?? profile.avatar,
      };
      imageReader.preserve(payload.avatar ? [...uploadedPhotos, payload.avatar] : uploadedPhotos);
      const updated = await updateLiveCurrentUserProfile(payload, authUserId, account.isCurrent);
      if (!account.isCurrent() || updated.id !== authUserId) return;
      profileSaved.current = true;
      draftStorageAvailable.current = false;
      let cleanupFailed = false;
      try { await draftSession.retire(); } catch { cleanupFailed = true; }
      if (!account.isCurrent()) return;
      queryClient.setQueryData(queryKeys.profiles.currentUser, updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.live }).catch(() => undefined);
      router.replace("/swipe");
      if (cleanupFailed) showAppAlert("Profile saved", "Your profile was saved successfully, but its local draft could not be cleared from this device.");
    } catch (error) {
      if (account.isCurrent()) setStatus(error instanceof Error ? error.message : "Could not save profile");
    } finally {
      imageReader.release();
      if (account.isCurrent() && !profileSaved.current) { savePending.current = false; setIsSaving(false); }
    }
  };

  const goNext = () => {
    if (!stepComplete[activeStep]) {
      return;
    }
    setActiveStep((step) => Math.min(step + 1, ONBOARDING_STEPS.length - 1));
  };

  const goBack = () => setActiveStep((step) => Math.max(step - 1, 0));

  useEffect(() => {
    const timeout = setTimeout(() => {
      scrollRef.current?.scrollTo({ y: 0, animated: !reducedMotion });
    }, 50);
    return () => clearTimeout(timeout);
  }, [activeStep, reducedMotion]);

  const pickProfilePhotos = useCallback(async () => {
    if (pickerPending.current || savePending.current || isPickingPhotos || isSaving || !account.isCurrent()) {
      return;
    }

    const remainingSlots = MAX_ONBOARDING_PHOTOS - photoList.length;
    if (remainingSlots <= 0) {
      showAppAlert("Photo limit reached", `You can add up to ${MAX_ONBOARDING_PHOTOS} profile photos.`);
      return;
    }

    pickerPending.current = true;
    setIsPickingPhotos(true);
    const imageLease = createPickedImageLease();
    try {
      const pickedUris = await pickImageUris({
        lease: imageLease,
        isCurrent: account.isCurrent,
        allowsMultipleSelection: true,
        errorMessage: "Could not open your photo library. Choose image files in JPG, PNG, or WebP format.",
        errorTitle: "Could not choose photos",
        permissionMessage: "Allow photo access to choose profile photos from your device.",
        selectionLimit: remainingSlots,
      });
      if (!account.isCurrent() || pickedUris.length === 0) {
        return;
      }
      if (!profileImages.hold(imageLease, pickedUris)) return;

      const nextPhotos = [...photoList];
      pickedUris.forEach((uri) => {
        if (nextPhotos.length < MAX_ONBOARDING_PHOTOS && !nextPhotos.includes(uri)) {
          nextPhotos.push(uri);
        }
      });
      setPhotos(joinList(nextPhotos));
    } finally {
      imageLease.release();
      pickerPending.current = false;
      if (account.isCurrent()) setIsPickingPhotos(false);
    }
  }, [account, isPickingPhotos, isSaving, photoList, profileImages]);

  const removeProfilePhoto = useCallback((photo: string) => {
    if (isSaving || isPickingPhotos) {
      return;
    }
    setPhotos(joinList(photoList.filter((item) => item !== photo)));
  }, [isPickingPhotos, isSaving, photoList]);

  const isFieldDisabled = isSaving;

  if (!hasRestoredDraft) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background, justifyContent: "center", padding: 24 }]}>
        <Stack.Screen options={{ headerShown: false }} />
        {currentUserQuery.isError ? <>
          <Text style={[styles.status, { color: colors.destructive }]}>Could not load your profile. Please try again.</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Try again" style={[styles.secondaryButton, { backgroundColor: colors.secondary }]} onPress={() => { void currentUserQuery.refetch(); }}>
            <Text style={{ color: colors.foreground }}>Try again</Text>
          </TouchableOpacity>
        </> : <ActivityIndicator accessibilityLabel="Loading your profile" aria-label="Loading your profile" color={colors.primary} />}
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={[styles.screen, { backgroundColor: colors.background }]} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Stack.Screen options={{ headerShown: false }} />
      <LinearGradient colors={colors.isDark ? ["#101713", "#18211B", "#101713"] : [KurdLoveBrand.canvasWarm, KurdLoveBrand.canvas, KurdLoveBrand.surface]} style={StyleSheet.absoluteFill} />
      <ScrollView ref={scrollRef} contentContainerStyle={[styles.content, { paddingTop: topInset + 16, paddingBottom: bottomInset + 38 }]} keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"} keyboardShouldPersistTaps="handled">
        {draftWarning ? <Text testID="onboarding-draft-warning" accessibilityRole="alert" style={[styles.status, { color: colors.destructive }]}>{draftWarning}</Text> : null}
        {draftWarning && !isSaving ? <OnboardingDraftCleanup account={account} compact onCleared={() => setDraftWarning("The saved draft was removed. Your current entries are still here but are not saved on this device.")} /> : null}
        {hasLegacyDraft ? <Text testID="onboarding-legacy-draft" style={[styles.photoHint, { color: colors.mutedForeground }]}>An older profile draft is stored on this device. It has not been opened or deleted because its app environment cannot be verified.</Text> : null}
        <BlurView tint={colors.blurTint} intensity={Platform.OS === "web" ? 36 : 58} style={[styles.heroGlass, { borderColor: colors.glassBorder }]}>
          <Image source={activeStepMeta.image} style={styles.heroImage} resizeMode="cover" />
          <LinearGradient colors={["rgba(16,23,19,0.10)", "rgba(16,23,19,0.62)", "rgba(16,23,19,0.90)"]} style={StyleSheet.absoluteFill} />
          <View style={styles.brandRow}>
            <AppBrandBadge />
            <Text style={styles.heroStepCounter}>Step {activeStep + 1} of {ONBOARDING_STEPS.length}</Text>
          </View>
          <View style={styles.heroCopy}>
            <Text style={styles.heroEyebrow}>{"// "}{activeStepMeta.eyebrow}</Text>
            <Text style={styles.heroTitle}>{activeStepMeta.question}</Text>
            <Text style={styles.heroSubtitle}>{activeStepMeta.detail}</Text>
          </View>
          <View style={styles.progressWrap}>
            <View style={styles.heroProgressTrack}>
              <View style={[styles.heroProgressFill, { width: `${completionPercent}%` }]} />
            </View>
            <Text style={styles.heroProgressText}>{completionPercent}% profile journey</Text>
          </View>
        </BlurView>

        {currentUserQuery.isLoading ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator accessibilityLabel="Loading your profile" aria-label="Loading your profile" color={colors.primary} />
          </View>
        ) : null}

        <View style={[styles.stepper, { backgroundColor: colors.card, borderColor: colors.glassBorder }]}>
          {ONBOARDING_STEPS.map((step, index) => {
            const selected = activeStep === index;
            const complete = index < activeStep;
            return (
              <TouchableOpacity key={step} testID={`onboarding-step-${step.toLowerCase()}`} accessibilityRole="button" accessibilityLabel={`Open ${step} step`} accessibilityState={{ selected, disabled: isSaving || (index > activeStep && !stepComplete[activeStep]) }} disabled={isSaving || (index > activeStep && !stepComplete[activeStep])} style={styles.stepItem} onPress={() => setActiveStep(index)} activeOpacity={0.75}>
                <View style={[styles.stepDot, { backgroundColor: selected || complete ? colors.primary : colors.secondary, borderColor: selected || complete ? colors.primary : colors.border }]}>
                  <Text style={[styles.stepDotText, { color: selected || complete ? colors.primaryButtonText : colors.mutedForeground }]}>{index + 1}</Text>
                </View>
                <Text style={[styles.stepPillText, { color: selected ? colors.foreground : colors.mutedForeground }]}>{step}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {isLaunchQaModeEnabled ? <LaunchQaGuide items={launchQaChecklist} /> : null}

        <Animated.View style={stepCardAnimatedStyle}>
        {activeStep === 0 ? <View style={styles.sceneStack}>
          <SceneCard counter="01 / 04" eyebrow="Account basics" title={hasSavedAccountBasics ? "Check your saved identity." : "Start with your identity."} image={require("@/assets/images/welcome-user-love-mountain.png")} icon={<BookHeart size={18} color="#FFFFFF" />}>
            <Field label="Display name" value={name} onChangeText={() => {}} placeholder="Your display name" maxLength={80} disabled />
            <View style={[styles.displayNameNotice, { backgroundColor: colors.cardAlt, borderColor: colors.border }]}>
              <Text style={[styles.displayNameNoticeText, { color: colors.foreground }]}>{DISPLAY_NAME_LOCK_NOTICE} {DISPLAY_NAME_MODERATION_NOTICE}</Text>
              <Text style={[styles.displayNameNoticeKurdish, { color: colors.mutedForeground }]}>{DISPLAY_NAME_MODERATION_NOTICE_KU}</Text>
            </View>
            <BirthdaySelector value={birthDate} onChange={setBirthDate} disabled={isFieldDisabled} label="Birthday" testIDPrefix="onboarding-birthdate" />
            <ChoiceGrid label="I am" options={GENDER_OPTIONS} value={gender} onChange={(value) => setGender(value as UserProfile["gender"])} disabled={isFieldDisabled} testIDPrefix="onboarding-gender" />
            {hasSavedAccountBasics ? <Text style={[styles.savedBasicsMeta, { color: colors.mutedForeground }]}>Saved birthday gives public age {parsedAge}. You can correct it here before continuing.</Text> : null}
          </SceneCard>
          {isLocating ? (
            <View testID="onboarding-location-progress" style={styles.loadingRow}>
              <ActivityIndicator accessibilityLabel="Detecting your location" aria-label="Detecting your location" color={colors.primary} />
              <Text style={[styles.locationDescription, { color: colors.mutedForeground }]}>Detecting location...</Text>
            </View>
          ) : null}
          {hasResolvedPublicLocation(location, latitude, longitude) && !showLocationFallback ? (
            <View testID="onboarding-location-confirmation" style={[styles.locationPanel, { backgroundColor: colors.primary + "0D", borderColor: colors.primary + "26" }]}>
              <View style={styles.locationHeaderRow}>
                <MapPin size={18} color={colors.primary} />
                <View style={styles.locationHeaderCopy}>
                  <Text style={[styles.locationDescription, { color: colors.mutedForeground }]}>Current city and country</Text>
                  <Text testID="onboarding-resolved-city" translate={false} style={[styles.locationTitle, { color: colors.foreground }]}>{location}</Text>
                </View>
                <TouchableOpacity testID="onboarding-edit-location" accessibilityRole="button" accessibilityLabel={`${t("Edit")}: ${t("Current city and country")}`} accessibilityState={{ disabled: isFieldDisabled }} disabled={isFieldDisabled} onPress={editCurrentLocation} style={{ minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" }}>
                  <Pencil size={19} color={colors.primary} />
                </TouchableOpacity>
              </View>
            </View>
          ) : null}
          {showLocationFallback ? (
            <View testID="onboarding-location-fallback" style={[styles.locationPanel, { backgroundColor: colors.primary + "0D", borderColor: colors.primary + "26" }]}>
              <View style={styles.locationHeaderRow}>
                <View style={[styles.locationIcon, { backgroundColor: colors.primary + "16" }]}>
                  <MapPin size={18} color={colors.primary} />
                </View>
                <View style={styles.locationHeaderCopy}>
                  <Text style={[styles.locationTitle, { color: colors.foreground }]}>{hasResolvedPublicLocation(location, latitude, longitude) ? "Current city and country" : "Location needs attention"}</Text>
                  {!hasResolvedPublicLocation(location, latitude, longitude) ? <Text style={[styles.locationDescription, { color: colors.mutedForeground }]}>Automatic location could not finish. Try again or enter a city so nearby matching can work.</Text> : null}
                </View>
              </View>
              {isLocating ? (
                <View style={[styles.locationButton, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                  <ActivityIndicator accessibilityLabel="Detecting your location" aria-label="Detecting your location" color={colors.primary} />
                  <Text style={[styles.locationButtonText, { color: colors.foreground }]}>Detecting location...</Text>
                </View>
              ) : (
                <TouchableOpacity testID="onboarding-detect-location" accessibilityRole="button" accessibilityLabel="Try automatic location again" accessibilityState={{ disabled: isFieldDisabled }} disabled={isFieldDisabled} style={[styles.locationButton, { backgroundColor: colors.primary, borderColor: colors.primary }, isFieldDisabled && styles.disabled]} onPress={() => { void detectCurrentLocation(); }} activeOpacity={0.75}>
                  <MapPin size={17} color={colors.primaryButtonText} />
                  <Text style={[styles.locationButtonText, { color: colors.primaryButtonText }]}>Try automatic location again</Text>
                </TouchableOpacity>
              )}
              <View style={styles.manualLocationSection}>
                <Text style={[styles.manualLocationDivider, { color: colors.mutedForeground }]}>or enter city and country</Text>
                <Field label="City, country" value={manualLocation} onChangeText={updateManualLocation} placeholder="Oslo, Norway" maxLength={120} disabled={isFieldDisabled || isResolvingManualLocation} />
                <TouchableOpacity
                  testID="onboarding-resolve-location"
                  accessibilityRole="button"
                  accessibilityLabel="Find this city"
                  accessibilityState={{ disabled: isFieldDisabled || isResolvingManualLocation || manualLocation.trim().length < 4 }}
                  disabled={isFieldDisabled || isResolvingManualLocation || manualLocation.trim().length < 4}
                  style={[styles.locationButton, { backgroundColor: colors.secondary, borderColor: colors.border }, (isFieldDisabled || isResolvingManualLocation || manualLocation.trim().length < 4) && styles.disabled]}
                  onPress={findManualLocation}
                  activeOpacity={0.75}
                >
                  {isResolvingManualLocation ? <ActivityIndicator accessibilityLabel="Finding city" aria-label="Finding city" color={colors.primary} /> : <MapPin size={17} color={colors.primary} />}
                  <Text style={[styles.locationButtonText, { color: colors.foreground }]}>{isResolvingManualLocation ? "Finding city..." : "Find this city"}</Text>
                </TouchableOpacity>
              </View>
              {locationStatus ? <Text testID="onboarding-location-status" accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.status, { color: colors.destructive }]}>{locationStatus}</Text> : null}
            </View>
          ) : null}
          <TouchableOpacity
            testID="onboarding-city-attribution"
            accessibilityRole="link"
            accessibilityLabel="City data: OpenStreetMap contributors"
            style={{ minHeight: 44, justifyContent: "center" }}
            onPress={() => { void Linking.openURL("https://www.openstreetmap.org/copyright").catch(() => setStatus("Could not open this document. Please try again later.")); }}
          >
            <Text style={[styles.locationDescription, { color: colors.mutedForeground }]}>City data: OpenStreetMap contributors</Text>
          </TouchableOpacity>
          <SceneCard counter="02 / 04" eyebrow="Kurdish roots" title="Where are you from?" image={require("@/assets/images/welcome-user-food-love.png")} icon={<Flag size={18} color="#FFFFFF" />}>
            <DropdownChoicePicker label="Kurdish region / origin" value={region} options={KURDISH_REGION_OPTIONS} onChange={setRegion} placeholder="Choose Kurdish region" disabled={isFieldDisabled} testIDPrefix="onboarding-region" />
            <DropdownChoicePicker label="Hometown" value={hometown} options={KURDISH_HOMETOWN_OPTIONS} onChange={setHometown} placeholder="Choose or search hometown" searchable disabled={isFieldDisabled} testIDPrefix="onboarding-hometown" />
          </SceneCard>
          <SceneCard counter="03 / 04" eyebrow="Community & work" title="What do you do and study?" image={require("@/assets/images/welcome-services-market-function.png")} icon={<Sparkles size={18} color="#FFFFFF" />}>
            <ChoiceGrid label="Occupation" options={occupationOptions} values={splitList(occupation)} onToggle={toggleOccupation} disabled={isFieldDisabled} searchable searchPlaceholder="Search all occupations" testIDPrefix="onboarding-occupation" />
            <ChoiceGrid label="Education" options={educationOptions} value={education} onChange={setEducation} disabled={isFieldDisabled} testIDPrefix="onboarding-education" />
          </SceneCard>
          <SceneCard counter="04 / 04" eyebrow="Interests" title="Choose what people can match with." image={require("@/assets/images/welcome-kurdish-dance-concert-function.png")} icon={<Heart size={18} color="#FFFFFF" />}>
            <View style={styles.interestIntro}>
              <View style={styles.interestIntroRow}>
                <Text style={[styles.interestIntroTitle, { color: colors.foreground }]}>Interest</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={showAllInterestOptions ? "Show fewer interest options" : "View all interest options"} onPress={() => setShowAllInterestOptions((current) => !current)} activeOpacity={0.75}>
                  <Text style={[styles.viewAllText, { color: colors.primary }]}>{showAllInterestOptions ? "Show less" : "View all"}</Text>
                </TouchableOpacity>
              </View>
              <Text style={[styles.interestIntroText, { color: colors.mutedForeground }]}>
                {t("Select interests to match with people who share similar things in common. {{count}} of 3 selected.", { count: activeInterests.length })}
              </Text>
            </View>
            {profileInterestGroups.map((group) => {
              const options = showAllInterestOptions ? [...group.options] : [...group.options].slice(0, 6);
              return (
                <ChoiceGrid key={group.title} label={group.title} options={options} values={activeInterests} onToggle={toggleInterest} disabled={isFieldDisabled} testIDPrefix={`onboarding-interests-${group.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`} />
              );
            })}
          </SceneCard>
        </View> : null}

        {activeStep === 1 ? <View style={styles.sceneStack}>
          <SceneCard counter="01 / 03" eyebrow="Language" title="Your Kurdish voice." image={require("@/assets/images/welcome-user-community-music.png")} icon={<Flag size={18} color="#FFFFFF" />}>
            <ChoiceGrid label="Kurdish dialects (choose all that apply)" options={dialectOptions} values={splitList(dialect)} onToggle={(option) => toggleDelimitedChoice(setDialect, option)} disabled={isFieldDisabled} testIDPrefix="onboarding-dialect" />
            <ChoiceGrid label="Kurdish level" options={tongueOptions} value={motherTongueLevel} onChange={(value) => setMotherTongueLevel(value as KurdishCultureInfo["motherTongueLevel"])} disabled={isFieldDisabled} testIDPrefix="onboarding-kurdish-level" />
            <DropdownChoicePicker label="Tribe / family identity (optional)" value={tribe} options={tribeOptions} onChange={setTribe} placeholder="Choose or search family identity" searchable disabled={isFieldDisabled} testIDPrefix="onboarding-tribe" />
            <ChoiceGrid label="Other languages you speak (optional)" options={languageOptions} values={splitList(otherLanguages)} onToggle={(option) => toggleDelimitedChoice(setOtherLanguages, option)} disabled={isFieldDisabled} testIDPrefix="onboarding-other-languages" />
          </SceneCard>
          <SceneCard counter="02 / 03" eyebrow="Culture" title="Traditions people can recognize." image={require("@/assets/images/welcome-kurdish-dance-concert-function.png")} icon={<Sparkles size={18} color="#FFFFFF" />}>
            <ChoiceGrid label="Traditional dance" options={kurdishDanceOptions} values={splitList(traditionalDance)} onToggle={(option) => toggleDelimitedChoice(setTraditionalDance, option)} disabled={isFieldDisabled} testIDPrefix="onboarding-traditional-dance" />
            <ChoiceGrid label="Favorite Kurdish music styles" options={kurdishMusicOptions} values={splitList(favoriteKurdishMusic)} onToggle={(option) => toggleDelimitedChoice(setFavoriteKurdishMusic, option)} disabled={isFieldDisabled} testIDPrefix="onboarding-kurdish-music" />
          </SceneCard>
          <SceneCard counter="03 / 03" eyebrow="Homeland" title="Your connection to Kurdistan." image={require("@/assets/images/welcome-kurdistan-map-hero.png")} icon={<BookHeart size={18} color="#FFFFFF" />}>
            <ChoiceGrid label="Connection to homeland (optional)" options={homelandConnectionOptions} value={connectionToHomeland} onChange={setConnectionToHomeland} disabled={isFieldDisabled} testIDPrefix="onboarding-homeland" />
          </SceneCard>
        </View> : null}

        {activeStep === 2 ? <View style={styles.sceneStack}>
          <SceneCard counter="01 / 03" eyebrow="Connection" title="What are you looking for?" image={require("@/assets/images/welcome-user-love-event.png")} icon={<Heart size={18} color="#FFFFFF" />}>
            <ChoiceGrid label="Looking for" options={lookingForOptions} value={lookingFor} onChange={(value) => setLookingFor(value as DatingInfo["lookingFor"])} disabled={isFieldDisabled} testIDPrefix="onboarding-looking-for" />
            <ChoiceGrid label="Relationship status" options={relationshipOptions} value={relationshipStatus} onChange={(value) => setRelationshipStatus(value as DatingInfo["relationshipStatus"])} disabled={isFieldDisabled} testIDPrefix="onboarding-relationship-status" />
          </SceneCard>
          <SceneCard counter="02 / 03" eyebrow="Lifestyle" title="Basic dating details." image={require("@/assets/images/welcome-user-food-love.png")} icon={<Sparkles size={18} color="#FFFFFF" />}>
            <DropdownChoicePicker label="Height" value={height} options={HEIGHT_OPTIONS} onChange={setHeight} placeholder="Choose height in cm" searchable disabled={isFieldDisabled} testIDPrefix="onboarding-height" />
            <ChoiceGrid label="Body type" options={bodyTypeOptions} value={bodyType} onChange={setBodyType} disabled={isFieldDisabled} testIDPrefix="onboarding-body-type" />
            <DropdownChoicePicker label="Religion" value={religion} options={religionOptions} onChange={setReligion} placeholder="Choose religion or preference" disabled={isFieldDisabled} testIDPrefix="onboarding-religion" />
            <ChoiceGrid label="Children" options={childrenOptions} value={wantsChildren} onChange={(value) => setWantsChildren(value as DatingInfo["wantsChildren"])} disabled={isFieldDisabled} testIDPrefix="onboarding-children" />
          </SceneCard>
          <SceneCard counter="03 / 03" eyebrow="Chemistry" title="How love feels to you." image={require("@/assets/images/welcome-match-card.png")} icon={<Heart size={18} color="#FFFFFF" />}>
            <ChoiceGrid label="Love language" options={loveLanguageOptions} values={splitList(loveLanguage)} onToggle={(option) => toggleDelimitedChoice(setLoveLanguage, option)} disabled={isFieldDisabled} testIDPrefix="onboarding-love-language" />
          </SceneCard>
        </View> : null}

        {activeStep === 3 ? <View style={styles.sceneStack}>
        <SceneCard counter="01 / 02" eyebrow="Profile gallery" title="Add photos from your device." image={require("@/assets/images/welcome-match-card.png")} icon={<Camera size={18} color="#FFFFFF" />}>
          <TouchableOpacity testID="onboarding-pick-photos" accessibilityRole="button" accessibilityLabel="Choose profile photos from device" accessibilityState={{ disabled: isSaving || isPickingPhotos, busy: isPickingPhotos }} disabled={isSaving || isPickingPhotos} style={[styles.pickPhotoButton, (isSaving || isPickingPhotos) && styles.disabled]} onPress={pickProfilePhotos} activeOpacity={0.75}>
            <LinearGradient colors={[colors.primary, colors.primary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
            {isPickingPhotos ? <ActivityIndicator accessibilityLabel="Opening photo picker" aria-label="Opening photo picker" color={colors.primaryButtonText} /> : <Camera size={18} color={colors.primaryButtonText} />}
            <Text style={[styles.pickPhotoText, { color: colors.primaryButtonText }]}>{isPickingPhotos ? "Opening..." : "Choose photos"}</Text>
          </TouchableOpacity>
          {photoList.length > 0 ? (
            <View style={styles.photoChipGrid}>
              {photoList.map((photo, index) => (
                <TouchableOpacity key={`${photo}-${index}`} testID={`onboarding-remove-photo-${index}`} accessibilityRole="button" accessibilityLabel={`Remove profile photo ${index + 1}`} accessibilityState={{ disabled: isSaving || isPickingPhotos }} disabled={isSaving || isPickingPhotos} style={[styles.photoChip, { backgroundColor: colors.secondary, borderColor: colors.border }, (isSaving || isPickingPhotos) && styles.disabled]} onPress={() => removeProfilePhoto(photo)} activeOpacity={0.75}>
                  <Image source={{ uri: photo }} style={styles.photoThumbnail} resizeMode="cover" />
                  <View style={[styles.photoRemoveIcon, { backgroundColor: colors.destructive }]}>
                    <X size={14} color="#FFFFFF" />
                  </View>
                  <Text style={[styles.photoChipText, { color: colors.foreground }]} numberOfLines={1}>Photo {index + 1}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
          <Text style={[styles.photoHint, { color: colors.mutedForeground }]}>Upload JPG, PNG, or WebP images from your device. Add at least one photo, up to {MAX_ONBOARDING_PHOTOS}.</Text>
          <Text style={[styles.photoHint, { color: colors.mutedForeground }]}>Newly selected photos stay in this session. Finish your profile before closing, or select them again when you return.</Text>
        </SceneCard>
        <SceneCard counter="02 / 02" eyebrow="Your words" title="Finish with your own introduction." image={require("@/assets/images/welcome-community-card.png")} icon={<BookHeart size={18} color="#FFFFFF" />}>
          <Field label="Short bio" value={bio} onChangeText={setBio} writingPrompt="Write one clear sentence that quickly introduces your personality." profilePlacement="Swipe cards and profile previews" placeholder="For example: Calm, ambitious, and happiest around family and good music." maxLength={180} minimumLength={12} showCount disabled={isFieldDisabled} />
          <Field label="About me" value={aboutMe} onChangeText={setAboutMe} writingPrompt="Share your personality, everyday life, values, and what matters to you." profilePlacement="The About me section on your full profile" placeholder="For example: I enjoy a balanced life with family, friends, nature, and meaningful conversations." multiline maxLength={800} minimumLength={24} showCount disabled={isFieldDisabled} />
          <Field label="Ideal date (optional)" value={idealDate} onChangeText={setIdealDate} writingPrompt="Describe an activity or atmosphere you would genuinely enjoy together." profilePlacement="The Dating section on your full profile" placeholder="For example: Coffee and a walk, followed by dinner somewhere quiet." multiline maxLength={500} showCount disabled={isFieldDisabled} />
        </SceneCard>
        </View> : null}
        </Animated.View>

        {status ? <Text style={[styles.status, { color: statusIsError ? colors.destructive : colors.primary }]}>{status}</Text> : null}
        <OnboardingHelper step={activeStep} aboutComplete={aboutStepComplete} aboutMissingItems={aboutMissingItems} datingComplete={datingStepComplete} finishComplete={finishStepComplete} canSave={canSave} />

        <View style={styles.actionRow}>
          {activeStep > 0 ? (
            <TouchableOpacity testID="onboarding-back" accessibilityRole="button" accessibilityLabel="Back to previous onboarding step" accessibilityState={{ disabled: isSaving }} disabled={isSaving} style={[styles.secondaryButton, { backgroundColor: colors.secondary, borderColor: colors.border }, isSaving && styles.disabled]} onPress={goBack} activeOpacity={0.75}>
              <Text style={[styles.secondaryButtonText, { color: colors.foreground }]}>Back</Text>
            </TouchableOpacity>
          ) : null}
          {isLastStep ? (
            <TouchableOpacity testID="onboarding-save-profile" accessibilityRole="button" accessibilityLabel="Save complete dating profile" accessibilityState={{ disabled: !canSave || isSaving, busy: isSaving }} disabled={!canSave || isSaving} style={[styles.saveButton, { backgroundColor: canSave ? colors.primary : colors.secondary }, (!canSave || isSaving) && styles.disabled]} onPress={saveProfile} activeOpacity={0.8}>
              {canSave ? <LinearGradient colors={[colors.primary, colors.primary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} /> : null}
              {isSaving ? <ActivityIndicator accessibilityLabel="Saving your profile" aria-label="Saving your profile" color={colors.primaryButtonText} /> : <Sparkles size={17} color={canSave ? colors.primaryButtonText : colors.mutedForeground} />}
              <Text style={[styles.saveText, { color: canSave ? colors.primaryButtonText : colors.mutedForeground }]}>{isSaving ? "Saving..." : "Open Swipe"}</Text>
              {!isSaving ? <ArrowRight size={18} color={canSave ? colors.primaryButtonText : colors.mutedForeground} /> : null}
            </TouchableOpacity>
          ) : (
            <TouchableOpacity testID="onboarding-next" accessibilityRole="button" accessibilityLabel="Continue onboarding" accessibilityState={{ disabled: !stepComplete[activeStep] }} disabled={!stepComplete[activeStep]} style={[styles.saveButton, { backgroundColor: stepComplete[activeStep] ? colors.primary : colors.secondary }, !stepComplete[activeStep] && styles.disabled]} onPress={goNext} activeOpacity={0.8}>
              {stepComplete[activeStep] ? <LinearGradient colors={[colors.primary, colors.primary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} /> : null}
              <Text style={[styles.saveText, { color: stepComplete[activeStep] ? colors.primaryButtonText : colors.mutedForeground }]}>Continue</Text>
              <ArrowRight size={18} color={stepComplete[activeStep] ? colors.primaryButtonText : colors.mutedForeground} />
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function LaunchQaGuide({ items }: { items: LaunchQaChecklistItem[] }) {
  const { colors } = useTheme();

  return (
    <View style={[styles.launchQaGuide, { backgroundColor: colors.card, borderColor: colors.primary + "33" }]}>
      <View style={styles.launchQaGuideHeader}>
        <Text style={[styles.launchQaGuideKicker, { color: colors.primary }]}>Launch QA</Text>
        <Text style={[styles.launchQaGuideTitle, { color: colors.foreground }]}>Real tester checklist</Text>
      </View>
      {items.map((item) => (
        <View key={item.title} style={styles.launchQaGuideItem}>
          <Text style={[styles.launchQaGuideItemTitle, { color: colors.foreground }]}>{item.title}</Text>
          <Text style={[styles.launchQaGuideItemDetail, { color: colors.mutedForeground }]}>{item.detail}</Text>
        </View>
      ))}
    </View>
  );
}

function SceneCard({ counter, eyebrow, title, image, icon, children }: { counter: string; eyebrow: string; title: string; image: number; icon: React.ReactNode; children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={styles.sceneCard}>
      <Image source={image} style={styles.sceneCardImage} resizeMode="cover" />
      <LinearGradient colors={["rgba(16,23,19,0.08)", "rgba(16,23,19,0.60)", "rgba(16,23,19,0.90)"]} style={StyleSheet.absoluteFill} />
      <View pointerEvents="none" style={styles.sceneCornerTop} />
      <View pointerEvents="none" style={styles.sceneCornerBottom} />
      <View style={styles.sceneCardHeader}>
        <View style={styles.sceneCardMeta}>
          <Text style={styles.sceneCardCounter}>{counter}</Text>
          <Text style={styles.sceneCardEyebrow}>{eyebrow}</Text>
        </View>
        <View style={styles.sceneCardIcon}>{icon}</View>
      </View>
      <Text style={styles.sceneCardTitle}>{title}</Text>
      <View style={[styles.sceneGlass, { backgroundColor: colors.card + "E8", borderColor: colors.glassBorder }]}>
        {children}
      </View>
    </View>
  );
}

function Field({ label, value, onChangeText, placeholder, writingPrompt, profilePlacement, multiline, keyboardType = "default", maxLength = 500, minimumLength, showCount = false, disabled = false }: FieldProps & { disabled?: boolean }) {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const [focused, setFocused] = useState(false);
  const testID = `onboarding-field-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
  const wordCount = value.trim() ? value.trim().split(/\s+/).length : 0;
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      {writingPrompt ? <Text style={[styles.fieldPrompt, { color: colors.mutedForeground }]}><Text style={[styles.fieldPromptLabel, { color: colors.foreground }]}>What to write: </Text>{writingPrompt}</Text> : null}
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        aria-disabled={disabled}
        editable={!disabled}
        keyboardType={keyboardType}
        maxLength={maxLength}
        multiline={multiline}
        onBlur={() => setFocused(false)}
        onFocus={() => setFocused(true)}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedForeground}
        style={[styles.input, multiline && styles.inputMultiline, { backgroundColor: colors.cardAlt, borderColor: focused ? colors.primary : colors.border, color: colors.foreground }, focused && styles.inputFocused, disabled && styles.disabledField, WEB_TEXT_INPUT_RESET]}
        textAlignVertical={multiline ? "top" : "center"}
        value={value}
      />
      {profilePlacement ? <Text style={[styles.fieldPlacement, { color: colors.primary }]}>Appears on: {profilePlacement}</Text> : null}
      {showCount ? (
        <View style={styles.fieldCountRow}>
          <Text style={[styles.fieldCountText, { color: colors.mutedForeground }]}>{t(wordCount === 1 ? "{{count}} word" : "{{count}} words", { count: formatAppNumber(wordCount, {}, language) })}</Text>
          <Text style={[styles.fieldCountText, { color: colors.mutedForeground }]}>{minimumLength ? `Minimum ${minimumLength} characters · ` : ""}{value.length}/{maxLength}</Text>
        </View>
      ) : null}
    </View>
  );
}

function OnboardingHelper({ step, aboutComplete, aboutMissingItems, datingComplete, finishComplete, canSave }: { step: number; aboutComplete: boolean; aboutMissingItems: string[]; datingComplete: boolean; finishComplete: boolean; canSave: boolean }) {
  const { colors } = useTheme();

  const text = (() => {
    switch (step) {
      case 0:
        return aboutComplete ? "About step complete" : `Missing: ${aboutMissingItems.join(", ")}`;
      case 1:
        return "All fields optional - share what connects others to your Kurdish heritage";
      case 2:
        return datingComplete ? "Dating intent ready - the remaining choices are optional." : "Choose what you are looking for and your relationship status.";
      case 3:
        if (!finishComplete) {
          return "Add at least 1 photo, a 12-character short bio, and a 24-character About me.";
        }
        return canSave ? "Profile ready - save it to open Swipe." : "A required choice is still missing in an earlier step.";
      default:
        return null;
    }
  })();

  if (!text) {
    return null;
  }

  const showCheck = canSave || (step === 0 && aboutComplete) || (step === 2 && datingComplete) || (step === 3 && finishComplete);

  return (
    <View style={[styles.helperBox, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
      <Text style={[styles.helperText, { color: showCheck ? colors.primary : colors.mutedForeground }]}>{showCheck ? "OK" : "i"}</Text>
      <Text style={[styles.helper, { color: colors.mutedForeground, flex: 1 }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    overflow: "hidden",
  },
  content: {
    paddingHorizontal: 14,
    paddingTop: 16,
    paddingBottom: 38,
    gap: 14,
  },
  brandRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  heroGlass: {
    borderRadius: 8,
    borderWidth: 1,
    overflow: "hidden",
    padding: 16,
    gap: 13,
    minHeight: 238,
    justifyContent: "flex-end",
    shadowColor: KurdLoveBrand.shadow,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
    elevation: 4,
  },
  heroImage: {
    ...StyleSheet.absoluteFill,
    width: "100%",
    height: "100%",
  },
  heroCopy: {
    gap: 8,
  },
  heroEyebrow: {
    color: "rgba(255,255,255,0.84)",
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0,
    textTransform: "uppercase",
  },
  heroTitle: {
    color: "#FFFFFF",
    fontSize: 30,
    lineHeight: 33,
    fontWeight: "900",
    letterSpacing: 0,
  },
  heroSubtitle: {
    color: "rgba(255,255,255,0.82)",
    fontSize: 14,
    lineHeight: 21,
    fontWeight: "600",
  },
  heroStepCounter: {
    color: "rgba(255,255,255,0.84)",
    fontSize: 12,
    fontWeight: "800",
  },
  heroProgressTrack: {
    height: 8,
    borderRadius: 999,
    overflow: "hidden",
    backgroundColor: "rgba(255,255,255,0.22)",
  },
  heroProgressFill: {
    height: "100%",
    borderRadius: 999,
    backgroundColor: "#FFFFFF",
  },
  heroProgressText: {
    color: "rgba(255,255,255,0.82)",
    fontSize: 11,
    fontWeight: "700",
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0,
    textTransform: "uppercase",
  },
  hero: {
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 20,
    alignItems: "center",
    gap: 10,
    shadowColor: KurdLoveBrand.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
    elevation: 4,
  },
  heroIcon: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: 34,
    lineHeight: 37,
    fontWeight: "900",
    letterSpacing: 0,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 21,
    fontWeight: "500",
  },
  stepCounter: {
    fontSize: 12,
    fontWeight: "800",
  },
  progressWrap: {
    gap: 8,
  },
  progressTrack: {
    height: 8,
    borderRadius: 999,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 999,
  },
  progressText: {
    fontSize: 11,
    fontWeight: "700",
  },
  heroChipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 7,
    marginTop: 2,
  },
  heroChip: {
    minHeight: 34,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  heroChipText: {
    fontSize: 11.5,
    fontWeight: "600",
  },
  loadingRow: {
    paddingVertical: 14,
    alignItems: "center",
  },
  stepper: {
    borderRadius: 8,
    borderWidth: 1,
    padding: 7,
    flexDirection: "row",
    gap: 4,
    shadowColor: KurdLoveBrand.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
  },
  stepItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    minHeight: 58,
  },
  stepDot: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  stepDotText: {
    fontSize: 11,
    fontWeight: "900",
  },
  stepPillText: {
    fontSize: 10,
    fontWeight: "700",
  },
  launchQaGuide: {
    borderRadius: 8,
    borderWidth: 1,
    padding: 14,
    gap: 10,
    shadowColor: KurdLoveBrand.shadow,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  launchQaGuideHeader: {
    gap: 3,
  },
  launchQaGuideKicker: {
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0,
    textTransform: "uppercase",
  },
  launchQaGuideTitle: {
    fontSize: 16,
    fontWeight: "900",
  },
  launchQaGuideItem: {
    gap: 2,
  },
  launchQaGuideItemTitle: {
    fontSize: 13,
    fontWeight: "800",
  },
  launchQaGuideItemDetail: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "600",
  },
  sceneStack: {
    gap: 14,
  },
  sceneCard: {
    minHeight: 230,
    borderRadius: 8,
    overflow: "hidden",
    padding: 15,
    gap: 12,
    justifyContent: "flex-end",
    shadowColor: KurdLoveBrand.shadow,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 4,
  },
  sceneCardImage: {
    ...StyleSheet.absoluteFill,
    width: "100%",
    height: "100%",
  },
  sceneCornerTop: {
    position: "absolute",
    top: 16,
    left: 16,
    width: 32,
    height: 32,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderColor: "rgba(255,255,255,0.58)",
  },
  sceneCornerBottom: {
    position: "absolute",
    right: 16,
    bottom: 16,
    width: 32,
    height: 32,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: "rgba(255,255,255,0.38)",
  },
  sceneCardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  sceneCardMeta: {
    gap: 3,
  },
  sceneCardCounter: {
    color: "rgba(255,255,255,0.92)",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0,
  },
  sceneCardEyebrow: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0,
    textTransform: "uppercase",
  },
  sceneCardIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)",
  },
  sceneCardTitle: {
    color: "#FFFFFF",
    fontSize: 25,
    lineHeight: 28,
    fontWeight: "900",
    maxWidth: 340,
  },
  sceneGlass: {
    borderRadius: 8,
    borderWidth: 1,
    padding: 14,
    gap: 14,
  },
  section: {
    borderRadius: 8,
    borderWidth: 1,
    overflow: "hidden",
    padding: 16,
    gap: 16,
    shadowColor: KurdLoveBrand.shadow,
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 3,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 2,
  },
  sectionIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionTitleWrap: {
    flex: 1,
    gap: 1,
  },
  sectionEyebrow: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0,
    textTransform: "uppercase",
  },
  sectionTitle: {
    fontSize: 22,
    fontWeight: "900",
  },
  savedBasicsCard: {
    borderRadius: 8,
    borderWidth: 1,
    padding: 14,
  },
  savedBasicsTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  savedBasicsIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  savedBasicsCopy: {
    flex: 1,
    gap: 2,
  },
  savedBasicsLabel: {
    fontSize: 11,
    fontWeight: "800",
    textTransform: "uppercase",
  },
  savedBasicsName: {
    fontSize: 18,
    fontWeight: "900",
  },
  savedBasicsMeta: {
    fontSize: 12,
    fontWeight: "700",
  },
  field: {
    gap: 8,
  },
  fieldPrompt: {
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 18,
  },
  fieldPromptLabel: {
    fontWeight: "900",
  },
  fieldPlacement: {
    fontSize: 11,
    fontWeight: "800",
    lineHeight: 16,
  },
  label: {
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0,
    textTransform: "uppercase",
  },
  input: {
    minHeight: 58,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: "600",
  },
  inputFocused: {
    shadowColor: KurdLoveBrand.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.10,
    shadowRadius: 14,
    elevation: 2,
  },
  inputMultiline: {
    minHeight: 92,
    lineHeight: 20,
  },
  fieldCountRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  fieldCountText: {
    flexShrink: 1,
    fontSize: 11,
    fontWeight: "700",
  },
  disabledField: {
    opacity: 0.68,
  },
  displayNameNotice: {
    borderWidth: 1,
    borderRadius: 8,
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  displayNameNoticeText: {
    fontSize: 12,
    lineHeight: 18,
    fontWeight: "700",
  },
  displayNameNoticeKurdish: {
    fontSize: 13,
    lineHeight: 21,
    fontWeight: "700",
    textAlign: "right",
    writingDirection: "rtl",
  },
  locationPanel: {
    borderRadius: 8,
    borderWidth: 1,
    gap: 12,
    padding: 15,
  },
  locationHeaderRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
  },
  locationIcon: {
    alignItems: "center",
    borderRadius: 22,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  locationHeaderCopy: {
    flex: 1,
    gap: 2,
  },
  locationTitle: {
    fontSize: 18,
    fontWeight: "800",
  },
  locationDescription: {
    fontSize: 12,
    fontWeight: "500",
    lineHeight: 17,
  },
  locationButton: {
    alignItems: "center",
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    minHeight: 58,
    paddingHorizontal: 16,
  },
  locationButtonText: {
    fontSize: 14,
    fontWeight: "600",
  },
  manualLocationSection: {
    gap: 10,
  },
  manualLocationDivider: {
    fontSize: 11,
    fontWeight: "700",
    textAlign: "center",
    textTransform: "uppercase",
  },
  detectedLocationCard: {
    borderRadius: 8,
    borderWidth: 1,
    gap: 2,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  detectedLocationLabel: {
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  detectedLocationValue: {
    fontSize: 15,
    fontWeight: "700",
  },
  locationHint: {
    fontSize: 11,
    fontWeight: "700",
    lineHeight: 16,
  },
  interestIntro: {
    gap: 6,
    marginTop: 8,
  },
  interestIntroRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  interestIntroTitle: {
    fontSize: 26,
    fontWeight: "800",
  },
  viewAllText: {
    fontSize: 16,
    fontWeight: "700",
  },
  interestIntroText: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: "500",
  },
  aroundMeText: {
    fontSize: 15,
    fontWeight: "800",
    marginTop: 4,
  },
  aroundMeSubText: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "500",
  },
  pickPhotoButton: {
    minHeight: 60,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
    overflow: "hidden",
  },
  pickPhotoText: {
    fontSize: 15,
    fontWeight: "700",
  },
  photoChipGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  photoChip: {
    width: 98,
    borderRadius: 8,
    borderWidth: 1,
    padding: 6,
    gap: 6,
    position: "relative",
  },
  photoThumbnail: { width: "100%", aspectRatio: 1, borderRadius: 6 },
  photoRemoveIcon: { position: "absolute", right: 4, top: 4, width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  photoChipText: {
    fontSize: 12,
    fontWeight: "600",
    textAlign: "center",
  },
  photoHint: { fontSize: 12, lineHeight: 17, fontWeight: "600" },
  helperBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  helperText: {
    fontSize: 12,
    fontWeight: "700",
    width: 20,
    textAlign: "center",
  },
  helper: {
    fontSize: 12,
    lineHeight: 18,
  },
  status: {
    fontSize: 12,
    fontWeight: "700",
    textAlign: "center",
  },
  saveButton: {
    flex: 1,
    minHeight: 60,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
    overflow: "hidden",
    shadowColor: KurdLoveBrand.shadow,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    elevation: 3,
  },
  saveText: {
    fontSize: 14,
    fontWeight: "700",
  },
  actionRow: {
    flexDirection: "row",
    gap: 10,
  },
  secondaryButton: {
    minHeight: 60,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  secondaryButtonText: {
    fontSize: 14,
    fontWeight: "700",
  },
  disabled: {
    opacity: 0.65,
  },
});
