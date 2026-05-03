import React, { useState, useCallback } from "react";
import { View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView, Alert, Platform } from "react-native";
import { Stack, router } from "expo-router";
import { Image } from "expo-image";
import { X, Plus, ChevronLeft } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const ALL_INTERESTS = ["Poetry", "Hiking", "Photography", "Cooking", "Music", "Travel", "Art", "Film", "Dance", "Fitness", "Reading", "Gaming", "Yoga", "Fashion", "History", "Science", "Language", "Culture", "Sports", "Technology"];

export default function EditProfileScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const topInset = Platform.OS === "web" ? 67 : insets.top;
  const { currentUser, updateCurrentUser } = useAppData();
  const [name, setName] = useState(currentUser.name);
  const [bio, setBio] = useState(currentUser.bio);
  const [occupation, setOccupation] = useState(currentUser.occupation);
  const [education, setEducation] = useState(currentUser.education);
  const [location, setLocation] = useState(currentUser.location);
  const [interests, setInterests] = useState<string[]>(currentUser.interests);

  const toggleInterest = useCallback((interest: string) => { setInterests((prev) => prev.includes(interest) ? prev.filter((i) => i !== interest) : [...prev, interest]); }, []);
  const handleSave = useCallback(() => {
    if (!name.trim()) { Alert.alert("Error", "Name is required"); return; }

    updateCurrentUser({
      name: name.trim(),
      bio: bio.trim(),
      occupation: occupation.trim(),
      education: education.trim(),
      location: location.trim(),
      interests,
    });

    Alert.alert("Saved", "Your profile has been updated.", [{ text: "OK", onPress: () => router.back() }]);
  }, [name, bio, occupation, education, location, interests, updateCurrentUser]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.navHeader, { paddingTop: topInset, backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <TouchableOpacity style={styles.navBackBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <ChevronLeft size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.navTitle, { color: colors.foreground }]}>Edit Profile</Text>
        <TouchableOpacity style={[styles.saveBtn, { backgroundColor: colors.primary }]} onPress={handleSave} activeOpacity={0.7}>
          <Text style={[styles.saveBtnText, { color: colors.primaryButtonText }]}>Save</Text>
        </TouchableOpacity>
      </View>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.photosSection}>
          <Text style={[styles.sectionLabel, { color: colors.foreground }]}>Photos</Text>
          <View style={styles.photosGrid}>
            {currentUser.photos.map((photo, idx) => (
              <View key={idx} style={styles.photoWrapper}>
                <Image source={{ uri: photo }} style={[styles.photoImg, { backgroundColor: colors.secondary }]} contentFit="cover" />
                <TouchableOpacity style={styles.photoRemove} activeOpacity={0.7}><X size={12} color="#FFFFFF" /></TouchableOpacity>
                {idx === 0 && <View style={[styles.primaryLabel, { backgroundColor: colors.primary + "D9" }]}><Text style={styles.primaryLabelText}>Primary</Text></View>}
              </View>
            ))}
            <TouchableOpacity style={[styles.addPhoto, { borderColor: colors.border }]} activeOpacity={0.7}>
              <Plus size={24} color={colors.mutedForeground} /><Text style={[styles.addPhotoText, { color: colors.mutedForeground }]}>Add</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.fieldSection}>
          <Text style={[styles.sectionLabel, { color: colors.foreground }]}>Basic Info</Text>
          <View style={[styles.fieldCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            {[
              { label: "Name", value: name, setter: setName },
              { label: "Bio", value: bio, setter: setBio, multiline: true, maxLength: 300 },
              { label: "Occupation", value: occupation, setter: setOccupation },
              { label: "Education", value: education, setter: setEducation },
              { label: "Location", value: location, setter: setLocation },
            ].map((field, idx, arr) => (
              <View key={field.label}>
                <View style={styles.field}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{field.label}</Text>
                  <TextInput style={[styles.fieldInput, { color: colors.foreground }, field.multiline && styles.fieldInputMultiline]} value={field.value} onChangeText={field.setter} multiline={field.multiline} maxLength={field.maxLength} placeholderTextColor={colors.mutedForeground} />
                  {field.maxLength && <Text style={[styles.charHint, { color: colors.mutedForeground }]}>{field.value.length}/{field.maxLength}</Text>}
                </View>
                {idx < arr.length - 1 && <View style={[styles.fieldDivider, { backgroundColor: colors.border }]} />}
              </View>
            ))}
          </View>
        </View>

        <View style={styles.interestsSection}>
          <Text style={[styles.sectionLabel, { color: colors.foreground }]}>Interests</Text>
          <Text style={[styles.interestsHint, { color: colors.mutedForeground }]}>Select at least 3 interests</Text>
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
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, scrollContent: { paddingBottom: 40 },
  navHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  navBackBtn: { width: 44, height: 44, justifyContent: "center", alignItems: "center" },
  navTitle: { fontSize: 17, fontWeight: "700" as const },
  saveBtn: { paddingHorizontal: 20, paddingVertical: 8, borderRadius: 20, marginRight: 8 },
  saveBtnText: { fontSize: 14, fontWeight: "700" as const },
  photosSection: { paddingHorizontal: 16, paddingTop: 12 },
  sectionLabel: { fontSize: 16, fontWeight: "700" as const, marginBottom: 10 },
  photosGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  photoWrapper: { width: 100, height: 130, borderRadius: 14, overflow: "hidden", position: "relative" },
  photoImg: { width: "100%", height: "100%" },
  photoRemove: { position: "absolute", top: 6, right: 6, width: 22, height: 22, borderRadius: 11, backgroundColor: "rgba(239,68,68,0.85)", justifyContent: "center", alignItems: "center" },
  primaryLabel: { position: "absolute", bottom: 6, left: 6, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  primaryLabelText: { color: "#FFFFFF", fontSize: 9, fontWeight: "700" as const },
  addPhoto: { width: 100, height: 130, borderRadius: 14, borderWidth: 2, borderStyle: "dashed", justifyContent: "center", alignItems: "center", gap: 4 },
  addPhotoText: { fontSize: 11, fontWeight: "600" as const },
  fieldSection: { paddingHorizontal: 16, paddingTop: 22 },
  fieldCard: { borderRadius: 16, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth },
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
  bottomSpacer: { height: 40 },
});
