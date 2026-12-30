import React, { useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Plus, RefreshCw, Trash2 } from "lucide-react-native";
import BackIcon from "@/components/BackIcon";
import KeyboardAvoidingFrame from "@/components/KeyboardAvoidingFrame";
import { LocalizedActivityIndicator as ActivityIndicator, LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";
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
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { publicationAttemptId } from "@/lib/api/publicationAttempt";
import { fetchLiveServiceCategories, type LiveServiceCategory } from "@/lib/api/services";
import { ServiceEditConflictError } from "@/lib/api/serviceEditing";
import { fetchPendingServiceCatalogue, savePendingServiceCatalogue, normalizeServiceCatalogue, serviceCatalogueValue, MAX_EDIT_SERVICE_OFFERINGS, type PendingServiceCatalogue, type ServiceCatalogue, type ServiceOfferingDraft } from "@/lib/api/serviceCatalogueEditing";

const validId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const offeringFields: { key: "name" | "price" | "duration"; label: string; length: number }[] = [
  { key: "name", label: "Service name", length: 120 }, { key: "price", label: "Service price", length: 80 }, { key: "duration", label: "Duration", length: 40 },
];
const choices = (category: LiveServiceCategory) => category.subcategories.length ? category.subcategories : [category.label];

function ServiceCatalogueForm({ initial, categories, userId, scope, enabled, reload }: { initial: PendingServiceCatalogue; categories: LiveServiceCategory[]; userId: string; scope: string; enabled: boolean; reload: () => Promise<unknown> }) {
  const { colors } = useTheme();
  const { topInset, bottomInset } = useMobileLayout();
  const account = useSettingsAccount(userId, scope);
  const client = useQueryClient();
  const [value, setValue] = useState<ServiceCatalogue>(() => serviceCatalogueValue(initial));
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const pending = useRef(false);
  const ids = useRef(new Map<string, string>());
  const sequence = useRef(0);
  const dirty = JSON.stringify(value) !== JSON.stringify(serviceCatalogueValue(initial));
  const current = () => enabled && account.isCurrent();
  const editable = () => current() && !pending.current;
  const leave = useUnsavedChanges(dirty, busy, current, { kind: "draft", isBusy: () => pending.current, scope });
  const selected = categories.find(category => category.id === value.category);
  const subcategories = selected ? choices(selected) : value.subcategories;

  function changeOffering(id: string, key: keyof Omit<ServiceOfferingDraft, "id">, text: string) {
    if (editable()) setValue(previous => ({ ...previous, offerings: previous.offerings.map(item => item.id === id ? { ...item, [key]: text } : item) }));
  }
  async function save() {
    if (!editable() || !dirty || conflict) return;
    try { normalizeServiceCatalogue(value); } catch { showAppAlert("Check the service details.", "Add at least one service with a clear name."); return; }
    pending.current = true; setBusy(true);
    try {
      const saved = await savePendingServiceCatalogue(initial, value);
      if (!current()) return;
      for (const key of [queryKeys.services.ownProviders(userId), queryKeys.services.provider(saved.id), queryKeys.services.editCatalogue(userId, saved.id), queryKeys.services.editBasics(userId, saved.id)]) {
        void Promise.resolve().then(() => current() ? client.invalidateQueries({ queryKey: key }) : undefined).catch(() => undefined);
      }
      leave.allowSavedExit(); goBackOrReplace("/my-services");
    } catch (error) {
      if (current()) { setConflict(error instanceof ServiceEditConflictError); showAppAlert("Could not save service details.", error instanceof ServiceEditConflictError ? error.message : "Check your connection and try again."); }
    } finally { pending.current = false; if (current()) setBusy(false); }
  }
  function requestReload() {
    if (!editable()) return;
    confirmAppAction("Discard draft?", "Your unsaved changes will be lost.", "Reload", () => {
      if (!editable()) return;
      pending.current = true; setBusy(true);
      void reload().catch(() => { if (current()) showAppAlert("Could not load services", "Check your connection and try again."); })
        .finally(() => { pending.current = false; if (current()) setBusy(false); });
    });
  }

  return <KeyboardAvoidingFrame style={[styles.screen, { backgroundColor: colors.background }]}>
    <View style={[styles.header, { paddingTop: topInset + 8, borderBottomColor: colors.border }]}>
      <TouchableOpacity testID="catalogue-back" accessibilityRole="button" accessibilityLabel="Back" style={styles.icon} onPress={() => leave.requestLeave(() => goBackOrReplace("/my-services"))}><BackIcon size={22} color={colors.foreground} /></TouchableOpacity>
      <Text style={[styles.heading, { color: colors.foreground }]}>Category and services</Text>
      <TouchableOpacity testID="catalogue-save" accessibilityRole="button" accessibilityLabel="Save" disabled={busy || !dirty || conflict} accessibilityState={{ disabled: busy || !dirty || conflict, busy }}
        style={[styles.icon, { backgroundColor: colors.primary }, (busy || !dirty || conflict) && styles.disabled]} onPress={() => { void save(); }}>
        {busy ? <ActivityIndicator color={colors.primaryButtonText} accessibilityLabel="Please wait" /> : <Check size={22} color={colors.primaryButtonText} />}
      </TouchableOpacity>
    </View>
    <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={[styles.content, { paddingBottom: bottomInset + 24 }]}>
      <TouchableOpacity testID="catalogue-category-toggle" accessibilityRole="button" accessibilityLabel="Service category" accessibilityState={{ expanded: categoryOpen, disabled: busy }} disabled={busy}
        style={[styles.categoryToggle, { borderColor: colors.border }]} onPress={() => { if (editable()) setCategoryOpen(open => !open); }}>
        <View style={styles.flex}><Text style={[styles.label, { color: colors.mutedForeground }]}>Service category</Text><Text style={[styles.label, { color: colors.foreground }]}>{selected?.label ?? value.category}</Text></View>
        <ChevronDown size={20} color={colors.foreground} />
      </TouchableOpacity>
      {categoryOpen ? <View accessibilityRole="radiogroup" style={styles.options}>
        {categories.map(category => <TouchableOpacity key={category.id} testID={`catalogue-category-${category.id}`} accessibilityRole="radio" accessibilityLabel={category.label}
          accessibilityState={{ checked: value.category === category.id, disabled: busy }} disabled={busy} style={[styles.option, { borderColor: colors.border }]}
          onPress={() => { if (!editable()) return; setValue(previous => previous.category === category.id ? previous : { ...previous, category: category.id, subcategories: [choices(category)[0]] }); setCategoryOpen(false); }}>
          <View style={[styles.mark, { borderColor: colors.primary }]}>{value.category === category.id ? <Check size={16} color={colors.primary} /> : null}</View><Text style={[styles.flex, { color: colors.foreground }]}>{category.label}</Text>
        </TouchableOpacity>)}
      </View> : null}
      <View style={styles.options}>
        {subcategories.map((item, index) => <TouchableOpacity key={item} testID={`catalogue-subcategory-${index}`} accessibilityRole="checkbox" accessibilityLabel={item} disabled={busy}
          accessibilityState={{ checked: value.subcategories.includes(item), disabled: busy }} style={styles.option} onPress={() => {
            if (!editable()) return;
            setValue(previous => ({ ...previous, subcategories: previous.subcategories.includes(item) ? previous.subcategories.filter(subcategory => subcategory !== item) : [...previous.subcategories, item] }));
          }}>
          <View style={[styles.mark, { borderColor: colors.primary }]}>{value.subcategories.includes(item) ? <Check size={16} color={colors.primary} /> : null}</View><Text style={[styles.flex, { color: colors.foreground }]}>{item}</Text>
        </TouchableOpacity>)}
      </View>
      {value.offerings.map((item, index) => <View key={item.id} style={[styles.offering, { borderTopColor: colors.border }]}>
        <View style={styles.row}><Text style={[styles.label, styles.flex, { color: colors.foreground }]}>Service {index + 1}</Text>
          <TouchableOpacity testID={`catalogue-remove-${index}`} accessibilityRole="button" accessibilityLabel="Remove service" disabled={busy || value.offerings.length === 1}
            accessibilityState={{ disabled: busy || value.offerings.length === 1 }} style={[styles.icon, (busy || value.offerings.length === 1) && styles.disabled]} onPress={() => {
              if (!editable() || value.offerings.length <= 1) return;
              setValue(previous => ({ ...previous, offerings: previous.offerings.filter(offering => offering.id !== item.id) }));
            }}><Trash2 size={20} color={colors.destructive} /></TouchableOpacity>
        </View>
        {offeringFields.map(field => <View key={field.key} style={styles.field}>
          <Text style={[styles.label, { color: colors.foreground }]}>{field.label}</Text>
          <TextInput testID={`catalogue-${field.key}-${index}`} accessibilityLabel={field.label} editable={!busy} maxLength={field.length} value={item[field.key]}
            onChangeText={text => changeOffering(item.id, field.key, text)} style={[styles.input, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.card }, WEB_TEXT_INPUT_RESET]} />
        </View>)}
      </View>)}
      <TouchableOpacity testID="catalogue-add" accessibilityRole="button" accessibilityLabel="Add another service" disabled={busy || value.offerings.length >= MAX_EDIT_SERVICE_OFFERINGS}
        accessibilityState={{ disabled: busy || value.offerings.length >= MAX_EDIT_SERVICE_OFFERINGS }} style={[styles.action, { backgroundColor: colors.secondary }, (busy || value.offerings.length >= MAX_EDIT_SERVICE_OFFERINGS) && styles.disabled]}
        onPress={() => {
          if (!editable() || value.offerings.length >= MAX_EDIT_SERVICE_OFFERINGS) return;
          const id = publicationAttemptId(ids.current, `catalogue-offering-${++sequence.current}`);
          setValue(previous => previous.offerings.length >= MAX_EDIT_SERVICE_OFFERINGS ? previous : { ...previous, offerings: [...previous.offerings, { id, name: "", price: "", duration: "" }] });
        }}><Plus size={18} color={colors.primary} /><Text style={{ color: colors.primary }}>Add another service</Text></TouchableOpacity>
      {conflict ? <View style={styles.conflict}><Text style={[styles.error, { color: colors.destructive }]}>This service changed. Your edits were not saved.</Text>
        <TouchableOpacity testID="catalogue-reload" accessibilityRole="button" accessibilityLabel="Reload" disabled={busy} style={[styles.action, { backgroundColor: colors.secondary }]} onPress={requestReload}><RefreshCw size={18} color={colors.primary} /><Text style={{ color: colors.primary }}>Reload</Text></TouchableOpacity>
      </View> : null}
    </ScrollView>
  </KeyboardAvoidingFrame>;
}

