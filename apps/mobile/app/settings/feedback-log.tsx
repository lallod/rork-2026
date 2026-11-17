import * as React from "react";
import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { EmptyState } from "@/components/common/EmptyState";
import { Screen } from "@/components/common/Screen";
import { SelectionChip } from "@/components/common/SelectionChip";
import { useTheme } from "@/hooks/use-theme";
import { shareAppMessage } from "@/lib/share";
import { useAppStore } from "@/store/app-store";
import { radius } from "@/constants/theme";
import type { FeedbackEntry } from "@/types";

const categoryLabels: Record<FeedbackEntry["category"], string> = {
  bug: "Bug",
  idea: "Idea",
  safety: "Safety",
  content: "Content"
};

type FeedbackFilter = "all" | "open" | "reviewed";
type FeedbackCategoryFilter = FeedbackEntry["category"] | "all";

function getFeedbackFilterLabel(filter: FeedbackFilter) {
  if (filter === "open") {
    return "Open";
  }

  if (filter === "reviewed") {
    return "Reviewed";
  }

  return "All";
}

function getFeedbackCategoryLabel(filter: FeedbackCategoryFilter) {
  if (filter === "all") {
    return "All categories";
  }

  return categoryLabels[filter];
}

export default function FeedbackLogScreen() {
  const { colors } = useTheme();
  const feedbackEntries = useAppStore((state) => state.feedbackEntries);
  const toggleFeedbackReviewed = useAppStore((state) => state.toggleFeedbackReviewed);
  const removeFeedbackEntry = useAppStore((state) => state.removeFeedbackEntry);
  const clearReviewedFeedbackEntries = useAppStore((state) => state.clearReviewedFeedbackEntries);
  const [activeFilter, setActiveFilter] = React.useState<FeedbackFilter>("all");
  const [activeCategoryFilter, setActiveCategoryFilter] = React.useState<FeedbackCategoryFilter>("all");

  const reviewedCount = feedbackEntries.filter((item) => item.reviewed).length;
  const openCount = feedbackEntries.length - reviewedCount;
  const categoryCounts = {
    bug: feedbackEntries.filter((item) => item.category === "bug").length,
    idea: feedbackEntries.filter((item) => item.category === "idea").length,
    safety: feedbackEntries.filter((item) => item.category === "safety").length,
    content: feedbackEntries.filter((item) => item.category === "content").length
  };
  const visibleEntries = feedbackEntries.filter((item) => {
    if (activeCategoryFilter !== "all" && item.category !== activeCategoryFilter) {
      return false;
    }

    if (activeFilter === "open") {
      return !item.reviewed;
    }

    if (activeFilter === "reviewed") {
      return item.reviewed;
    }

    return true;
  });
  const canShareVisibleEntries = visibleEntries.length > 0;

  const handleShareFeedback = React.useCallback(async () => {
    const lines = visibleEntries.map((item, index) => {
      const stateLabel = item.reviewed ? "Reviewed" : "Open";
      return `${index + 1}. [${categoryLabels[item.category]} | ${stateLabel}] ${item.message}`;
    });

    const message = [
      `KurdLove Feedback Log`,
      `Filter: ${getFeedbackFilterLabel(activeFilter)}`,
      `Category: ${getFeedbackCategoryLabel(activeCategoryFilter)}`,
      `Notes: ${visibleEntries.length}`,
      "",
      ...(lines.length > 0 ? lines : ["No notes in this filter right now."])
    ].join("\n");

    await shareAppMessage({
      title: "KurdLove Feedback Log",
      message
    });
  }, [activeCategoryFilter, activeFilter, visibleEntries]);

  return (
    <Screen
      title="Feedback Log"
      subtitle="Review what testers and teammates have captured during this KurdLove review round."
      right={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share feedback log"
          accessibilityState={{ disabled: !canShareVisibleEntries }}
          disabled={!canShareVisibleEntries}
          onPress={() => {
            void handleShareFeedback();
          }}
          style={({ pressed }) => [
            styles.headerButton,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              opacity: !canShareVisibleEntries ? 0.55 : pressed ? 0.72 : 1
            }
          ]}
        >
          <Text style={[styles.headerButtonText, { color: colors.text }]}>Share</Text>
        </Pressable>
      }
    >
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.kicker, { color: colors.accentAlt }]}>Session feedback</Text>
          <Text style={[styles.summary, { color: colors.text }]}>
            {feedbackEntries.length} note{feedbackEntries.length === 1 ? "" : "s"} collected
          </Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            {reviewedCount} reviewed, {openCount} still open for follow-up.
          </Text>
          <View style={styles.actions}>
            <ActionPillButton
              label="Clear reviewed"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              disabled={reviewedCount === 0}
              onPress={() => {
                clearReviewedFeedbackEntries();
                setActiveFilter((current) => (current === "reviewed" ? "all" : current));
                setActiveCategoryFilter("all");
              }}
            />
          </View>
        </DetailSectionCard>

        <View style={styles.filterRow}>
          <SelectionChip
            label={`All (${feedbackEntries.length})`}
            selected={activeFilter === "all"}
            onPress={() => {
              setActiveFilter("all");
            }}
            backgroundColor={colors.card}
            borderColor={colors.border}
            selectedBackgroundColor={colors.accent}
            selectedBorderColor={colors.accent}
            textColor={colors.text}
            selectedTextColor="#FFFFFF"
          />
          <SelectionChip
            label={`Open (${openCount})`}
            selected={activeFilter === "open"}
            onPress={() => {
              setActiveFilter("open");
            }}
            backgroundColor={colors.card}
            borderColor={colors.border}
            selectedBackgroundColor={colors.accent}
            selectedBorderColor={colors.accent}
            textColor={colors.text}
            selectedTextColor="#FFFFFF"
          />
          <SelectionChip
            label={`Reviewed (${reviewedCount})`}
            selected={activeFilter === "reviewed"}
            onPress={() => {
              setActiveFilter("reviewed");
            }}
            backgroundColor={colors.card}
            borderColor={colors.border}
            selectedBackgroundColor={colors.accent}
            selectedBorderColor={colors.accent}
            textColor={colors.text}
            selectedTextColor="#FFFFFF"
          />
        </View>
        <View style={styles.filterRow}>
          <SelectionChip
            label={`All categories (${feedbackEntries.length})`}
            selected={activeCategoryFilter === "all"}
            onPress={() => {
              setActiveCategoryFilter("all");
            }}
            backgroundColor={colors.card}
            borderColor={colors.border}
            selectedBackgroundColor={colors.accentAlt}
            selectedBorderColor={colors.accentAlt}
            textColor={colors.text}
            selectedTextColor="#FFFFFF"
          />
          <SelectionChip
            label={`Bug (${categoryCounts.bug})`}
            selected={activeCategoryFilter === "bug"}
            onPress={() => {
              setActiveCategoryFilter("bug");
            }}
            backgroundColor={colors.card}
            borderColor={colors.border}
            selectedBackgroundColor={colors.accentAlt}
            selectedBorderColor={colors.accentAlt}
            textColor={colors.text}
            selectedTextColor="#FFFFFF"
          />
          <SelectionChip
            label={`Idea (${categoryCounts.idea})`}
            selected={activeCategoryFilter === "idea"}
            onPress={() => {
              setActiveCategoryFilter("idea");
            }}
            backgroundColor={colors.card}
            borderColor={colors.border}
            selectedBackgroundColor={colors.accentAlt}
            selectedBorderColor={colors.accentAlt}
            textColor={colors.text}
            selectedTextColor="#FFFFFF"
          />
          <SelectionChip
            label={`Safety (${categoryCounts.safety})`}
            selected={activeCategoryFilter === "safety"}
            onPress={() => {
              setActiveCategoryFilter("safety");
            }}
            backgroundColor={colors.card}
            borderColor={colors.border}
            selectedBackgroundColor={colors.accentAlt}
            selectedBorderColor={colors.accentAlt}
            textColor={colors.text}
            selectedTextColor="#FFFFFF"
          />
          <SelectionChip
            label={`Content (${categoryCounts.content})`}
            selected={activeCategoryFilter === "content"}
            onPress={() => {
              setActiveCategoryFilter("content");
            }}
            backgroundColor={colors.card}
            borderColor={colors.border}
            selectedBackgroundColor={colors.accentAlt}
            selectedBorderColor={colors.accentAlt}
            textColor={colors.text}
            selectedTextColor="#FFFFFF"
          />
        </View>

        {visibleEntries.length === 0 ? (
          <EmptyState
            title={feedbackEntries.length === 0 ? "No feedback yet" : "No notes in this filter"}
            description={
              feedbackEntries.length === 0
                ? "When testers log bugs, ideas, or safety notes, they will appear here for triage."
                : "Try another status or category filter, or capture fresh feedback from the support flow."
            }
            actionLabel={feedbackEntries.length === 0 ? "Send feedback" : "Reset filters"}
            onAction={() => {
              if (feedbackEntries.length === 0) {
                router.push("/settings/feedback");
                return;
              }

              setActiveFilter("all");
              setActiveCategoryFilter("all");
            }}
          />
        ) : (
          visibleEntries.map((item) => (
            <DetailSectionCard key={item.id} backgroundColor={colors.card} borderColor={colors.border}>
              <View style={styles.metaRow}>
                <SelectionChip
                  label={categoryLabels[item.category]}
                  selected
                  onPress={() => {
                    setActiveCategoryFilter(item.category);
                  }}
                  backgroundColor={colors.background}
                  borderColor={colors.border}
                  selectedBackgroundColor={item.reviewed ? colors.accentAlt : colors.accent}
                  selectedBorderColor={item.reviewed ? colors.accentAlt : colors.accent}
                  textColor={colors.text}
                  selectedTextColor="#FFFFFF"
                />
                <Text style={[styles.timestamp, { color: colors.muted }]}>
                  {new Date(item.createdAt).toLocaleString()}
                </Text>
              </View>
              <Text style={[styles.body, { color: colors.text }]}>{item.message}</Text>
              <View style={styles.actions}>
                <ActionPillButton
                  label={item.reviewed ? "Mark open" : "Mark reviewed"}
                  backgroundColor={colors.background}
                  textColor={colors.text}
                  borderColor={colors.border}
                  onPress={() => {
                    toggleFeedbackReviewed(item.id);
                  }}
                />
                <ActionPillButton
                  label="Remove"
                  backgroundColor="#C84A2A"
                  textColor="#FFFFFF"
                  onPress={() => {
                    removeFeedbackEntry(item.id);
                  }}
                />
              </View>
            </DetailSectionCard>
          ))
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingBottom: 120,
    gap: 14
  },
  headerButton: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 10
  },
  headerButtonText: {
    fontSize: 13,
    fontWeight: "800"
  },
  kicker: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase"
  },
  summary: {
    fontSize: 18,
    fontWeight: "700"
  },
  body: {
    fontSize: 14,
    lineHeight: 20
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    flexWrap: "wrap"
  },
  filterRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  timestamp: {
    fontSize: 12
  },
  actions: {
    gap: 10
  }
});
