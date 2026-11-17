import { ScrollView, StyleSheet, Text, View, Image } from "react-native";
import { router } from "expo-router";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { DetailActionBar } from "@/components/common/DetailActionBar";
import { InlineComposerCard } from "@/components/common/InlineComposerCard";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadingCard } from "@/components/common/LoadingCard";
import { RevealBlock } from "@/components/common/RevealBlock";
import { Screen } from "@/components/common/Screen";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { useQuestionDetail } from "@/hooks/use-question-detail";
import { useThemeV2 } from "@/hooks/use-theme-v2";

export default function QuestionDetailScreen() {
  const { colors, palette, typography } = useThemeV2();
  const {
    answerBody,
    answers,
    answersQuery,
    bestAnswer,
    canSubmitAnswer,
    isSaved,
    isSubmitting,
    otherAnswers,
    question,
    questionBadges,
    questionQuery,
    reportQuestion,
    setAnswerBody,
    submitAnswer,
    toggleSaveQuestion
  } = useQuestionDetail();

  if (!question && (questionQuery.isLoading || answersQuery.isLoading)) {
    return (
      <Screen title="Thread" subtitle="Forum detail">
        <View style={styles.content}>
          <LoadingCard variant="question" />
        </View>
      </Screen>
    );
  }

  if (!question) {
    return (
      <Screen title="Thread" subtitle="Forum detail">
        <View style={styles.emptyWrap}>
          <EmptyState
            title="Thread not found"
            description="This thread may have been removed or is no longer available."
            actionLabel="Go to Forum"
            onAction={() => {
              router.replace("/ask");
            }}
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen title="Thread" subtitle={`${question.city}, ${question.country}`}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {answersQuery.isLoading && !answers.length ? <LoadingCard variant="question" /> : null}

        <RevealBlock delay={40}>
          <GlassPanel glow="forum">
            <View style={styles.threadCopy}>
              <Text style={[styles.kicker, { color: palette.ice }]}>{question.category.label}</Text>
              <Text style={[styles.threadTitle, { color: colors.text, fontSize: typography.display.md }]}>{question.title}</Text>
              <Text style={[styles.threadBody, { color: colors.muted }]}>{question.body}</Text>
            </View>

            <View style={styles.header}>
              <Image source={{ uri: question.author.avatar }} style={styles.avatar} />
              <View style={styles.meta}>
                <Text style={[styles.author, { color: colors.text }]}>{question.author.name}</Text>
                <Text style={[styles.small, { color: colors.muted }]}>{question.createdAtLabel}</Text>
              </View>
            </View>

            <AIInsightChip
              label={`${Math.max(question.answersCount, answers.length)} replies from the community`}
              tone="mint"
            />

            <View style={styles.badgeRow}>
              {questionBadges.map((badge) => (
                <BadgeLabel
                  key={`${question.id}-${badge.label}`}
                  label={badge.label}
                  textColor={badge.tone === "success" ? palette.ink : badge.tone === "neutral" ? colors.text : palette.white}
                  backgroundColor={badge.tone === "success" ? palette.mint : "rgba(255,255,255,0.07)"}
                  borderColor="rgba(255,255,255,0.10)"
                />
              ))}
            </View>
          </GlassPanel>
        </RevealBlock>

        {bestAnswer ? (
          <RevealBlock delay={100}>
            <GlassPanel glow="default">
              <View style={styles.answerTopRow}>
                <BadgeLabel label="Top reply" textColor={palette.white} backgroundColor="rgba(255,107,122,0.18)" borderColor="rgba(255,255,255,0.1)" />
                <Text style={[styles.small, { color: colors.muted }]}>{bestAnswer.createdAtLabel}</Text>
              </View>
              <View style={styles.answerHeader}>
                <Image source={{ uri: bestAnswer.author.avatar }} style={styles.answerAvatar} />
                <View style={styles.meta}>
                  <Text style={[styles.author, { color: colors.text }]}>{bestAnswer.author.name}</Text>
                  <Text style={[styles.small, { color: colors.muted }]}>{bestAnswer.likes} helpful votes</Text>
                </View>
              </View>
              <Text style={[styles.body, { color: colors.muted }]}>{bestAnswer.body}</Text>
            </GlassPanel>
          </RevealBlock>
        ) : null}

        <RevealBlock delay={160}>
          <View style={styles.answersSection}>
            <SectionTitle title="Reply to the thread" />
            <InlineComposerCard
              title="Write a reply"
              value={answerBody}
              onChangeText={setAnswerBody}
              placeholder="Share practical advice, a local recommendation, or your take."
              submitLabel={isSubmitting ? "Publishing..." : "Publish Reply"}
              onSubmit={() => {
                void submitAnswer();
              }}
              disabled={!canSubmitAnswer || isSubmitting}
              busy={isSubmitting}
              maxLength={4000}
              backgroundColor={colors.panelStrong}
              borderColor={colors.border}
              textColor={colors.text}
              mutedColor={colors.muted}
              accentColor={colors.accent}
            />
            {otherAnswers.length ? (
              otherAnswers.map((answer, index) => (
                <RevealBlock key={answer.id} delay={210 + index * 40}>
                  <GlassPanel glow="default">
                    <View style={styles.answerHeader}>
                      <Image source={{ uri: answer.author.avatar }} style={styles.answerAvatar} />
                      <View style={styles.meta}>
                        <Text style={[styles.author, { color: colors.text }]}>{answer.author.name}</Text>
                        <Text style={[styles.small, { color: colors.muted }]}>
                          {answer.createdAtLabel} - {answer.likes} helpful votes
                        </Text>
                      </View>
                    </View>
                    <Text style={[styles.body, { color: colors.muted }]}>{answer.body}</Text>
                  </GlassPanel>
                </RevealBlock>
              ))
            ) : (
              <EmptyState
                title="No replies yet"
                description="Be the first to give this thread momentum with a practical or warm reply."
                actionLabel="Write reply"
                onAction={() => {
                  setAnswerBody("Here is a helpful next step the community can try.");
                }}
              />
            )}
          </View>
        </RevealBlock>

        <RevealBlock delay={260}>
          <DetailActionBar
            items={[
              {
                id: "save-question",
                label: isSaved ? "Unsave" : "Save Thread",
                onPress: toggleSaveQuestion
              },
              {
                id: "report-question",
                label: "Report",
                onPress: reportQuestion
              }
            ]}
          />
        </RevealBlock>
      </ScrollView>
    </Screen>
  );
}

function SectionTitle({ title }: { title: string }) {
  const { colors } = useThemeV2();

  return <Text style={[styles.sectionTitle, { color: colors.text }]}>{title}</Text>;
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingBottom: 120,
    gap: 16
  },
  emptyWrap: {
    padding: 20
  },
  threadCopy: {
    gap: 8
  },
  kicker: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase"
  },
  threadTitle: {
    fontWeight: "800"
  },
  threadBody: {
    fontSize: 15,
    lineHeight: 22
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23
  },
  meta: {
    gap: 2
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8
  },
  author: {
    fontSize: 16,
    fontWeight: "700"
  },
  small: {
    fontSize: 13
  },
  body: {
    fontSize: 15,
    lineHeight: 22
  },
  answerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12
  },
  answerHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12
  },
  answerAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: "700"
  },
  answersSection: {
    gap: 12
  }
});
