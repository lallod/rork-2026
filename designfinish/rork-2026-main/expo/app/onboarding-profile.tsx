import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, BookHeart, Camera, Flag, Heart, Sparkles, UserRound } from "lucide-react-native";
import AppBrandBadge from "@/components/AppBrandBadge";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useTheme } from "@/contexts/ThemeContext";
import { updateLiveCurrentUserProfile, fetchLiveCurrentUser } from "@/lib/api/profiles";
import { queryKeys } from "@/lib/api/queryKeys";
import { pickImageUris } from "@/lib/media/imagePicker";
import { uploadImageReferences } from "@/lib/media/uploadMedia";
import { fetchLocalCurrentUser, saveLocalCurrentUser } from "@/lib/profiles/localCurrentUser";
import { showAppAlert } from "@/lib/ui/alerts";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { currentUser as fallbackUser, type DatingInfo, type KurdishCultureInfo, type UserProfile } from "@/mocks/users";

type FieldProps = {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  multiline?: boolean;
  keyboardType?: "default" | "number-pad";
  maxLength?: number;
};

const LOOKING_FOR_OPTIONS: DatingInfo["lookingFor"][] = ["serious", "marriage", "friendship", "casual", "open"];
const RELATIONSHIP_OPTIONS: DatingInfo["relationshipStatus"][] = ["single", "divorced", "widowed"];
const TONGUE_OPTIONS: KurdishCultureInfo["motherTongueLevel"][] = ["native", "fluent", "conversational", "basic", "learning"];
const CHILDREN_OPTIONS: DatingInfo["wantsChildren"][] = ["yes", "maybe", "no", "have_and_want_more", "have_and_done"];
const ONBOARDING_STEPS = ["About", "Kurdish", "Dating", "Photos"] as const;
const MAX_ONBOARDING_PHOTOS = 6;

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

