import { useCallback, useMemo, useRef, useState } from "react";
import { ActionSheetIOS, Platform } from "react-native";
import { router } from "expo-router";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { LocalizedAlert as Alert } from "@/components/LocalizedText";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { pickImageUris, takeImageUri } from "@/lib/media/imagePicker";
import { withCameraInterruption } from "@/lib/media/cameraInterruption";
import { createPickedImageLease } from "@/lib/media/pickedImageLease";
import { usePickedImageDraft } from "@/lib/media/usePickedImageDraft";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { confirmAppAction, showAppAlert } from "@/lib/ui/alerts";
import { createDirectStoryAttempt, createDirectStoryFromUri, restoreDirectStoryAttempt, type DirectStoryAttempt, type DirectStoryUser } from "./directStory";
import { readStoryRecovery, removeStoryRecoveryEntry } from "./storyPublicationJournal";

type StoryOperation = { busy: boolean; menu: object | null; attempt: DirectStoryAttempt | undefined };

export function useDirectStory(currentUser: DirectStoryUser, liveCurrentUserId: string, queryClient: QueryClient, beforeNavigate?: () => void) {
  const { authUserId, dataSourceMode } = useAppAccess();
  const { t } = useLanguage();
  const account = useSettingsAccount(authUserId ?? currentUser.id, dataSourceMode);
  const scope = useMemo(() => ({ account, liveCurrentUserId }), [account, liveCurrentUserId]);
  const operationsRef = useRef(new WeakMap<typeof scope, StoryOperation>());
  const operation = useCallback(() => {
    let value = operationsRef.current.get(scope);
    if (!value) {
      value = { busy: false, menu: null, attempt: undefined };
      operationsRef.current.set(scope, value);
    }
    return value;
  }, [scope]);
  const [busyScope, setBusyScope] = useState<typeof scope | null>(null);
  const [storyImage, setStoryImage] = useState<{ scope: typeof scope; uri: string } | null>(null);
  const storyImages = usePickedImageDraft(storyImage?.scope === scope ? [storyImage.uri] : [], scope);
  const isCurrent = useCallback(() => storyImages.active && account.isCurrent() && Boolean(liveCurrentUserId)
    && (dataSourceMode !== "live" || !isSupabaseAuthEnabled() || authUserId === liveCurrentUserId), [account, authUserId, dataSourceMode, liveCurrentUserId, storyImages]);
  const recoveryEnabled = dataSourceMode === "live" && isSupabaseAuthEnabled() && isCurrent();
  const recoveryKey = ["story-publication-recovery", liveCurrentUserId] as const;
  const recoveryQuery = useQuery({ queryKey: recoveryKey, queryFn: () => readStoryRecovery(liveCurrentUserId),
    enabled: recoveryEnabled, staleTime: 0, refetchOnMount: "always", retry: false });
  const recoveryEntry = recoveryEnabled && !recoveryQuery.isError ? recoveryQuery.data?.[0] : undefined;
  const needsHelp = recoveryEnabled && recoveryQuery.isError && recoveryQuery.error instanceof Error
    && "code" in recoveryQuery.error && recoveryQuery.error.code === "STORY_RECOVERY_MARKER_UNREADABLE";

  const runAttempt = useCallback(async function retryStoryAttempt(attempt: DirectStoryAttempt) {
    const state = operation();
    if (!isCurrent() || state.busy || state.menu || state.attempt !== attempt) return;
    state.busy = true;
    setBusyScope(scope);
    let failed = false;
    let unavailable = "";
    const imageReader = storyImages.retain([attempt.uri]);
    try {
      await createDirectStoryFromUri({ currentUser, dataSourceMode, liveCurrentUserId, queryClient, uri: attempt.uri, attempt, isCurrent,
        preserveImageReferences: imageReader.preserve, beforeNavigate });
      if (isCurrent()) { state.attempt = undefined; setStoryImage(null); }
    } catch (error) {
      failed = true;
      if (error instanceof Error && ["Story recovery has expired", "Story is no longer available", "Story photo needs to be chosen again"].includes(error.message)) unavailable = error.message;
    } finally {
      imageReader.release();
      state.busy = false;
      if (isCurrent()) {
        setBusyScope(null);
        if (recoveryEnabled) void queryClient.invalidateQueries({ queryKey: ["story-publication-recovery", liveCurrentUserId] }).catch(() => undefined);
      }
    }
    if (!failed || !isCurrent()) return;
    if (unavailable) {
      showAppAlert(t(unavailable), t("Remove this attempt from this device to choose another photo."));
      return;
    }
    if (!attempt.publicationStarted && !attempt.uploaded && !attempt.uploadAssetId) {
      state.attempt = undefined;
      setStoryImage(null);
      showAppAlert(t("Could not upload media"), t("The selected image could not be uploaded. Try another image."));
      return;
    }
    if (dataSourceMode === "live" && !isSupabaseAuthEnabled() && !attempt.savedStoryId) {
      showAppAlert(t("Could not confirm publication"), t("Your story may have been saved. Check your stories before posting again. Your draft is still here."));
      return;
    }
    confirmAppAction(t("Could not confirm publication"), t("Your story may have been saved. Retry the same photo or check your stories first."), t("Retry"),
      () => { if (isCurrent() && state.attempt === attempt) void retryStoryAttempt(attempt); }, t("Not now"));
  }, [beforeNavigate, currentUser, dataSourceMode, isCurrent, liveCurrentUserId, operation, queryClient, recoveryEnabled, scope, storyImages, t]);

  const publishSelectedStory = useCallback(async (uri: string) => {
    const state = operation();
    if (!isCurrent() || state.busy || state.menu || !uri.trim()) return;
    if (recoveryEnabled && (recoveryQuery.isPending || recoveryQuery.isFetching)) return;
    if (recoveryEnabled && recoveryQuery.isError) { void recoveryQuery.refetch(); return; }
    if ((recoveryEntry && recoveryEntry.record?.requestId !== state.attempt?.requestId)
      || (recoveryEntry && !recoveryEntry.record) || (state.attempt && state.attempt.uri !== uri)) {
      showAppAlert(t("Unfinished story"), t("Continue or remove your unfinished story below before choosing another photo."));
      return;
    }
    const attempt = state.attempt ?? createDirectStoryAttempt(liveCurrentUserId, dataSourceMode, uri);
    state.attempt = attempt;
    setStoryImage({ scope, uri });
    await runAttempt(attempt);
  }, [dataSourceMode, isCurrent, liveCurrentUserId, operation, recoveryEnabled, recoveryEntry, recoveryQuery, runAttempt, scope, t]);

  const resumeStory = () => {
    const state = operation();
    if (!isCurrent() || state.busy || state.menu) return;
    if (recoveryQuery.isError) { void recoveryQuery.refetch(); return; }
    if (!recoveryEntry?.record) { void recoveryQuery.refetch(); return; }
    const entry = recoveryEntry;
    confirmAppAction(t("Unfinished story"), t("Check and continue your unfinished story?"), t("Continue"), () => {
      if (!isCurrent() || state.busy || state.menu) return;
      const attempt = state.attempt?.requestId === entry.record!.requestId
        ? state.attempt : restoreDirectStoryAttempt(entry.record!);
      if (state.attempt !== attempt) setStoryImage(null);
      state.attempt = attempt;
      void runAttempt(attempt);
    }, t("Not now"));
  };

  const discardStoryRecovery = () => {
    const state = operation();
    if (!isCurrent() || state.busy || state.menu || recoveryQuery.isFetching || !recoveryEntry) return;
    const entry = recoveryEntry;
    confirmAppAction(t("Remove story recovery?"), t("This removes the unfinished attempt from this device, not a published story or its photo."), t("Remove"), () => {
      if (!isCurrent() || state.busy || state.menu) return;
      state.busy = true;
      setBusyScope(scope);
      void (async () => {
        try {
          await removeStoryRecoveryEntry(liveCurrentUserId, entry);
          if (!isCurrent()) return;
          if (state.attempt?.requestId === entry.record?.requestId) { state.attempt = undefined; setStoryImage(null); }
          await recoveryQuery.refetch();
        } catch { if (isCurrent()) showAppAlert(t("Could not remove story recovery")); }
        finally { state.busy = false; if (isCurrent()) setBusyScope(null); }
      })();
    }, t("Cancel"));
  };

  const openStoryRecoveryHelp = () => {
    const state = operation();
    if (!needsHelp || !isCurrent() || state.busy || state.menu || recoveryQuery.isFetching) return;
    router.push({ pathname: "/settings-detail", params: { section: "help" } });
  };

  const chooseStoryPhoto = useCallback(async (source: "camera" | "library") => {
    const state = operation();
    if (!isCurrent() || state.busy || state.menu) return;
    state.busy = true;
    setBusyScope(scope);
    const lease = createPickedImageLease();
    let attempt: DirectStoryAttempt | undefined;
    try {
      const uri = source === "camera"
        ? await withCameraInterruption({ ...account, isCurrent }, () => takeImageUri({ isCurrent, lease, allowsEditing: true, aspect: [9, 16],
          errorMessage: "Could not open your camera. Choose a story photo from your device instead.",
          permissionMessage: "Allow camera access to take a photo for your story." }))
        : (await pickImageUris({ isCurrent, lease, allowsEditing: true, aspect: [9, 16], selectionLimit: 1,
          errorMessage: "Could not open your photo library. Try again or choose another story photo.",
          permissionMessage: "Allow photo access to choose a story photo from your device." }))[0];
      if (!isCurrent() || !uri) return;
      const nextAttempt = createDirectStoryAttempt(liveCurrentUserId, dataSourceMode, uri);
      if (!storyImages.hold(lease, [uri])) return;
      attempt = nextAttempt;
      state.attempt = attempt;
      setStoryImage({ scope, uri });
    } catch {
      if (isCurrent()) showAppAlert(t("Could not choose photo"), t("Could not open your photo library. Try again or choose another story photo."));
    } finally {
      lease.release();
      state.busy = false;
      if (isCurrent()) setBusyScope(null);
    }
    if (attempt) await runAttempt(attempt);
  }, [account, dataSourceMode, isCurrent, liveCurrentUserId, operation, runAttempt, scope, storyImages, t]);

  const openDirectStoryPicker = useCallback(() => {
    const state = operation();
    if (!isCurrent() || state.busy || state.menu) return;
    if (recoveryEnabled && recoveryQuery.isPending) return;
    if (recoveryEnabled && recoveryQuery.isError) { void recoveryQuery.refetch(); return; }
    if (recoveryEntry) {
      showAppAlert(t("Unfinished story"), t("Continue or remove your unfinished story below before choosing another photo."));
      return;
    }
    if (state.attempt) {
      const attempt = state.attempt;
      if (dataSourceMode === "live" && !isSupabaseAuthEnabled() && !attempt.savedStoryId) {
        showAppAlert(t("Could not confirm publication"), t("Your story may have been saved. Check your stories before posting again. Your draft is still here."));
        return;
      }
      confirmAppAction(t("Could not confirm publication"), t("Your story may have been saved. Retry the same photo or check your stories first."), t("Retry"),
        () => { if (isCurrent() && state.attempt === attempt) void runAttempt(attempt); }, t("Not now"));
      return;
    }
    // React Native Web has no native Alert action menu. Its file chooser supplies device sources.
    if (Platform.OS === "web") { void chooseStoryPhoto("library"); return; }
    const menu = {};
    state.menu = menu;
    setBusyScope(scope);
    const select = (source?: "camera" | "library") => {
      if (!isCurrent() || state.menu !== menu) return;
      state.menu = null;
      setBusyScope(null);
      if (source) void chooseStoryPhoto(source);
    };
    try {
      if (Platform.OS === "ios") {
        ActionSheetIOS.showActionSheetWithOptions({ cancelButtonIndex: 2,
          options: [t("Take photo"), t("Choose from library"), t("Cancel")], title: t("Create story") },
        index => select(index === 0 ? "camera" : index === 1 ? "library" : undefined));
      } else {
        Alert.alert("Create story", "Take a photo or choose one from your device.", [
          { text: "Take photo", onPress: () => select("camera") },
          { text: "Choose from library", onPress: () => select("library") },
          { text: "Cancel", style: "cancel", onPress: () => select() },
        ], { cancelable: true, onDismiss: () => select() });
      }
    } catch {
      select();
      if (isCurrent()) showAppAlert(t("Could not choose photo"));
    }
  }, [chooseStoryPhoto, dataSourceMode, isCurrent, operation, recoveryEnabled, recoveryEntry, recoveryQuery, runAttempt, scope, t]);

  return { openDirectStoryPicker, publishSelectedStory,
    isBusy: () => { const state = operation(); return state.busy || Boolean(state.menu) || (recoveryEnabled && recoveryQuery.isPending); },
    isCreatingStory: busyScope === scope || (recoveryEnabled && recoveryQuery.isPending),
    recovery: { visible: Boolean(recoveryEntry) || (recoveryEnabled && recoveryQuery.isError),
      error: recoveryQuery.isError || Boolean(recoveryEntry && !recoveryEntry.record),
      busy: busyScope === scope || recoveryQuery.isFetching, canRemove: Boolean(recoveryEntry), needsHelp,
      onResume: resumeStory, onRemove: discardStoryRecovery, onHelp: openStoryRecoveryHelp } };
}
