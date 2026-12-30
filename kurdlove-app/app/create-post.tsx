import React, { useCallback, useRef, useState } from "react";
import { View, StyleSheet, ScrollView } from "react-native";
import KeyboardAvoidingFrame from "@/components/KeyboardAvoidingFrame";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text, LocalizedTextInput as TextInput } from "@/components/LocalizedText";

import { Stack, router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { ImagePlus, Hash, MapPin, Users, Globe, X, Smile, Camera, Lock, ChevronDown, Sparkles } from "lucide-react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import Avatar from "@/components/Avatar";
import StoryRecoveryNotice from "@/components/StoryRecoveryNotice";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { createLivePost, createLiveStory, fetchLiveStory } from "@/lib/api/social";
import { publicationAttemptId } from "@/lib/api/publicationAttempt";
import { isPublicPostVisibility } from "@/lib/api/postPublication";
import { normalizePostAudience } from "@/lib/feed/postAudience";
import { requirePostAudienceCapability } from "@/lib/api/postCapability";
import { queryKeys } from "@/lib/api/queryKeys";
import type { Post, Story } from "@/types/domain";
import { toLiveUserId } from "@/lib/api/userIds";
import { showAppAlert } from "@/lib/ui/alerts";
import { firstParam } from "@/lib/routing/params";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalFeedPosts, fetchLocalStories, prependLocalFeedPost, prependLocalStory } from "@/lib/feed/localFeed";
import { pickImageUris, takeImageUri } from "@/lib/media/imagePicker";
import { withCameraInterruption } from "@/lib/media/cameraInterruption";
import { createPickedImageLease } from "@/lib/media/pickedImageLease";
import { usePickedImageDraft } from "@/lib/media/usePickedImageDraft";
import { uploadImageReferences } from "@/lib/media/uploadMedia";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { uploadComposerImage } from "@/lib/media/composerImageUpload";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { useUnsavedChanges } from "@/lib/ui/useUnsavedChanges";
import { reuseDraftUpload, type DraftUploadedImage } from "@/lib/media/draftUploadCache";
import { useDirectStory } from "@/lib/stories/useDirectStory";

const SUGGESTED_TAGS = ["Kurdistan", "Newroz", "KurdishMusic", "Culture", "Erbil", "ChefLife", "Diaspora", "Art"];
const MAX_MEDIA_ATTACHMENTS = 6;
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
  const { authUserId, dataSourceMode } = useAppAccess();
  const params = useLocalSearchParams<{ mode?: string | string[] }>();
  const isStoryMode = firstParam(params.mode) === "story";
  return <CreatePostForm key={`${dataSourceMode}:${authUserId ?? "guest"}:${isStoryMode}`} isStoryMode={isStoryMode} />;
}

