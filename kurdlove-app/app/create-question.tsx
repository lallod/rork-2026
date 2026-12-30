import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, View, type TextInputInstance , type ScrollViewInstance } from "react-native";
import KeyboardAvoidingFrame from "@/components/KeyboardAvoidingFrame";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text, LocalizedTextInput as TextInput } from "@/components/LocalizedText";

import { Stack, router } from "expo-router";
import { publicationAttemptId } from "@/lib/api/publicationAttempt";
import { Check, ChevronRight, HelpCircle, MapPin, Sparkles } from "lucide-react-native";
import BackIcon from "@/components/BackIcon";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { createLiveQuestion, fetchLiveQuestionCategories, getDefaultQuestionCategoryLabels, type LiveQuestion } from "@/lib/api/questions";
import { queryKeys } from "@/lib/api/queryKeys";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { showAppAlert } from "@/lib/ui/alerts";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalQuestions, prependLocalQuestion } from "@/lib/questions/localQuestions";
import { toLiveUserId } from "@/lib/api/userIds";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { useUnsavedChanges } from "@/lib/ui/useUnsavedChanges";
import { useCommentComposerScroll } from "@/lib/ui/useCommentComposerScroll";

const DEFAULT_CATEGORIES = getDefaultQuestionCategoryLabels();
const MAX_SHORT_TEXT_LENGTH = 160;
const MAX_LONG_TEXT_LENGTH = 4000;

export default function CreateQuestionScreen() {
  const { authUserId, dataSourceMode } = useAppAccess();
  return <CreateQuestionForm key={`${dataSourceMode}:${authUserId ?? "guest"}`} />;
}

