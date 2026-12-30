import React, { useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Stack, useLocalSearchParams } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Check, ImagePlus, RefreshCw, Trash2 } from "lucide-react-native";
import BackIcon from "@/components/BackIcon";
import { EventRecoveryGate, type EventRecoveryStore } from "@/components/LocalEventRecoveryGate";
import { LocalizedActivityIndicator as ActivityIndicator, LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { useUnsavedChanges } from "@/lib/ui/useUnsavedChanges";
import { confirmAppAction, showAppAlert } from "@/lib/ui/alerts";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
import { ServiceEditConflictError } from "@/lib/api/serviceEditing";
import { equalServiceMedia, fetchPendingServiceMedia, fetchServiceEditImageUrls, savePendingServiceMedia, type PendingServiceMedia } from "@/lib/api/serviceMediaEditing";
import { pickImageUris } from "@/lib/media/imagePicker";
import { createPickedImageLease } from "@/lib/media/pickedImageLease";
import { usePickedImageDraft } from "@/lib/media/usePickedImageDraft";
import { prepareServiceMediaEdit, resumeServiceMediaEditImages, serviceEditImages, type ServiceEditImage, type ServiceEditImages } from "@/lib/services/serviceMediaEditImages";
import { clearServiceMediaEditRecovery, InvalidServiceMediaEditRecoveryError, readServiceMediaEditRecovery, requireServiceMediaEditRecovery, retainServiceMediaEditRecovery, type ServiceMediaEditRecovery } from "@/lib/services/serviceMediaEditRecovery";

const validId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const recoveryStore: EventRecoveryStore<ServiceMediaEditRecovery> = {
  kind: "service-media", namespace: "service-media-edit-recovery", read: readServiceMediaEditRecovery,
  clear: clearServiceMediaEditRecovery, title: record => record.original.name, needsHelp: error => error instanceof InvalidServiceMediaEditRecoveryError,
};
const imageUris = (value: ServiceEditImages) => [value.logo?.uri, value.cover?.uri, ...value.gallery.map(image => image.uri)].filter((uri): uri is string => Boolean(uri));
const fingerprint = (value: ServiceEditImages) => JSON.stringify([value.logo && (value.logo.assetId ?? value.logo.uri), value.cover && (value.cover.assetId ?? value.cover.uri), value.gallery.map(image => image.assetId ?? image.uri)]);

function ImageForm({ initial, urls, recovered, userId, scope, reload }: { initial: PendingServiceMedia; urls: Record<string, string>; recovered: ServiceMediaEditRecovery | null; userId: string; scope: string; reload: () => void }) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { topInset, bottomInset } = useMobileLayout();
  const account = useSettingsAccount(userId, scope);
  const client = useQueryClient();
  const journal = useRef(recovered);
  const prepared = useRef<Awaited<ReturnType<typeof prepareServiceMediaEdit>> | null>(null);
  const pending = useRef(false);
  const picking = useRef(false);
  const uploads = useRef(new Map<string, string>());
  const [busy, setBusy] = useState(false);
  const [frozen, setFrozen] = useState(Boolean(recovered));
  const [conflict, setConflict] = useState(false);
  const [value, setValue] = useState<ServiceEditImages>(() => serviceEditImages(recovered?.desired ?? initial,
    { ...urls, ...Object.fromEntries((recovered?.pendingImages ?? []).map(image => [image.assetId, image.uri])) }));
  const draft = usePickedImageDraft(imageUris(value), account);
  const dirty = fingerprint(value) !== fingerprint(serviceEditImages(initial, urls));
  const current = account.isCurrent;
  const editable = () => current() && !pending.current && !picking.current && !journal.current && !prepared.current;
  const leave = useUnsavedChanges(dirty && !frozen, busy, current, { kind: "draft", isBusy: () => pending.current || picking.current, scope });
  useEffect(() => () => { void prepared.current?.release().catch(() => undefined); }, []);

  async function pick(slot: "logo" | "cover" | "gallery") {
    if (!editable() || (slot === "gallery" && value.gallery.length >= 8)) return;
    picking.current = true; setBusy(true);
    const lease = createPickedImageLease();
    try {
      const uris = await pickImageUris({ lease, isCurrent: current, allowsEditing: slot !== "gallery", allowsMultipleSelection: slot === "gallery",
        aspect: slot === "logo" ? [1, 1] : [16, 9], selectionLimit: slot === "gallery" ? 8 - value.gallery.length : 1,
        errorTitle: "Could not choose image", errorMessage: "Could not open your photo library. Try again or choose another image.",
        permissionMessage: "Allow photo access to choose service images from your device.",
      });
      if (!current() || !uris.length) return;
      const chosen = slot === "gallery" ? [...new Set(uris)].slice(0, 8 - value.gallery.length) : [uris[0]];
      if (!draft.hold(lease, chosen)) return;
      setValue(previous => slot === "gallery" ? { ...previous, gallery: [...previous.gallery, ...chosen.filter(uri => !previous.gallery.some(image => image.uri === uri)).map(uri => ({ assetId: null, uri }))].slice(0, 8) }
        : { ...previous, [slot]: { assetId: null, uri: chosen[0] } });
    } finally { lease.release(); picking.current = false; if (current()) setBusy(false); }
  }
  function change(slot: "logo" | "cover" | "gallery", index?: number, direction?: number) {
    if (!editable()) return;
    setValue(previous => {
      if (slot !== "gallery") return { ...previous, [slot]: null };
      const gallery = [...previous.gallery];
      if (index === undefined || index < 0 || index >= gallery.length) return previous;
      if (direction !== undefined) {
        const target = index + direction;
        if (target < 0 || target >= gallery.length) return previous;
        [gallery[index], gallery[target]] = [gallery[target], gallery[index]];
      } else gallery.splice(index, 1);
      return { ...previous, gallery };
    });
  }
  async function save() {
    if (!current() || pending.current || picking.current || conflict || (!dirty && !frozen)) return;
    pending.current = true; setBusy(true);
    const reader = draft.retain(imageUris(value));
    try {
      if (!journal.current) {
        if (!prepared.current) prepared.current = await prepareServiceMediaEdit(initial, value, current, uploads.current);
        if (!current()) { await prepared.current.release(); prepared.current = null; return; }
        setFrozen(true);
        const { ownerId, original, desired, pendingImages } = prepared.current;
        journal.current = await retainServiceMediaEditRecovery({ ownerId, original, desired, pendingImages }, current);
        await prepared.current.release();
      }
      const record = journal.current;
      await requireServiceMediaEditRecovery(record, current);
      // Read first: a retry that already committed needs no local files or new uploads.
      const latest = await fetchPendingServiceMedia(record.original.id, userId);
      if (!current()) return;
      if (!equalServiceMedia(latest, record.desired)) {
        if (JSON.stringify(latest) !== JSON.stringify(record.original)) throw new ServiceEditConflictError();
        await resumeServiceMediaEditImages(record, current);
        await requireServiceMediaEditRecovery(record, current);
        await savePendingServiceMedia(record.original, record.desired);
      }
      if (!current()) return;
      await clearServiceMediaEditRecovery(userId, record);
      if (!current()) return;
      for (const key of [queryKeys.services.ownProviders(userId), queryKeys.services.provider(initial.id), queryKeys.services.editMedia(userId, initial.id), queryKeys.services.editBasics(userId, initial.id), queryKeys.services.editCatalogue(userId, initial.id)]) {
        void Promise.resolve().then(() => current() ? client.invalidateQueries({ queryKey: key }) : undefined).catch(() => undefined);
      }
      leave.allowSavedExit(); goBackOrReplace("/my-services");
    } catch (error) {
      if (current()) { setConflict(error instanceof ServiceEditConflictError); showAppAlert("Could not save service details.", error instanceof ServiceEditConflictError ? error.message : "Check your connection and try again."); }
    } finally { reader.release(); pending.current = false; if (current()) setBusy(false); }
  }
  function discard() {
    if (!current() || pending.current || picking.current) return;
    confirmAppAction("Discard draft?", "Your unsaved changes will be lost.", "Reload", () => {
      if (!current() || pending.current || picking.current) return;
      pending.current = true; setBusy(true);
      void (async () => {
        const saved = journal.current ?? await readServiceMediaEditRecovery(userId);
        if (!current()) return;
        if (saved) {
          const expected = prepared.current;
          if (!journal.current && (!expected || saved.original.id !== expected.original.id || !equalServiceMedia(saved.desired, expected.desired))) throw new InvalidServiceMediaEditRecoveryError();
          await clearServiceMediaEditRecovery(userId, saved);
        }
        await prepared.current?.release();
        if (current()) { prepared.current = null; journal.current = null; reload(); }
      })().catch(() => { if (current()) showAppAlert("Could not restore service draft", "Your saved draft was not changed. Try again."); })
        .finally(() => { pending.current = false; if (current()) setBusy(false); });
    });
  }
  const disabled = busy || frozen;
  const renderImage = (image: ServiceEditImage | null, slot: "logo" | "cover" | "gallery", index?: number) => image ? <View style={styles.imageRow}>
    <View style={[slot === "logo" ? styles.logo : styles.preview, { backgroundColor: colors.secondary }]}>
      {image.uri ? <Image testID={`service-image-preview-${slot}-${index ?? 0}`} source={{ uri: image.uri }} contentFit={slot === "gallery" ? "contain" : "cover"} style={StyleSheet.absoluteFill} accessibilityLabel={t("Service image")} />
        : <Text style={{ color: colors.mutedForeground }}>Image unavailable</Text>}
    </View>
    <View style={styles.tools}>
      {slot === "gallery" ? <>
        <TouchableOpacity testID={`service-image-up-${index}`} accessibilityRole="button" accessibilityLabel="Move image earlier" disabled={disabled || index === 0} accessibilityState={{ disabled: disabled || index === 0 }} style={[styles.icon, (disabled || index === 0) && styles.disabled]} onPress={() => change(slot, index, -1)}><ArrowUp size={20} color={colors.foreground} /></TouchableOpacity>
        <TouchableOpacity testID={`service-image-down-${index}`} accessibilityRole="button" accessibilityLabel="Move image later" disabled={disabled || index === value.gallery.length - 1} accessibilityState={{ disabled: disabled || index === value.gallery.length - 1 }} style={[styles.icon, (disabled || index === value.gallery.length - 1) && styles.disabled]} onPress={() => change(slot, index, 1)}><ArrowDown size={20} color={colors.foreground} /></TouchableOpacity>
      </> : null}
      <TouchableOpacity testID={`service-image-remove-${slot}-${index ?? 0}`} accessibilityRole="button" accessibilityLabel="Remove image" disabled={disabled} accessibilityState={{ disabled }} style={[styles.icon, disabled && styles.disabled]} onPress={() => change(slot, index)}><Trash2 size={20} color={colors.destructive} /></TouchableOpacity>
    </View>
  </View> : null;
  return <View style={[styles.screen, { backgroundColor: colors.background }]}>
    <View style={[styles.header, { paddingTop: topInset + 8, borderBottomColor: colors.border }]}>
      <TouchableOpacity testID="service-images-back" accessibilityRole="button" accessibilityLabel="Back" style={styles.icon} onPress={() => leave.requestLeave(() => goBackOrReplace("/my-services"))}><BackIcon size={22} color={colors.foreground} /></TouchableOpacity>
      <Text style={[styles.heading, { color: colors.foreground }]}>Service images</Text>
      <TouchableOpacity testID="service-images-save" accessibilityRole="button" accessibilityLabel="Save" disabled={busy || (!dirty && !frozen) || conflict} accessibilityState={{ disabled: busy || (!dirty && !frozen) || conflict, busy }} style={[styles.icon, { backgroundColor: colors.primary }, (busy || (!dirty && !frozen) || conflict) && styles.disabled]} onPress={() => { void save(); }}>
        {busy ? <ActivityIndicator color={colors.primaryButtonText} accessibilityLabel="Please wait" /> : <Check size={22} color={colors.primaryButtonText} />}
      </TouchableOpacity>
    </View>
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomInset + 24 }]}>
      <Text translate={false} style={[styles.name, { color: colors.mutedForeground }]}>{initial.name}</Text>
      {frozen ? <View style={styles.notice}>
        <Text style={{ color: conflict ? colors.destructive : colors.foreground }}>{conflict ? "This service changed. Your edits were not saved." : !journal.current ? "Check your connection and try again." : "Your image changes are saved on this device. Continue to check whether they were applied."}</Text>
        <TouchableOpacity testID="service-images-reload" accessibilityRole="button" accessibilityLabel="Reload" disabled={busy} style={[styles.action, { backgroundColor: colors.secondary }]} onPress={discard}><RefreshCw size={20} color={colors.primary} /><Text style={{ color: colors.primary }}>Reload</Text></TouchableOpacity>
      </View> : null}
      {(["logo", "cover", "gallery"] as const).map(slot => <View key={slot} style={[styles.section, { borderTopColor: colors.border }]}>
        <Text style={[styles.label, { color: colors.foreground }]}>{slot === "logo" ? "Business logo" : slot === "cover" ? "Cover image" : "Gallery"}</Text>
        {slot === "gallery" ? value.gallery.map((image, index) => <View key={image.assetId ?? image.uri}>{renderImage(image, slot, index)}</View>) : renderImage(value[slot], slot)}
        <TouchableOpacity testID={`service-image-pick-${slot}`} accessibilityRole="button" accessibilityLabel={slot === "logo" ? "Choose logo" : slot === "cover" ? "Choose cover image" : "Add gallery images"} disabled={disabled || (slot === "gallery" && value.gallery.length >= 8)}
          accessibilityState={{ disabled: disabled || (slot === "gallery" && value.gallery.length >= 8) }} style={[styles.action, { backgroundColor: colors.secondary }, (disabled || (slot === "gallery" && value.gallery.length >= 8)) && styles.disabled]} onPress={() => { void pick(slot); }}>
          <ImagePlus size={20} color={colors.primary} /><Text style={[styles.actionText, { color: colors.primary }]}>{slot === "logo" ? "Choose logo" : slot === "cover" ? "Choose cover image" : "Add gallery images"}</Text>
        </TouchableOpacity>
        {slot === "gallery" ? <Text translate={false} style={[styles.count, { color: colors.mutedForeground }]}>{value.gallery.length}/8</Text> : null}
      </View>)}
    </ScrollView>
  </View>;
}

