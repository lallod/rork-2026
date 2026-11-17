import { useMemo, useState } from "react";
import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { ForumThreadCard } from "@/components/ask/ForumThreadCard";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { StoryRingAvatar } from "@/components/common-v2/StoryRingAvatar";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadingCard } from "@/components/common/LoadingCard";
import { RevealBlock } from "@/components/common/RevealBlock";
import { Screen } from "@/components/common/Screen";
import { SectionHeader } from "@/components/common/SectionHeader";
import { SelectionChip } from "@/components/common/SelectionChip";
import { questionCategories } from "@/constants/mock-data";
import { useQuestions } from "@/hooks/use-questions";
import { useSavedItems } from "@/hooks/use-saved-items";
import { useTheme } from "@/hooks/use-theme";
import { useThemeV2 } from "@/hooks/use-theme-v2";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { getQuestionStatusBadges } from "@/lib/status-badges";
import { handleToggleSavedEntry } from "@/services/actions";
import { useAppStore } from "@/store/app-store";

const forumModes = [
  { id: "hot", label: "Hot" },
  { id: "new", label: "New" },
  { id: "following", label: "Following" },
  { id: "nearby", label: "Nearby" }
] as const;

export default function ForumScreen() {
  const { data, isLoading, isFetching } = useQuestions();
  const { data: visibleSavedItems } = useSavedItems();
  const { colors } = useTheme();
  const { colors: v2Colors, palette, typography } = useThemeV2();
  const city = useAppStore((state) => state.city);
  const draftedQuestions = useAppStore((state) => state.draftedQuestions);
  const savedQuestionIds = visibleSavedItems?.filter((entry) => entry.entityType === "question").map((entry) => entry.entityId) ?? [];
  const [selectedCategoryId, setSelectedCategoryId] = useState("all");
  const [selectedMode, setSelectedMode] = useState<(typeof forumModes)[number]["id"]>("hot");

  const visibleQuestions = useMemo(() => {
    const questions = data ?? [];
    const categoryFiltered =
      selectedCategoryId === "all" ? questions : questions.filter((question) => question.category.id === selectedCategoryId);

    switch (selectedMode) {
      case "nearby":
        return categoryFiltered.filter((question) => question.city === city);
      case "following":
        return categoryFiltered.filter((question) => question.featured || question.answersCount >= 10);
      case "new":
        return [...categoryFiltered].reverse();
      case "hot":
      default:
        return [...categoryFiltered].sort((a, b) => {
          const aScore = (a.featured ? 10 : 0) + a.answersCount;
          const bScore = (b.featured ? 10 : 0) + b.answersCount;
          return bScore - aScore;
        });
    }
  }, [city, data, selectedCategoryId, selectedMode]);

  const localQuestionCount = visibleQuestions.filter((question) => question.city === city).length;
  const visibleDraftedQuestionIds = ALLOW_LOCAL_DATA_FALLBACK ? draftedQuestions.map((item) => item.id) : [];
  const draftedQuestionCount = visibleDraftedQuestionIds.length;
  const trendingTags = useMemo(() => {
    const tags = new Map<string, number>();
    for (const item of data ?? []) {
      const baseTags = [
        item.category.label.toLowerCase(),
        item.city.toLowerCase(),
        ...item.author.interests.slice(0, 2).map((interest) => interest.label.toLowerCase())
      ];

      for (const tag of baseTags) {
        tags.set(tag, (tags.get(tag) ?? 0) + 1);
      }
    }

    return [...tags.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([tag]) => tag.replace(/\s+/g, ""));
  }, [data]);

  function getThreadTags(threadId: string) {
    const thread = visibleQuestions.find((item) => item.id === threadId);
    if (!thread) {
      return [];
    }

    return [
      thread.category.label.toLowerCase().replace(/\s+/g, ""),
      thread.city.toLowerCase(),
      ...thread.author.interests.slice(0, 2).map((interest) => interest.label.toLowerCase().replace(/\s+/g, ""))
    ].slice(0, 3);
  }

  return (
    <Screen title="Forum" subtitle="Threads, hashtags, and local Kurdish conversations with real social energy.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <RevealBlock delay={30}>
          <GlassPanel glow="forum">
            <View style={styles.heroBlock}>
              <View style={styles.heroCopy}>
                <Text style={[styles.kicker, { color: palette.ice }]}>KurdLove Forum</Text>
                <Text style={[styles.heroTitle, { color: v2Colors.text, fontSize: typography.display.lg }]}>
                  What is your community talking about?
                </Text>
                <Text style={[styles.heroBody, { color: v2Colors.muted }]}>
                  A lighter, more social community layer for threads, ideas, local questions, and hashtag-driven conversation.
                </Text>
              </View>
              <AIInsightChip
                label={isFetching ? "Refreshing threads" : `${visibleQuestions.length} threads live`}
                tone={isFetching ? "accent" : "mint"}
              />
              <View style={styles.storyRow}>
                {(data ?? []).slice(0, 4).map((question) => (
                  <StoryRingAvatar key={question.id} image={question.author.avatar} label={question.author.name.split(" ")[0]} />
                ))}
              </View>
            </View>
          </GlassPanel>
        </RevealBlock>

        <RevealBlock delay={80}>
          <Pressable accessibilityRole="button" accessibilityLabel="Start a thread" onPress={() => router.push("/create/question")}>
            <GlassPanel glow="forum">
              <Text style={[styles.composerTitle, { color: v2Colors.text }]}>Start a thread</Text>
              <Text style={[styles.composerBody, { color: v2Colors.muted }]}>
                Share a thought, ask your city, post a recommendation request, or begin a conversation around a hashtag.
              </Text>
            </GlassPanel>
          </Pressable>
        </RevealBlock>

        <RevealBlock delay={140}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.modeRow}>
            {forumModes.map((mode) => (
              <SelectionChip
                key={mode.id}
                label={mode.label}
                selected={selectedMode === mode.id}
                onPress={() => setSelectedMode(mode.id)}
                backgroundColor={colors.card}
                borderColor={colors.border}
                selectedBackgroundColor={colors.accent}
                selectedBorderColor={colors.accent}
                textColor={colors.text}
                selectedTextColor="#FFFFFF"
              />
            ))}
          </ScrollView>
        </RevealBlock>

        <RevealBlock delay={170}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
            {trendingTags.map((tag) => (
              <SelectionChip
                key={tag}
                label={`#${tag}`}
                selected={false}
                onPress={() => {
                  const matchingCategory = questionCategories.find((category) => category.id === tag || category.label.toLowerCase().replace(/\s+/g, "") === tag);
                  if (matchingCategory) {
                    setSelectedCategoryId(matchingCategory.id);
                    return;
                  }

                  setSelectedMode("hot");
                }}
                backgroundColor={colors.card}
                borderColor={colors.border}
                selectedBackgroundColor={colors.accent}
                selectedBorderColor={colors.accent}
                textColor={colors.text}
                selectedTextColor="#FFFFFF"
              />
            ))}
          </ScrollView>
        </RevealBlock>

        <RevealBlock delay={200}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
            <SelectionChip
              label="All"
              selected={selectedCategoryId === "all"}
              onPress={() => setSelectedCategoryId("all")}
              backgroundColor={colors.card}
              borderColor={colors.border}
              selectedBackgroundColor={colors.accent}
              selectedBorderColor={colors.accent}
              textColor={colors.text}
              selectedTextColor="#FFFFFF"
            />
            {questionCategories.map((category) => (
              <SelectionChip
                key={category.id}
                label={category.label}
                selected={selectedCategoryId === category.id}
                onPress={() => setSelectedCategoryId(category.id)}
                backgroundColor={colors.card}
                borderColor={colors.border}
                selectedBackgroundColor={colors.accent}
                selectedBorderColor={colors.accent}
                textColor={colors.text}
                selectedTextColor="#FFFFFF"
              />
            ))}
          </ScrollView>
        </RevealBlock>

        <RevealBlock delay={240}>
          <SectionHeader
            eyebrow="Community threads"
            title="Fast-moving conversation from Kurdish communities"
            detail={`${localQuestionCount} local - ${draftedQuestionCount} drafted - ${selectedMode.toUpperCase()} mode`}
          />
        </RevealBlock>

        {isLoading && !visibleQuestions.length ? (
          <View style={styles.questionList}>
            <LoadingCard variant="question" />
            <LoadingCard variant="question" />
          </View>
        ) : null}

        {visibleQuestions.length ? (
          <RevealBlock delay={280}>
            <View style={styles.questionList}>
            {visibleQuestions.map((question) => (
              <ForumThreadCard
                key={question.id}
                thread={question}
                hashtags={getThreadTags(question.id)}
                statusBadges={getQuestionStatusBadges(question, {
                  city,
                  draftedQuestionIds: visibleDraftedQuestionIds,
                  savedQuestionIds
                })}
                isSaved={savedQuestionIds.includes(question.id)}
                onSave={() => handleToggleSavedEntry({ userId: "self", entityType: "question", entityId: question.id })}
                onReply={() => router.push({ pathname: "/question/[id]", params: { id: question.id } })}
                onPress={() => router.push({ pathname: "/question/[id]", params: { id: question.id } })}
              />
            ))}
            </View>
          </RevealBlock>
        ) : (
          <EmptyState
            title="No threads in this view"
            description="Try another topic, switch feed mode, or start the first post for your community."
            actionLabel={selectedCategoryId === "all" ? "Start a thread" : "Show all threads"}
            onAction={() => {
              if (selectedCategoryId === "all") {
                router.push("/create/question");
                return;
              }

              setSelectedCategoryId("all");
            }}
          />
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingBottom: 140,
    gap: 20
  },
  heroBlock: {
    gap: 14
  },
  heroCopy: {
    gap: 8
  },
  kicker: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase"
  },
  heroTitle: {
    fontWeight: "800",
    lineHeight: 40
  },
  heroBody: {
    fontSize: 14,
    lineHeight: 20
  },
  storyRow: {
    flexDirection: "row",
    gap: 12
  },
  composerTitle: {
    fontSize: 20,
    fontWeight: "800"
  },
  composerBody: {
    fontSize: 14,
    lineHeight: 20
  },
  modeRow: {
    gap: 10
  },
  categoryRow: {
    gap: 10
  },
  questionList: {
    gap: 14
  }
});
