import { router } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { QuestionCard } from "@/components/ask/QuestionCard";
import { EmptyState } from "@/components/common/EmptyState";
import { RevealBlock } from "@/components/common/RevealBlock";
import { Screen } from "@/components/common/Screen";
import { SelectionChip } from "@/components/common/SelectionChip";
import { SectionHeader } from "@/components/common/SectionHeader";
import { EventCard } from "@/components/events/EventCard";
import { PersonCard } from "@/components/people/PersonCard";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { ServiceCard } from "@/components/services/ServiceCard";
import { peopleCards } from "@/constants/mock-data";
import { useEvents } from "@/hooks/use-events";
import { usePeople } from "@/hooks/use-people";
import { useQuestions } from "@/hooks/use-questions";
import { useSavedItems } from "@/hooks/use-saved-items";
import { useServices } from "@/hooks/use-services";
import { useTheme } from "@/hooks/use-theme";
import { useThemeV2 } from "@/hooks/use-theme-v2";
import { isBlockedPersonCard } from "@/lib/blocked-content";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { getEventStatusBadges, getPersonStatusBadges, getQuestionStatusBadges, getServiceStatusBadges } from "@/lib/status-badges";
import { handleToggleProfileConnect, handleToggleProfileFollow, handleToggleSavedEntry } from "@/services/actions";
import { useAppStore } from "@/store/app-store";

const searchTabs = [
  { id: "all", label: "All" },
  { id: "questions", label: "Threads" },
  { id: "services", label: "Services" },
  { id: "events", label: "Events" },
  { id: "people", label: "Match" }
] as const;