export default function OnboardingProfileScreen() {
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const queryClient = useQueryClient();
  const isLiveMode = dataSourceMode === "live";
  const currentUserQuery = useQuery({
    queryKey: isLiveMode ? queryKeys.profiles.currentUser : ["local-current-user", "onboarding"],
    queryFn: isLiveMode ? fetchLiveCurrentUser : fetchLocalCurrentUser,
  });
  const profile = currentUserQuery.data ?? fallbackUser;
  const syncedProfileKeyRef = useRef<string | null>(null);
  const [activeStep, setActiveStep] = useState(0);

  const [name, setName] = useState(profile.name);
  const [age, setAge] = useState(String(profile.age || ""));
  const [location, setLocation] = useState(profile.location);
  const [region, setRegion] = useState(profile.region);
  const [hometown, setHometown] = useState(profile.hometown ?? "");
  const [bio, setBio] = useState(profile.bio);
  const [aboutMe, setAboutMe] = useState(profile.aboutMe ?? "");
  const [occupation, setOccupation] = useState(profile.occupation);
  const [education, setEducation] = useState(profile.education);
  const [interests, setInterests] = useState(joinList(profile.interests));
  const [photos, setPhotos] = useState(joinList(profile.photos));
  const [dialect, setDialect] = useState(profile.kurdishCulture.dialect);
  const [motherTongueLevel, setMotherTongueLevel] = useState<KurdishCultureInfo["motherTongueLevel"]>(profile.kurdishCulture.motherTongueLevel);
  const [tribe, setTribe] = useState(profile.kurdishCulture.tribe ?? "");
  const [traditionalDance, setTraditionalDance] = useState(joinList(profile.kurdishCulture.traditionalDance));
  const [favoriteKurdishFood, setFavoriteKurdishFood] = useState(joinList(profile.kurdishCulture.favoriteKurdishFood));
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
  const [status, setStatus] = useState<string | null>(null);

  const photoList = useMemo(() => splitList(photos).slice(0, MAX_ONBOARDING_PHOTOS), [photos]);
  const parsedAge = Number.parseInt(age, 10);
  const aboutStepComplete = name.trim().length >= 2
    && Number.isFinite(parsedAge)
    && parsedAge >= 18
    && parsedAge <= 100
    && splitList(interests).length >= 3
    && bio.trim().length >= 12
    && aboutMe.trim().length >= 24;
  const photosStepComplete = photoList.length >= 1;
  const stepComplete = [aboutStepComplete, true, true, photosStepComplete];
  const isLastStep = activeStep === ONBOARDING_STEPS.length - 1;
  const canSave = useMemo(() => (
    aboutStepComplete && photosStepComplete
  ), [aboutStepComplete, photosStepComplete]);

  useEffect(() => {
    if (!currentUserQuery.data) {
      return;
    }

    const nextProfile = currentUserQuery.data;
    const nextKey = JSON.stringify({
      id: nextProfile.id,
      name: nextProfile.name,
      age: nextProfile.age,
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
    setAge(String(nextProfile.age || ""));
    setLocation(nextProfile.location);
    setRegion(nextProfile.region);
    setHometown(nextProfile.hometown ?? "");
    setBio(nextProfile.bio);
    setAboutMe(nextProfile.aboutMe ?? "");
    setOccupation(nextProfile.occupation);
    setEducation(nextProfile.education);
    setInterests(joinList(nextProfile.interests));
    setPhotos(joinList(nextProfile.photos));
    setDialect(nextProfile.kurdishCulture.dialect);
    setMotherTongueLevel(nextProfile.kurdishCulture.motherTongueLevel);
    setTribe(nextProfile.kurdishCulture.tribe ?? "");
    setTraditionalDance(joinList(nextProfile.kurdishCulture.traditionalDance));
    setFavoriteKurdishFood(joinList(nextProfile.kurdishCulture.favoriteKurdishFood));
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
  }, [currentUserQuery.data]);

  const makePayload = (): Partial<UserProfile> => ({
    name: name.trim(),
    age: parsedAge,
    location: location.trim(),
    region: region.trim(),
    hometown: hometown.trim(),
    bio: bio.trim(),
    aboutMe: aboutMe.trim(),
    occupation: occupation.trim(),
    education: education.trim(),
    interests: splitList(interests),
    photos: photoList,
    avatar: firstValidPhoto(photos, profile.avatar),
    kurdishCulture: {
      ...profile.kurdishCulture,
      dialect: dialect.trim(),
      tribe: tribe.trim(),
      motherTongueLevel,
      traditionalDance: splitList(traditionalDance),
      favoriteKurdishFood: splitList(favoriteKurdishFood),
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
  });

  const saveProfile = async () => {
    if (!canSave || isSaving) return;
    setIsSaving(true);
    setStatus(null);
    try {
      let payload = makePayload();
      if (isLiveMode) {
        const uploadedPhotos = await uploadImageReferences(photoList);
        payload = {
          ...payload,
          photos: uploadedPhotos,
          avatar: uploadedPhotos[0] ?? profile.avatar,
        };
        const updated = await updateLiveCurrentUserProfile(payload);
        queryClient.setQueryData(queryKeys.profiles.currentUser, updated);
        await queryClient.invalidateQueries({ queryKey: queryKeys.profiles.live });
      } else {
        await saveLocalCurrentUser({ ...profile, ...payload } as UserProfile);
        await queryClient.invalidateQueries({ queryKey: ["local-current-user", "onboarding"] });
      }
      router.replace("/swipe");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not save profile");
    } finally {
      setIsSaving(false);
    }
  };

  const goNext = () => {
    if (!stepComplete[activeStep]) {
      return;
    }
    setActiveStep((step) => Math.min(step + 1, ONBOARDING_STEPS.length - 1));
  };

  const goBack = () => setActiveStep((step) => Math.max(step - 1, 0));

  const pickProfilePhotos = useCallback(async () => {
    if (isPickingPhotos || isSaving) {
      return;
    }

    const remainingSlots = MAX_ONBOARDING_PHOTOS - photoList.length;
    if (remainingSlots <= 0) {
      showAppAlert("Photo limit reached", `You can add up to ${MAX_ONBOARDING_PHOTOS} profile photos.`);
      return;
    }

    setIsPickingPhotos(true);
    try {
      const pickedUris = await pickImageUris({
        allowsMultipleSelection: true,
        errorMessage: "Could not open your photo library. You can still paste public image URLs.",
        errorTitle: "Could not choose photos",
        permissionMessage: "Allow photo access to choose profile photos from your device. You can still paste image URLs.",
        selectionLimit: remainingSlots,
      });
      if (pickedUris.length === 0) {
        return;
      }

      const nextPhotos = [...photoList];
      pickedUris.forEach((uri) => {
        if (nextPhotos.length < MAX_ONBOARDING_PHOTOS && !nextPhotos.includes(uri)) {
          nextPhotos.push(uri);
        }
      });
      setPhotos(joinList(nextPhotos));
    } finally {
      setIsPickingPhotos(false);
    }
  }, [isPickingPhotos, isSaving, photoList]);

  const removeProfilePhoto = useCallback((photo: string) => {
    if (isSaving || isPickingPhotos) {
      return;
    }
    setPhotos(joinList(photoList.filter((item) => item !== photo)));
  }, [isPickingPhotos, isSaving, photoList]);

  const Field = ({ label, value, onChangeText, placeholder, multiline, keyboardType = "default", maxLength = 500 }: FieldProps) => (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        editable={!isSaving}
        keyboardType={keyboardType}
        maxLength={maxLength}
        multiline={multiline}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedForeground}
        style={[styles.input, multiline && styles.inputMultiline, { backgroundColor: colors.secondary, borderColor: colors.border, color: colors.foreground }, WEB_TEXT_INPUT_RESET]}
        textAlignVertical={multiline ? "top" : "center"}
        value={value}
      />
    </View>
  );

  const Segment = <T extends string>({ label, value, options, onChange }: { label: string; value: T; options: T[]; onChange: (value: T) => void }) => (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <View style={styles.segmentRow}>
        {options.map((option) => {
          const selected = option === value;
          return (
            <TouchableOpacity key={option} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled: isSaving }} disabled={isSaving} style={[styles.segment, { backgroundColor: selected ? colors.primary : colors.secondary, borderColor: selected ? colors.primary : colors.border }]} onPress={() => onChange(option)} activeOpacity={0.75}>
              <Text style={[styles.segmentText, { color: selected ? colors.primaryButtonText : colors.foreground }]}>{option.replaceAll("_", " ")}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );

  return (
    <KeyboardAvoidingView style={[styles.screen, { backgroundColor: colors.background }]} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.brandRow}>
          <AppBrandBadge />
        </View>
        <View style={[styles.hero, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={[styles.heroIcon, { backgroundColor: colors.primary + "16" }]}>
            <UserRound size={24} color={colors.primary} />
          </View>
          <Text style={[styles.title, { color: colors.foreground }]}>Complete your dating profile</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>This is the information people see in Swipe: About, Kurdish identity, Dating details, and Photos.</Text>
        </View>

        {currentUserQuery.isLoading ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : null}

        <View style={[styles.stepper, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          {ONBOARDING_STEPS.map((step, index) => {
            const selected = activeStep === index;
            const complete = stepComplete[index];
            return (
              <TouchableOpacity key={step} testID={`onboarding-step-${step.toLowerCase()}`} accessibilityRole="button" accessibilityLabel={`Open ${step} step`} accessibilityState={{ selected, disabled: index > activeStep && !stepComplete[activeStep] }} disabled={index > activeStep && !stepComplete[activeStep]} style={[styles.stepPill, { backgroundColor: selected ? colors.primary : colors.secondary, borderColor: selected || complete ? colors.primary + "66" : colors.border }]} onPress={() => setActiveStep(index)} activeOpacity={0.75}>
                <Text style={[styles.stepPillText, { color: selected ? colors.primaryButtonText : colors.foreground }]}>{index + 1}. {step}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {activeStep === 0 ? <Section title="About" icon={<BookHeart size={18} color={colors.primary} />}>
          <Field label="Name" value={name} onChangeText={setName} placeholder="Your full name" maxLength={80} />
          <Field label="Age" value={age} onChangeText={(value) => setAge(value.replace(/\D/g, "").slice(0, 3))} keyboardType="number-pad" placeholder="18-100" maxLength={3} />
          <Field label="Location" value={location} onChangeText={setLocation} placeholder="Oslo, Norway" maxLength={120} />
          <Field label="Kurdish region / origin" value={region} onChangeText={setRegion} placeholder="Erbil, Duhok, Slemani..." maxLength={80} />
          <Field label="Hometown" value={hometown} onChangeText={setHometown} placeholder="Amedi, Duhok" maxLength={100} />
          <Field label="Short bio" value={bio} onChangeText={setBio} placeholder="One short intro shown on cards" maxLength={180} />
          <Field label="About me" value={aboutMe} onChangeText={setAboutMe} placeholder="Tell people who you are and what you value" multiline maxLength={800} />
          <Field label="Occupation" value={occupation} onChangeText={setOccupation} placeholder="UX Designer" maxLength={80} />
          <Field label="Education" value={education} onChangeText={setEducation} placeholder="University of Oslo" maxLength={120} />
          <Field label="Interests" value={interests} onChangeText={setInterests} placeholder="Poetry, Hiking, Music" maxLength={240} />
        </Section> : null}

        {activeStep === 1 ? <Section title="Kurdish" icon={<Flag size={18} color={colors.primary} />}>
          <Field label="Dialect" value={dialect} onChangeText={setDialect} placeholder="Kurmanji, Sorani, Zazaki..." maxLength={60} />
          <Segment label="Kurdish level" value={motherTongueLevel} options={TONGUE_OPTIONS} onChange={setMotherTongueLevel} />
          <Field label="Tribe / family identity" value={tribe} onChangeText={setTribe} placeholder="Optional" maxLength={80} />
          <Field label="Other languages" value={otherLanguages} onChangeText={setOtherLanguages} placeholder="Norwegian, English, Arabic" maxLength={180} />
          <Field label="Traditional dance" value={traditionalDance} onChangeText={setTraditionalDance} placeholder="Govend, Choopi" maxLength={180} />
          <Field label="Favorite Kurdish food" value={favoriteKurdishFood} onChangeText={setFavoriteKurdishFood} placeholder="Dolma, Biryani, Kubba" maxLength={180} />
          <Field label="Favorite Kurdish music" value={favoriteKurdishMusic} onChangeText={setFavoriteKurdishMusic} placeholder="Traditional, Modern Kurdish" maxLength={180} />
          <Field label="Kurdish values" value={kurdishValues} onChangeText={setKurdishValues} placeholder="Family, Hospitality, Community" maxLength={220} />
          <Field label="Newroz celebration" value={newrozCelebration} onChangeText={setNewrozCelebration} placeholder="How do you celebrate Newroz?" multiline maxLength={400} />
          <Field label="Connection to homeland" value={connectionToHomeland} onChangeText={setConnectionToHomeland} placeholder="Family, visits, city, memories..." multiline maxLength={500} />
        </Section> : null}

        {activeStep === 2 ? <Section title="Dating" icon={<Heart size={18} color={colors.primary} />}>
          <Segment label="Looking for" value={lookingFor} options={LOOKING_FOR_OPTIONS} onChange={setLookingFor} />
          <Segment label="Relationship status" value={relationshipStatus} options={RELATIONSHIP_OPTIONS} onChange={setRelationshipStatus} />
          <Field label="Height" value={height} onChangeText={setHeight} placeholder="168 cm" maxLength={20} />
          <Field label="Body type" value={bodyType} onChangeText={setBodyType} placeholder="Athletic, Average..." maxLength={60} />
          <Field label="Religion" value={religion} onChangeText={setReligion} placeholder="Muslim, Christian, Spiritual..." maxLength={80} />
          <Segment label="Children" value={wantsChildren} options={CHILDREN_OPTIONS} onChange={setWantsChildren} />
          <Field label="Love language" value={loveLanguage} onChangeText={setLoveLanguage} placeholder="Quality Time" maxLength={80} />
          <Field label="Ideal date" value={idealDate} onChangeText={setIdealDate} placeholder="What would a good date feel like?" multiline maxLength={500} />
          <Field label="Green flags" value={greenFlags} onChangeText={setGreenFlags} placeholder="Kind, Ambitious, Family-oriented" maxLength={240} />
          <Field label="Dealbreakers" value={dealbreakers} onChangeText={setDealbreakers} placeholder="Dishonesty, Disrespect..." maxLength={240} />
        </Section> : null}

        {activeStep === 3 ? <Section title="Photos" icon={<Camera size={18} color={colors.primary} />}>
          <TouchableOpacity testID="onboarding-pick-photos" accessibilityRole="button" accessibilityLabel="Choose profile photos from device" accessibilityState={{ disabled: isSaving || isPickingPhotos, busy: isPickingPhotos }} disabled={isSaving || isPickingPhotos} style={[styles.pickPhotoButton, { backgroundColor: colors.primary }, (isSaving || isPickingPhotos) && styles.disabled]} onPress={pickProfilePhotos} activeOpacity={0.75}>
            {isPickingPhotos ? <ActivityIndicator color={colors.primaryButtonText} /> : <Camera size={18} color={colors.primaryButtonText} />}
            <Text style={[styles.pickPhotoText, { color: colors.primaryButtonText }]}>{isPickingPhotos ? "Opening..." : "Choose photos"}</Text>
          </TouchableOpacity>
          {photoList.length > 0 ? (
            <View style={styles.photoChipGrid}>
              {photoList.map((photo, index) => (
                <TouchableOpacity key={`${photo}-${index}`} testID={`onboarding-remove-photo-${index}`} accessibilityRole="button" accessibilityLabel={`Remove profile photo ${index + 1}`} accessibilityState={{ disabled: isSaving || isPickingPhotos }} disabled={isSaving || isPickingPhotos} style={[styles.photoChip, { backgroundColor: colors.secondary, borderColor: colors.border }, (isSaving || isPickingPhotos) && styles.disabled]} onPress={() => removeProfilePhoto(photo)} activeOpacity={0.75}>
                  <Text style={[styles.photoChipText, { color: colors.foreground }]} numberOfLines={1}>Photo {index + 1}</Text>
                  <Text style={[styles.photoRemoveText, { color: colors.destructive }]}>Remove</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
          <Field label="Photo URLs" value={photos} onChangeText={setPhotos} placeholder="Choose photos from your device, or paste image URLs separated by comma." multiline maxLength={4000} />
        </Section> : null}

        {status ? <Text style={[styles.status, { color: colors.destructive }]}>{status}</Text> : null}
        {!canSave ? <Text style={[styles.helper, { color: colors.mutedForeground }]}>Required: name, valid age, bio, about me, at least 3 interests, and at least 1 photo.</Text> : null}

        <View style={styles.actionRow}>
          {activeStep > 0 ? (
            <TouchableOpacity testID="onboarding-back" accessibilityRole="button" accessibilityLabel="Back to previous onboarding step" accessibilityState={{ disabled: isSaving }} disabled={isSaving} style={[styles.secondaryButton, { backgroundColor: colors.secondary, borderColor: colors.border }, isSaving && styles.disabled]} onPress={goBack} activeOpacity={0.75}>
              <Text style={[styles.secondaryButtonText, { color: colors.foreground }]}>Back</Text>
            </TouchableOpacity>
          ) : null}
          {isLastStep ? (
            <TouchableOpacity testID="onboarding-save-profile" accessibilityRole="button" accessibilityLabel="Save complete dating profile" accessibilityState={{ disabled: !canSave || isSaving, busy: isSaving }} disabled={!canSave || isSaving} style={[styles.saveButton, { backgroundColor: canSave ? colors.primary : colors.secondary }, (!canSave || isSaving) && styles.disabled]} onPress={saveProfile} activeOpacity={0.8}>
              {isSaving ? <ActivityIndicator color={colors.primaryButtonText} /> : <Sparkles size={18} color={colors.primaryButtonText} />}
              <Text style={[styles.saveText, { color: canSave ? colors.primaryButtonText : colors.mutedForeground }]}>{isSaving ? "Saving..." : "Open Swipe"}</Text>
              {!isSaving ? <ArrowRight size={18} color={colors.primaryButtonText} /> : null}
            </TouchableOpacity>
          ) : (
            <TouchableOpacity testID="onboarding-next" accessibilityRole="button" accessibilityLabel="Continue onboarding" accessibilityState={{ disabled: !stepComplete[activeStep] }} disabled={!stepComplete[activeStep]} style={[styles.saveButton, { backgroundColor: stepComplete[activeStep] ? colors.primary : colors.secondary }, !stepComplete[activeStep] && styles.disabled]} onPress={goNext} activeOpacity={0.8}>
              <Text style={[styles.saveText, { color: stepComplete[activeStep] ? colors.primaryButtonText : colors.mutedForeground }]}>Continue</Text>
              <ArrowRight size={18} color={stepComplete[activeStep] ? colors.primaryButtonText : colors.mutedForeground} />
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Section({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
      <View style={styles.sectionHeader}>
        <View style={[styles.sectionIcon, { backgroundColor: colors.primary + "12" }]}>{icon}</View>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 14,
    paddingTop: 18,
    paddingBottom: 34,
    gap: 12,
  },
  brandRow: {
    alignItems: "center",
  },
  hero: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    alignItems: "center",
    gap: 8,
  },
  heroIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: 22,
    lineHeight: 27,
    fontWeight: "900",
    textAlign: "center",
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  loadingRow: {
    paddingVertical: 14,
    alignItems: "center",
  },
  stepper: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 8,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
  },
  stepPill: {
    flexGrow: 1,
    minHeight: 38,
    borderWidth: 1,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  stepPillText: {
    fontSize: 12,
    fontWeight: "900",
  },
  section: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sectionIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: "900",
  },
  field: {
    gap: 6,
  },
  label: {
    fontSize: 12,
    fontWeight: "800",
  },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  inputMultiline: {
    minHeight: 92,
    lineHeight: 20,
  },
  segmentRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  segment: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  segmentText: {
    fontSize: 12,
    fontWeight: "800",
    textTransform: "capitalize",
  },
  pickPhotoButton: {
    minHeight: 48,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  pickPhotoText: {
    fontSize: 14,
    fontWeight: "900",
  },
  photoChipGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  photoChip: {
    minHeight: 42,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    justifyContent: "center",
    minWidth: 96,
    maxWidth: "100%",
  },
  photoChipText: {
    fontSize: 12,
    fontWeight: "900",
  },
  photoRemoveText: {
    fontSize: 11,
    fontWeight: "800",
    marginTop: 2,
  },
  helper: {
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
  },
  status: {
    fontSize: 12,
    fontWeight: "700",
    textAlign: "center",
  },
  saveButton: {
    flex: 1,
    minHeight: 50,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  saveText: {
    fontSize: 15,
    fontWeight: "900",
  },
  actionRow: {
    flexDirection: "row",
    gap: 10,
  },
  secondaryButton: {
    minHeight: 50,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  secondaryButtonText: {
    fontSize: 15,
    fontWeight: "900",
  },
  disabled: {
    opacity: 0.65,
  },
});
