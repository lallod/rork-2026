import { router } from "expo-router";
import { ImageBackground, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { EmptyState } from "@/components/common/EmptyState";
import { DemoGuideBanner } from "@/components/common/DemoGuideBanner";
import { LoadingCard } from "@/components/common/LoadingCard";
import { RevealBlock } from "@/components/common/RevealBlock";
import { Screen } from "@/components/common/Screen";
import { SectionHeader } from "@/components/common/SectionHeader";
import { EventCard } from "@/components/events/EventCard";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { useEvents } from "@/hooks/use-events";
import { useSavedItems } from "@/hooks/use-saved-items";
import { useThemeV2 } from "@/hooks/use-theme-v2";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { getEventStatusBadges } from "@/lib/status-badges";
import { handleToggleSavedEntry } from "@/services/actions";
import { useAppStore } from "@/store/app-store";

export default function EventsScreen() {
  const { data, isLoading, isFetching } = useEvents();
  const { data: visibleSavedItems } = useSavedItems();
  const { colors, palette, radius, typography } = useThemeV2();
  const activeDemoGuide = useAppStore((state) => state.activeDemoGuide);
  const dismissDemoGuide = useAppStore((state) => state.dismissDemoGuide);
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const draftedEvents = useAppStore((state) => state.draftedEvents);

  const featured = data?.[0];
  const localCount = data?.filter((item) => item.city === city).length ?? 0;
  const savedEventIds = visibleSavedItems?.filter((item) => item.entityType === "event").map((item) => item.entityId) ?? [];
  const draftedEventIds = ALLOW_LOCAL_DATA_FALLBACK ? draftedEvents.map((item) => item.id) : [];
  const nextEvents = data?.slice(1, 4) ?? [];

  return (
    <Screen title="Events" subtitle="Cultural energy, local gatherings, and Kurdish nights around you.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {activeDemoGuide === "events" ? (
          <DemoGuideBanner
            title="Start with the spotlight"
            body="Open the featured event first, then scan the upcoming wave below to show local momentum and atmosphere."
            onDismiss={dismissDemoGuide}
          />
        ) : null}

        <RevealBlock delay={30}>
          <GlassPanel glow="event" contentStyle={styles.heroPanelContent}>
            <ImageBackground
              source={{
                uri:
                  featured?.coverImage ??
                  "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?auto=format&fit=crop&w=1200&q=80"
              }}
              style={styles.heroImage}
              imageStyle={{ borderRadius: radius.lg }}
            >
              <LinearGradient colors={["rgba(9,8,12,0.18)", "rgba(9,8,12,0.74)", "rgba(9,8,12,0.96)"]} style={styles.heroOverlay}>
                <View style={styles.heroTopRow}>
                  <Text style={[styles.heroKicker, { color: palette.warning }]}>KurdLove Events</Text>
                  <AIInsightChip label={isFetching ? "Refreshing event pulse" : `${data?.length ?? 0} events live`} tone={isFetching ? "accent" : "mint"} />
                  {featured?.isRsvp ? <AIInsightChip label="Going" tone="mint" /> : null}
                </View>

                <View style={styles.heroCopy}>
                  <Text style={[styles.heroTitle, { color: palette.white, fontSize: typography.display.lg }]}>Community nights, family moments, and cultural scenes that feel alive.</Text>
                  <Text style={[styles.heroBody, { color: palette.mist }]}>
                    Events should feel less like a directory and more like a social invitation into Kurdish life around {city}.
                  </Text>
                </View>

                <View style={styles.heroMetrics}>
                  <MetricBubble value={String(data?.length ?? 0)} label="visible" />
                  <MetricBubble value={String(localCount)} label="in city" />
                  <MetricBubble value={String(savedEventIds.length)} label="saved" />
                </View>
              </LinearGradient>
            </ImageBackground>
          </GlassPanel>
        </RevealBlock>

        <RevealBlock delay={80}>
          <GlassPanel glow="default">
            <View style={styles.createHeader}>
              <Text style={[styles.createTitle, { color: colors.text }]}>Host something people want to be part of</Text>
              <Text style={[styles.createBody, { color: colors.muted }]}>Newroz nights, family gatherings, talks, and networking evenings all belong here.</Text>
            </View>
            <View style={styles.actionRow}>
              <ActionChip label="Start event" onPress={() => router.push("/create/event")} />
              <ActionChip label="Open Match" onPress={() => router.push("/people")} />
            </View>
          </GlassPanel>
        </RevealBlock>

        {featured ? (
          <RevealBlock delay={140}>
            <View style={styles.sectionBlock}>
              <SectionHeader eyebrow="Spotlight" title="One event worth opening first" detail="A bold cultural card, not a quiet list item." size="compact" />
              <EventCard
                event={featured}
                isSaved={savedEventIds.includes(featured.id)}
                variant="featured"
                statusBadges={getEventStatusBadges(featured, {
                  city,
                  country,
                  savedEventIds,
                  draftedEventIds,
                  featuredEventId: featured.id
                })}
                onSave={() => {
                  void handleToggleSavedEntry({ userId: "self", entityType: "event", entityId: featured.id });
                }}
                onPress={() => router.push({ pathname: "/event/[id]", params: { id: featured.id } })}
              />
            </View>
          </RevealBlock>
        ) : null}

        {nextEvents.length ? (
          <RevealBlock delay={190}>
            <GlassPanel glow="default">
              <View style={styles.miniListHeader}>
                <Text style={[styles.miniListTitle, { color: colors.text }]}>Coming next</Text>
                <Text style={[styles.miniListBody, { color: colors.muted }]}>A quick read on the next cultural wave.</Text>
              </View>
              <View style={styles.miniList}>
                {nextEvents.map((event) => (
                  <View key={event.id} style={[styles.miniListItem, { borderColor: colors.border }]}>
                    <View style={styles.miniListCopy}>
                      <Text style={[styles.miniListItemTitle, { color: colors.text }]}>{event.title}</Text>
                      <Text style={[styles.miniListItemBody, { color: colors.muted }]}>{event.city} - {event.dateLabel}</Text>
                    </View>
                    <AIInsightChip label={`${event.attendees} going`} tone="ice" />
                  </View>
                ))}
              </View>
            </GlassPanel>
          </RevealBlock>
        ) : null}

        <RevealBlock delay={240}>
          <SectionHeader eyebrow="All events" title="The full cultural stream" detail="Scroll the broader event mix below." size="compact" />
        </RevealBlock>

        {isLoading && !data?.length ? (
          <View style={styles.eventList}>
            <LoadingCard variant="event" />
            <LoadingCard variant="event" />
          </View>
        ) : null}

        {data?.length ? (
          <RevealBlock delay={280}>
            <View style={styles.eventList}>
              {data.slice(featured ? 1 : 0).map((event) => (
                <EventCard
                  key={event.id}
                  event={event}
                  isSaved={savedEventIds.includes(event.id)}
                  statusBadges={getEventStatusBadges(event, {
                    city,
                    country,
                    savedEventIds,
                    draftedEventIds,
                    featuredEventId: featured?.id
                  })}
                  onSave={() => {
                    void handleToggleSavedEntry({ userId: "self", entityType: "event", entityId: event.id });
                  }}
                  onPress={() => router.push({ pathname: "/event/[id]", params: { id: event.id } })}
                />
              ))}
            </View>
          </RevealBlock>
        ) : (
          <EmptyState
            title="No events yet"
            description="Add the first cultural moment for this area and make the city feel alive."
            actionLabel="Start event"
            onAction={() => router.push("/create/event")}
          />
        )}
      </ScrollView>
    </Screen>
  );
}

