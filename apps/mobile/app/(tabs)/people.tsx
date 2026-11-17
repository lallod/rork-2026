import { useEffect, useMemo, useState } from "react";
import { router } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadingCard } from "@/components/common/LoadingCard";
import { RevealBlock } from "@/components/common/RevealBlock";
import { Screen } from "@/components/common/Screen";
import { SectionHeader } from "@/components/common/SectionHeader";
import { SelectionChip } from "@/components/common/SelectionChip";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { FloatingActionDock } from "@/components/common-v2/FloatingActionDock";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { StoryRingAvatar } from "@/components/common-v2/StoryRingAvatar";
import { MatchProfileCard } from "@/components/people/MatchProfileCard";
import { usePeople } from "@/hooks/use-people";
import { useSavedItems } from "@/hooks/use-saved-items";
import { useTheme } from "@/hooks/use-theme";
import { useThemeV2 } from "@/hooks/use-theme-v2";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { getPersonStatusBadges } from "@/lib/status-badges";
import { handleToggleProfileConnect, handleToggleSavedEntry } from "@/services/actions";
import { useAppStore } from "@/store/app-store";

const peopleFilters = [
  { id: "for-you", label: "For You" },
  { id: "nearby", label: "Nearby" },
  { id: "same-language", label: "Same Language" },
  { id: "shared-interests", label: "Shared Interests" }
] as const;

