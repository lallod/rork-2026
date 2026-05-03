import React, { useState, useCallback } from "react";
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView, Alert,
  Modal, FlatList, ActivityIndicator, Switch, TextInput,
} from "react-native";
import { UserProfile } from "@/mocks/users";
import { Stack, router } from "expo-router";
import { Image } from "expo-image";
import {
  X, Plus, ChevronLeft, ChevronDown, MapPin, Check,
  ChevronRight, Calendar,
} from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Location from "expo-location";
import {
  OCCUPATIONS, EDUCATION_LEVELS, RELIGIONS, KURDISH_REGIONS, DIALECTS,
  LANGUAGES, LOVE_LANGUAGES, HEIGHT_OPTIONS, BODY_TYPES, GENDERS,
  LOOKING_FOR, RELATIONSHIP_STATUSES, SMOKING_OPTIONS, DRINKING_OPTIONS,
  CHILDREN_OPTIONS, RELIGIOUS_LEVELS, MOTHER_TONGUE_LEVELS, DIASPORA_GENERATIONS,
  TRADITIONAL_DANCES, KURDISH_VALUES, ALL_INTERESTS, ProfileOption,
  getZodiacSign, calculateAge,
} from "@/constants/profileOptions";

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];

function SectionTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.sectionTitleWrap}>
      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{title}</Text>
      {subtitle && <Text style={[styles.sectionSubtitle, { color: colors.mutedForeground }]}>{subtitle}</Text>}
    </View>
  );
}

