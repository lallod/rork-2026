import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { ImageBackground, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { QuestionCard } from "@/components/ask/QuestionCard";
import { EmptyState } from "@/components/common/EmptyState";
import { DemoGuideBanner } from "@/components/common/DemoGuideBanner";
import { LoadingCard } from "@/components/common/LoadingCard";
import { RevealBlock } from "@/components/common/RevealBlock";
import { Screen } from "@/components/common/Screen";
import { SectionHeader } from "@/components/common/SectionHeader";
import { SelectionChip } from "@/components/common/SelectionChip";
import { EventCard } from "@/components/events/EventCard";
import { FeedPostCard } from "@/components/feed/FeedPostCard";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { StoryRingAvatar } from "@/components/common-v2/StoryRingAvatar";
import { ServiceCard } from "@/components/services/ServiceCard";
import { radius } from "@/constants/theme";
import { useHome } from "@/hooks/use-home";
import { useSavedItems } from "@/hooks/use-saved-items";
import { useTheme } from "@/hooks/use-theme";
import { useThemeV2 } from "@/hooks/use-theme-v2";
import { getEventStatusBadges, getFeedPostStatusBadges, getQuestionStatusBadges, getServiceStatusBadges } from "@/lib/status-badges";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { handleTogglePostLike, handleToggleSavedEntry } from "@/services/actions";
import { useAppStore } from "@/store/app-store";

export default function HomeScreen() {
  const { data, isLoading, isFetching } = useHome();
  const { data: visibleSavedItems } = useSavedItems();
  const { colors } = useTheme();
  const { colors: v2Colors, palette, radius: v2Radius, typography } = useThemeV2();
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const profileName = useAppStore((state) => state.profile.name);
  const purpose = useAppStore((state) => state.onboardingPurpose);
  const draftedPosts = useAppStore((state) => state.draftedPosts);
  const draftedPostComments = useAppStore((state) => state.draftedPostComments);
  const draftedEvents = useAppStore((state) => state.draftedEvents);
  const draftedServices = useAppStore((state) => state.draftedServices);
  const likedPostIds = useAppStore((state) => state.likedPostIds);
  const blockedUserIds = useAppStore((state) => state.blockedUserIds);
  const activeDemoGuide = useAppStore((state) => state.activeDemoGuide);
  const dismissDemoGuide = useAppStore((state) => state.dismissDemoGuide);
  const [activeFilterId, setActiveFilterId] = useState("for-you");

  const localServices = data?.recommendedServices.filter((item) => item.city === city || item.country === country) ?? [];
  const visibleServices = localServices.length ? localServices : data?.recommendedServices ?? [];
  const localEvents = data?.upcomingEvents.filter((item) => item.city === city || item.country === country) ?? [];
  const visibleEvents = localEvents.length ? localEvents : data?.upcomingEvents ?? [];

  const visibleFeed = useMemo(() => {
    const feed = uniqueById([...(ALLOW_LOCAL_DATA_FALLBACK ? draftedPosts : []), ...(data?.communityFeed ?? [])], (post) => post.id);
    if (activeFilterId === "nearby") {
      return feed.filter((post) => post.author.city === city || post.author.country === country);
    }

    return feed;
  }, [activeFilterId, city, country, data?.communityFeed, draftedPosts]);

  const commentCountByPostId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const comment of ALLOW_LOCAL_DATA_FALLBACK ? draftedPostComments : []) {
      counts.set(comment.postId, (counts.get(comment.postId) ?? 0) + 1);
    }
    return counts;
  }, [draftedPostComments]);

  const spotlightQuestion = data?.nearYouQuestion;
  const showQuestion = ["for-you", "nearby", "questions"].includes(activeFilterId) && Boolean(spotlightQuestion);
  const showServices = ["for-you", "nearby", "services"].includes(activeFilterId);
  const showEvents = ["for-you", "nearby", "events"].includes(activeFilterId);
  const showFeed = ["for-you", "nearby"].includes(activeFilterId);
  const visibleQuestionCount = showQuestion && data ? 1 : 0;
  const savedCount = visibleSavedItems?.length ?? 0;
  const savedQuestionIds = visibleSavedItems?.filter((entry) => entry.entityType === "question").map((entry) => entry.entityId) ?? [];
  const savedEventIds = visibleSavedItems?.filter((entry) => entry.entityType === "event").map((entry) => entry.entityId) ?? [];
  const savedServiceIds = visibleSavedItems?.filter((entry) => entry.entityType === "service").map((entry) => entry.entityId) ?? [];
  const visibleDraftedPostIds = ALLOW_LOCAL_DATA_FALLBACK ? draftedPosts.map((item) => item.id) : [];
  const visibleLikedPostIds = ALLOW_LOCAL_DATA_FALLBACK ? likedPostIds : [];
  const draftedEventIds = ALLOW_LOCAL_DATA_FALLBACK ? draftedEvents.map((event) => event.id) : [];
  const draftedServiceIds = ALLOW_LOCAL_DATA_FALLBACK ? draftedServices.map((service) => service.id) : [];
  const feedHeroImage =
    visibleFeed.find((post) => post.media)?.media ??
    visibleEvents[0]?.coverImage ??
    "https://images.unsplash.com/photo-1517457373958-b7bdd4587205?auto=format&fit=crop&w=1200&q=80";
  const spotlightEvent = visibleEvents[0];
  const storyPeople = [...new Map(visibleFeed.map((post) => [post.author.id, post.author])).values()].slice(0, 5);

  if (!data && !isLoading) {
    return (
      <Screen title="Feed" subtitle="Your Kurdish social world, all in one place.">
        <View style={styles.emptyWrap}>
          <EmptyState
            title="Feed is getting ready"
            description="We could not load your local feed right now."
            actionLabel="Open Forum"
            onAction={() => router.push("/ask")}
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen title="Feed" subtitle={`${profileName.split(" ")[0] || "Your"}, your social pulse in ${city}${purpose ? ` for ${purpose.toLowerCase()}` : ""}.`}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {activeDemoGuide === "community" ? (
          <DemoGuideBanner
            title="Start with Feed"
            body="Open the spotlight thread, scan the social stories, then move into Forum or Match for the strongest KurdLove V2 feeling."
            onDismiss={dismissDemoGuide}
          />
        ) : null}

        <RevealBlock delay={30}>
          <GlassPanel glow="default" style={styles.heroPanel} contentStyle={styles.heroPanelContent}>
            <ImageBackground source={{ uri: feedHeroImage }} style={styles.heroImage} imageStyle={{ borderRadius: v2Radius.lg }}>
              <LinearGradient colors={["rgba(8,8,14,0.16)", "rgba(7,8,14,0.76)", "rgba(7,8,14,0.96)"]} style={styles.heroOverlay}>
                <View style={styles.heroTopRow}>
                  <Text style={[styles.heroKicker, { color: palette.ice }]}>KurdLove Feed</Text>
                  <AIInsightChip label={isFetching ? "Refreshing your city" : `${visibleFeed.length} stories live`} tone={isFetching ? "accent" : "ice"} />
                </View>

                <View style={styles.heroCopy}>
                  <Text style={[styles.heroTitle, { color: palette.white, fontSize: typography.display.lg }]}>A softer personalized social feed for Kurdish life nearby.</Text>
                  <Text style={[styles.heroBody, { color: palette.mist }]}>
                    Stories, community threads, events, and trusted services are layered together like one premium social surface.
                  </Text>
                </View>

                <View style={styles.heroMetaRow}>
                  <View style={styles.heroMetric}>
                    <Text style={[styles.heroMetricValue, { color: palette.white }]}>{visibleQuestionCount}</Text>
                    <Text style={[styles.heroMetricLabel, { color: palette.mist }]}>threads</Text>
                  </View>
                  <View style={styles.heroMetric}>
                    <Text style={[styles.heroMetricValue, { color: palette.white }]}>{visibleEvents.length}</Text>
                    <Text style={[styles.heroMetricLabel, { color: palette.mist }]}>events</Text>
                  </View>
                  <View style={styles.heroMetric}>
                    <Text style={[styles.heroMetricValue, { color: palette.white }]}>{savedCount}</Text>
                    <Text style={[styles.heroMetricLabel, { color: palette.mist }]}>saved</Text>
                  </View>
                </View>
              </LinearGradient>
            </ImageBackground>
          </GlassPanel>
        </RevealBlock>

        {storyPeople.length ? (
          <RevealBlock delay={70}>
            <GlassPanel glow="default">
              <View style={styles.storyHeader}>
                <Text style={[styles.storyTitle, { color: v2Colors.text }]}>People in motion</Text>
                <Text style={[styles.storyBody, { color: v2Colors.muted }]}>Fast social signals from your Kurdish circle.</Text>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.storyRow}>
                {storyPeople.map((person) => (
                  <StoryRingAvatar key={person.id} image={person.avatar} label={person.name.split(" ")[0]} />
                ))}
              </ScrollView>
            </GlassPanel>
          </RevealBlock>
        ) : null}

        <RevealBlock delay={110}>
          <GlassPanel glow="default">
            <Pressable testID="home-open-search" accessibilityRole="button" accessibilityLabel="Open search" style={[styles.searchCard, { backgroundColor: colors.card, borderColor: colors.border }]} onPress={() => router.push("/search")}>
              <Ionicons name="search-outline" size={20} color={colors.muted} />
              <TextInput
                editable={false}
                placeholder="Search people, events, services, threads..."
                placeholderTextColor={colors.muted}
                maxLength={120}
                style={[styles.searchInput, { color: colors.text }]}
              />
              <View style={[styles.filterButton, { backgroundColor: palette.coral }]}>
                <Ionicons name="sparkles" size={15} color="#FFFFFF" />
              </View>
            </Pressable>

            <View style={styles.quickActionsGrid}>
              <Pressable testID="home-create-post" accessibilityRole="button" accessibilityLabel="Create post" style={styles.quickActionTile} onPress={() => router.push("/create/post")}>
                <View style={[styles.quickActionIcon, { backgroundColor: "rgba(255,107,122,0.18)" }]}>
                  <Ionicons name="add-circle-outline" size={20} color={palette.coral} />
                </View>
                <Text style={[styles.quickActionTitle, { color: v2Colors.text }]}>Post</Text>
                <Text style={[styles.quickActionBody, { color: v2Colors.muted }]}>Share a local moment</Text>
              </Pressable>

              <Pressable testID="home-open-forum" accessibilityRole="button" accessibilityLabel="Open forum" style={styles.quickActionTile} onPress={() => router.push("/ask")}>
                <View style={[styles.quickActionIcon, { backgroundColor: "rgba(132,228,255,0.18)" }]}>
                  <Ionicons name="chatbubble-ellipses-outline" size={20} color={palette.ice} />
                </View>
                <Text style={[styles.quickActionTitle, { color: v2Colors.text }]}>Forum</Text>
                <Text style={[styles.quickActionBody, { color: v2Colors.muted }]}>Join a live thread</Text>
              </Pressable>

              <Pressable testID="home-open-matching" accessibilityRole="button" accessibilityLabel="Open matching" style={styles.quickActionTile} onPress={() => router.push("/people")}>
                <View style={[styles.quickActionIcon, { backgroundColor: "rgba(255,138,216,0.18)" }]}>
                  <Ionicons name="heart-outline" size={20} color={palette.aurora} />
                </View>
                <Text style={[styles.quickActionTitle, { color: v2Colors.text }]}>Match</Text>
                <Text style={[styles.quickActionBody, { color: v2Colors.muted }]}>Swipe people nearby</Text>
              </Pressable>

              <Pressable testID="home-open-events" accessibilityRole="button" accessibilityLabel="Open events" style={styles.quickActionTile} onPress={() => router.push("/events")}>
                <View style={[styles.quickActionIcon, { backgroundColor: "rgba(123,242,198,0.18)" }]}>
                  <Ionicons name="calendar-outline" size={20} color={palette.mint} />
                </View>
                <Text style={[styles.quickActionTitle, { color: v2Colors.text }]}>Events</Text>
                <Text style={[styles.quickActionBody, { color: v2Colors.muted }]}>See what is happening</Text>
              </Pressable>
            </View>
          </GlassPanel>
        </RevealBlock>

        <RevealBlock delay={150}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
            {data?.filters.map((filter) => (
              <SelectionChip
                key={filter.id}
                label={filter.label}
                selected={filter.id === activeFilterId}
                onPress={() => setActiveFilterId(filter.id)}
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

        {isLoading && !data ? (
          <View style={styles.loadingList}>
            <LoadingCard variant="feed" />
            <LoadingCard variant="question" />
            <LoadingCard variant="event" />
          </View>
        ) : null}

        {showQuestion && spotlightQuestion ? (
          <RevealBlock delay={200}>
            <View style={styles.sectionBlock}>
              <SectionHeader
                eyebrow="Forum spotlight"
                title={`A local thread from ${spotlightQuestion.city}`}
                detail="This is the conversation currently bubbling up around you."
                size="compact"
              />
              <QuestionCard
                question={spotlightQuestion}
                statusBadges={getQuestionStatusBadges(spotlightQuestion, {
                  city,
                  country,
                  savedQuestionIds
                })}
                isSaved={savedQuestionIds.includes(spotlightQuestion.id)}
                onSave={() =>
                  handleToggleSavedEntry({
                    userId: "self",
                    entityType: "question",
                    entityId: spotlightQuestion.id
                  })
                }
                onOpen={() => router.push({ pathname: "/question/[id]", params: { id: spotlightQuestion.id } })}
                onPress={() => router.push({ pathname: "/question/[id]", params: { id: spotlightQuestion.id } })}
              />
            </View>
          </RevealBlock>
        ) : null}

        {showFeed ? (
          <RevealBlock delay={250}>
            <View style={styles.sectionBlock}>
              <SectionHeader
                eyebrow="For you now"
                title="The Kurdish social stream"
                detail="Designed to feel lighter, warmer, and more addictive than a utility dashboard."
                size="compact"
              />
              <View style={styles.feedList}>
                {visibleFeed.map((post) => (
                  <FeedPostCard
                    key={post.id}
                    post={post}
                    statusBadges={getFeedPostStatusBadges(post, {
                      city,
                      country,
                      draftedPostIds: visibleDraftedPostIds,
                      likedPostIds: visibleLikedPostIds
                    })}
                    likeCount={post.likes + (visibleLikedPostIds.includes(post.id) ? 1 : 0)}
                    commentCount={post.comments + (commentCountByPostId.get(post.id) ?? 0)}
                    isLiked={visibleLikedPostIds.includes(post.id)}
                    onLike={() => handleTogglePostLike(post.id)}
                    onComment={() => router.push({ pathname: "/post/[id]", params: { id: post.id } })}
                    onPress={() => router.push({ pathname: "/post/[id]", params: { id: post.id } })}
                  />
                ))}
              </View>
            </View>
          </RevealBlock>
        ) : null}

        {showEvents && spotlightEvent ? (
          <RevealBlock delay={300}>
            <View style={styles.sectionBlock}>
              <SectionHeader
                eyebrow="Event spotlight"
                title="A stronger cultural moment nearby"
                detail="One high-energy event, pushed forward like editorial social content."
                size="compact"
              />
              <EventCard
                event={spotlightEvent}
                variant="featured"
                isSaved={savedEventIds.includes(spotlightEvent.id)}
                statusBadges={getEventStatusBadges(spotlightEvent, {
                  city,
                  country,
                  savedEventIds,
                  draftedEventIds
                })}
                onSave={() => {
                  void handleToggleSavedEntry({ userId: "self", entityType: "event", entityId: spotlightEvent.id });
                }}
                onPress={() => router.push({ pathname: "/event/[id]", params: { id: spotlightEvent.id } })}
              />
            </View>
          </RevealBlock>
        ) : null}

        {showServices ? (
          <RevealBlock delay={350}>
            <View style={styles.sectionBlock}>
              <SectionHeader
                eyebrow="Service picks"
                title="Trusted help, styled like discovery"
                detail="Useful services should feel as premium to browse as people and stories."
                size="compact"
              />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalCards}>
                {visibleServices.map((service) => (
                  <View key={service.id} style={styles.horizontalCardWrap}>
                    <ServiceCard
                      service={service}
                      isSaved={savedServiceIds.includes(service.id)}
                      statusBadges={getServiceStatusBadges(service, {
                        city,
                        country,
                        savedServiceIds,
                        draftedServiceIds
                      })}
                      onSave={() => {
                        void handleToggleSavedEntry({ userId: "self", entityType: "service", entityId: service.id });
                      }}
                      onPress={() => router.push({ pathname: "/service/[id]", params: { id: service.id } })}
                    />
                  </View>
                ))}
              </ScrollView>
            </View>
          </RevealBlock>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

function uniqueById<T>(items: T[], getId: (item: T) => string) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const id = getId(item);
    if (seen.has(id)) {
      return false;
    }
    seen.add(id);
    return true;
  });
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingBottom: 140,
    gap: 22
  },
  emptyWrap: {
    padding: 20
  },
  heroPanel: {
    overflow: "hidden"
  },
  heroPanelContent: {
    padding: 0
  },
  heroImage: {
    minHeight: 360,
    justifyContent: "flex-end"
  },
  heroOverlay: {
    flex: 1,
    justifyContent: "space-between",
    padding: 22
  },
  heroTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12
  },
  heroKicker: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase"
  },
  heroCopy: {
    gap: 10,
    maxWidth: 300
  },
  heroTitle: {
    fontWeight: "800",
    lineHeight: 40
  },
  heroBody: {
    fontSize: 14,
    lineHeight: 20
  },
  heroMetaRow: {
    flexDirection: "row",
    gap: 12
  },
  heroMetric: {
    minWidth: 74,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)"
  },
  heroMetricValue: {
    fontSize: 22,
    fontWeight: "800"
  },
  heroMetricLabel: {
    fontSize: 12,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.6
  },
  storyHeader: {
    gap: 4
  },
  storyTitle: {
    fontSize: 16,
    fontWeight: "800"
  },
  storyBody: {
    fontSize: 13,
    lineHeight: 18
  },
  storyRow: {
    gap: 12,
    paddingRight: 12
  },
  searchCard: {
    borderWidth: 1,
    borderRadius: radius.lg,
    minHeight: 58,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 12
  },
  searchInput: {
    flex: 1,
    fontSize: 15
  },
  filterButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center"
  },
  quickActionsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12
  },
  quickActionTile: {
    width: "48%",
    gap: 8
  },
  quickActionIcon: {
    width: 46,
    height: 46,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center"
  },
  quickActionTitle: {
    fontSize: 15,
    fontWeight: "800"
  },
  quickActionBody: {
    fontSize: 12,
    lineHeight: 17
  },
  chipsRow: {
    gap: 10
  },
  loadingList: {
    gap: 14
  },
  sectionBlock: {
    gap: 12
  },
  feedList: {
    gap: 14
  },
  horizontalCards: {
    gap: 14,
    paddingRight: 20
  },
  horizontalCardWrap: {
    width: 286
  }
});
