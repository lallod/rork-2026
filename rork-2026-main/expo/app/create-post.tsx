import React, { useState, useCallback } from "react";
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView, Alert, KeyboardAvoidingView, Platform,
} from "react-native";
import { Stack, router } from "expo-router";
import { Image } from "expo-image";
import { ImagePlus, Hash, MapPin, Users, Globe, X, Smile, Camera, Video, Lock, ChevronDown, Sparkles } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { createLivePost } from "@/lib/api/social";

const SUGGESTED_TAGS = ["Kurdistan", "Newroz", "KurdishMusic", "Culture", "Erbil", "ChefLife", "Diaspora", "Art"];
const VISIBILITY_OPTIONS = [
  { label: "Public", icon: Globe, desc: "Anyone can see" },
  { label: "Followers", icon: Users, desc: "Only followers" },
  { label: "Private", icon: Lock, desc: "Only you" },
];
const MOODS = [
  { emoji: "😊", label: "Happy" }, { emoji: "🎉", label: "Celebrating" }, { emoji: "❤️", label: "Loved" }, { emoji: "🔥", label: "Fired Up" },
  { emoji: "🎵", label: "Musical" }, { emoji: "📸", label: "Creative" }, { emoji: "✈️", label: "Traveling" }, { emoji: "🍽️", label: "Foodie" },
];
const WEB_TEXT_INPUT_STYLE = Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : undefined;

