import { router } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { DetailActionBar } from "@/components/common/DetailActionBar";
import { EmptyState } from "@/components/common/EmptyState";
import { DetailHeroCard } from "@/components/common/DetailHeroCard";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { LoadingCard } from "@/components/common/LoadingCard";
import { RevealBlock } from "@/components/common/RevealBlock";
import { Screen } from "@/components/common/Screen";
import { useEventDetail } from "@/hooks/use-event-detail";
import { useTheme } from "@/hooks/use-theme";

export default function EventDetailScreen() {
  const { colors } = useTheme();
  const { event, eventBadges, eventQuery, isSaved, reportEvent, toggleRsvpEvent, toggleSaveEvent } = useEventDetail();

  if (!event && eventQuery.isLoading) {
    return (
      <Screen title="Event" subtitle="Community gathering">
        <View style={styles.content}>
          <LoadingCard variant="event" />
        </View>
      </Screen>
    );
  }

  if (!event) {
    return (
      <Screen title="Event" subtitle="Community gathering">
        <View style={styles.emptyWrap}>
          <EmptyState
            title="Event not found"
            description="This event may no longer be available."
            actionLabel="Go to Events"
            onAction={() => {
              router.replace("/events");
            }}
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen title="Event" subtitle={`${event.city}, ${event.country}`}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <RevealBlock delay={40}>
          <DetailHeroCard
            backgroundColor={colors.card}
            borderColor={colors.border}
            imageUri={event.coverImage}
            eyebrow={event.category}
            eyebrowColor={colors.accent}
            title={event.title}
            titleColor={colors.text}
            body={event.description}
            bodyColor={colors.muted}
            meta={`${event.dateLabel}${event.timeLabel ? ` at ${event.timeLabel}` : ""} - ${event.attendees} attending${event.isRsvp ? " - You're going" : ""}`}
            metaColor={colors.text}
            imageOverlay={
              <View style={[styles.dateBadge, { backgroundColor: colors.background }]}>
                <Text style={[styles.day, { color: colors.accent }]}>{event.dayLabel}</Text>
                <Text style={[styles.month, { color: colors.accent }]}>{event.monthLabel}</Text>
              </View>
            }
          />
        </RevealBlock>

        <RevealBlock delay={110}>
          <DetailSectionCard
            backgroundColor={colors.card}
            borderColor={colors.border}
            title="Why this event matters"
            titleColor={colors.text}
            description="Events are one of the clearest reasons people return to KurdLove. This screen is tuned to feel local, warm, and easy to act on."
            descriptionColor={colors.muted}
          >
            <View style={styles.badgeRow}>
              {eventBadges.map((badge) => (
                <BadgeLabel
                  key={`${event.id}-${badge.label}`}
                  label={badge.label}
                  textColor={badge.tone === "success" ? colors.accentAlt : badge.tone === "neutral" ? colors.text : colors.accent}
                  backgroundColor={colors.background}
                  borderColor={colors.border}
                />
              ))}
            </View>
          </DetailSectionCard>
        </RevealBlock>

        <RevealBlock delay={170}>
          <DetailActionBar
            items={[
              {
                id: "rsvp-event",
                label: event.isRsvp ? "You're Going" : "Going",
                tone: event.isRsvp ? "secondary" : "primary",
                onPress: toggleRsvpEvent
              },
              {
                id: "save-event",
                label: isSaved ? "Unsave" : "Save Event",
                onPress: toggleSaveEvent
              },
              {
                id: "report-event",
                label: "Report",
                onPress: reportEvent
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
  dateBadge: {
    position: "absolute",
    top: 14,
    left: 14,
    width: 60,
    borderRadius: 18,
    alignItems: "center",
    paddingVertical: 8
  },
  day: {
    fontSize: 20,
    fontWeight: "800"
  },
  month: {
    fontSize: 12,
    fontWeight: "800"
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8
  }
});
