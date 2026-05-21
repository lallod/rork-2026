import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, router } from "expo-router";
import { ArrowLeft, Check, ChevronRight, HelpCircle, MapPin, Sparkles } from "lucide-react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import { createLiveQuestion, type LiveQuestion } from "@/lib/api/questions";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { showAppAlert } from "@/lib/ui/alerts";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { prependLocalQuestion } from "@/lib/questions/localQuestions";

const CATEGORIES = ["Community", "Dating", "Culture", "Services", "Events", "Life"];

export default function CreateQuestionScreen() {
  const { colors } = useTheme();
  const { currentUser } = useAppData();
  const { dataSourceMode } = useAppAccess();
  const queryClient = useQueryClient();
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [city, setCity] = useState(currentUser.location?.split(",")[0] || "Oslo");
  const [category, setCategory] = useState("Dating");
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const canPublish = title.trim().length >= 4 && body.trim().length >= 10 && Boolean(city.trim());
  const footerContentColor = canPublish && !isSaving ? colors.primaryButtonText : colors.mutedForeground;

  const handleSave = async () => {
    if (title.trim().length < 4 || body.trim().length < 10 || !city.trim()) {
      showAppAlert("Missing details", "Add a clear title, enough detail and a city.");
      return;
    }

    setIsSaving(true);
    if (dataSourceMode !== "live") {
      try {
        const question: LiveQuestion = {
          id: `local-question-${Date.now()}`,
          authorId: currentUser.id,
          title: title.trim(),
          body: body.trim(),
          category,
          city: city.trim(),
          country: "Norway",
          language: "english",
          answersCount: 0,
          createdAt: new Date().toISOString(),
          isAnonymous,
          status: "published",
          author: isAnonymous ? undefined : currentUser,
        };
        const nextLocalQuestions = await prependLocalQuestion(question);
        queryClient.setQueryData<LiveQuestion[]>(queryKeys.questions.localDrafts, nextLocalQuestions);
        queryClient.setQueryData(queryKeys.questions.detail(question.id), question);
        router.replace({ pathname: "/question-detail", params: { questionId: question.id } });
      } catch {
        showAppAlert("Could not publish", "The preview question was not saved. Try again.");
      } finally {
        setIsSaving(false);
      }
      return;
    }

    try {
      const question = await createLiveQuestion({
        userId: liveCurrentUserId,
        title: title.trim(),
        body: body.trim(),
        category,
        city: city.trim(),
        country: "Norway",
        language: "english",
        isAnonymous,
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.questions.live });
      queryClient.setQueryData(queryKeys.questions.detail(question.id), question);
      router.replace({ pathname: "/question-detail", params: { questionId: question.id } });
    } catch {
      showAppAlert("Could not publish", "The question was not saved. Check that the API is running and try again.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <TouchableOpacity accessibilityLabel="Back to questions" style={[styles.headerButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/questions")}>
          <ArrowLeft size={20} color={colors.foreground} />
        </TouchableOpacity>
        <View style={styles.headerTitleWrap}>
          <AppBrandBadge />
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Ask Question</Text>
          <Text style={[styles.headerSubtitle, { color: colors.mutedForeground }]}>Start a useful community thread</Text>
        </View>
        <View style={styles.headerButtonPlaceholder} />
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={[styles.previewCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={[styles.previewIcon, { backgroundColor: colors.primary + "16" }]}>
              <HelpCircle size={22} color={colors.primary} />
            </View>
            <View style={styles.previewCopy}>
              <Text style={[styles.previewTitle, { color: colors.foreground }]} numberOfLines={2}>{title || "Question title"}</Text>
              <View style={styles.previewMeta}>
                <MapPin size={12} color={colors.accent} />
                <Text style={[styles.previewMetaText, { color: colors.mutedForeground }]}>{city || "City"} / {category}</Text>
              </View>
            </View>
          </View>

          <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Question</Text>
            <Field label="Title" value={title} onChangeText={setTitle} placeholder="What do you want to ask?" testID="create-question-title" />
            <Field label="Details" value={body} onChangeText={setBody} placeholder="Add enough context for useful answers" multiline testID="create-question-body" />
            <Field label="City" value={city} onChangeText={setCity} placeholder="Oslo" testID="create-question-city" />
          </View>

          <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Category</Text>
              <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>Helps people find it</Text>
            </View>
            <View style={styles.categoryGrid}>
              {CATEGORIES.map((item) => {
                const selected = item === category;
                return (
                  <TouchableOpacity key={item} testID={`create-question-category-${item.toLowerCase()}`} style={[styles.categoryChip, { backgroundColor: selected ? colors.primary : colors.secondary, borderColor: selected ? colors.primary : colors.cardBorder }]} activeOpacity={0.75} onPress={() => setCategory(item)}>
                    {selected ? <Check size={13} color={colors.primaryButtonText} /> : <Sparkles size={13} color={colors.primary} />}
                    <Text style={[styles.categoryText, { color: selected ? colors.primaryButtonText : colors.foreground }]}>{item}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <TouchableOpacity style={[styles.anonymousRow, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.75} onPress={() => setIsAnonymous((value) => !value)}>
            <View style={[styles.checkbox, { backgroundColor: isAnonymous ? colors.primary : colors.secondary, borderColor: isAnonymous ? colors.primary : colors.border }]}>
              {isAnonymous ? <Check size={14} color={colors.primaryButtonText} /> : null}
            </View>
            <View style={styles.anonymousCopy}>
              <Text style={[styles.anonymousTitle, { color: colors.foreground }]}>Post anonymously</Text>
              <Text style={[styles.anonymousText, { color: colors.mutedForeground }]}>The thread stays public, but your profile name is hidden.</Text>
            </View>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>

      <View style={[styles.footer, { backgroundColor: colors.background, borderTopColor: colors.border }]}>
        <TouchableOpacity testID="create-question-submit" accessibilityState={{ disabled: isSaving || !canPublish }} style={[styles.footerButton, { backgroundColor: canPublish && !isSaving ? colors.primary : colors.border }]} activeOpacity={0.75} onPress={handleSave} disabled={isSaving || !canPublish}>
          <HelpCircle size={17} color={footerContentColor} />
          <Text style={[styles.footerButtonText, { color: footerContentColor }]}>{isSaving ? "Publishing..." : "Publish Question"}</Text>
          <ChevronRight size={17} color={footerContentColor} />
        </TouchableOpacity>
      </View>
      <AppBottomNav active="feed" />
    </View>
  );
}

function Field({ label, value, onChangeText, placeholder, multiline = false, testID }: { label: string; value: string; onChangeText: (value: string) => void; placeholder: string; multiline?: boolean; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <TextInput
        testID={testID}
        style={[styles.fieldInput, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border }, multiline && styles.fieldInputMultiline, WEB_TEXT_INPUT_RESET]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedForeground}
        multiline={multiline}
        textAlignVertical={multiline ? "top" : "center"}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingTop: Platform.OS === "web" ? 16 : 52, paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  headerButton: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  headerButtonPlaceholder: { width: 38 },
  headerTitleWrap: { flex: 1, alignItems: "center" },
  headerTitle: { fontSize: 16, fontWeight: "900" as const, marginTop: 5 },
  headerSubtitle: { fontSize: 11, fontWeight: "700" as const, marginTop: 2 },
  content: { padding: 16, paddingBottom: 190 },
  previewCard: { borderWidth: 1, borderRadius: 22, padding: 15, flexDirection: "row", gap: 12, alignItems: "center", marginBottom: 14 },
  previewIcon: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  previewCopy: { flex: 1 },
  previewTitle: { fontSize: 18, lineHeight: 23, fontWeight: "900" as const },
  previewMeta: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 7 },
  previewMetaText: { fontSize: 12, fontWeight: "800" as const },
  section: { borderRadius: 20, borderWidth: 1, padding: 14, marginBottom: 14 },
  sectionHeader: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 10, marginBottom: 10 },
  sectionTitle: { fontSize: 16, fontWeight: "900" as const },
  sectionHint: { fontSize: 11, fontWeight: "700" as const },
  field: { marginTop: 11 },
  fieldLabel: { fontSize: 11, fontWeight: "800" as const, marginBottom: 6 },
  fieldInput: { minHeight: 44, borderRadius: 15, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, fontSize: 14, fontWeight: "600" as const },
  fieldInputMultiline: { minHeight: 104, paddingTop: 11, lineHeight: 20 },
  categoryGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  categoryChip: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 8 },
  categoryText: { fontSize: 12, fontWeight: "800" as const },
  anonymousRow: { borderRadius: 20, borderWidth: 1, padding: 14, flexDirection: "row", gap: 12, alignItems: "center" },
  checkbox: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  anonymousCopy: { flex: 1 },
  anonymousTitle: { fontSize: 14, fontWeight: "900" as const },
  anonymousText: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 84 },
  footerButton: { minHeight: 48, borderRadius: 24, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  footerButtonText: { fontSize: 14, fontWeight: "900" as const },
});