function CreatePostForm({ isStoryMode }: { isStoryMode: boolean }) {
  const { bottomNavHeight } = useMobileLayout();
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { currentUser, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const { dataSourceMode, authUserId } = useAppAccess();
  const account = useSettingsAccount(authUserId ?? "", dataSourceMode);
  const submitPending = useRef(false);
  const pickerPending = useRef(false);
  const uploadedImages = useRef(new Map<string, DraftUploadedImage>());
  const uploadAttempts = useRef(new Map<string, string>());
  const publicationAttempts = useRef(new Map<string, string>());
  const mediaLimit = isStoryMode ? 1 : MAX_MEDIA_ATTACHMENTS;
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
  const composerImages = usePickedImageDraft(mediaAttachments, account);
  const [isPickingMedia, setIsPickingMedia] = useState(false);
  const [isPublishing, setIsPosting] = useState(false);
  const [selectedLocation, setSelectedLocation] = useState<string | null>(null);
  const storyCreation = useDirectStory(currentUser, isStoryMode ? liveCurrentUserId : "", queryClient, allowStoryExit);
  const isPosting = isPublishing || storyCreation.isCreatingStory;

  const hasDraft = Boolean(content || selectedTags.length || visibility !== "Public" || selectedMood || selectedLocation || mediaAttachments.length);
  const draftNavigation = useUnsavedChanges(hasDraft, isPosting || isPickingMedia, account.isCurrent, { kind: "draft", isBusy: () => submitPending.current || pickerPending.current || storyCreation.isBusy() });
  function allowStoryExit() { draftNavigation.allowSavedExit(); }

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

  const pickMedia = useCallback(async () => {
    if (pickerPending.current || submitPending.current || storyCreation.isBusy() || !account.isCurrent()) {
      return;
    }
    const remainingSlots = mediaLimit - mediaAttachments.length;
    if (remainingSlots <= 0) {
      showAppAlert("Media limit reached", isStoryMode ? "Keep one photo before posting your story." : `You can add up to ${MAX_MEDIA_ATTACHMENTS} media attachments per post.`);
      return;
    }

    pickerPending.current = true;
    setIsPickingMedia(true);
    const imageLease = createPickedImageLease();
    try {
      const pickedUris = await pickImageUris({
        lease: imageLease,
        isCurrent: account.isCurrent,
        allowsMultipleSelection: !isStoryMode,
        errorMessage: "Could not open your photo library. Try again or choose another image.",
        errorTitle: "Could not choose photo",
        permissionMessage: "Allow photo access to choose images from your device.",
        selectionLimit: remainingSlots,
      });
      if (!account.isCurrent() || pickedUris.length === 0) {
        return;
      }
      if (!composerImages.hold(imageLease, pickedUris)) return;

      setMediaAttachments((prev) => {
        const next = [...prev];
        pickedUris.forEach((uri) => {
          if (next.length < mediaLimit && !next.includes(uri)) {
            next.push(uri);
          }
        });
        return next;
      });
    } finally {
      imageLease.release();
      pickerPending.current = false;
      if (account.isCurrent()) setIsPickingMedia(false);
    }
  }, [account, composerImages, isStoryMode, mediaAttachments.length, mediaLimit, storyCreation]);

  const takePhoto = useCallback(async () => {
    if (pickerPending.current || submitPending.current || storyCreation.isBusy() || !account.isCurrent() || mediaAttachments.length >= mediaLimit) {
      return;
    }
    pickerPending.current = true;
    setIsPickingMedia(true);
    const imageLease = createPickedImageLease();
    try {
      const uri = await withCameraInterruption(account, () => takeImageUri({
        lease: imageLease,
        isCurrent: account.isCurrent,
        errorMessage: "Could not prepare the camera photo. Try again or choose a photo from your device.",
        errorTitle: "Could not use photo",
        permissionMessage: "Allow camera access to take a photo for your post.",
      }));
      if (!account.isCurrent() || !uri) return;
      if (!composerImages.hold(imageLease, [uri])) return;
      setMediaAttachments((current) => current.includes(uri) ? current : [...current, uri].slice(0, mediaLimit));
    } catch {
      if (account.isCurrent()) showAppAlert("Could not use photo", "Could not prepare the camera photo. Try again or choose a photo from your device.");
    } finally {
      imageLease.release();
      pickerPending.current = false;
      if (account.isCurrent()) setIsPickingMedia(false);
    }
  }, [account, composerImages, mediaAttachments.length, mediaLimit, storyCreation]);

  const toggleLocation = useCallback(() => {
    if (isPosting) return;
    setSelectedLocation((prev) => prev ? null : currentUser.location);
  }, [currentUser.location, isPosting]);

  const applyQuickDraft = useCallback(() => {
    if (isPosting || isLiveMode) return;
    const firstName = currentUser.name.split(" ")[0];
    setContent((prev) => prev.trim() ? prev : `${firstName} found something worth sharing with the community today: a local recommendation, a small moment, and a reason to connect.`);
    setSelectedTags((prev) => Array.from(new Set([...prev, "Kurdistan", "Culture"])));
  }, [currentUser.name, isLiveMode, isPosting]);

  const handlePost = useCallback(async () => {
    if (submitPending.current || pickerPending.current || storyCreation.isBusy() || !account.isCurrent()) {
      return;
    }
    const hasMedia = mediaAttachments.length > 0;
    if (isStoryMode && mediaAttachments.length > 1) {
      showAppAlert("One photo per story", "Keep one photo before posting your story.");
      return;
    }
    if (isStoryMode && !hasMedia) {
      showAppAlert("Empty Story", "Choose or take a photo before posting your story.");
      return;
    }
    const hasContent = content.trim().length > 0;
    if (!isStoryMode && !hasContent && !hasMedia) {
      showAppAlert("Empty Post", "Write something or add media before posting.");
      return;
    }
    if (isStoryMode && dataSourceMode === "live" && isSupabaseAuthEnabled() && !isPublicPostVisibility(visibility)) {
      showAppAlert(isStoryMode ? "Story visibility unavailable" : "Post visibility unavailable", isStoryMode
        ? "Private and followers-only stories are not available yet. Your draft has not been published."
        : "Private and followers-only posts are not available yet. Your draft has not been published.");
      return;
    }

    submitPending.current = true;
    setIsPosting(true);
    const imageReader = composerImages.retain(mediaAttachments);
    try {
      if (isStoryMode && dataSourceMode === "live" && isSupabaseAuthEnabled()) {
        await storyCreation.publishSelectedStory(mediaAttachments[0]);
        return;
      }
      let postMediaAttachments = mediaAttachments;
      let postMediaAssetIds: string[] = [];
      let restrictedPostId: string | undefined;
      if (!isStoryMode && dataSourceMode === "live" && isSupabaseAuthEnabled()) {
        try {
          if (normalizePostAudience(visibility) !== "public") {
            await requirePostAudienceCapability(liveCurrentUserId);
            if (!account.isCurrent()) return;
            restrictedPostId = publicationAttemptId(publicationAttempts.current, JSON.stringify([
              "restricted-post", liveCurrentUserId, content.trim(), mergeHashtags(selectedTags, extractHashtags(content.trim())),
              visibility, selectedMood, selectedLocation, mediaAttachments,
            ]));
          }
        } catch {
          if (account.isCurrent()) showAppAlert("Post visibility unavailable", "Private and followers-only posts are not available yet. Your draft has not been published.");
          return;
        }
      }
      if (dataSourceMode === "live" && mediaAttachments.length > 0) {
        try {
          if (isSupabaseAuthEnabled()) {
            const uploadedPostImages: DraftUploadedImage[] = [];
            for (const uri of mediaAttachments) {
              uploadedPostImages.push(await reuseDraftUpload(uploadedImages.current, restrictedPostId ? `post:${restrictedPostId}:${uri}` : `post:${uri}`, () => uploadComposerImage({
                attempts: uploadAttempts.current, ownerId: liveCurrentUserId, uri, bucket: "post-media", restrictedPostId, isCurrent: account.isCurrent,
              }), account.isCurrent));
            }
            postMediaAttachments = uploadedPostImages.map((image) => image.url);
            postMediaAssetIds = uploadedPostImages.map((image) => image.id);
          } else {
            postMediaAttachments = await uploadImageReferences(mediaAttachments);
          }
          if (!account.isCurrent()) return;
        } catch {
          if (account.isCurrent()) showAppAlert("Could not upload media", "Could not confirm photo upload. Try again with the same photos. Your draft is still here.");
          return;
        }
      }

      if (isStoryMode) {
        let savedStoryId: string | undefined;
        try {
          const mediaUrl = postMediaAttachments[0];
          const caption = "";
          let story: Story;
          if (dataSourceMode === "live") {
            const clientActionId = publicationAttemptId(publicationAttempts.current,
              JSON.stringify([liveCurrentUserId, caption, mediaUrl]));
            imageReader.preserve([mediaUrl]);
            const storyId = await createLiveStory({ userId: liveCurrentUserId, clientActionId, caption, mediaUrl });
            savedStoryId = storyId;
            if (!account.isCurrent()) return;
            story = await fetchLiveStory(storyId);
          } else {
            const localStory: Story = {
              id: `local-story-${Date.now()}`,
              userId: liveCurrentUserId,
              userName: "Your Story",
              userAvatar: currentUser.avatar,
              seen: false,
              hasNew: true,
              isOwn: true,
              imageUrl: mediaUrl,
              caption,
            };
            imageReader.preserve([mediaUrl]);
            await prependLocalStory(localStory);
            savedStoryId = localStory.id;
            if (!account.isCurrent()) return;
            const visibleLocalStories = await fetchLocalStories();
            if (!account.isCurrent()) return;
            queryClient.setQueryData<Story[]>(queryKeys.stories.localDrafts, visibleLocalStories);
            queryClient.setQueryData(queryKeys.stories.localDetail(localStory.id), localStory);
            story = localStory;
          }

          if (!account.isCurrent()) return;

          if (dataSourceMode === "live") {
            queryClient.setQueryData(queryKeys.stories.detail(story.id), story);
            void queryClient.invalidateQueries({ queryKey: queryKeys.stories.live });
          }

          draftNavigation.allowSavedExit();
          router.replace({ pathname: "/story-viewer", params: { storyId: story.id } });
        } catch {
          if (!account.isCurrent()) return;
          if (savedStoryId) {
            draftNavigation.allowSavedExit();
            router.replace({ pathname: "/story-viewer", params: { storyId: savedStoryId } });
          } else {
            showAppAlert("Could not confirm publication", "Your story may have been saved. Check your stories before posting again. Your draft is still here.");
          }
        }
        return;
      }

      const normalizedContent = content.trim();
      const postHashtags = mergeHashtags(selectedTags, extractHashtags(normalizedContent));

      const payload = {
        userId: liveCurrentUserId,
        content: normalizedContent,
        tags: postHashtags,
        visibility,
        mood: selectedMood,
        media: postMediaAttachments,
        mediaAssetIds: postMediaAssetIds,
        location: selectedLocation,
      };

      if (dataSourceMode === "live") {
        try {
          const clientActionId = restrictedPostId ?? publicationAttemptId(publicationAttempts.current,
            JSON.stringify([liveCurrentUserId, normalizedContent, postHashtags, visibility, selectedMood, selectedLocation,
              postMediaAttachments.map((url, index) => postMediaAssetIds[index] ?? url)]));
          imageReader.preserve(postMediaAttachments.filter((_url, index) => !postMediaAssetIds[index]));
          await createLivePost({ ...payload, clientActionId });
          if (!account.isCurrent()) return;
          // Confirmation is complete. A feed refresh must not keep the draft locked.
          void queryClient.invalidateQueries({ queryKey: queryKeys.feed.live });
        } catch {
          if (!account.isCurrent()) return;
          showAppAlert("Could not confirm publication", "Your post may have been saved. Check your profile before posting again. Your draft is still here.");
          return;
        }
      } else {
        const localPost: Post = {
          id: `local-post-${Date.now()}`,
          source: "local",
          userId: liveCurrentUserId,
          userName: currentUser.name,
          userAvatar: currentUser.avatar,
          userVerified: currentUser.verified,
          userPremium: currentUser.premium,
          content: stripInlineHashtags(normalizedContent),
          mood: selectedMood,
          locationLabel: selectedLocation,
          media: mediaAttachments[0],
          mediaUrls: [...mediaAttachments],
          hashtags: postHashtags,
          likes: 0,
          comments: 0,
          shares: 0,
          reactions: [],
          timeAgo: "Just now",
          saved: false,
          liked: false,
        };
        let savedLocally = false;
        try {
          imageReader.preserve(localPost.mediaUrls ?? []);
          await prependLocalFeedPost(localPost);
          savedLocally = true;
          if (!account.isCurrent()) return;
          const visibleLocalPosts = await fetchLocalFeedPosts();
          if (!account.isCurrent()) return;
          queryClient.setQueryData<Post[]>(queryKeys.feed.localDrafts, visibleLocalPosts);
          queryClient.setQueryData(queryKeys.feed.localDetail(localPost.id), localPost);
        } catch {
          if (!account.isCurrent()) return;
          if (!savedLocally) {
            showAppAlert("Could not confirm publication", "Your post may have been saved. Check your profile before posting again. Your draft is still here.");
            return;
          }
          draftNavigation.allowSavedExit();
          router.replace({ pathname: "/post-detail", params: { postId: localPost.id } });
          return;
        }
      }

      draftNavigation.allowSavedExit();
      router.replace("/");
    } finally {
      imageReader.release();
      submitPending.current = false;
      if (account.isCurrent()) setIsPosting(false);
    }
  }, [account, composerImages, content, currentUser.avatar, currentUser.name, currentUser.premium, currentUser.verified, dataSourceMode, draftNavigation, isStoryMode, liveCurrentUserId, mediaAttachments, queryClient, selectedLocation, selectedMood, selectedTags, storyCreation, visibility]);

  const charCount = content.length;
  const maxChars = 500;
  const VisIcon = VISIBILITY_OPTIONS[visibilityIdx].icon;
  const selectedMoodEmoji = MOODS.find((mood) => mood.label === selectedMood)?.emoji;
  const canSubmit = !isPickingMedia && (isStoryMode ? mediaAttachments.length === 1 : Boolean(content.trim() || mediaAttachments.length > 0));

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
      <KeyboardAvoidingFrame style={[styles.flex, { marginBottom: bottomNavHeight }]}>
        <ScrollView style={styles.flex} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.brandRow}>
            <AppBrandBadge />
          </View>
          <View style={styles.composerSection}>
            <View style={styles.userRow}>
              <Avatar uri={currentUser.avatar} name={currentUser.name} style={[styles.avatar, { backgroundColor: colors.secondary }]} />
              <View style={styles.userMeta}>
                <Text style={[styles.userName, { color: colors.foreground }]}>{currentUser.name}</Text>
                <View style={styles.metaRow}>
                  <TouchableOpacity testID="create-post-visibility" accessibilityRole="button" accessibilityLabel={`Visibility ${visibility}`} accessibilityState={{ disabled: isPosting, busy: isPosting }} aria-disabled={isPosting} disabled={isPosting} style={[styles.visibilityPill, { backgroundColor: colors.accent + "18" }, isPosting && styles.disabledControl]} activeOpacity={isPosting ? 1 : 0.7} onPress={cycleVisibility}>
                    <VisIcon size={11} color={colors.accent} /><Text style={[styles.visibilityText, { color: colors.accent }]}>{visibility}</Text><ChevronDown size={10} color={colors.accent} />
                  </TouchableOpacity>
                  {!isStoryMode && selectedMood && (
                    <View style={[styles.moodBadge, { backgroundColor: colors.warning + "18" }]}>
                      <Text style={styles.moodBadgeEmoji}>{selectedMoodEmoji}</Text>
                      <Text style={[styles.moodBadgeText, { color: colors.warning }]}>{selectedMood}</Text>
                    </View>
                  )}
                  {!isStoryMode && selectedLocation && (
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
                <Text style={[styles.storyModeText, { color: colors.mutedForeground }]}>Upload or take one photo for your story. It opens in the story viewer after publishing.</Text>
              </View>
            )}
            {isStoryMode && <StoryRecoveryNotice {...storyCreation.recovery} />}
            {!isStoryMode && (
              <>
                <TextInput testID="create-post-content" accessibilityLabel="Post content" accessibilityState={{ disabled: isPosting, busy: isPosting }} aria-disabled={isPosting} editable={!isPosting} style={[styles.textInput, { color: colors.foreground }, isPosting && styles.disabledControl, WEB_TEXT_INPUT_RESET]} placeholder={`What's on your mind, ${currentUser.name.split(" ")[0]}?`} placeholderTextColor={colors.mutedForeground} value={content} onChangeText={isPosting ? () => {} : setContent} multiline maxLength={maxChars} textAlignVertical="top" autoFocus />
                <View style={styles.charCountRow}>
                  <View style={[styles.charBar, { backgroundColor: colors.border }]}>
                    <View style={[styles.charBarFill, { width: `${Math.min((charCount / maxChars) * 100, 100)}%`, backgroundColor: colors.primary }, charCount > maxChars * 0.9 && { backgroundColor: colors.warning }]} />
                  </View>
                  <Text style={[styles.charCount, { color: colors.mutedForeground }, charCount > maxChars * 0.9 && { color: colors.warning }]}>{charCount}/{maxChars}</Text>
                </View>
              </>
            )}
          </View>

          {!isStoryMode && selectedTags.length > 0 && (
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
                {mediaAttachments.map((media, index) => (
                  <View key={media} style={[styles.mediaTile, { backgroundColor: colors.secondary }]}>
                    <Image source={{ uri: media }} style={styles.mediaTileImage} contentFit="cover" />
                    <TouchableOpacity testID={`create-post-remove-media-${index}`} accessibilityRole="button" accessibilityLabel={t("Remove media attachment {{current}} of {{total}}", { current: index + 1, total: mediaAttachments.length })} accessibilityState={{ disabled: isPosting, busy: isPosting }} aria-disabled={isPosting} disabled={isPosting} hitSlop={{ top: 10, right: 10, bottom: 10, left: 10 }} style={[styles.mediaRemove, isPosting && styles.disabledControl]} activeOpacity={isPosting ? 1 : 0.7} onPress={() => setMediaAttachments((prev) => prev.filter((item) => item !== media))}>
                      <X size={12} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}
            <View style={[styles.addMediaCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <View style={styles.addMediaIconRow}>
                <View style={[styles.addMediaIconCircle, { backgroundColor: colors.primary + "18" }]}><Camera size={20} color={colors.primary} /></View>
                <View style={[styles.addMediaIconCircle, { backgroundColor: colors.success + "18" }]}><ImagePlus size={20} color={colors.success} /></View>
              </View>
              <Text style={[styles.addMediaText, { color: colors.foreground }]}>{isStoryMode ? "Add story photo" : "Add photos"}</Text>
              <Text style={[styles.addMediaHint, { color: colors.mutedForeground }]}>{isStoryMode ? "Choose or take a photo. Large camera images are optimized automatically." : `Large camera images are optimized automatically. ${mediaAttachments.length}/${MAX_MEDIA_ATTACHMENTS} added.`}</Text>
              <View style={styles.mediaActionRow}>
                <TouchableOpacity testID="create-post-take-photo" accessibilityRole="button" accessibilityLabel="Take photo with camera" accessibilityState={{ disabled: isPickingMedia || isPosting || mediaAttachments.length >= mediaLimit, busy: isPickingMedia }} aria-disabled={isPickingMedia || isPosting || mediaAttachments.length >= mediaLimit} style={[styles.pickMediaButton, { backgroundColor: colors.secondary, borderColor: colors.border }, (isPickingMedia || isPosting || mediaAttachments.length >= mediaLimit) && { opacity: 0.62 }]} activeOpacity={isPickingMedia || isPosting || mediaAttachments.length >= mediaLimit ? 1 : 0.75} onPress={takePhoto} disabled={isPickingMedia || isPosting || mediaAttachments.length >= mediaLimit}>
                  <Camera size={17} color={colors.foreground} />
                  <Text style={[styles.pickMediaButtonText, { color: colors.foreground }]}>Camera</Text>
                </TouchableOpacity>
                <TouchableOpacity testID="create-post-pick-media" accessibilityRole="button" accessibilityLabel="Choose photo from device" accessibilityState={{ disabled: isPickingMedia || isPosting || mediaAttachments.length >= mediaLimit, busy: isPickingMedia }} aria-disabled={isPickingMedia || isPosting || mediaAttachments.length >= mediaLimit} style={[styles.pickMediaButton, { backgroundColor: colors.primary, borderColor: colors.primary }, (isPickingMedia || isPosting || mediaAttachments.length >= mediaLimit) && { opacity: 0.62 }]} activeOpacity={isPickingMedia || isPosting || mediaAttachments.length >= mediaLimit ? 1 : 0.75} onPress={pickMedia} disabled={isPickingMedia || isPosting || mediaAttachments.length >= mediaLimit}>
                  <ImagePlus size={17} color={colors.primaryButtonText} />
                  <Text style={[styles.pickMediaButtonText, { color: colors.primaryButtonText }]}>{isPickingMedia ? "Opening..." : mediaAttachments.length >= mediaLimit ? "Limit reached" : "Photos"}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {!isStoryMode && (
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
          )}

          {!isStoryMode && (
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
          )}
        </ScrollView>

        <View style={[styles.toolbar, { borderTopColor: colors.border, backgroundColor: colors.secondary }]}>
          {[
            { icon: ImagePlus, color: colors.accent, label: "Photo", onPress: pickMedia, disabled: isPosting || isPickingMedia || mediaAttachments.length >= mediaLimit },
            ...(!isStoryMode ? [{ icon: MapPin, color: colors.success, label: selectedLocation ? "Remove" : "Location", onPress: toggleLocation, disabled: isPosting }] : []),
            ...(!isStoryMode ? [{ icon: Smile, color: colors.warning, label: "Feeling", onPress: () => setShowMoods(true), disabled: isPosting }] : []),
            ...(!isStoryMode ? [{ icon: Users, color: colors.info, label: "Tag", onPress: () => setShowTagSuggestions(true), disabled: isPosting }] : []),
            ...(!isStoryMode && !isLiveMode ? [{ icon: Sparkles, color: colors.primary, label: "Quick Draft", onPress: applyQuickDraft, disabled: isPosting }] : []),
          ].map((item) => (
            <TouchableOpacity key={item.label} testID={`create-post-toolbar-${normalizeTestIdValue(item.label)}`} accessibilityRole="button" accessibilityLabel={item.label} accessibilityState={{ disabled: item.disabled, busy: isPosting || (item.label === "Photo" && isPickingMedia) }} aria-disabled={item.disabled} disabled={item.disabled} style={[styles.toolbarItem, item.disabled && styles.disabledControl]} activeOpacity={item.disabled ? 1 : 0.7} onPress={item.onPress}>
              <item.icon size={20} color={item.color} /><Text style={[styles.toolbarLabel, { color: colors.mutedForeground }]}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </KeyboardAvoidingFrame>
      <AppBottomNav active="feed" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, flex: { flex: 1 }, scrollContent: { paddingBottom: 180 },
  brandRow: { alignItems: "center", paddingTop: 8, paddingBottom: 4 },
  postButton: { minHeight: 44, paddingHorizontal: 20, paddingVertical: 8, borderRadius: 999, justifyContent: "center" },
  postButtonText: { fontSize: 14, fontWeight: "700" as const },
  composerSection: { paddingHorizontal: 16, paddingTop: 12 },
  userRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  userMeta: { flex: 1 },
  userName: { fontSize: 15, fontWeight: "700" as const },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 3, flexWrap: "wrap" },
  visibilityPill: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 22 },
  visibilityText: { fontSize: 12, fontWeight: "600" as const },
  disabledControl: { opacity: 0.58 },
  moodBadge: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12 },
  moodBadgeEmoji: { fontSize: 12 },
  moodBadgeText: { fontSize: 12, fontWeight: "600" as const },
  textInput: { fontSize: 16, lineHeight: 24, minHeight: 120, paddingTop: 0 },
  charCountRow: { flexDirection: "row", alignItems: "center", marginTop: 8, gap: 10 },
  charBar: { flex: 1, height: 3, borderRadius: 2, overflow: "hidden" },
  charBarFill: { height: "100%", borderRadius: 2 },
  charCount: { fontSize: 12, minWidth: 50, textAlign: "right" as const },
  storyModeCard: { borderRadius: 20, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 12 },
  storyModeTitle: { fontSize: 13, fontWeight: "700" as const },
  storyModeText: { fontSize: 12, lineHeight: 17, marginTop: 3 },
  selectedTagsSection: { paddingHorizontal: 16, paddingTop: 10 },
  selectedTagsRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  selectedTag: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 22, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1 },
  selectedTagText: { fontSize: 12, fontWeight: "600" as const },
  mediaPreviewArea: { paddingHorizontal: 16, paddingTop: 16 },
  mediaGrid: { flexDirection: "row", gap: 8, marginBottom: 10 },
  mediaTile: { flex: 1, aspectRatio: 1, borderRadius: 8, overflow: "hidden" },
  mediaTileImage: { width: "100%", height: "100%" },
  mediaRemove: { position: "absolute", top: 6, right: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: "rgba(239,68,68,0.88)", justifyContent: "center", alignItems: "center" },
  addMediaCard: { borderRadius: 20, borderWidth: 1.5, borderStyle: "dashed", paddingVertical: 18, paddingHorizontal: 14, alignItems: "center", gap: 8 },
  addMediaIconRow: { flexDirection: "row", gap: 12, marginBottom: 4 },
  addMediaIconCircle: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  addMediaText: { fontSize: 14, fontWeight: "600" as const },
  addMediaHint: { fontSize: 12 },
  mediaActionRow: { alignSelf: "stretch", flexDirection: "row", gap: 10 },
  pickMediaButton: { minHeight: 44, flex: 1, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  pickMediaButtonText: { fontSize: 13, fontWeight: "700" as const },
  tagSection: { paddingHorizontal: 16, paddingTop: 16 },
  tagToggle: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 },
  tagToggleText: { fontSize: 14, fontWeight: "600" as const, flex: 1 },
  tagSuggestions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  tagChip: { minHeight: 44, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1, justifyContent: "center" },
  tagChipText: { fontSize: 13, fontWeight: "500" as const },
  moodSection: { paddingHorizontal: 16, paddingTop: 16 },
  moodGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  moodChip: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1 },
  moodEmoji: { fontSize: 16 },
  moodLabel: { fontSize: 13, fontWeight: "500" as const },
  toolbar: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 10, paddingHorizontal: 12, paddingBottom: 16 },
  toolbarItem: { minHeight: 44, flex: 1, alignItems: "center", justifyContent: "center", gap: 3 },
  toolbarLabel: { fontSize: 12, fontWeight: "600" as const },
});