function MetricBubble({ value, label }: { value: string; label: string }) {
  const { palette } = useThemeV2();

  return (
    <View style={styles.metricBubble}>
      <Text style={[styles.metricValue, { color: palette.white }]}>{value}</Text>
      <Text style={[styles.metricLabel, { color: palette.mist }]}>{label}</Text>
    </View>
  );
}

function ActionChip({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useThemeV2();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.actionChip, { borderColor: colors.border }, pressed ? styles.actionChipPressed : null]}
    >
      <Text numberOfLines={1} style={[styles.actionChipLabel, { color: colors.text }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingBottom: 140,
    gap: 20
  },
  heroPanelContent: {
    padding: 0
  },
  heroImage: {
    minHeight: 340,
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
    maxWidth: 310
  },
  heroTitle: {
    fontWeight: "800",
    lineHeight: 40
  },
  heroBody: {
    fontSize: 14,
    lineHeight: 20
  },
  heroMetrics: {
    flexDirection: "row",
    gap: 12
  },
  metricBubble: {
    minWidth: 74,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)"
  },
  metricValue: {
    fontSize: 22,
    fontWeight: "800"
  },
  metricLabel: {
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase"
  },
  createHeader: {
    gap: 6
  },
  createTitle: {
    fontSize: 18,
    fontWeight: "800"
  },
  createBody: {
    fontSize: 13,
    lineHeight: 19
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  actionChip: {
    minHeight: 38,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden"
  },
  actionChipPressed: {
    opacity: 0.78
  },
  actionChipLabel: {
    includeFontPadding: false,
    fontSize: 12,
    fontWeight: "700"
  },
  sectionBlock: {
    gap: 12
  },
  miniListHeader: {
    gap: 4
  },
  miniListTitle: {
    fontSize: 16,
    fontWeight: "800"
  },
  miniListBody: {
    fontSize: 12,
    lineHeight: 18
  },
  miniList: {
    gap: 10
  },
  miniListItem: {
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10
  },
  miniListCopy: {
    flex: 1,
    gap: 3
  },
  miniListItemTitle: {
    fontSize: 15,
    fontWeight: "700"
  },
  miniListItemBody: {
    fontSize: 12,
    lineHeight: 17
  },
  eventList: {
    gap: 14
  }
});