function ChipSelect({
  options, value, onSelect, multi,
}: {
  options: ProfileOption[];
  value: string | string[];
  onSelect: (v: string) => void;
  multi?: boolean;
}) {
  const { colors } = useTheme();
  const selected = Array.isArray(value) ? value : [value];
  return (
    <View style={styles.chipWrap}>
      {options.map((opt) => {
        const isSelected = selected.includes(opt.value);
        return (
          <TouchableOpacity
            key={opt.value}
            style={[
              styles.chip,
              { borderColor: isSelected ? colors.primary : colors.border, backgroundColor: isSelected ? colors.primary + "18" : colors.secondary },
            ]}
            onPress={() => onSelect(opt.value)}
            activeOpacity={0.8}
          >
            {opt.emoji && <Text style={styles.chipEmoji}>{opt.emoji}</Text>}
            <Text style={[styles.chipText, { color: isSelected ? colors.primary : colors.foreground }]}>
              {opt.label}
            </Text>
            {isSelected && <Check size={12} color={colors.primary} />}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function PickerModal({
  visible, title, options, value, onSelect, onClose,
}: {
  visible: boolean;
  title: string;
  options: ProfileOption[];
  value: string;
  onSelect: (v: string) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.pickerBackdrop}>
        <TouchableOpacity style={StyleSheet.absoluteFill} onPress={onClose} activeOpacity={1} />
        <View style={[styles.pickerSheet, { backgroundColor: colors.card }]}>
          <View style={styles.pickerHandle} />
          <View style={[styles.pickerHeader, { borderBottomColor: colors.border }]}>
            <Text style={[styles.pickerTitle, { color: colors.foreground }]}>{title}</Text>
            <TouchableOpacity onPress={onClose} activeOpacity={0.7}>
              <X size={20} color={colors.foreground} />
            </TouchableOpacity>
          </View>
          <FlatList
            data={options}
            keyExtractor={(item) => item.value}
            renderItem={({ item }) => {
              const isSelected = item.value === value;
              return (
                <TouchableOpacity
                  style={[styles.pickerItem, { borderBottomColor: colors.border }, isSelected && { backgroundColor: colors.primary + "12" }]}
                  onPress={() => { onSelect(item.value); onClose(); }}
                  activeOpacity={0.8}
                >
                  {item.emoji && <Text style={styles.pickerItemEmoji}>{item.emoji}</Text>}
                  <Text style={[styles.pickerItemText, { color: isSelected ? colors.primary : colors.foreground }]}>{item.label}</Text>
                  {isSelected && <Check size={16} color={colors.primary} />}
                </TouchableOpacity>
              );
            }}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 40 }}
          />
        </View>
      </View>
    </Modal>
  );
}

function PickerRow({
  label, value, placeholder, options, onSelect,
}: {
  label: string;
  value: string;
  placeholder: string;
  options: ProfileOption[];
  onSelect: (v: string) => void;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value);
  return (
    <>
      <TouchableOpacity
        style={[styles.pickerRow, { backgroundColor: colors.secondary, borderColor: colors.border }]}
        onPress={() => setOpen(true)}
        activeOpacity={0.8}
      >
        <Text style={[styles.pickerRowLabel, { color: colors.mutedForeground }]}>{label}</Text>
        <View style={styles.pickerRowRight}>
          <Text style={[styles.pickerRowValue, { color: selected ? colors.foreground : colors.mutedForeground }]}>
            {selected ? `${selected.emoji ?? ""} ${selected.label}`.trim() : placeholder}
          </Text>
          <ChevronDown size={14} color={colors.mutedForeground} />
        </View>
      </TouchableOpacity>
      <PickerModal
        visible={open}
        title={label}
        options={options}
        value={value}
        onSelect={onSelect}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

function BirthdayPicker({
  value, onChange,
}: {
  value: string;
  onChange: (date: string) => void;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const now = new Date();
  const parsed = value ? new Date(value) : new Date(now.getFullYear() - 25, 0, 1);
  const [selYear, setSelYear] = useState(parsed.getFullYear());
  const [selMonth, setSelMonth] = useState(parsed.getMonth());
  const [selDay, setSelDay] = useState(parsed.getDate());

  const years = Array.from({ length: 60 }, (_, i) => now.getFullYear() - 18 - i);
  const daysInMonth = new Date(selYear, selMonth + 1, 0).getDate();
  const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);

  const handleConfirm = () => {
    const safeDay = Math.min(selDay, daysInMonth);
    const date = `${selYear}-${String(selMonth + 1).padStart(2, "0")}-${String(safeDay).padStart(2, "0")}`;
    onChange(date);
    setOpen(false);
  };

  const displayDate = value
    ? `${MONTHS[selMonth]} ${selDay}, ${selYear}`
    : "Select birthday";

  return (
    <>
      <TouchableOpacity
        style={[styles.pickerRow, { backgroundColor: colors.secondary, borderColor: colors.border }]}
        onPress={() => setOpen(true)}
        activeOpacity={0.8}
      >
        <Text style={[styles.pickerRowLabel, { color: colors.mutedForeground }]}>Birthday</Text>
        <View style={styles.pickerRowRight}>
          <Calendar size={14} color={colors.mutedForeground} />
          <Text style={[styles.pickerRowValue, { color: value ? colors.foreground : colors.mutedForeground }]}>
            {displayDate}
          </Text>
          <ChevronDown size={14} color={colors.mutedForeground} />
        </View>
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.pickerBackdrop}>
          <TouchableOpacity style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} activeOpacity={1} />
          <View style={[styles.pickerSheet, { backgroundColor: colors.card }]}>
            <View style={styles.pickerHandle} />
            <View style={[styles.pickerHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.pickerTitle, { color: colors.foreground }]}>Date of Birth</Text>
              <TouchableOpacity onPress={() => setOpen(false)} activeOpacity={0.7}>
                <X size={20} color={colors.foreground} />
              </TouchableOpacity>
            </View>
            <View style={styles.datePickerRow}>
              {/* Month */}
              <View style={styles.datePickerCol}>
                <Text style={[styles.datePickerColLabel, { color: colors.mutedForeground }]}>Month</Text>
                <ScrollView showsVerticalScrollIndicator={false} style={styles.dateScroll}>
                  {MONTHS.map((m, i) => (
                    <TouchableOpacity
                      key={m}
                      style={[styles.datePickerItem, i === selMonth && { backgroundColor: colors.primary + "18" }]}
                      onPress={() => setSelMonth(i)}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.datePickerItemText, { color: i === selMonth ? colors.primary : colors.foreground }]}>{m}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
              {/* Day */}
              <View style={[styles.datePickerCol, { maxWidth: 80 }]}>
                <Text style={[styles.datePickerColLabel, { color: colors.mutedForeground }]}>Day</Text>
                <ScrollView showsVerticalScrollIndicator={false} style={styles.dateScroll}>
                  {days.map((d) => (
                    <TouchableOpacity
                      key={d}
                      style={[styles.datePickerItem, d === selDay && { backgroundColor: colors.primary + "18" }]}
                      onPress={() => setSelDay(d)}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.datePickerItemText, { color: d === selDay ? colors.primary : colors.foreground }]}>{d}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
              {/* Year */}
              <View style={[styles.datePickerCol, { maxWidth: 90 }]}>
                <Text style={[styles.datePickerColLabel, { color: colors.mutedForeground }]}>Year</Text>
                <ScrollView showsVerticalScrollIndicator={false} style={styles.dateScroll}>
                  {years.map((y) => (
                    <TouchableOpacity
                      key={y}
                      style={[styles.datePickerItem, y === selYear && { backgroundColor: colors.primary + "18" }]}
                      onPress={() => setSelYear(y)}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.datePickerItemText, { color: y === selYear ? colors.primary : colors.foreground }]}>{y}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            </View>
            <View style={[styles.pickerFooter, { borderTopColor: colors.border }]}>
              <TouchableOpacity
                style={[styles.pickerConfirmBtn, { backgroundColor: colors.primary }]}
                onPress={handleConfirm}
                activeOpacity={0.88}
              >
                <Text style={styles.pickerConfirmText}>Confirm</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

export default function EditProfileScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { currentUser, updateCurrentUser } = useAppData();

  // Basic
  const [name, setName] = useState(currentUser.name);
  const [bio, setBio] = useState(currentUser.bio);
  const [birthday, setBirthday] = useState(currentUser.birthday ?? "");
  const [gender, setGender] = useState(currentUser.gender);
  const [location, setLocation] = useState(currentUser.location);
  const [hometown, setHometown] = useState(currentUser.hometown ?? "");
  const [detectingLocation, setDetectingLocation] = useState(false);

  // About
  const [occupation, setOccupation] = useState(currentUser.occupation);
  const [education, setEducation] = useState(currentUser.education);
  const [height, setHeight] = useState(currentUser.dating?.height?.replace(" cm", "") ?? "");
  const [bodyType, setBodyType] = useState(
    (currentUser.dating?.bodyType ?? "").toLowerCase().replace(/\s+/g, "_") === "athletic" ? "athletic" : (currentUser.dating?.bodyType ?? "").toLowerCase()
  );
  const [interests, setInterests] = useState<string[]>(currentUser.interests);

  // Kurdish
  const [region, setRegion] = useState(currentUser.region.toLowerCase().replace(/\s+/g, "_"));
  const [dialect, setDialect] = useState(currentUser.kurdishCulture.dialect.toLowerCase());
  const [motherTongueLevel, setMotherTongueLevel] = useState(currentUser.kurdishCulture.motherTongueLevel);
  const [otherLanguages, setOtherLanguages] = useState<string[]>(
    currentUser.kurdishCulture.otherLanguages.map((l) => l.toLowerCase())
  );
  const [diasporaGen, setDiasporaGen] = useState<string>(currentUser.kurdishCulture.diasporaGeneration ?? "homeland");
  const [kurdishValues, setKurdishValues] = useState<string[]>(
    currentUser.kurdishCulture.kurdishValues.map((v) => v.toLowerCase())
  );
  const [traditionalDances, setTraditionalDances] = useState<string[]>(
    currentUser.kurdishCulture.traditionalDance.map((d) => d.toLowerCase())
  );

  // Dating
  const [lookingFor, setLookingFor] = useState(currentUser.dating?.lookingFor ?? "serious");
  const [relationshipStatus, setRelationshipStatus] = useState(currentUser.dating?.relationshipStatus ?? "single");
  const [religion, setReligion] = useState(
    currentUser.dating?.religion?.toLowerCase().replace(/\s+/g, "_") ?? "muslim_sunni"
  );
  const [religiousLevel, setReligiousLevel] = useState(currentUser.dating?.religiousLevel ?? "moderate");
  const [smoking, setSmoking] = useState(currentUser.dating?.smoking ?? "never");
  const [drinking, setDrinking] = useState(currentUser.dating?.drinking ?? "never");
  const [wantsChildren, setWantsChildren] = useState(currentUser.dating?.wantsChildren ?? "yes");
  const [loveLanguage, setLoveLanguage] = useState(
    currentUser.dating?.loveLanguage?.toLowerCase().replace(/\s+/g, "_") ?? "quality_time"
  );
  const [familyOriented, setFamilyOriented] = useState(currentUser.dating?.familyOriented ?? true);

  const toggleMulti = useCallback((arr: string[], setArr: (v: string[]) => void, val: string) => {
    setArr(arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val]);
  }, []);

  const detectLocation = useCallback(async () => {
    setDetectingLocation(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Location permission denied", "Please enable location in your settings.");
        setDetectingLocation(false);
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const [geo] = await Location.reverseGeocodeAsync({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      });
      if (geo) {
        const city = geo.city || geo.subregion || geo.region || "";
        const country = geo.country || "";
        setLocation(`${city}, ${country}`.replace(/^,\s*|,\s*$/, ""));
      }
    } catch {
      Alert.alert("Could not detect location", "Please enter your city manually.");
    } finally {
      setDetectingLocation(false);
    }
  }, []);

  const handleSave = useCallback(() => {
    if (!name.trim()) {
      Alert.alert("Name required", "Please enter your name.");
      return;
    }
    const age = birthday ? calculateAge(birthday) : currentUser.age;
    const zodiacSign = birthday ? getZodiacSign(birthday) : currentUser.zodiacSign;
    const heightLabel = height ? `${height} cm` : undefined;
    const bodyTypeLabel = BODY_TYPES.find((b) => b.value === bodyType)?.label ?? bodyType;
    const occupationLabel = OCCUPATIONS.find((o) => o.value === occupation)?.label ?? occupation;
    const educationLabel = EDUCATION_LEVELS.find((e) => e.value === education)?.label ?? education;
    const religionLabel = RELIGIONS.find((r) => r.value === religion)?.label ?? religion;
    const loveLanguageLabel = LOVE_LANGUAGES.find((l) => l.value === loveLanguage)?.label ?? loveLanguage;
    const regionLabel = KURDISH_REGIONS.find((r) => r.value === region)?.label ?? region;
    const dialectLabel = DIALECTS.find((d) => d.value === dialect)?.label ?? dialect;
    const langLabels = otherLanguages.map((l) => LANGUAGES.find((o) => o.value === l)?.label ?? l);

    updateCurrentUser({
      name: name.trim(),
      bio: bio.trim(),
      birthday,
      age,
      zodiacSign,
      gender: gender as UserProfile["gender"],
      location,
      hometown: hometown.trim() || undefined,
      occupation: occupationLabel,
      education: educationLabel,
      region: regionLabel,
      interests,
      kurdishCulture: {
        ...currentUser.kurdishCulture,
        dialect: dialectLabel,
        motherTongueLevel: motherTongueLevel as any,
        otherLanguages: langLabels,
        diasporaGeneration: diasporaGen as any,
        kurdishValues: kurdishValues.map((v) => KURDISH_VALUES.find((o) => o.value === v)?.label ?? v),
        traditionalDance: traditionalDances.map((d) => TRADITIONAL_DANCES.find((o) => o.value === d)?.label ?? d),
      },
      dating: {
        ...currentUser.dating,
        lookingFor: lookingFor as any,
        relationshipStatus: relationshipStatus as any,
        height: heightLabel,
        bodyType: bodyTypeLabel,
        religion: religionLabel,
        religiousLevel: religiousLevel as any,
        smoking: smoking as any,
        drinking: drinking as any,
        wantsChildren: wantsChildren as any,
        loveLanguage: loveLanguageLabel,
        familyOriented,
      },
    });

    Alert.alert("Saved", "Your profile has been updated.", [{ text: "OK", onPress: () => router.back() }]);
  }, [
    name, bio, birthday, gender, location, hometown, occupation, education,
    height, bodyType, interests, region, dialect, motherTongueLevel, otherLanguages,
    diasporaGen, kurdishValues, traditionalDances, lookingFor, relationshipStatus,
    religion, religiousLevel, smoking, drinking, wantsChildren, loveLanguage, familyOriented,
    currentUser, updateCurrentUser,
  ]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top, backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <TouchableOpacity style={styles.headerBack} onPress={() => router.back()} activeOpacity={0.7}>
          <ChevronLeft size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Edit Profile</Text>
        <TouchableOpacity style={[styles.headerSave, { backgroundColor: colors.primary }]} onPress={handleSave} activeOpacity={0.7}>
          <Text style={[styles.headerSaveText, { color: "#fff" }]}>Save</Text>
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>

        {/* Photos */}
        <SectionTitle title="Photos" />
        <View style={styles.photosGrid}>
          {currentUser.photos.map((photo, idx) => (
            <View key={idx} style={styles.photoWrapper}>
              <Image source={{ uri: photo }} style={[styles.photoImg, { backgroundColor: colors.secondary }]} contentFit="cover" />
              <TouchableOpacity style={styles.photoRemove} activeOpacity={0.7}><X size={12} color="#fff" /></TouchableOpacity>
              {idx === 0 && <View style={[styles.primaryLabel, { backgroundColor: colors.primary + "D9" }]}><Text style={styles.primaryLabelText}>Primary</Text></View>}
            </View>
          ))}
          <TouchableOpacity style={[styles.addPhoto, { borderColor: colors.border }]} activeOpacity={0.7}>
            <Plus size={24} color={colors.mutedForeground} />
            <Text style={[styles.addPhotoText, { color: colors.mutedForeground }]}>Add</Text>
          </TouchableOpacity>
        </View>

        {/* Basic Info */}
        <SectionTitle title="Basic Info" />
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.fieldRow}>
            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Name</Text>
            <TextInput
              style={[styles.fieldInput, { color: colors.foreground }]}
              value={name}
              onChangeText={setName}
              placeholder="Your name"
              placeholderTextColor={colors.mutedForeground}
            />
          </View>
          <View style={[styles.divider, { backgroundColor: colors.border }]} />
          <View style={styles.fieldRow}>
            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Bio</Text>
            <TextInput
              style={[styles.fieldInput, styles.multilineInput, { color: colors.foreground }]}
              value={bio}
              onChangeText={setBio}
              placeholder="A short tagline about yourself"
              placeholderTextColor={colors.mutedForeground}
              multiline
              maxLength={160}
            />
            <Text style={[styles.charHint, { color: colors.mutedForeground }]}>{bio.length}/160</Text>
          </View>
        </View>

        {/* Birthday */}
        <BirthdayPicker value={birthday} onChange={setBirthday} />
        {birthday && (
          <Text style={[styles.derivedHint, { color: colors.mutedForeground }]}>
            Age: {calculateAge(birthday)} · {getZodiacSign(birthday)}
          </Text>
        )}

        {/* Gender */}
        <Text style={[styles.inlineLabel, { color: colors.mutedForeground }]}>Gender</Text>
        <ChipSelect options={GENDERS} value={gender} onSelect={(v) => setGender(v as any)} />

        {/* Location */}
        <Text style={[styles.inlineLabel, { color: colors.mutedForeground }]}>Location</Text>
        <View style={[styles.locationRow, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
          <MapPin size={16} color={colors.mutedForeground} />
          <TextInput
            style={[styles.locationInput, { color: colors.foreground }]}
            value={location}
            onChangeText={setLocation}
            placeholder="City, Country"
            placeholderTextColor={colors.mutedForeground}
          />
          <TouchableOpacity
            style={[styles.detectBtn, { backgroundColor: colors.primary }]}
            onPress={detectLocation}
            activeOpacity={0.8}
            disabled={detectingLocation}
          >
            {detectingLocation ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <>
                <MapPin size={13} color="#fff" />
                <Text style={styles.detectBtnText}>Auto</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
        <Text style={[styles.hintText, { color: colors.mutedForeground }]}>Tap "Auto" to detect your city via GPS</Text>

        {/* Hometown */}
        <Text style={[styles.inlineLabel, { color: colors.mutedForeground }]}>Hometown</Text>
        <View style={[styles.simpleInput, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
          <TextInput
            style={[styles.simpleInputText, { color: colors.foreground }]}
            value={hometown}
            onChangeText={setHometown}
            placeholder="e.g. Amedi, Duhok"
            placeholderTextColor={colors.mutedForeground}
          />
        </View>

        {/* About You */}
        <SectionTitle title="About You" subtitle="Select from the options below" />

        <PickerRow label="Occupation" value={occupation.toLowerCase().replace(/\s+/g, "_")} placeholder="Choose occupation" options={OCCUPATIONS} onSelect={setOccupation} />
        <PickerRow label="Education" value={education.toLowerCase().replace(/\s+/g, "_")} placeholder="Choose education level" options={EDUCATION_LEVELS} onSelect={setEducation} />
        <PickerRow label="Height" value={height} placeholder="Choose height" options={HEIGHT_OPTIONS} onSelect={setHeight} />

        <Text style={[styles.inlineLabel, { color: colors.mutedForeground }]}>Body type</Text>
        <ChipSelect options={BODY_TYPES} value={bodyType} onSelect={setBodyType} />

        {/* Interests */}
        <SectionTitle title="Interests" subtitle="Select at least 3" />
        <ChipSelect
          options={ALL_INTERESTS}
          value={interests}
          onSelect={(v) => toggleMulti(interests, setInterests, v)}
          multi
        />

        {/* Kurdish Background */}
        <SectionTitle title="Kurdish Background" />

        <PickerRow label="Region" value={region} placeholder="Choose your region" options={KURDISH_REGIONS} onSelect={setRegion} />

        <Text style={[styles.inlineLabel, { color: colors.mutedForeground }]}>Dialect</Text>
        <ChipSelect options={DIALECTS} value={dialect} onSelect={setDialect} />

        <Text style={[styles.inlineLabel, { color: colors.mutedForeground }]}>Mother tongue level</Text>
        <ChipSelect options={MOTHER_TONGUE_LEVELS} value={motherTongueLevel} onSelect={(v) => setMotherTongueLevel(v as any)} />

        <Text style={[styles.inlineLabel, { color: colors.mutedForeground }]}>Other languages</Text>
        <ChipSelect
          options={LANGUAGES}
          value={otherLanguages}
          onSelect={(v) => toggleMulti(otherLanguages, setOtherLanguages, v)}
          multi
        />

        <Text style={[styles.inlineLabel, { color: colors.mutedForeground }]}>Diaspora generation</Text>
        <ChipSelect options={DIASPORA_GENERATIONS} value={diasporaGen} onSelect={setDiasporaGen} />

        <Text style={[styles.inlineLabel, { color: colors.mutedForeground }]}>Kurdish values</Text>
        <ChipSelect
          options={KURDISH_VALUES}
          value={kurdishValues}
          onSelect={(v) => toggleMulti(kurdishValues, setKurdishValues, v)}
          multi
        />

        <Text style={[styles.inlineLabel, { color: colors.mutedForeground }]}>Traditional dances</Text>
        <ChipSelect
          options={TRADITIONAL_DANCES}
          value={traditionalDances}
          onSelect={(v) => toggleMulti(traditionalDances, setTraditionalDances, v)}
          multi
        />

        {/* Dating Preferences */}
        <SectionTitle title="Dating Preferences" />

        <Text style={[styles.inlineLabel, { color: colors.mutedForeground }]}>Looking for</Text>
        <ChipSelect options={LOOKING_FOR} value={lookingFor} onSelect={(v) => setLookingFor(v as any)} />

        <Text style={[styles.inlineLabel, { color: colors.mutedForeground }]}>Relationship status</Text>
        <ChipSelect options={RELATIONSHIP_STATUSES} value={relationshipStatus} onSelect={(v) => setRelationshipStatus(v as any)} />

        <PickerRow label="Religion" value={religion} placeholder="Choose religion" options={RELIGIONS} onSelect={setReligion} />

        <Text style={[styles.inlineLabel, { color: colors.mutedForeground }]}>Religious level</Text>
        <ChipSelect options={RELIGIOUS_LEVELS} value={religiousLevel} onSelect={(v) => setReligiousLevel(v as any)} />

        <Text style={[styles.inlineLabel, { color: colors.mutedForeground }]}>Smoking</Text>
        <ChipSelect options={SMOKING_OPTIONS} value={smoking} onSelect={(v) => setSmoking(v as any)} />

        <Text style={[styles.inlineLabel, { color: colors.mutedForeground }]}>Drinking</Text>
        <ChipSelect options={DRINKING_OPTIONS} value={drinking} onSelect={(v) => setDrinking(v as any)} />

        <Text style={[styles.inlineLabel, { color: colors.mutedForeground }]}>Children</Text>
        <ChipSelect options={CHILDREN_OPTIONS} value={wantsChildren} onSelect={(v) => setWantsChildren(v as any)} />

        <PickerRow label="Love language" value={loveLanguage} placeholder="Choose love language" options={LOVE_LANGUAGES} onSelect={setLoveLanguage} />

        <View style={[styles.toggleRow, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.toggleInfo}>
            <Text style={[styles.toggleLabel, { color: colors.foreground }]}>Family oriented</Text>
            <Text style={[styles.toggleSub, { color: colors.mutedForeground }]}>Family is a top priority for me</Text>
          </View>
          <Switch
            value={familyOriented}
            onValueChange={setFamilyOriented}
            trackColor={{ false: colors.border, true: colors.primary + "80" }}
            thumbColor={familyOriented ? colors.primary : colors.secondary}
          />
        </View>

        <View style={{ height: 32 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 12, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerBack: { width: 44, height: 44, justifyContent: "center", alignItems: "center" },
  headerTitle: { fontSize: 17, fontWeight: "700" as const },
  headerSave: { paddingHorizontal: 20, paddingVertical: 8, borderRadius: 20 },
  headerSaveText: { fontSize: 14, fontWeight: "700" as const },
  content: { paddingHorizontal: 16, paddingBottom: 20, gap: 8 },
  sectionTitleWrap: { marginTop: 18, marginBottom: 4 },
  sectionTitle: { fontSize: 16, fontWeight: "700" as const },
  sectionSubtitle: { fontSize: 12, marginTop: 2 },
  photosGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 4 },
  photoWrapper: { width: 96, height: 126, borderRadius: 14, overflow: "hidden", position: "relative" },
  photoImg: { width: "100%", height: "100%" },
  photoRemove: { position: "absolute", top: 6, right: 6, width: 22, height: 22, borderRadius: 11, backgroundColor: "rgba(239,68,68,0.85)", justifyContent: "center", alignItems: "center" },
  primaryLabel: { position: "absolute", bottom: 6, left: 6, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  primaryLabelText: { color: "#fff", fontSize: 9, fontWeight: "700" as const },
  addPhoto: { width: 96, height: 126, borderRadius: 14, borderWidth: 2, borderStyle: "dashed", justifyContent: "center", alignItems: "center", gap: 4 },
  addPhotoText: { fontSize: 11, fontWeight: "600" as const },
  card: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  fieldRow: { paddingHorizontal: 16, paddingVertical: 12 },
  fieldLabel: { fontSize: 11, fontWeight: "600" as const, textTransform: "uppercase" as const, letterSpacing: 0.5, marginBottom: 6 },
  fieldInput: { fontSize: 15, padding: 0 },
  multilineInput: { minHeight: 56, textAlignVertical: "top" },
  charHint: { fontSize: 11, marginTop: 4, alignSelf: "flex-end" },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: 16 },
  inlineLabel: { fontSize: 12, fontWeight: "600" as const, textTransform: "uppercase" as const, letterSpacing: 0.4, marginTop: 10, marginBottom: 6 },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 4 },
  chip: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, borderWidth: 1 },
  chipEmoji: { fontSize: 13 },
  chipText: { fontSize: 13, fontWeight: "500" as const },
  pickerRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 13, marginBottom: 2,
  },
  pickerRowLabel: { fontSize: 14, fontWeight: "600" as const },
  pickerRowRight: { flexDirection: "row", alignItems: "center", gap: 6 },
  pickerRowValue: { fontSize: 14 },
  locationRow: {
    flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, borderWidth: 1,
    paddingHorizontal: 14, paddingVertical: 11, marginBottom: 4,
  },
  locationInput: { flex: 1, fontSize: 14 },
  detectBtn: {
    flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 12,
  },
  detectBtnText: { color: "#fff", fontSize: 12, fontWeight: "600" as const },
  simpleInput: { borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 13 },
  simpleInputText: { fontSize: 14 },
  hintText: { fontSize: 11, marginTop: -2, marginBottom: 2 },
  derivedHint: { fontSize: 12, marginTop: -4, marginBottom: 4 },
  toggleRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingVertical: 14, marginTop: 6,
  },
  toggleInfo: { flex: 1, marginRight: 12 },
  toggleLabel: { fontSize: 15, fontWeight: "600" as const },
  toggleSub: { fontSize: 12, marginTop: 2 },
  pickerBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
  pickerSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: "80%" },
  pickerHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: "rgba(0,0,0,0.2)", alignSelf: "center", marginTop: 10 },
  pickerHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  pickerTitle: { fontSize: 17, fontWeight: "700" as const },
  pickerItem: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  pickerItemEmoji: { fontSize: 20, width: 28, textAlign: "center" },
  pickerItemText: { flex: 1, fontSize: 15 },
  pickerFooter: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingVertical: 14, paddingBottom: 30 },
  pickerConfirmBtn: { paddingVertical: 14, borderRadius: 20, alignItems: "center" },
  pickerConfirmText: { color: "#fff", fontSize: 16, fontWeight: "700" as const },
  datePickerRow: { flexDirection: "row", gap: 8, paddingHorizontal: 16, height: 260 },
  datePickerCol: { flex: 1 },
  datePickerColLabel: { fontSize: 11, fontWeight: "600" as const, textTransform: "uppercase" as const, letterSpacing: 0.4, marginBottom: 8, textAlign: "center" },
  dateScroll: { flex: 1 },
  datePickerItem: { paddingVertical: 11, paddingHorizontal: 6, borderRadius: 10, marginBottom: 2, alignItems: "center" },
  datePickerItemText: { fontSize: 14, fontWeight: "500" as const },
});