function ImageSession({ providerId, userId, scope, recovered }: { providerId: string; userId: string; scope: string; recovered: ServiceMediaEditRecovery | null }) {
  const { colors } = useTheme();
  const { topInset } = useMobileLayout();
  const [version, setVersion] = useState(0);
  const [record, setRecord] = useState(recovered);
  const id = record?.original.id ?? providerId;
  const query = useQuery({ queryKey: [...queryKeys.services.editMedia(userId, id), version], queryFn: async () => {
    const current = await fetchPendingServiceMedia(id, userId);
    return { current, urls: await fetchServiceEditImageUrls(current) };
  }, retry: false, staleTime: 0, gcTime: 0, refetchOnMount: "always", refetchOnWindowFocus: false });
  const reload = () => { setRecord(null); setVersion(value => value + 1); };
  if (query.isSuccess && !query.isFetching) return <ImageForm key={`${scope}:${id}:${version}`} initial={record?.original ?? query.data.current} urls={query.data.urls} recovered={record} userId={userId} scope={scope} reload={reload} />;
  return <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: topInset + 8 }]}>
    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" style={styles.icon} onPress={() => goBackOrReplace("/my-services")}><BackIcon size={22} color={colors.foreground} /></TouchableOpacity>
    <View style={styles.state}>{query.isFetching ? <ActivityIndicator accessibilityLabel="Loading service listings" color={colors.primary} /> : <>
      <Text style={{ color: colors.foreground }}>Service editing is unavailable.</Text>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Try again" style={[styles.action, { backgroundColor: colors.secondary }]} onPress={() => { void query.refetch(); }}><RefreshCw size={20} color={colors.primary} /><Text style={{ color: colors.primary }}>Try again</Text></TouchableOpacity>
    </>}</View>
  </View>;
}
export default function EditServiceImagesScreen() {
  const params = useLocalSearchParams<{ providerId?: string | string[] }>();
  const providerId = validId(params.providerId) ? params.providerId : "";
  const { authUserId, dataSourceMode } = useAppAccess();
  const { currentUser, isCurrentUserLoading, isCurrentUserError } = useAppData();
  const focused = useIsFocused();
  const { colors } = useTheme();
  const { topInset } = useMobileLayout();
  const userId = authUserId ?? "";
  const enabled = Boolean(providerId && userId && focused && dataSourceMode === "live" && isSupabaseAuthEnabled() && !isCurrentUserLoading && !isCurrentUserError && toLiveUserId(currentUser.id) === userId);
  const scope = JSON.stringify([userId, dataSourceMode, focused, enabled]);
  return <><Stack.Screen options={{ headerShown: false }} />{enabled ? <EventRecoveryGate key={scope} ownerId={userId} store={recoveryStore}>{record => <ImageSession providerId={providerId} userId={userId} scope={scope} recovered={record} />}</EventRecoveryGate>
    : <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: topInset + 8 }]}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" style={styles.icon} onPress={() => goBackOrReplace("/my-services")}><BackIcon size={22} color={colors.foreground} /></TouchableOpacity>
      <View style={styles.state}>{isCurrentUserLoading ? <ActivityIndicator accessibilityLabel="Please wait" color={colors.primary} /> : <Text style={{ color: colors.foreground }}>Service editing is unavailable.</Text>}</View>
    </View>}</>;
}
const styles = StyleSheet.create({
  screen: { flex: 1 }, header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  heading: { flex: 1, fontSize: 18, lineHeight: 26, fontWeight: "700" }, icon: { width: 44, height: 44, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  content: { padding: 20, maxWidth: 640, width: "100%", alignSelf: "center" }, name: { fontSize: 14, lineHeight: 22, marginBottom: 12 }, section: { gap: 12, paddingVertical: 20, borderTopWidth: StyleSheet.hairlineWidth },
  label: { fontSize: 15, lineHeight: 23, fontWeight: "600" }, imageRow: { gap: 8 }, logo: { height: 120, width: 120, borderRadius: 8, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  preview: { width: "100%", aspectRatio: 16 / 9, borderRadius: 8, overflow: "hidden", alignItems: "center", justifyContent: "center" }, tools: { flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  action: { minHeight: 44, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" }, actionText: { flexShrink: 1, fontSize: 14, lineHeight: 22 },
  disabled: { opacity: 0.45 }, count: { fontSize: 13, lineHeight: 20, textAlign: "right" }, notice: { gap: 12, paddingBottom: 20 }, state: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 24, gap: 16 },
});