export default function EditServiceCatalogueScreen() {
  const params = useLocalSearchParams<{ providerId?: string | string[] }>();
  const providerId = validId(params.providerId) ? params.providerId : "";
  const { authUserId, dataSourceMode } = useAppAccess();
  const { currentUser, isCurrentUserLoading, isCurrentUserError } = useAppData();
  const focused = useIsFocused();
  const { colors } = useTheme();
  const { topInset, bottomInset } = useMobileLayout();
  const userId = authUserId ?? "";
  const enabled = Boolean(providerId && userId && focused && dataSourceMode === "live" && isSupabaseAuthEnabled() && !isCurrentUserLoading && !isCurrentUserError && toLiveUserId(currentUser.id) === userId);
  const scope = JSON.stringify([userId, dataSourceMode, focused, enabled]);
  const query = useQuery({ queryKey: queryKeys.services.editCatalogue(userId, providerId), queryFn: () => fetchPendingServiceCatalogue(providerId, userId), enabled, retry: false, staleTime: 0, gcTime: 0, refetchOnMount: "always", refetchOnWindowFocus: false });
  const categories = useQuery({ queryKey: queryKeys.services.categories, queryFn: fetchLiveServiceCategories, enabled, retry: false, staleTime: 300000 });
  const [reloadVersion, setReloadVersion] = useState(0);
  const ready = enabled && query.isSuccess && !query.isFetching && categories.isSuccess;
  const reload = async () => { await query.refetch({ throwOnError: true }); await categories.refetch({ throwOnError: true }); setReloadVersion(version => version + 1); };
  return <><Stack.Screen options={{ headerShown: false }} />
    {ready ? <ServiceCatalogueForm key={`${scope}:${providerId}:${JSON.stringify(query.data.revision)}:${reloadVersion}`} initial={query.data} categories={categories.data.filter(category => category.id !== "all")} userId={userId} scope={scope} enabled={enabled} reload={reload} />
      : <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: topInset + 8, paddingBottom: bottomInset + 24 }]}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" style={styles.icon} onPress={() => goBackOrReplace("/my-services")}><BackIcon size={22} color={colors.foreground} /></TouchableOpacity>
        <View style={styles.state}>{enabled && (query.isFetching || categories.isFetching) || isCurrentUserLoading ? <ActivityIndicator accessibilityLabel="Loading service listings" color={colors.primary} /> : <>
          <Text style={[styles.error, { color: colors.foreground }]}>Service editing is unavailable.</Text>
          {enabled ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Try again" style={[styles.action, { backgroundColor: colors.secondary }]} onPress={() => { void reload().catch(() => undefined); }}><RefreshCw size={18} color={colors.primary} /><Text style={{ color: colors.primary }}>Try again</Text></TouchableOpacity> : null}
        </>}</View>
      </View>}
  </>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, flex: { flex: 1 }, header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  icon: { width: 44, height: 44, borderRadius: 8, alignItems: "center", justifyContent: "center" }, heading: { flex: 1, fontSize: 18, lineHeight: 26, fontWeight: "700" },
  content: { padding: 20, maxWidth: 640, width: "100%", alignSelf: "center" }, label: { fontSize: 14, lineHeight: 22, fontWeight: "600" }, field: { gap: 8, marginBottom: 16 },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, lineHeight: 24 }, row: { flexDirection: "row", alignItems: "center", gap: 12 },
  categoryToggle: { minHeight: 60, borderBottomWidth: 1, flexDirection: "row", gap: 12, alignItems: "center", paddingVertical: 12 },
  options: { gap: 4, paddingVertical: 8 }, option: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 }, mark: { height: 22, width: 22, borderWidth: 1, borderRadius: 4, alignItems: "center", justifyContent: "center" },
  offering: { borderTopWidth: 1, paddingTop: 12, marginTop: 16 }, disabled: { opacity: 0.45 }, action: { minHeight: 44, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  conflict: { gap: 12, marginTop: 20 }, error: { fontSize: 14, lineHeight: 22, textAlign: "center" }, state: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 24, gap: 16 },
});