export default function CreatePostScreen() {
  const { colors } = useTheme();
  const { currentUser } = useAppData();
  const { dataSourceMode } = useAppAccess();
  const [content, setContent] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [visibility, setVisibility] = useState("Public");
  const [visibilityIdx, setVisibilityIdx] = useState(0);
  const [showTagSuggestions, setShowTagSuggestions] = useState(false);
  const [selectedMood, setSelectedMood] = useState<string | null>(null);
  const [showMoods, setShowMoods] = useState(false);

  const toggleTag = useCallback((tag: string) => { setSelectedTags((prev) => prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]); }, []);
  const cycleVisibility = useCallback(() => { const next = (visibilityIdx + 1) % VISIBILITY_OPTIONS.length; setVisibilityIdx(next); setVisibility(VISIBILITY_OPTIONS[next].label); }, [visibilityIdx]);
  const handlePost = useCallback(async () => {
    if (!content.trim()) { Alert.alert("Empty Post", "Write something before posting."); return; }
    const payload = { content: content.trim(), tags: selectedTags, visibility, mood: selectedMood };
    console.log("Creating post:", payload);

    if (dataSourceMode === "live") {
      try {
        await createLivePost(payload);
      } catch (error) {
        console.log("[CreatePost] live create failed", { message: error instanceof Error ? error.message : "Unknown error" });
        Alert.alert("Could not post", "Live backend is not ready yet. Your draft is still here.");
        return;
      }
    }

    Alert.alert("Posted!", "Your post has been shared.", [{ text: "OK", onPress: () => router.back() }]);
  }, [content, dataSourceMode, selectedTags, visibility, selectedMood]);

  const charCount = content.length;
  const maxChars = 500;
  const VisIcon = VISIBILITY_OPTIONS[visibilityIdx].icon;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        title: "Create Post", headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground, headerShadowVisible: false, headerTitleStyle: { fontWeight: "700" as const, fontSize: 17 },
        headerRight: () => (
          <TouchableOpacity style={[styles.postButton, { backgroundColor: colors.primary }, !content.trim() && { backgroundColor: colors.border }]} onPress={handlePost} activeOpacity={0.7} disabled={!content.trim()}>
            <Text style={[styles.postButtonText, { color: colors.primaryButtonText }, !content.trim() && { color: colors.mutedForeground }]}>Post</Text>
          </TouchableOpacity>
        ),
      }} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={100}>
        <ScrollView style={styles.flex} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.brandRow}>
            <AppBrandBadge />
          </View>
          <View style={styles.composerSection}>
            <View style={styles.userRow}>
              <Image source={{ uri: currentUser.avatar }} style={[styles.avatar, { backgroundColor: colors.secondary }]} contentFit="cover" />
              <View style={styles.userMeta}>
                <Text style={[styles.userName, { color: colors.foreground }]}>{currentUser.name}</Text>
                <View style={styles.metaRow}>
                  <TouchableOpacity style={[styles.visibilityPill, { backgroundColor: colors.accent + "18" }]} activeOpacity={0.7} onPress={cycleVisibility}>
                    <VisIcon size={11} color={colors.accent} /><Text style={[styles.visibilityText, { color: colors.accent }]}>{visibility}</Text><ChevronDown size={10} color={colors.accent} />
                  </TouchableOpacity>
                  {selectedMood && (
                    <View style={[styles.moodBadge, { backgroundColor: colors.warning + "18" }]}>
                      <Text style={styles.moodBadgeEmoji}>{selectedMood.slice(0, 1)}</Text>
                      <Text style={[styles.moodBadgeText, { color: colors.warning }]}>{selectedMood}</Text>
                    </View>
                  )}
                </View>
              </View>
            </View>
            <TextInput style={[styles.textInput, { color: colors.foreground }, WEB_TEXT_INPUT_STYLE]} placeholder={`What's on your mind, ${currentUser.name.split(" ")[0]}?`} placeholderTextColor={colors.mutedForeground} value={content} onChangeText={setContent} multiline maxLength={maxChars} textAlignVertical="top" autoFocus />
            <View style={styles.charCountRow}>
              <View style={[styles.charBar, { backgroundColor: colors.border }]}>
                <View style={[styles.charBarFill, { width: `${Math.min((charCount / maxChars) * 100, 100)}%`, backgroundColor: colors.primary }, charCount > maxChars * 0.9 && { backgroundColor: colors.warning }]} />
              </View>
              <Text style={[styles.charCount, { color: colors.mutedForeground }, charCount > maxChars * 0.9 && { color: colors.warning }]}>{charCount}/{maxChars}</Text>
            </View>
          </View>

          {selectedTags.length > 0 && (
            <View style={styles.selectedTagsSection}>
              <View style={styles.selectedTagsRow}>
                {selectedTags.map((tag) => (
                  <TouchableOpacity key={tag} style={[styles.selectedTag, { backgroundColor: colors.accent + "1F", borderColor: colors.accent + "40" }]} onPress={() => toggleTag(tag)} activeOpacity={0.7}>
                    <Text style={[styles.selectedTagText, { color: colors.accent }]}>#{tag}</Text><X size={12} color={colors.accent} />
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          <View style={styles.mediaPreviewArea}>
            <TouchableOpacity style={[styles.addMediaCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.7} onPress={() => Alert.alert("Media picker", "Photo/video upload will be connected for native builds.")}>
              <View style={styles.addMediaIconRow}>
                <View style={[styles.addMediaIconCircle, { backgroundColor: colors.primary + "18" }]}><Camera size={20} color={colors.primary} /></View>
                <View style={[styles.addMediaIconCircle, { backgroundColor: colors.info + "18" }]}><Video size={20} color={colors.info} /></View>
                <View style={[styles.addMediaIconCircle, { backgroundColor: colors.success + "18" }]}><ImagePlus size={20} color={colors.success} /></View>
              </View>
              <Text style={[styles.addMediaText, { color: colors.foreground }]}>Add photos or videos</Text>
              <Text style={[styles.addMediaHint, { color: colors.mutedForeground }]}>Tap to browse your gallery</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.tagSection}>
            <TouchableOpacity style={styles.tagToggle} onPress={() => setShowTagSuggestions(!showTagSuggestions)} activeOpacity={0.7}>
              <Hash size={16} color={colors.accent} /><Text style={[styles.tagToggleText, { color: colors.foreground }]}>Add Hashtags</Text>
              <ChevronDown size={14} color={colors.accent} style={showTagSuggestions ? { transform: [{ rotate: "180deg" }] } : undefined} />
            </TouchableOpacity>
            {showTagSuggestions && (
              <View style={styles.tagSuggestions}>
                {SUGGESTED_TAGS.map((tag) => (
                  <TouchableOpacity key={tag} style={[styles.tagChip, { backgroundColor: colors.card, borderColor: colors.cardBorder }, selectedTags.includes(tag) && { backgroundColor: colors.primary + "1F", borderColor: colors.primary + "4D" }]} onPress={() => toggleTag(tag)} activeOpacity={0.7}>
                    <Text style={[styles.tagChipText, { color: colors.mutedForeground }, selectedTags.includes(tag) && { color: colors.primary }]}>#{tag}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>

          <View style={styles.moodSection}>
            <TouchableOpacity style={styles.tagToggle} onPress={() => setShowMoods(!showMoods)} activeOpacity={0.7}>
              <Smile size={16} color={colors.warning} /><Text style={[styles.tagToggleText, { color: colors.foreground }]}>Feeling / Activity</Text>
              <ChevronDown size={14} color={colors.warning} style={showMoods ? { transform: [{ rotate: "180deg" }] } : undefined} />
            </TouchableOpacity>
            {showMoods && (
              <View style={styles.moodGrid}>
                {MOODS.map((mood) => (
                  <TouchableOpacity key={mood.label} style={[styles.moodChip, { backgroundColor: colors.card, borderColor: colors.cardBorder }, selectedMood === mood.label && { backgroundColor: colors.warning + "1F", borderColor: colors.warning + "4D" }]} onPress={() => setSelectedMood(selectedMood === mood.label ? null : mood.label)} activeOpacity={0.7}>
                    <Text style={styles.moodEmoji}>{mood.label.slice(0, 1)}</Text>
                    <Text style={[styles.moodLabel, { color: colors.mutedForeground }, selectedMood === mood.label && { color: colors.warning, fontWeight: "600" as const }]}>{mood.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        </ScrollView>

        <View style={[styles.toolbar, { borderTopColor: colors.border, backgroundColor: colors.secondary }]}>
          {[
            { icon: ImagePlus, color: colors.accent, label: "Photo" },
            { icon: MapPin, color: colors.success, label: "Location" },
            { icon: Smile, color: colors.warning, label: "Feeling", onPress: () => setShowMoods(true) },
            { icon: Users, color: colors.info, label: "Tag" },
            { icon: Sparkles, color: "#A78BFA", label: "AI Write" },
          ].map((item) => (
            <TouchableOpacity key={item.label} style={styles.toolbarItem} activeOpacity={0.7} onPress={item.onPress}>
              <item.icon size={20} color={item.color} /><Text style={[styles.toolbarLabel, { color: colors.mutedForeground }]}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </KeyboardAvoidingView>
      <AppBottomNav active="feed" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, flex: { flex: 1 }, scrollContent: { paddingBottom: 180 },
  brandRow: { alignItems: "center", paddingTop: 8, paddingBottom: 4 },
  postButton: { paddingHorizontal: 20, paddingVertical: 8, borderRadius: 20 },
  postButtonText: { fontSize: 14, fontWeight: "700" as const },
  composerSection: { paddingHorizontal: 16, paddingTop: 12 },
  userRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  userMeta: { flex: 1 },
  userName: { fontSize: 15, fontWeight: "700" as const },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 3 },
  visibilityPill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  visibilityText: { fontSize: 11, fontWeight: "600" as const },
  moodBadge: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  moodBadgeEmoji: { fontSize: 12 },
  moodBadgeText: { fontSize: 11, fontWeight: "600" as const },
  textInput: { fontSize: 16, lineHeight: 24, minHeight: 120, paddingTop: 0 },
  charCountRow: { flexDirection: "row", alignItems: "center", marginTop: 8, gap: 10 },
  charBar: { flex: 1, height: 3, borderRadius: 2, overflow: "hidden" },
  charBarFill: { height: "100%", borderRadius: 2 },
  charCount: { fontSize: 12, minWidth: 50, textAlign: "right" as const },
  selectedTagsSection: { paddingHorizontal: 16, paddingTop: 10 },
  selectedTagsRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  selectedTag: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1 },
  selectedTagText: { fontSize: 12, fontWeight: "600" as const },
  mediaPreviewArea: { paddingHorizontal: 16, paddingTop: 16 },
  addMediaCard: { borderRadius: 16, borderWidth: 1.5, borderStyle: "dashed", paddingVertical: 24, alignItems: "center", gap: 8 },
  addMediaIconRow: { flexDirection: "row", gap: 12, marginBottom: 4 },
  addMediaIconCircle: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  addMediaText: { fontSize: 14, fontWeight: "600" as const },
  addMediaHint: { fontSize: 12 },
  tagSection: { paddingHorizontal: 16, paddingTop: 16 },
  tagToggle: { flexDirection: "row", alignItems: "center", gap: 8 },
  tagToggleText: { fontSize: 14, fontWeight: "600" as const, flex: 1 },
  tagSuggestions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  tagChip: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 7, borderWidth: 1 },
  tagChipText: { fontSize: 13, fontWeight: "500" as const },
  moodSection: { paddingHorizontal: 16, paddingTop: 16 },
  moodGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  moodChip: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1 },
  moodEmoji: { fontSize: 16 },
  moodLabel: { fontSize: 13, fontWeight: "500" as const },
  toolbar: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 10, paddingHorizontal: 12, paddingBottom: 16, marginBottom: 70 },
  toolbarItem: { flex: 1, alignItems: "center", gap: 3 },
  toolbarLabel: { fontSize: 10, fontWeight: "600" as const },
});
