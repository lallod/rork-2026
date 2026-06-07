import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView, KeyboardAvoidingView, Platform,
} from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { ImagePlus, Hash, MapPin, Users, Globe, X, Smile, Camera, Video, Lock, ChevronDown, Sparkles } from "lucide-react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { createLivePost, fetchLiveFeedPost } from "@/lib/api/social";
import { queryKeys } from "@/lib/api/queryKeys";
import { Post } from "@/mocks/posts";
import type { Story } from "@/mocks/stories";
import { toLiveUserId } from "@/lib/api/userIds";
import { showAppAlert } from "@/lib/ui/alerts";
import { firstParam } from "@/lib/routing/params";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalFeedPosts, fetchLocalStories, prependLocalFeedPost, prependLocalStory } from "@/lib/feed/localFeed";
import { pickImageUris } from "@/lib/media/imagePicker";
import { uploadImageReferences } from "@/lib/media/uploadMedia";

const SUGGESTED_TAGS = ["Kurdistan", "Newroz", "KurdishMusic", "Culture", "Erbil", "ChefLife", "Diaspora", "Art"];
const MAX_MEDIA_ATTACHMENTS = 6;
const MAX_MEDIA_URL_LENGTH = 4000;
const VISIBILITY_OPTIONS = [
  { label: "Public", icon: Globe, desc: "Anyone can see" },
  { label: "Followers", icon: Users, desc: "Only followers" },
  { label: "Private", icon: Lock, desc: "Only you" },
];
const MOODS = [
  { emoji: "\uD83D\uDE0A", label: "Happy" },
  { emoji: "\uD83C\uDF89", label: "Celebrating" },
  { emoji: "\u2764\uFE0F", label: "Loved" },
  { emoji: "\uD83D\uDD25", label: "Fired Up" },
  { emoji: "\uD83C\uDFB5", label: "Musical" },
  { emoji: "\uD83D\uDCF8", label: "Creative" },
  { emoji: "\u2708\uFE0F", label: "Traveling" },
  { emoji: "\uD83C\uDF7D\uFE0F", label: "Foodie" },
];