export default function PeopleScreen() {
  const { data, isLoading, isFetching } = usePeople();
  const { data: visibleSavedItems } = useSavedItems();
  const { colors } = useTheme();
  const { colors: v2Colors, gradients, palette, radius, typography } = useThemeV2();
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const language = useAppStore((state) => state.language);
  const selectedInterestIds = useAppStore((state) => state.selectedInterestIds);
  const followedProfileIds = useAppStore((state) => state.followedProfileIds);
  const connectedProfileIds = useAppStore((state) => state.connectedProfileIds);
  const [activeFilterId, setActiveFilterId] = useState<(typeof peopleFilters)[number]["id"]>("for-you");
  const [activeIndex, setActiveIndex] = useState(0);
  const [likedDeckPersonIds, setLikedDeckPersonIds] = useState<string[]>([]);

  const visiblePeople = useMemo(() => {
    const people = data ?? [];

    switch (activeFilterId) {
      case "nearby":
        return people.filter((person) => person.profile.city === city);
      case "same-language":
        return people.filter((person) => person.profile.languages.includes(language));
      case "shared-interests":
        return people.filter((person) => person.profile.interests.some((interest) => selectedInterestIds.includes(interest.id)));
      default:
        return people;
    }
  }, [activeFilterId, city, data, language, selectedInterestIds]);

  const sameCityCount = visiblePeople.filter((person) => person.profile.city === city).length;
  const currentPerson = visiblePeople[activeIndex] ?? null;
  const nextPeople = visiblePeople.slice(activeIndex + 1, activeIndex + 4);
  const savedProfileIds =
    visibleSavedItems?.filter((item) => item.entityType === "person" || item.entityType === "profile").map((item) => item.entityId) ?? [];
  const visibleFollowedProfileIds = ALLOW_LOCAL_DATA_FALLBACK ? followedProfileIds : [];
  const visibleConnectedProfileIds = ALLOW_LOCAL_DATA_FALLBACK ? connectedProfileIds : [];
  const deckDetail = `${sameCityCount} in ${city} - ${likedDeckPersonIds.length} liked - ${visibleConnectedProfileIds.length} connected`;

  useEffect(() => {
    setActiveIndex(0);
  }, [activeFilterId]);

  useEffect(() => {
    if (activeIndex > Math.max(visiblePeople.length - 1, 0)) {
      setActiveIndex(0);
    }
  }, [activeIndex, visiblePeople.length]);

  function advanceDeck() {
    setActiveIndex((current) => {
      if (visiblePeople.length <= 1) {
        return 0;
      }

      return current >= visiblePeople.length - 1 ? 0 : current + 1;
    });
  }

  function getCompatibility(personId: string) {
    const person = visiblePeople.find((item) => item.id === personId);
    if (!person) {
      return 78;
    }

    let score = 58;
    if (person.profile.city === city) score += 14;
    if (person.profile.country === country) score += 8;
    if (person.profile.languages.includes(language)) score += 10;
    if (person.profile.interests.some((interest) => selectedInterestIds.includes(interest.id))) score += 10;

    return Math.min(score, 98);
  }

  function getInsight(personId: string) {
    const person = visiblePeople.find((item) => item.id === personId);
    if (!person) {
      return "Strong local chemistry";
    }

    if (person.profile.city === city && person.profile.languages.includes(language)) {
      return "Same city and language energy";
    }

    if (person.profile.interests.some((interest) => selectedInterestIds.includes(interest.id))) {
      return "Shared interests detected";
    }

    if (person.profile.city === city) {
      return "Nearby community spark";
    }

    return "High social relevance";
  }

  return (
    <Screen title="Match" subtitle="Swipe through Kurdish people nearby for friendship, chemistry, and real community connection.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <RevealBlock delay={40}>
          <GlassPanel glow="match">
            <View style={styles.heroTopRow}>
              <View style={styles.heroCopy}>
                <Text style={[styles.kicker, { color: palette.aurora }]}>KurdLove Match</Text>
                <Text style={[styles.heroTitle, { color: v2Colors.text, fontSize: typography.display.lg }]}>
                  Find sparks in {city}
                </Text>
                <Text style={[styles.heroBody, { color: v2Colors.muted }]}>
                  A swipe-first layer for dating, friendship, and stronger Kurdish chemistry around you.
                </Text>
              </View>
              <AIInsightChip
                label={isFetching ? "Refreshing people" : `${visiblePeople.length} profiles live`}
                tone={isFetching ? "accent" : "ice"}
              />
            </View>
            <View style={styles.storyRow}>
              {visiblePeople.slice(0, 4).map((person) => (
                <StoryRingAvatar key={person.id} image={person.profile.avatar} label={person.profile.name.split(" ")[0]} />
              ))}
            </View>
          </GlassPanel>
        </RevealBlock>

        <RevealBlock delay={90}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
            {peopleFilters.map((filter) => {
              return (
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
              );
            })}
          </ScrollView>
        </RevealBlock>

        <RevealBlock delay={150}>
          <SectionHeader eyebrow="Deck" title="Swipe people who match your vibe" detail={deckDetail} />
        </RevealBlock>
        {isLoading && !visiblePeople.length ? (
          <View style={styles.peopleList}>
            <LoadingCard variant="person" />
            <LoadingCard variant="person" />
          </View>
        ) : null}
        {visiblePeople.length && currentPerson ? (
          <RevealBlock delay={220}>
            <View style={styles.matchStage}>
              <MatchProfileCard
                person={currentPerson}
                compatibility={getCompatibility(currentPerson.id)}
                insight={getInsight(currentPerson.id)}
                statusBadges={getPersonStatusBadges(currentPerson, {
                  city,
                  country,
                  language,
                  followedProfileIds: visibleFollowedProfileIds,
                  connectedProfileIds: visibleConnectedProfileIds,
                  savedProfileIds
                })}
                isConnected={visibleConnectedProfileIds.includes(currentPerson.profile.id)}
                isFollowed={visibleFollowedProfileIds.includes(currentPerson.profile.id)}
                isSaved={savedProfileIds.includes(currentPerson.profile.id)}
                onPress={() => router.push({ pathname: "/person/[id]", params: { id: currentPerson.id } })}
              />

              <FloatingActionDock
                actions={[
                  {
                    id: "pass",
                    label: "Pass",
                    icon: "close",
                    onPress: () => {
                      advanceDeck();
                    }
                  },
                  {
                    id: "save",
                    label: savedProfileIds.includes(currentPerson.profile.id) ? "Saved" : "Save",
                    icon: "bookmark",
                    onPress: () => {
                      void handleToggleSavedEntry({ userId: "self", entityType: "person", entityId: currentPerson.profile.id });
                    }
                  },
                  {
                    id: "like",
                    label: likedDeckPersonIds.includes(currentPerson.id) ? "Liked" : "Like",
                    icon: "heart",
                    onPress: () => {
                      setLikedDeckPersonIds((previous) => (previous.includes(currentPerson.id) ? previous : [...previous, currentPerson.id]));
                      advanceDeck();
                    }
                  },
                  {
                    id: "connect",
                    label: visibleConnectedProfileIds.includes(currentPerson.profile.id) ? "Connected" : "Connect",
                    icon: "sparkles",
                    onPress: () => {
                      void handleToggleProfileConnect(currentPerson.profile.id);
                      advanceDeck();
                    }
                  }
                ]}
              />

              {nextPeople.length ? (
                <GlassPanel glow="default" style={styles.nextPanel}>
                  <Text style={[styles.nextLabel, { color: palette.aurora }]}>Coming up</Text>
                  <View style={styles.nextList}>
                    {nextPeople.map((person) => (
                      <View key={person.id} style={[styles.nextItem, { borderColor: v2Colors.border }]}>
                        <View style={styles.nextCopy}>
                          <Text style={[styles.nextName, { color: v2Colors.text }]}>{person.profile.name}</Text>
                          <Text style={[styles.nextMeta, { color: v2Colors.muted }]}>
                            {person.profile.city} - {getInsight(person.id)}
                          </Text>
                        </View>
                        <AIInsightChip label={`${getCompatibility(person.id)}%`} tone="mint" />
                      </View>
                    ))}
                  </View>
                </GlassPanel>
              ) : null}
            </View>
          </RevealBlock>
        ) : (
          <EmptyState
            title="No people in this view yet"
            description="Try another filter or broaden your language and city preferences."
            actionLabel={activeFilterId === "for-you" ? "Open Settings" : "Show all people"}
            onAction={
              activeFilterId === "for-you"
                ? () => router.push("/settings")
                : () => setActiveFilterId("for-you")
            }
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
  filterRow: {
    gap: 10
  },
  peopleList: {
    gap: 14
  },
  heroTopRow: {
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
  matchStage: {
    gap: 16
  },
  nextPanel: {
    marginTop: 4
  },
  nextLabel: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase"
  },
  nextList: {
    gap: 10
  },
  nextItem: {
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10
  },
  nextCopy: {
    flex: 1,
    gap: 3
  },
  nextName: {
    fontSize: 15,
    fontWeight: "700"
  },
  nextMeta: {
    fontSize: 12,
    lineHeight: 17
  }
});
