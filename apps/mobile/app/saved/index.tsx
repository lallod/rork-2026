import { router } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadingCard } from "@/components/common/LoadingCard";
import { RevealBlock } from "@/components/common/RevealBlock";
import { Screen } from "@/components/common/Screen";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { SavedItemCard } from "@/components/saved/SavedItemCard";
import { useSavedItems } from "@/hooks/use-saved-items";
import { normalizeEntityRoute } from "@/lib/entity-resolution";
import { handleToggleSavedEntry } from "@/services/actions";
import { useThemeV2 } from "@/hooks/use-theme-v2";
import { useAppStore } from "@/store/app-store";

export default function SavedScreen() {
  const { data, isFetching, isLoading } = useSavedItems();
  const { colors, palette, typography } = useThemeV2();
  const savedEntries = useAppStore((state) => state.savedEntries);
  const savedEvents = data?.filter((item) => item.entityType === "event").length ?? 0;
  const savedServices = data?.filter((item) => item.entityType === "service").length ?? 0;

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
                  <Text style={[styles.toolbarBody, { color: colors.muted }]}>You currently have {savedEntries.length} local saved actions layered on top.</Text>
                </View>
              </GlassPanel>
            </RevealBlock>

            {data.map((item, index) => {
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
            })}
          </>
        ) : (
          <EmptyState
            title="Nothing saved yet"
            description="Save people, services, events, and threads to build your personal shortlist."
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
  toolbarTitle: {
    fontSize: 15,
    fontWeight: "800"
  },
  toolbarBody: {
    fontSize: 13,
    lineHeight: 18
  }
});