export default function SearchScreen() {
  const { colors } = useTheme();
  const { colors: v2Colors, palette, typography } = useThemeV2();
  const { data: eventData } = useEvents();
  const { data: peopleData } = usePeople();
  const { data: questionData } = useQuestions();
  const { data: visibleSavedItems } = useSavedItems();
  const { data: serviceData } = useServices();
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const language = useAppStore((state) => state.language);
  const recentSearches = useAppStore((state) => state.recentSearches);
  const addRecentSearch = useAppStore((state) => state.addRecentSearch);
  const clearRecentSearches = useAppStore((state) => state.clearRecentSearches);
  const draftedQuestions = useAppStore((state) => state.draftedQuestions);
  const draftedEvents = useAppStore((state) => state.draftedEvents);
  const draftedServices = useAppStore((state) => state.draftedServices);
  const followedProfileIds = useAppStore((state) => state.followedProfileIds);
  const connectedProfileIds = useAppStore((state) => state.connectedProfileIds);
  const blockedUserIds = useAppStore((state) => state.blockedUserIds);
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<(typeof searchTabs)[number]["id"]>("all");
  const draftedQuestionIds = ALLOW_LOCAL_DATA_FALLBACK ? draftedQuestions.map((item) => item.id) : [];
  const draftedEventIds = ALLOW_LOCAL_DATA_FALLBACK ? draftedEvents.map((item) => item.id) : [];
  const draftedServiceIds = ALLOW_LOCAL_DATA_FALLBACK ? draftedServices.map((item) => item.id) : [];
  const visibleFollowedProfileIds = ALLOW_LOCAL_DATA_FALLBACK ? followedProfileIds : [];
  const visibleConnectedProfileIds = ALLOW_LOCAL_DATA_FALLBACK ? connectedProfileIds : [];
  const savedQuestionIds = visibleSavedItems?.filter((item) => item.entityType === "question").map((item) => item.entityId) ?? [];
  const savedServiceIds = visibleSavedItems?.filter((item) => item.entityType === "service").map((item) => item.entityId) ?? [];
  const savedEventIds = visibleSavedItems?.filter((item) => item.entityType === "event").map((item) => item.entityId) ?? [];
  const savedProfileIds =
    visibleSavedItems?.filter((item) => item.entityType === "person" || item.entityType === "profile").map((item) => item.entityId) ?? [];

  const normalized = normalizeSearchTerm(query);

  const results = useMemo(() => {
    const visibleQuestions = uniqueById(questionData ?? [], (item) => item.id);
    const allServices = uniqueById(serviceData ?? [], (item) => item.id);
    const allEvents = uniqueById(eventData ?? [], (item) => item.id);
    const visiblePeople = uniqueById([...(peopleData ?? []), ...peopleCards], (item) => item.profile.id).filter(
      (person) => !isBlockedPersonCard(blockedUserIds, person)
    );

    if (!normalized) {
      return {
        questions: visibleQuestions.slice(0, 3),
        services: allServices.slice(0, 3),
        events: allEvents.slice(0, 3),
        people: visiblePeople.slice(0, 3)
      };
    }

    return {
      questions: visibleQuestions.filter((item) =>
        toSearchIndex(item.title, item.body, item.city, item.country, item.category.label).includes(normalized)
      ),
      services: allServices.filter((item) =>
        toSearchIndex(
          item.name,
          item.description,
          item.category,
          item.city,
          item.country,
          ...(item.subcategories ?? []),
          ...(item.tags ?? []),
          ...(item.servicesOffered?.map((service) => `${service.name} ${service.price ?? ""} ${service.duration ?? ""}`) ?? [])
        ).includes(normalized)
      ),
      events: allEvents.filter((item) =>
        toSearchIndex(item.title, item.description, item.category, item.city, item.country, item.dateLabel, item.timeLabel).includes(normalized)
      ),
      people: visiblePeople.filter((item) =>
        toSearchIndex(
          item.profile.name,
          item.profile.bio,
          item.profile.city,
          item.profile.country,
          item.profile.origin,
          item.profile.languages.join(" "),
          item.profile.interests.map((interest) => interest.label).join(" ")
        ).includes(normalized)
      )
    };
  }, [blockedUserIds, eventData, normalized, peopleData, questionData, serviceData]);

  const visibleSections = {
    questions: activeTab === "all" || activeTab === "questions",
    services: activeTab === "all" || activeTab === "services",
    events: activeTab === "all" || activeTab === "events",
    people: activeTab === "all" || activeTab === "people"
  };

  const isEmpty =
    (!results.questions.length || !visibleSections.questions) &&
    (!results.services.length || !visibleSections.services) &&
    (!results.events.length || !visibleSections.events) &&
    (!results.people.length || !visibleSections.people);
  const visibleCount =
    (visibleSections.questions ? results.questions.length : 0) +
    (visibleSections.services ? results.services.length : 0) +
    (visibleSections.events ? results.events.length : 0) +
    (visibleSections.people ? results.people.length : 0);

  return (
    <Screen title="Search" subtitle="One search surface for threads, services, events, and people.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <RevealBlock delay={30}>
          <GlassPanel glow="forum">
            <View style={styles.heroCopy}>
              <Text style={[styles.kicker, { color: palette.ice }]}>KurdLove Search</Text>
              <Text style={[styles.heroTitle, { color: v2Colors.text, fontSize: typography.display.md }]}>Search should feel like discovery, not admin.</Text>
              <Text style={[styles.heroBody, { color: v2Colors.muted }]}>Jump between threads, events, trusted help, and people from one darker, faster surface.</Text>
            </View>
            <View style={styles.heroStats}>
              <AIInsightChip label={`${visibleCount} visible`} tone="mint" />
              <AIInsightChip label={`${recentSearches.length} recent`} tone="ice" />
            </View>
          </GlassPanel>
        </RevealBlock>

        <RevealBlock delay={80}>
          <GlassPanel glow="default">
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search people, services, events, threads..."
              placeholderTextColor={colors.muted}
              onSubmitEditing={() => addRecentSearch(query)}
              maxLength={120}
              style={[styles.searchInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.card }]}
            />

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsRow}>
              {searchTabs.map((tab) => (
                <SelectionChip
                  key={tab.id}
                  label={tab.label}
                  selected={tab.id === activeTab}
                  onPress={() => setActiveTab(tab.id)}
                  backgroundColor={colors.card}
                  borderColor={colors.border}
                  selectedBackgroundColor={colors.accent}
                  selectedBorderColor={colors.accent}
                  textColor={colors.text}
                  selectedTextColor="#FFFFFF"
                />
              ))}
            </ScrollView>
          </GlassPanel>
        </RevealBlock>

        {!normalized && recentSearches.length ? (
          <RevealBlock delay={130}>
            <GlassPanel glow="default">
              <View style={styles.section}>
                <SectionHeader eyebrow="Recent" title="Recent searches" size="compact" />
                <View style={styles.recentWrap}>
                  {recentSearches.map((item) => (
                    <SelectionChip
                      key={item}
                      label={item}
                      selected={false}
                      onPress={() => setQuery(item)}
                      backgroundColor={colors.card}
                      borderColor={colors.border}
                      selectedBackgroundColor={colors.accent}
                      selectedBorderColor={colors.accent}
                      textColor={colors.text}
                      selectedTextColor="#FFFFFF"
                    />
                  ))}
                  <SelectionChip
                    label="Clear"
                    selected={false}
                    onPress={clearRecentSearches}
                    backgroundColor={colors.card}
                    borderColor={colors.border}
                    selectedBackgroundColor={colors.accent}
                    selectedBorderColor={colors.accent}
                    textColor={colors.muted}
                    selectedTextColor="#FFFFFF"
                  />
                </View>
              </View>
            </GlassPanel>
          </RevealBlock>
        ) : null}

        {isEmpty ? (
          <EmptyState
            title="No results found"
            description="Try another city, person, service, or community topic."
            actionLabel={query.trim() ? "Clear search" : activeTab !== "all" ? "Show all results" : undefined}
            onAction={
              query.trim()
                ? () => setQuery("")
                : activeTab !== "all"
                  ? () => setActiveTab("all")
                  : undefined
            }
          />
        ) : (
          <View style={styles.sections}>
            {visibleSections.questions && results.questions.length ? (
              <RevealBlock delay={180}>
                <View style={styles.section}>
                  <SectionHeader eyebrow="Threads" title="Relevant conversation" size="compact" />
                  {results.questions.map((item) => (
                    <QuestionCard
                      key={item.id}
                      question={item}
                      statusBadges={getQuestionStatusBadges(item, { city, country, draftedQuestionIds, savedQuestionIds })}
                      isSaved={savedQuestionIds.includes(item.id)}
                      onSave={() => {
                        void handleToggleSavedEntry({ userId: "self", entityType: "question", entityId: item.id });
                      }}
                      onOpen={() => {
                        addRecentSearch(item.title);
                        router.push({ pathname: "/question/[id]", params: { id: item.id } });
                      }}
                      onPress={() => {
                        addRecentSearch(item.title);
                        router.push({ pathname: "/question/[id]", params: { id: item.id } });
                      }}
                    />
                  ))}
                </View>
              </RevealBlock>
            ) : null}

            {visibleSections.services && results.services.length ? (
              <RevealBlock delay={220}>
                <View style={styles.section}>
                  <SectionHeader eyebrow="Services" title="Useful local help" size="compact" />
                  {results.services.map((item) => (
                    <ServiceCard
                      key={item.id}
                      service={item}
                      isSaved={savedServiceIds.includes(item.id)}
                      statusBadges={getServiceStatusBadges(item, { city, country, savedServiceIds, draftedServiceIds })}
                      onSave={() => {
                        void handleToggleSavedEntry({ userId: "self", entityType: "service", entityId: item.id });
                      }}
                      onPress={() => {
                        addRecentSearch(item.name);
                        router.push({ pathname: "/service/[id]", params: { id: item.id } });
                      }}
                    />
                  ))}
                </View>
              </RevealBlock>
            ) : null}

            {visibleSections.events && results.events.length ? (
              <RevealBlock delay={260}>
                <View style={styles.section}>
                  <SectionHeader eyebrow="Events" title="Relevant event energy" size="compact" />
                  {results.events.map((item) => (
                    <EventCard
                      key={item.id}
                      event={item}
                      isSaved={savedEventIds.includes(item.id)}
                      statusBadges={getEventStatusBadges(item, { city, country, savedEventIds, draftedEventIds })}
                      onSave={() => {
                        void handleToggleSavedEntry({ userId: "self", entityType: "event", entityId: item.id });
                      }}
                      onPress={() => {
                        addRecentSearch(item.title);
                        router.push({ pathname: "/event/[id]", params: { id: item.id } });
                      }}
                    />
                  ))}
                </View>
              </RevealBlock>
            ) : null}

            {visibleSections.people && results.people.length ? (
              <RevealBlock delay={300}>
                <View style={styles.section}>
                  <SectionHeader eyebrow="Match" title="People to discover" size="compact" />
                  {results.people.map((item) => (
                    <PersonCard
                      key={item.id}
                      person={item}
                      isFollowed={visibleFollowedProfileIds.includes(item.profile.id)}
                      isConnected={visibleConnectedProfileIds.includes(item.profile.id)}
                      isSaved={savedProfileIds.includes(item.profile.id)}
                      statusBadges={getPersonStatusBadges(item, {
                        city,
                        country,
                        language,
                        savedProfileIds,
                        followedProfileIds: visibleFollowedProfileIds,
                        connectedProfileIds: visibleConnectedProfileIds
                      })}
                      onSave={() => {
                        void handleToggleSavedEntry({ userId: "self", entityType: "person", entityId: item.profile.id });
                      }}
                      onFollow={() => {
                        void handleToggleProfileFollow(item.profile.id);
                      }}
                      onConnect={() => {
                        void handleToggleProfileConnect(item.profile.id);
                      }}
                      onPress={() => {
                        addRecentSearch(item.profile.name);
                        router.push({ pathname: "/person/[id]", params: { id: item.id } });
                      }}
                    />
                  ))}
                </View>
              </RevealBlock>
            ) : null}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

function normalizeSearchTerm(value: string) {
  return value.trim().toLowerCase().replace(/^#/, "").replace(/[_-]+/g, " ");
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

function toSearchIndex(...parts: Array<string | undefined>) {
  return parts.filter(Boolean).join(" ").toLowerCase().replace(/[_-]+/g, " ");
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingBottom: 120,
    gap: 18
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
    fontWeight: "800"
  },
  heroBody: {
    fontSize: 14,
    lineHeight: 20
  },
  heroStats: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  searchInput: {
    minHeight: 54,
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 16,
    fontSize: 15
  },
  tabsRow: {
    gap: 10
  },
  sections: {
    gap: 18
  },
  section: {
    gap: 12
  },
  recentWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  }
});