function extractHashtags(text: string) {
  const seen = new Set<string>();
  return Array.from(text.matchAll(/#([\p{L}\p{N}_]+)/gu))
    .map((match) => match[1])
    .filter((tag) => {
      const key = tag.toLowerCase();
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
}

function mergeHashtags(...sources: string[][]) {
  const seen = new Set<string>();
  return sources.flat().filter((tag) => {
    const normalizedTag = tag.replace(/^#+/, "").trim();
    if (!normalizedTag) {
      return false;
    }
    const key = normalizedTag.toLowerCase();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  }).map((tag) => tag.replace(/^#+/, "").trim());
}

function stripInlineHashtags(text: string) {
  const cleanText = text.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, " ").replace(/\s+/g, " ").trim();
  return cleanText.length > 0 ? cleanText : text.trim();
}

function normalizeTestIdValue(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export default function CreatePostScreen() {
  const params = useLocalSearchParams<{ mode?: string | string[] }>();
  const isStoryMode = firstParam(params.mode) === "story";
  const { colors } = useTheme();
  const { currentUser, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const { dataSourceMode } = useAppAccess();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const queryClient = useQueryClient();
  const [content, setContent] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [visibility, setVisibility] = useState("Public");
  const [visibilityIdx, setVisibilityIdx] = useState(0);
  const [showTagSuggestions, setShowTagSuggestions] = useState(false);
  const [selectedMood, setSelectedMood] = useState<string | null>(null);
  const [showMoods, setShowMoods] = useState(false);
  const [mediaAttachments, setMediaAttachments] = useState<string[]>([]);
  const [newMediaUrl, setNewMediaUrl] = useState("");
  const [isPickingMedia, setIsPickingMedia] = useState(false);
  const [isPosting, setIsPosting] = useState(false);
  const [selectedLocation, setSelectedLocation] = useState<string | null>(null);
  const mediaInputRef = useRef<TextInput>(null);

  useEffect(() => {
    setContent("");
    setSelectedTags([]);
    setVisibility("Public");
    setVisibilityIdx(0);
    setShowTagSuggestions(false);
    setSelectedMood(null);
    setShowMoods(false);
    setMediaAttachments([]);
    setNewMediaUrl("");
    setIsPickingMedia(false);
    setSelectedLocation(null);
  }, [isStoryMode]);

  const toggleTag = useCallback((tag: string) => {
    if (isPosting) return;
    setSelectedTags((prev) => prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]);
  }, [isPosting]);

  const cycleVisibility = useCallback(() => {
    if (isPosting) return;
    const next = (visibilityIdx + 1) % VISIBILITY_OPTIONS.length;
    setVisibilityIdx(next);
    setVisibility(VISIBILITY_OPTIONS[next].label);
  }, [isPosting, visibilityIdx]);

  const addMedia = useCallback(() => {
    if (isPosting) return;
    const trimmedUrl = newMediaUrl.trim();
    if (!trimmedUrl) {
      showAppAlert("Missing media URL", "Paste a photo or video URL before adding media.");
      return;
    }
    if (mediaAttachments.length >= MAX_MEDIA_ATTACHMENTS) {
      showAppAlert("Media limit reached", `You can add up to ${MAX_MEDIA_ATTACHMENTS} media attachments per post.`);
      return;
    }
    if (!/^https?:\/\/\S+$/i.test(trimmedUrl)) {
      showAppAlert("Invalid media URL", "Use a full media URL that starts with http:// or https://.");
      return;
    }
    if (mediaAttachments.includes(trimmedUrl)) {
      showAppAlert("Media already added", "This media URL is already attached.");
      return;
    }
    setMediaAttachments((prev) => prev.length >= MAX_MEDIA_ATTACHMENTS ? prev : [...prev, trimmedUrl]);
    setNewMediaUrl("");
  }, [isPosting, mediaAttachments, newMediaUrl]);

  const pickMedia = useCallback(async () => {
    if (isPickingMedia || isPosting) {
      return;
    }
    const remainingSlots = MAX_MEDIA_ATTACHMENTS - mediaAttachments.length;
    if (remainingSlots <= 0) {
      showAppAlert("Media limit reached", `You can add up to ${MAX_MEDIA_ATTACHMENTS} media attachments per post.`);
      return;
    }

    setIsPickingMedia(true);
    try {
      const pickedUris = await pickImageUris({
        allowsMultipleSelection: true,
        errorMessage: "Could not open your photo library. Paste a media URL if you want to continue on web.",
        errorTitle: "Could not choose media",
        permissionMessage: "Allow photo access to choose an image from your device. You can still paste a media URL.",
        selectionLimit: remainingSlots,
      });
      if (pickedUris.length === 0) {
        return;
      }

      setMediaAttachments((prev) => {
        const next = [...prev];
        pickedUris.forEach((uri) => {
          if (next.length < MAX_MEDIA_ATTACHMENTS && !next.includes(uri)) {
            next.push(uri);
          }
        });
        return next;
      });
      setNewMediaUrl("");
    } finally {
      setIsPickingMedia(false);
    }
  }, [isPickingMedia, isPosting, mediaAttachments.length]);

  const toggleLocation = useCallback(() => {
    if (isPosting) return;
    setSelectedLocation((prev) => prev ? null : currentUser.location);
  }, [currentUser.location, isPosting]);

  const applyQuickDraft = useCallback(() => {
    if (isPosting) return;
    const firstName = currentUser.name.split(" ")[0];
    setContent((prev) => prev.trim() ? prev : `${firstName} found something worth sharing with the community today: a local recommendation, a small moment, and a reason to connect.`);
    setSelectedTags((prev) => Array.from(new Set([...prev, "Kurdistan", "Culture"])));
  }, [currentUser.name, isPosting]);

  const handlePost = useCallback(async () => {
    if (isPosting) {
      return;
    }
    const hasContent = content.trim().length > 0;
    const hasMedia = mediaAttachments.length > 0;
    if (!hasContent && !hasMedia) {
      showAppAlert(isStoryMode ? "Empty Story" : "Empty Post", isStoryMode ? "Add text or media before posting your story." : "Write something or add media before posting.");
      return;
    }

    setIsPosting(true);
    try {
      let postMediaAttachments = mediaAttachments;
      if (dataSourceMode === "live" && mediaAttachments.length > 0) {
        try {
          postMediaAttachments = await uploadImageReferences(mediaAttachments);
          setMediaAttachments(postMediaAttachments);
        } catch (error) {
          showAppAlert("Could not upload media", error instanceof Error ? error.message : "The selected image could not be uploaded. Try another image or paste a public URL.");
          return;
        }
      }

      if (isStoryMode) {
        const story: Story = {
          id: `local-story-${Date.now()}`,
          userId: currentUser.id,
          userName: "Your Story",
          userAvatar: currentUser.avatar,
          seen: false,
          hasNew: true,
          isOwn: true,
          imageUrl: postMediaAttachments[0] ?? currentUser.photos[0] ?? currentUser.avatar,
          caption: content.trim(),
        };
        try {
          await prependLocalStory(story);
          const visibleLocalStories = await fetchLocalStories();
          queryClient.setQueryData<Story[]>(queryKeys.stories.localDrafts, visibleLocalStories);
          queryClient.setQueryData(queryKeys.stories.localDetail(story.id), story);
          const storyParams: Record<string, string> = {
            storyId: story.id,
            storyCaption: story.caption ?? "",
            storyImageUrl: story.imageUrl ?? "",
            storyUserId: story.userId,
            storyUserName: story.userName,
            storyUserAvatar: story.userAvatar,
          };
          if (Platform.OS === "web" && typeof window !== "undefined") {
            window.location.replace(`/story-viewer?${new URLSearchParams(storyParams).toString()}`);
            return;
          }
          router.replace({ pathname: "/story-viewer", params: storyParams });
        } catch {
          showAppAlert("Could not post", "The story was not saved. Your draft is still here.");
        }
        return;
      }

      const normalizedContent = content.trim();
      const postHashtags = mergeHashtags(selectedTags, extractHashtags(normalizedContent));

      const payload = {
        content: normalizedContent,
        tags: postHashtags,
        visibility,
        mood: selectedMood,
        media: postMediaAttachments,
        location: selectedLocation,
      };

      if (dataSourceMode === "live") {
        try {
          const postId = await createLivePost(payload);
          const createdPost = await fetchLiveFeedPost(postId, liveCurrentUserId);
          await queryClient.cancelQueries({ queryKey: queryKeys.feed.live });
          queryClient.setQueryData(queryKeys.feed.detail(createdPost.id), createdPost);
          void queryClient.invalidateQueries({ queryKey: queryKeys.feed.live });
        } catch {
          showAppAlert("Could not post", "The post was not saved. Your draft is still here.");
          return;
        }
      } else {
        const localPost: Post = {
          id: `local-post-${Date.now()}`,
          source: "local",
          userId: currentUser.id,
          userName: currentUser.name,
          userAvatar: currentUser.avatar,
          userVerified: currentUser.verified,
          userPremium: currentUser.premium,
          content: stripInlineHashtags(normalizedContent),
          media: mediaAttachments[0],
          hashtags: postHashtags,
          likes: 0,
          comments: 0,
          shares: 0,
          reactions: [],
          timeAgo: "Just now",
          saved: false,
          liked: false,
        };
        try {
          await prependLocalFeedPost(localPost);
          const visibleLocalPosts = await fetchLocalFeedPosts();
          queryClient.setQueryData<Post[]>(queryKeys.feed.localDrafts, visibleLocalPosts);
          queryClient.setQueryData(queryKeys.feed.localDetail(localPost.id), localPost);
        } catch {
          showAppAlert("Could not post", "The post was not saved. Your draft is still here.");
          return;
        }
      }

      router.replace("/");
    } finally {
      setIsPosting(false);
    }
  }, [content, currentUser.avatar, currentUser.id, currentUser.name, currentUser.photos, currentUser.premium, currentUser.verified, dataSourceMode, isPosting, isStoryMode, liveCurrentUserId, mediaAttachments, queryClient, selectedLocation, selectedMood, selectedTags, visibility]);

  const charCount = content.length;
  const maxChars = 500;
  const VisIcon = VISIBILITY_OPTIONS[visibilityIdx].icon;
  const selectedMoodEmoji = MOODS.find((mood) => mood.label === selectedMood)?.emoji;
  const canSubmit = Boolean(content.trim() || mediaAttachments.length > 0);

  if (usingLiveData && (isCurrentUserLoading || isCurrentUserError)) {
    return (
      <>
        <Stack.Screen options={{ title: isStoryMode ? "Create Story" : "Create Post" }} />
        <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} />
      </>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        title: isStoryMode ? "Create Story" : "Create Post", headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground, headerShadowVisible: false, headerTitleStyle: { fontWeight: "700" as const, fontSize: 17 },
        headerRight: () => (
          <TouchableOpacity testID="create-post-submit" accessibilityRole="button" accessibilityLabel={isStoryMode ? "Publish story" : "Publish post"} accessibilityState={{ disabled: !canSubmit || isPosting, busy: isPosting }} aria-disabled={!canSubmit || isPosting} style={[styles.postButton, { backgroundColor: colors.primary }, (!canSubmit || isPosting) && { backgroundColor: colors.border, opacity: 0.72 }]} onPress={handlePost} activeOpacity={!canSubmit || isPosting ? 1 : 0.7} disabled={!canSubmit || isPosting}>
            <Text style={[styles.postButtonText, { color: colors.primaryButtonText }, (!canSubmit || isPosting) && { color: colors.mutedForeground }]}>{isPosting ? "..." : isStoryMode ? "Story" : "Post"}</Text>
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
                  <TouchableOpacity testID="create-post-visibility" accessibilityRole="button" accessibilityLabel={`Visibility ${visibility}`} accessibilityState={{ disabled: isPosting, busy: isPosting }} aria-disabled={isPosting} disabled={isPosting} style={[styles.visibilityPill, { backgroundColor: colors.accent + "18" }, isPosting && styles.disabledControl]} activeOpacity={isPosting ? 1 : 0.7} onPress={cycleVisibility}>
                    <VisIcon size={11} color={colors.accent} /><Text style={[styles.visibilityText, { color: colors.accent }]}>{visibility}</Text><ChevronDown size={10} color={colors.accent} />
                  </TouchableOpacity>
                  {selectedMood && (
                    <View style={[styles.moodBadge, { backgroundColor: colors.warning + "18" }]}>
                      <Text style={styles.moodBadgeEmoji}>{selectedMoodEmoji}</Text>
                      <Text style={[styles.moodBadgeText, { color: colors.warning }]}>{selectedMood}</Text>
                    </View>
                  )}
                  {selectedLocation && (
                    <View style={[styles.moodBadge, { backgroundColor: colors.success + "18" }]}>
                      <MapPin size={11} color={colors.success} />
                      <Text style={[styles.moodBadgeText, { color: colors.success }]}>{selectedLocation}</Text>
                    </View>
                  )}
                </View>
              </View>
            </View>
            {isStoryMode && (
              <View style={[styles.storyModeCard, { backgroundColor: colors.primary + "12", borderColor: colors.primary + "2E" }]}>
                <Text style={[styles.storyModeTitle, { color: colors.primary }]}>Story mode</Text>
                <Text style={[styles.storyModeText, { color: colors.mutedForeground }]}>Share a quick moment. Add text, media, or both; it opens in the story viewer after publishing.</Text>
              </View>
            )}
            <TextInput testID="create-post-content" accessibilityLabel={isStoryMode ? "Story content" : "Post content"} accessibilityState={{ disabled: isPosting, busy: isPosting }} aria-disabled={isPosting} editable={!isPosting} style={[styles.textInput, { color: colors.foreground }, isPosting && styles.disabledControl, WEB_TEXT_INPUT_RESET]} placeholder={isStoryMode ? `Add a story note, ${currentUser.name.split(" ")[0]}...` : `What's on your mind, ${currentUser.name.split(" ")[0]}?`} placeholderTextColor={colors.mutedForeground} value={content} onChangeText={isPosting ? () => {} : setContent} multiline maxLength={maxChars} textAlignVertical="top" autoFocus />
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
                  <TouchableOpacity key={tag} testID={`create-post-selected-tag-${normalizeTestIdValue(tag)}`} accessibilityRole="button" accessibilityLabel={`Remove hashtag ${tag}`} accessibilityState={{ disabled: isPosting, busy: isPosting }} aria-disabled={isPosting} disabled={isPosting} style={[styles.selectedTag, { backgroundColor: colors.accent + "1F", borderColor: colors.accent + "40" }, isPosting && styles.disabledControl]} onPress={() => toggleTag(tag)} activeOpacity={isPosting ? 1 : 0.7}>
                    <Text style={[styles.selectedTagText, { color: colors.accent }]}>#{tag}</Text><X size={12} color={colors.accent} />
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          <View style={styles.mediaPreviewArea}>
            {mediaAttachments.length > 0 && (
              <View style={styles.mediaGrid}>
                {mediaAttachments.map((media) => (
                  <View key={media} style={[styles.mediaTile, { backgroundColor: colors.secondary }]}>
                    <Image source={{ uri: media }} style={styles.mediaTileImage} contentFit="cover" />
                    <TouchableOpacity testID={`create-post-remove-media-${mediaAttachments.indexOf(media)}`} accessibilityRole="button" accessibilityLabel="Remove media attachment" accessibilityState={{ disabled: isPosting, busy: isPosting }} aria-disabled={isPosting} disabled={isPosting} style={[styles.mediaRemove, isPosting && styles.disabledControl]} activeOpacity={isPosting ? 1 : 0.7} onPress={() => setMediaAttachments((prev) => prev.filter((item) => item !== media))}>
                      <X size={12} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}
            <View style={[styles.addMediaCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <View style={styles.addMediaIconRow}>
                <View style={[styles.addMediaIconCircle, { backgroundColor: colors.primary + "18" }]}><Camera size={20} color={colors.primary} /></View>
                <View style={[styles.addMediaIconCircle, { backgroundColor: colors.info + "18" }]}><Video size={20} color={colors.info} /></View>
                <View style={[styles.addMediaIconCircle, { backgroundColor: colors.success + "18" }]}><ImagePlus size={20} color={colors.success} /></View>
              </View>
              <Text style={[styles.addMediaText, { color: colors.foreground }]}>Add photos</Text>
              <Text style={[styles.addMediaHint, { color: colors.mutedForeground }]}>Choose from your device or paste a public image URL. {mediaAttachments.length}/{MAX_MEDIA_ATTACHMENTS} added.</Text>
              <TouchableOpacity testID="create-post-pick-media" accessibilityRole="button" accessibilityLabel="Choose photo from device" accessibilityState={{ disabled: isPickingMedia || isPosting || mediaAttachments.length >= MAX_MEDIA_ATTACHMENTS, busy: isPickingMedia }} aria-disabled={isPickingMedia || isPosting || mediaAttachments.length >= MAX_MEDIA_ATTACHMENTS} style={[styles.pickMediaButton, { backgroundColor: colors.primary }, (isPickingMedia || isPosting || mediaAttachments.length >= MAX_MEDIA_ATTACHMENTS) && { opacity: 0.62 }]} activeOpacity={isPickingMedia || isPosting || mediaAttachments.length >= MAX_MEDIA_ATTACHMENTS ? 1 : 0.75} onPress={pickMedia} disabled={isPickingMedia || isPosting || mediaAttachments.length >= MAX_MEDIA_ATTACHMENTS}>
                <ImagePlus size={17} color={colors.primaryButtonText} />
                <Text style={[styles.pickMediaButtonText, { color: colors.primaryButtonText }]}>{isPickingMedia ? "Opening..." : mediaAttachments.length >= MAX_MEDIA_ATTACHMENTS ? "Limit reached" : "Choose photo"}</Text>
              </TouchableOpacity>
              <View style={[styles.addMediaInputRow, { backgroundColor: colors.background, borderColor: colors.border }]}>
                <TextInput
                  ref={mediaInputRef}
                  testID="create-post-media-url"
                  accessibilityLabel="Media URL"
                  style={[styles.addMediaInput, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]}
                  value={newMediaUrl}
                  onChangeText={isPosting ? () => {} : setNewMediaUrl}
                  placeholder="https://..."
                  placeholderTextColor={colors.mutedForeground}
                  maxLength={MAX_MEDIA_URL_LENGTH}
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!isPosting}
                />
                <TouchableOpacity testID="create-post-add-media" accessibilityRole="button" accessibilityLabel="Add media URL" accessibilityState={{ disabled: isPosting || mediaAttachments.length >= MAX_MEDIA_ATTACHMENTS, busy: isPosting }} aria-disabled={isPosting || mediaAttachments.length >= MAX_MEDIA_ATTACHMENTS} style={[styles.addMediaButton, { backgroundColor: isPosting || mediaAttachments.length >= MAX_MEDIA_ATTACHMENTS ? colors.border : colors.primary }]} activeOpacity={isPosting ? 1 : 0.7} onPress={addMedia} disabled={isPosting || mediaAttachments.length >= MAX_MEDIA_ATTACHMENTS}>
                  <Text style={[styles.addMediaButtonText, { color: mediaAttachments.length >= MAX_MEDIA_ATTACHMENTS ? colors.mutedForeground : colors.primaryButtonText }]}>Add</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>

          <View style={styles.tagSection}>
            <TouchableOpacity testID="create-post-toggle-tags" accessibilityRole="button" accessibilityLabel="Toggle hashtag suggestions" accessibilityState={{ expanded: showTagSuggestions, disabled: isPosting, busy: isPosting }} aria-expanded={showTagSuggestions} aria-disabled={isPosting} disabled={isPosting} style={[styles.tagToggle, isPosting && styles.disabledControl]} onPress={() => setShowTagSuggestions(!showTagSuggestions)} activeOpacity={isPosting ? 1 : 0.7}>
              <Hash size={16} color={colors.accent} /><Text style={[styles.tagToggleText, { color: colors.foreground }]}>Add Hashtags</Text>
              <ChevronDown size={14} color={colors.accent} style={showTagSuggestions ? { transform: [{ rotate: "180deg" }] } : undefined} />
            </TouchableOpacity>
            {showTagSuggestions && (
              <View style={styles.tagSuggestions}>
                {SUGGESTED_TAGS.map((tag) => (
                  <TouchableOpacity key={tag} testID={`create-post-tag-${normalizeTestIdValue(tag)}`} accessibilityRole="checkbox" accessibilityLabel={`Toggle hashtag ${tag}`} accessibilityState={{ checked: selectedTags.includes(tag), disabled: isPosting, busy: isPosting }} aria-checked={selectedTags.includes(tag)} aria-disabled={isPosting} disabled={isPosting} style={[styles.tagChip, { backgroundColor: colors.card, borderColor: colors.cardBorder }, selectedTags.includes(tag) && { backgroundColor: colors.primary + "1F", borderColor: colors.primary + "4D" }, isPosting && styles.disabledControl]} onPress={() => toggleTag(tag)} activeOpacity={isPosting ? 1 : 0.7}>
                    <Text style={[styles.tagChipText, { color: colors.mutedForeground }, selectedTags.includes(tag) && { color: colors.primary }]}>#{tag}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>

          <View style={styles.moodSection}>
            <TouchableOpacity testID="create-post-toggle-moods" accessibilityRole="button" accessibilityLabel="Toggle feeling and activity options" accessibilityState={{ expanded: showMoods, disabled: isPosting, busy: isPosting }} aria-expanded={showMoods} aria-disabled={isPosting} disabled={isPosting} style={[styles.tagToggle, isPosting && styles.disabledControl]} onPress={() => setShowMoods(!showMoods)} activeOpacity={isPosting ? 1 : 0.7}>
              <Smile size={16} color={colors.warning} /><Text style={[styles.tagToggleText, { color: colors.foreground }]}>Feeling / Activity</Text>
              <ChevronDown size={14} color={colors.warning} style={showMoods ? { transform: [{ rotate: "180deg" }] } : undefined} />
            </TouchableOpacity>
            {showMoods && (
              <View style={styles.moodGrid}>
                {MOODS.map((mood) => (
                  <TouchableOpacity key={mood.label} testID={`create-post-mood-${normalizeTestIdValue(mood.label)}`} accessibilityRole="checkbox" accessibilityLabel={`Toggle mood ${mood.label}`} accessibilityState={{ checked: selectedMood === mood.label, disabled: isPosting, busy: isPosting }} aria-checked={selectedMood === mood.label} aria-disabled={isPosting} disabled={isPosting} style={[styles.moodChip, { backgroundColor: colors.card, borderColor: colors.cardBorder }, selectedMood === mood.label && { backgroundColor: colors.warning + "1F", borderColor: colors.warning + "4D" }, isPosting && styles.disabledControl]} onPress={() => setSelectedMood(selectedMood === mood.label ? null : mood.label)} activeOpacity={isPosting ? 1 : 0.7}>
                    <Text style={styles.moodEmoji}>{mood.emoji}</Text>
                    <Text style={[styles.moodLabel, { color: colors.mutedForeground }, selectedMood === mood.label && { color: colors.warning, fontWeight: "600" as const }]}>{mood.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        </ScrollView>

        <View style={[styles.toolbar, { borderTopColor: colors.border, backgroundColor: colors.secondary }]}>
          {[
            { icon: ImagePlus, color: colors.accent, label: "Photo", onPress: pickMedia, disabled: isPosting || isPickingMedia || mediaAttachments.length >= MAX_MEDIA_ATTACHMENTS },
            { icon: MapPin, color: colors.success, label: selectedLocation ? "Remove" : "Location", onPress: toggleLocation, disabled: isPosting },
            { icon: Smile, color: colors.warning, label: "Feeling", onPress: () => setShowMoods(true), disabled: isPosting },
            { icon: Users, color: colors.info, label: "Tag", onPress: () => setShowTagSuggestions(true), disabled: isPosting },
            { icon: Sparkles, color: "#A78BFA", label: "Quick Draft", onPress: applyQuickDraft, disabled: isPosting },
          ].map((item) => (
            <TouchableOpacity key={item.label} testID={`create-post-toolbar-${normalizeTestIdValue(item.label)}`} accessibilityRole="button" accessibilityLabel={item.label} accessibilityState={{ disabled: item.disabled, busy: isPosting || (item.label === "Photo" && isPickingMedia) }} aria-disabled={item.disabled} disabled={item.disabled} style={[styles.toolbarItem, item.disabled && styles.disabledControl]} activeOpacity={item.disabled ? 1 : 0.7} onPress={item.onPress}>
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
  postButton: { minHeight: 40, paddingHorizontal: 20, paddingVertical: 8, borderRadius: 20, justifyContent: "center" },
  postButtonText: { fontSize: 14, fontWeight: "700" as const },
  composerSection: { paddingHorizontal: 16, paddingTop: 12 },
  userRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  userMeta: { flex: 1 },
  userName: { fontSize: 15, fontWeight: "700" as const },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 3, flexWrap: "wrap" },
  visibilityPill: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20 },
  visibilityText: { fontSize: 11, fontWeight: "600" as const },
  disabledControl: { opacity: 0.58 },
  moodBadge: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  moodBadgeEmoji: { fontSize: 12 },
  moodBadgeText: { fontSize: 11, fontWeight: "600" as const },
  textInput: { fontSize: 16, lineHeight: 24, minHeight: 120, paddingTop: 0 },
  charCountRow: { flexDirection: "row", alignItems: "center", marginTop: 8, gap: 10 },
  charBar: { flex: 1, height: 3, borderRadius: 2, overflow: "hidden" },
  charBarFill: { height: "100%", borderRadius: 2 },
  charCount: { fontSize: 12, minWidth: 50, textAlign: "right" as const },
  storyModeCard: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 12 },
  storyModeTitle: { fontSize: 13, fontWeight: "900" as const },
  storyModeText: { fontSize: 12, lineHeight: 17, marginTop: 3 },
  selectedTagsSection: { paddingHorizontal: 16, paddingTop: 10 },
  selectedTagsRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  selectedTag: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1 },
  selectedTagText: { fontSize: 12, fontWeight: "600" as const },
  mediaPreviewArea: { paddingHorizontal: 16, paddingTop: 16 },
  mediaGrid: { flexDirection: "row", gap: 8, marginBottom: 10 },
  mediaTile: { flex: 1, aspectRatio: 1, borderRadius: 14, overflow: "hidden" },
  mediaTileImage: { width: "100%", height: "100%" },
  mediaRemove: { position: "absolute", top: 6, right: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: "rgba(239,68,68,0.88)", justifyContent: "center", alignItems: "center" },
  addMediaCard: { borderRadius: 16, borderWidth: 1.5, borderStyle: "dashed", paddingVertical: 18, paddingHorizontal: 14, alignItems: "center", gap: 8 },
  addMediaIconRow: { flexDirection: "row", gap: 12, marginBottom: 4 },
  addMediaIconCircle: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  addMediaText: { fontSize: 14, fontWeight: "600" as const },
  addMediaHint: { fontSize: 12 },
  pickMediaButton: { minHeight: 44, borderRadius: 22, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, alignSelf: "stretch" },
  pickMediaButtonText: { fontSize: 13, fontWeight: "800" as const },
  addMediaInputRow: { minHeight: 44, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "stretch", marginTop: 4, paddingHorizontal: 10, paddingVertical: 6 },
  addMediaInput: { flex: 1, minHeight: 40, fontSize: 13, fontWeight: "600" as const },
  addMediaButton: { minHeight: 40, borderRadius: 20, paddingHorizontal: 14, justifyContent: "center", alignItems: "center" },
  addMediaButtonText: { fontSize: 13, fontWeight: "800" as const },
  tagSection: { paddingHorizontal: 16, paddingTop: 16 },
  tagToggle: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 },
  tagToggleText: { fontSize: 14, fontWeight: "600" as const, flex: 1 },
  tagSuggestions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  tagChip: { minHeight: 40, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1, justifyContent: "center" },
  tagChipText: { fontSize: 13, fontWeight: "500" as const },
  moodSection: { paddingHorizontal: 16, paddingTop: 16 },
  moodGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  moodChip: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1 },
  moodEmoji: { fontSize: 16 },
  moodLabel: { fontSize: 13, fontWeight: "500" as const },
  toolbar: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 10, paddingHorizontal: 12, paddingBottom: 16, marginBottom: 70 },
  toolbarItem: { minHeight: 44, flex: 1, alignItems: "center", justifyContent: "center", gap: 3 },
  toolbarLabel: { fontSize: 10, fontWeight: "600" as const },
});