function CreateQuestionForm() {
  const { topInset, bottomNavHeight } = useMobileLayout();
  const { colors } = useTheme();
  const publicationAttempts = useRef(new Map<string, string>());
  const { currentUser, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const { dataSourceMode, authUserId } = useAppAccess();
  const account = useSettingsAccount(authUserId ?? "", dataSourceMode);
  const submitPending = useRef(false);
  const liveCurrentUserId = dataSourceMode === "live" && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [city, setCity] = useState("");
  const [category, setCategory] = useState("Dating");
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const scrollToInput = useCallback((offset: number, animated: boolean) => {
    scrollRef.current?.scrollTo({ y: offset, animated });
  }, []);
  const { onComposerFocus, onScroll: onInputScroll, onContentSizeChange: onInputContentSizeChange, keyboardInset } = useCommentComposerScroll(scrollToInput);
  const liveQuestionCategoriesQuery = useQuery({
    queryKey: queryKeys.questions.categories,
    queryFn: fetchLiveQuestionCategories,
    enabled: dataSourceMode === "live",
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const categories = useMemo(() => {
    const liveCategories = liveQuestionCategoriesQuery.data ?? [];
    return dataSourceMode === "live" && liveCategories.length > 0 ? liveCategories : DEFAULT_CATEGORIES;
  }, [dataSourceMode, liveQuestionCategoriesQuery.data]);
  const defaultCategory = categories.includes("Dating") ? "Dating" : (categories[0] ?? "Dating");
  const hasDraft = Boolean(title || body || city || isAnonymous || category !== defaultCategory);
  const draftNavigation = useUnsavedChanges(hasDraft, isSaving, account.isCurrent, { kind: "draft", isBusy: () => submitPending.current });
  useEffect(() => {
    if (categories.length > 0 && !categories.includes(category)) {
      setCategory(categories[0]);
    }
  }, [categories, category]);
  const canSubmit = title.trim().length >= 4 && body.trim().length >= 10 && Boolean(city.trim());
  const footerContentColor = canSubmit && !isSaving ? colors.primaryButtonText : colors.mutedForeground;

  if (usingLiveData && (isCurrentUserLoading || isCurrentUserError)) {
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} />
      </>
    );
  }

  const handleSave = async () => {
    if (submitPending.current || !account.isCurrent()) {
      return;
    }

    const locationParts = city.trim().split(",").map((part) => part.trim()).filter(Boolean);
    const questionCity = locationParts[0] ?? "";
    const questionCountry = locationParts[1] ?? "";

    if (title.trim().length < 4 || body.trim().length < 10 || !questionCity) {
      showAppAlert("Missing details", "Add a clear title, enough detail and a city.");
      return;
    }

    submitPending.current = true;
    setIsSaving(true);
    if (dataSourceMode !== "live") {
      let savedQuestionId: string | undefined;
      try {
        const question: LiveQuestion = {
          id: `local-question-${Date.now()}`,
          authorId: liveCurrentUserId,
          title: title.trim(),
          body: body.trim(),
          category,
          city: questionCity,
          country: questionCountry,
          language: "",
          answersCount: 0,
          createdAt: new Date().toISOString(),
          isAnonymous,
          status: "published",
          author: isAnonymous ? undefined : currentUser,
        };
        await prependLocalQuestion(question);
        savedQuestionId = question.id;
        if (!account.isCurrent()) return;
        const visibleLocalQuestions = await fetchLocalQuestions();
        if (!account.isCurrent()) return;
        queryClient.setQueryData<LiveQuestion[]>(queryKeys.questions.localDrafts, visibleLocalQuestions);
        queryClient.setQueryData(queryKeys.questions.localDetail(question.id), question);
        queryClient.setQueryData(queryKeys.questions.detail(question.id), question);
        draftNavigation.allowSavedExit();
        router.replace({ pathname: "/question-detail", params: { questionId: question.id } });
      } catch {
        if (!account.isCurrent()) return;
        if (savedQuestionId) {
          draftNavigation.allowSavedExit();
          router.replace({ pathname: "/question-detail", params: { questionId: savedQuestionId } });
        } else {
          showAppAlert("Could not confirm publication", "Your question may have been saved. Check your questions before submitting again. Your draft is still here.");
        }
      } finally {
        submitPending.current = false;
        if (account.isCurrent()) setIsSaving(false);
      }
      return;
    }

    let savedQuestionId: string | undefined;
    try {
      const submission = {
        userId: liveCurrentUserId,
        title: title.trim(),
        body: body.trim(),
        category,
        city: questionCity,
        country: questionCountry,
        isAnonymous,
      };
      const signature = JSON.stringify(submission);
      const clientActionId = publicationAttemptId(publicationAttempts.current, signature);
      const question = await createLiveQuestion({
        ...submission,
        clientActionId,
        ...(questionCountry ? { country: questionCountry } : {}),
      });
      savedQuestionId = question.id;
      if (!account.isCurrent()) return;
      await queryClient.cancelQueries({ queryKey: queryKeys.questions.live });
      if (!account.isCurrent()) return;
      void queryClient.invalidateQueries({ queryKey: queryKeys.questions.live });
      queryClient.setQueryData(queryKeys.questions.detail(question.id), question);
      draftNavigation.allowSavedExit();
      router.replace({ pathname: "/question-detail", params: { questionId: question.id } });
    } catch {
      if (!account.isCurrent()) return;
      if (savedQuestionId) {
        draftNavigation.allowSavedExit();
        router.replace({ pathname: "/question-detail", params: { questionId: savedQuestionId } });
      } else {
        showAppAlert("Could not confirm publication", "Your question may have been saved. Check your questions before submitting again. Your draft is still here.");
      }
    } finally {
      submitPending.current = false;
      if (account.isCurrent()) setIsSaving(false);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: topInset + 16, backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to questions" style={[styles.headerButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => draftNavigation.requestLeave(() => goBackOrReplace("/questions"))}>
          <BackIcon size={20} color={colors.foreground} />
        </TouchableOpacity>
        <View style={styles.headerTitleWrap}>
          <AppBrandBadge />
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Ask Question</Text>
          <Text style={[styles.headerSubtitle, { color: colors.mutedForeground }]}>Submit a useful community thread</Text>
        </View>
        <View style={styles.headerButtonPlaceholder} />
      </View>

      <KeyboardAvoidingFrame style={[styles.formFrame, { marginBottom: bottomNavHeight }]}>
        <ScrollView ref={scrollRef} onScroll={onInputScroll} scrollEventThrottle={16} onContentSizeChange={onInputContentSizeChange}
          contentContainerStyle={[styles.content, { paddingBottom: 24 + keyboardInset }]} automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={[styles.previewCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={[styles.previewIcon, { backgroundColor: colors.primary + "16" }]}>
              <HelpCircle size={22} color={colors.primary} />
            </View>
            <View style={styles.previewCopy}>
              <Text style={[styles.previewTitle, { color: colors.foreground }]}>{title || "Question title"}</Text>
              <View style={styles.previewMeta}>
                <MapPin size={12} color={colors.accent} />
                <Text style={[styles.previewMetaText, { color: colors.mutedForeground }]}>{city || "City"} / {category}</Text>
              </View>
            </View>
          </View>

          <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Question</Text>
            <Field label="Title" value={title} onChangeText={isSaving ? () => {} : setTitle} placeholder="What do you need help with?" testID="create-question-title" disabled={isSaving} maxLength={MAX_SHORT_TEXT_LENGTH} onInputFocus={onComposerFocus} />
            <Field label="Details" value={body} onChangeText={isSaving ? () => {} : setBody} placeholder="Add context so the community can give useful answers" multiline testID="create-question-body" disabled={isSaving} maxLength={MAX_LONG_TEXT_LENGTH} onInputFocus={onComposerFocus} />
            <Field label="City" value={city} onChangeText={isSaving ? () => {} : setCity} placeholder="City or City, Country" testID="create-question-city" disabled={isSaving} maxLength={MAX_SHORT_TEXT_LENGTH} onInputFocus={onComposerFocus} />
          </View>

          <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Category</Text>
              <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>Helps people find it</Text>
            </View>
            <View style={styles.categoryGrid}>
              {categories.map((item) => {
                const selected = item === category;
                return (
                  <TouchableOpacity
                    key={item}
                    testID={`create-question-category-${item.toLowerCase()}`}
                    accessibilityRole="radio"
                    accessibilityLabel={`Question category ${item}`}
                    accessibilityState={{ checked: selected, disabled: isSaving, busy: isSaving }}
                    aria-checked={selected}
                    aria-disabled={isSaving}
                    disabled={isSaving}
                    style={[styles.categoryChip, { backgroundColor: selected ? colors.primary : colors.secondary, borderColor: selected ? colors.primary : colors.cardBorder }, isSaving && styles.disabledControl]}
                    activeOpacity={isSaving ? 1 : 0.75}
                    onPress={() => setCategory(item)}
                  >
                    {selected ? <Check size={13} color={colors.primaryButtonText} /> : <Sparkles size={13} color={colors.primary} />}
                    <Text style={[styles.categoryText, { color: selected ? colors.primaryButtonText : colors.foreground }]}>{item}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <TouchableOpacity
            testID="create-question-anonymous-toggle"
            accessibilityRole="checkbox"
            accessibilityLabel="Post anonymously"
            accessibilityState={{ checked: isAnonymous, disabled: isSaving, busy: isSaving }}
            aria-checked={isAnonymous}
            aria-disabled={isSaving}
            disabled={isSaving}
            style={[styles.anonymousRow, { backgroundColor: colors.card, borderColor: colors.cardBorder }, isSaving && styles.disabledControl]}
            activeOpacity={isSaving ? 1 : 0.75}
            onPress={() => setIsAnonymous((value) => !value)}
          >
            <View style={[styles.checkbox, { backgroundColor: isAnonymous ? colors.primary : colors.secondary, borderColor: isAnonymous ? colors.primary : colors.border }]}>
              {isAnonymous ? <Check size={14} color={colors.primaryButtonText} /> : null}
            </View>
            <View style={styles.anonymousCopy}>
              <Text style={[styles.anonymousTitle, { color: colors.foreground }]}>Post anonymously</Text>
              <Text style={[styles.anonymousText, { color: colors.mutedForeground }]}>The thread stays public, but your profile name is hidden.</Text>
            </View>
          </TouchableOpacity>

          <View style={[styles.submitCard, { backgroundColor: colors.background, borderTopColor: colors.border }]}>
            <TouchableOpacity
              testID="create-question-submit"
              accessibilityRole="button"
              accessibilityLabel="Submit question for review"
              accessibilityState={{ disabled: isSaving || !canSubmit, busy: isSaving }}
              aria-disabled={isSaving || !canSubmit}
              style={[styles.footerButton, { backgroundColor: canSubmit && !isSaving ? colors.primary : colors.border }, (isSaving || !canSubmit) && { opacity: 0.72 }]}
              activeOpacity={isSaving || !canSubmit ? 1 : 0.75}
              onPress={handleSave}
              disabled={isSaving || !canSubmit}
            >
              <HelpCircle size={17} color={footerContentColor} />
              <Text style={[styles.footerButtonText, { color: footerContentColor }]}>{isSaving ? "Submitting..." : "Submit Question"}</Text>
              <ChevronRight size={17} color={footerContentColor} />
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingFrame>

      <AppBottomNav active="feed" />
    </View>
  );
}

function Field({ label, value, onChangeText, placeholder, multiline = false, testID, disabled = false, maxLength, onInputFocus }: { label: string; value: string; onChangeText: (value: string) => void; placeholder: string; multiline?: boolean; testID?: string; disabled?: boolean; maxLength?: number; onInputFocus: (input: TextInputInstance | null) => void }) {
  const { colors } = useTheme();
  const inputRef = useRef<TextInputInstance | null>(null);
  return (
    <View style={styles.field}>
      <View style={styles.fieldLabelRow}>
        <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{label}</Text>
        {maxLength ? <Text style={[styles.fieldCounter, { color: colors.mutedForeground }]}>{value.length}/{maxLength}</Text> : null}
      </View>
      <TextInput
        ref={inputRef}
        onFocus={() => onInputFocus(inputRef.current)}
        onContentSizeChange={() => onInputFocus(inputRef.current)}
        testID={testID}
        accessibilityLabel={label}
        accessibilityState={{ disabled, busy: disabled }}
        aria-disabled={disabled}
        editable={!disabled}
        style={[styles.fieldInput, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border }, multiline && styles.fieldInputMultiline, disabled && styles.disabledControl, WEB_TEXT_INPUT_RESET]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedForeground}
        multiline={multiline}
        maxLength={maxLength}
        textAlignVertical={multiline ? "top" : "center"}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  formFrame: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  headerButton: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  headerButtonPlaceholder: { width: 48 },
  headerTitleWrap: { flex: 1, alignItems: "center" },
  headerTitle: { fontSize: 16, fontWeight: "700" as const, marginTop: 5 },
  headerSubtitle: { fontSize: 12, fontWeight: "700" as const, marginTop: 2 },
  content: { padding: 14, paddingBottom: 24 },
  previewCard: { borderWidth: 1, borderRadius: 20, padding: 11, flexDirection: "row", gap: 10, alignItems: "center", marginBottom: 10 },
  previewIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  previewCopy: { flex: 1 },
  previewTitle: { fontSize: 16, lineHeight: 26, fontWeight: "700" as const },
  previewMeta: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 5 },
  previewMetaText: { flexShrink: 1, fontSize: 12, fontWeight: "700" as const },
  section: { borderRadius: 8, borderWidth: 1, padding: 12, marginBottom: 10 },
  sectionHeader: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 10, marginBottom: 8 },
  sectionTitle: { fontSize: 16, fontWeight: "700" as const },
  sectionHint: { fontSize: 12, fontWeight: "700" as const },
  field: { marginTop: 8 },
  fieldLabelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 },
  fieldLabel: { fontSize: 12, fontWeight: "700" as const },
  fieldCounter: { fontSize: 12, fontWeight: "700" as const },
  fieldInput: { minHeight: 44, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, fontSize: 14, fontWeight: "600" as const },
  fieldInputMultiline: { minHeight: 120, paddingVertical: 10, lineHeight: 20 },
  categoryGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  disabledControl: { opacity: 0.58 },
  categoryChip: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  categoryText: { fontSize: 12, fontWeight: "700" as const },
  anonymousRow: { borderRadius: 8, borderWidth: 1, padding: 12, flexDirection: "row", gap: 12, alignItems: "center" },
  checkbox: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  anonymousCopy: { flex: 1 },
  anonymousTitle: { fontSize: 14, fontWeight: "700" as const },
  anonymousText: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  submitCard: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 12, paddingTop: 12 },
  footerButton: { minHeight: 48, borderRadius: 999, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  footerButtonText: { fontSize: 14, fontWeight: "700" as const },
});
