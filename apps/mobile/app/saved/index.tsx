import { useState } from "react";
import { router } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadingCard } from "@/components/common/LoadingCard";
import { RevealBlock } from "@/components/common/RevealBlock";
import { Screen } from "@/components/common/Screen";
import { SelectionChip } from "@/components/common/SelectionChip";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { SavedItemCard } from "@/components/saved/SavedItemCard";
import { useSavedItems } from "@/hooks/use-saved-items";
import { normalizeEntityRoute } from "@/lib/entity-resolution";
import { handleToggleSavedEntry } from "@/services/actions";
import { useThemeV2 } from "@/hooks/use-theme-v2";
import { useAppStore } from "@/store/app-store";
import type { ResolvedSavedEntry } from "@/types";

type SavedFilter = "all" | "events" | "services" | "questions" | "people" | "posts";

const filters: Array<{ id: SavedFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "events", label: "Events" },
  { id: "services", label: "Services" },
  { id: "questions", label: "Questions" },
  { id: "people", label: "People" },
  { id: "posts", label: "Posts" }
];

function filterSavedItem(item: ResolvedSavedEntry, filter: SavedFilter) {
  if (filter === "events") return item.entityType === "event";
  if (filter === "services") return item.entityType === "service";
  if (filter === "questions") return item.entityType === "question";
  if (filter === "people") return item.entityType === "person" || item.entityType === "profile";
  if (filter === "posts") return item.entityType === "post";
  return true;
}

function getEmptyCopy(filter: SavedFilter) {
  if (filter === "events") {
    return { title: "No saved events", description: "Save gatherings and cultural nights to build your event shortlist." };
  }
  if (filter === "services") {
    return { title: "No saved services", description: "Save providers you want to contact or compare later." };
  }
  if (filter === "questions") {
    return { title: "No saved questions", description: "Save useful community threads when you want to revisit the answers." };
  }
  if (filter === "people") {
    return { title: "No saved people", description: "Save profiles you want to come back to." };
  }
  if (filter === "posts") {
    return { title: "No saved posts", description: "Save feed moments you want to read again." };
  }
  return { title: "Nothing saved yet", description: "Save people, services, events, and threads to build your personal shortlist." };
}

export default function SavedScreen() {
  const { data, isFetching, isLoading } = useSavedItems();
  const { colors, palette, typography } = useThemeV2();
  const [activeFilter, setActiveFilter] = useState<SavedFilter>("all");
  const savedEvents = data?.filter((item) => item.entityType === "event").length ?? 0;
  const savedServices = data?.filter((item) => item.entityType === "service").length ?? 0;
  const filteredItems = data?.filter((item) => filterSavedItem(item, activeFilter)) ?? [];
  const emptyCopy = getEmptyCopy(activeFilter);

  return (
    <Screen title="Saved" subtitle="Your shortlist of people, events, services, and threads.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <RevealBlock delay={30}>
          <GlassPanel glow="match">
            <View style={styles.heroCopy}>
              <Text style={[styles.kicker, { color: palette.aurora }]}>KurdLove Saved</Text>
              <Text style={[styles.heroTitle, { color: colors.text, fontSize: typography.display.md }]}>A personal shortlist that feels curated, not archived.</Text>
              <Text style={[styles.heroBody, { color: colors.muted }]}>Keep the people, events, services, and threads you want to come back to in one beautiful place.</Text>
            </View>
            <View style={styles.heroStats}>
              <AIInsightChip label={`${data?.length ?? 0} total`} tone="ice" />
              <AIInsightChip label={`${savedEvents} events`} tone="mint" />
              <AIInsightChip label={`${savedServices} services`} tone={isFetching ? "accent" : "ice"} />
            </View>
          </GlassPanel>
        </RevealBlock>

        {isLoading && !data?.length ? (
          <>
            <RevealBlock delay={80}>
              <LoadingCard variant="saved" />
            </RevealBlock>
            <RevealBlock delay={120}>
              <LoadingCard variant="saved" />
            </RevealBlock>
          </>
        ) : null}

        {data?.length ? (
          <>
            <RevealBlock delay={90}>
              <GlassPanel glow="default">
                <View style={styles.toolbar}>
                  <Text style={[styles.toolbarTitle, { color: colors.text }]}>Shortlist signal</Text>
                  <Text style={[styles.toolbarBody, { color: colors.muted }]}>You currently have {data.length} visible saved item{data.length === 1 ? "" : "s"} after filters, hidden items, and blocked profiles.</Text>
                </View>
                <View style={styles.filterRow}>
                  {filters.map((filter) => (
                    <SelectionChip
                      key={filter.id}
                      label={filter.label}
                      selected={activeFilter === filter.id}
                      onPress={() => setActiveFilter(filter.id)}
                      backgroundColor={colors.backgroundElevated}
                      borderColor={colors.border}
                      selectedBackgroundColor={palette.aurora}
                      selectedBorderColor={palette.aurora}
                      textColor={colors.text}
                      selectedTextColor="#FFFFFF"
                    />
                  ))}
                </View>
              </GlassPanel>
            </RevealBlock>

            {filteredItems.length ? filteredItems.map((item, index) => {
              return (
                <RevealBlock key={item.id} delay={120 + index * 35}>
                  <SavedItemCard
                    item={item}
                    onOpen={() => {
                      const route = normalizeEntityRoute(item.route);
                      if (route && item.entityId) {
                        router.push({ pathname: route as never, params: { id: item.entityId } });
                      }
                    }}
                    onRemove={() => {
                      void handleToggleSavedEntry({
                        userId: item.userId,
                        entityType: item.entityType,
                        entityId: item.entityId
                      });
                    }}
                  />
                </RevealBlock>
              );
            }) : (
              <EmptyState
                title={emptyCopy.title}
                description={emptyCopy.description}
                actionLabel="Explore Feed"
                onAction={() => router.push("/")}
              />
            )}
          </>
        ) : (
          <EmptyState
            title={emptyCopy.title}
            description={emptyCopy.description}
            actionLabel="Explore Feed"
            onAction={() => router.push("/")}
          />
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
  toolbar: {
    gap: 4
  },
  filterRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8
  },
  toolbarTitle: {
    fontSize: 15,
    fontWeight: "800"
  },
  toolbarBody: {
    fontSize: 13,
    lineHeight: 18
  }
});
