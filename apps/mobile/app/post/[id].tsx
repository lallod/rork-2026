import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { DetailActionBar } from "@/components/common/DetailActionBar";
import { EmptyState } from "@/components/common/EmptyState";
import { InlineComposerCard } from "@/components/common/InlineComposerCard";
import { LoadingCard } from "@/components/common/LoadingCard";
import { RevealBlock } from "@/components/common/RevealBlock";
import { Screen } from "@/components/common/Screen";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { usePostDetail } from "@/hooks/use-post-detail";
import { useThemeV2 } from "@/hooks/use-theme-v2";

export default function PostDetailScreen() {
  const { colors, palette, radius, typography } = useThemeV2();
  const {
    canSubmitComment,
    commentBody,
    comments,
    isLiked,
    isSubmitting,
    post,
    postQuery,
    reportPost,
    setCommentBody,
    submitComment,
    toggleLikePost,
    visibleCommentCount,
    visibleLikes
  } = usePostDetail();

  if (!post && postQuery.isLoading) {
    return (
      <Screen title="Story" subtitle="Feed detail">
        <View style={styles.content}>
          <LoadingCard variant="feed" />
        </View>
      </Screen>
    );
  }

  if (!post) {
    return (
      <Screen title="Story" subtitle="Feed detail">
        <View style={styles.emptyWrap}>
          <EmptyState
            title="Story not found"
            description="This update may no longer be available."
            actionLabel="Go to Feed"
            onAction={() => {
              router.replace("/");
            }}
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen title="Story" subtitle={post.author.city}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <RevealBlock delay={40}>
          <GlassPanel glow="default" contentStyle={styles.storyPanel}>
            <View style={styles.header}>
              <Image source={{ uri: post.author.avatar }} style={styles.avatar} />
              <View style={styles.metaCopy}>
                <Text style={[styles.author, { color: colors.text }]}>{post.author.name}</Text>
                <Text style={[styles.meta, { color: colors.muted }]}>{new Date(post.createdAt).toLocaleDateString()}</Text>
              </View>
            </View>

            <Text style={[styles.body, { color: colors.text, fontSize: typography.title.md }]}>{post.caption}</Text>
            {post.media ? <Image source={{ uri: post.media }} style={[styles.image, { borderRadius: radius.lg }]} /> : null}

            <View style={styles.storyMetaRow}>
              <AIInsightChip label={`${visibleLikes} likes`} tone={isLiked ? "accent" : "ice"} />
              <AIInsightChip label={`${visibleCommentCount} comments`} tone="mint" />
            </View>

            <DetailActionBar
              items={[
                {
                  id: "like-post",
                  label: isLiked ? "Unlike" : "Like",
                  onPress: toggleLikePost
                }
              ]}
            />
          </GlassPanel>
        </RevealBlock>

        <RevealBlock delay={100}>
          <InlineComposerCard
            title="Add a comment"
            value={commentBody}
            onChangeText={setCommentBody}
            placeholder="Write something warm, useful, or encouraging."
            submitLabel={isSubmitting ? "Publishing..." : "Publish Comment"}
            onSubmit={() => {
              void submitComment();
            }}
            disabled={!canSubmitComment || isSubmitting}
            busy={isSubmitting}
            backgroundColor={colors.panelStrong}
            borderColor={colors.border}
            textColor={colors.text}
            mutedColor={colors.muted}
            accentColor={colors.accent}
            maxLength={1000}
          />
        </RevealBlock>

        <RevealBlock delay={160}>
          <View style={styles.commentsSection}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Comments</Text>
            {comments.length ? (
              comments.map((comment, index) => (
                <RevealBlock key={comment.id} delay={200 + index * 40}>
                  <GlassPanel glow="default">
                    <View style={styles.header}>
                      <Image source={{ uri: comment.author.avatar }} style={styles.avatarSmall} />
                      <View style={styles.metaCopy}>
                        <Text style={[styles.authorSmall, { color: colors.text }]}>{comment.author.name}</Text>
                        <Text style={[styles.meta, { color: colors.muted }]}>
                          {comment.createdAtLabel} - {comment.likes} likes
                        </Text>
                      </View>
                    </View>
                    <Text style={[styles.commentBody, { color: colors.text }]}>{comment.body}</Text>
                  </GlassPanel>
                </RevealBlock>
              ))
            ) : (
              <EmptyState
                title="No comments yet"
                description="Be the first to respond and give this story more social energy."
                actionLabel="Write a comment"
                onAction={() => {
                  setCommentBody("Thanks for sharing this with the community.");
                }}
              />
            )}
          </View>
        </RevealBlock>

        <RevealBlock delay={250}>
          <DetailActionBar
            items={[
              {
                id: "report-post",
                label: "Report Story",
                onPress: reportPost
              }
            ]}
          />
        </RevealBlock>
      </ScrollView>
    </Screen>
  );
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
  storyPanel: {
    gap: 12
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
  avatarSmall: {
    width: 38,
    height: 38,
    borderRadius: 19
  },
  metaCopy: {
    flex: 1,
    gap: 2
  },
  author: {
    fontSize: 16,
    fontWeight: "700"
  },
  authorSmall: {
    fontSize: 15,
    fontWeight: "700"
  },
  meta: {
    fontSize: 13
  },
  body: {
    lineHeight: 24,
    fontWeight: "700"
  },
  image: {
    width: "100%",
    height: 220
  },
  storyMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  commentsSection: {
    gap: 12
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: "700"
  },
  commentBody: {
    fontSize: 14,
    lineHeight: 21
  }
});
