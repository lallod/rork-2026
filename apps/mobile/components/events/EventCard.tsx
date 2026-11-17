import { memo } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { CardSurface } from "@/components/common/CardSurface";
import { useTheme } from "@/hooks/use-theme";
import type { EventItem, StatusBadge, StatusBadgeTone } from "@/types";

type EventCardProps = {
  event: EventItem;
  variant?: "featured" | "compact";
  onPress?: () => void;
  isSaved?: boolean;
  onSave?: () => void;
  statusBadges?: StatusBadge[];
};

export const EventCard = memo(function EventCard({
  event,
  variant = "compact",
  onPress,
  isSaved = false,
  onSave,
  statusBadges = []
}: EventCardProps) {
  const { colors } = useTheme();
  const hasInlineActions = Boolean(onPress || onSave);

  function getBadgeColors(tone?: StatusBadgeTone) {
    if (tone === "success") {
      return { textColor: colors.accentAlt, backgroundColor: colors.background, borderColor: colors.border };
    }
    if (tone === "neutral") {
      return { textColor: colors.text, backgroundColor: colors.background, borderColor: colors.border };
    }
    return { textColor: colors.accent, backgroundColor: colors.background, borderColor: colors.border };
  }

  if (variant === "featured") {
    return (
      <CardSurface backgroundColor={colors.card} borderColor={colors.border} onPress={hasInlineActions ? undefined : onPress} accessibilityLabel={`Open event ${event.title}`} padding={0} gap={0} overflowHidden>
        <Image source={{ uri: event.coverImage }} style={styles.featuredImage} />
        <View style={[styles.dateBadge, { backgroundColor: colors.background }]}>
          <Text style={[styles.dayLabel, { color: colors.accent }]}>{event.dayLabel}</Text>
          <Text style={[styles.monthLabel, { color: colors.accent }]}>{event.monthLabel}</Text>
        </View>
        <View style={styles.featuredCopy}>
          {statusBadges.length ? (
            <View style={styles.badgeRow}>
              {statusBadges.map((badge) => (
                <BadgeLabel key={`${event.id}-${badge.label}`} label={badge.label} {...getBadgeColors(badge.tone)} />
              ))}
            </View>
          ) : null}
          <Text style={[styles.featuredTitle, { color: colors.text }]}>{event.title}</Text>
          <Text style={[styles.featuredBody, { color: colors.muted }]} numberOfLines={3}>
            {event.description}
          </Text>
          <Text style={[styles.featuredMeta, { color: colors.text }]}>
            {event.dateLabel}{event.timeLabel ? ` at ${event.timeLabel}` : ""} - {event.city}, {event.country} - {event.attendees} attending
          </Text>
          {onPress || onSave ? (
            <View style={styles.actionRow}>
              {onPress ? (
                <ActionPillButton
                  label="Open"
                  backgroundColor={colors.accent}
                  textColor="#FFFFFF"
                  minHeight={38}
                  fontSize={13}
                  fullWidth={false}
                  onPress={(pressEvent) => {
                    pressEvent.stopPropagation();
                    onPress();
                  }}
                />
              ) : null}
              {onSave ? (
                <ActionPillButton
                  label={isSaved ? "Saved" : "Save"}
                  backgroundColor={colors.background}
                  textColor={isSaved ? colors.accent : colors.text}
                  borderColor={colors.border}
                  minHeight={38}
                  fontSize={13}
                  fullWidth={false}
                  onPress={(pressEvent) => {
                    pressEvent.stopPropagation();
                    onSave();
                  }}
                />
              ) : null}
            </View>
          ) : null}
        </View>
      </CardSurface>
    );
  }

  return (
    <CardSurface backgroundColor={colors.card} borderColor={colors.border} onPress={hasInlineActions ? undefined : onPress} accessibilityLabel={`Open event ${event.title}`} padding={0} gap={0} overflowHidden>
      <Image source={{ uri: event.coverImage }} style={styles.compactImage} />
      <View style={styles.compactCopy}>
        {statusBadges.length ? (
          <View style={styles.badgeRow}>
            {statusBadges.map((badge) => (
              <BadgeLabel key={`${event.id}-${badge.label}`} label={badge.label} {...getBadgeColors(badge.tone)} />
            ))}
          </View>
        ) : null}
        <Text style={[styles.compactTitle, { color: colors.text }]}>{event.title}</Text>
        <Text style={[styles.compactBody, { color: colors.muted }]} numberOfLines={2}>
          {event.description}
        </Text>
        <Text style={[styles.featuredMeta, { color: colors.text }]}>
          {event.dateLabel}{event.timeLabel ? ` at ${event.timeLabel}` : ""} - {event.city}
        </Text>
        {onPress || onSave ? (
          <View style={styles.actionRow}>
            {onPress ? (
              <ActionPillButton
                label="Open"
                backgroundColor={colors.accent}
                textColor="#FFFFFF"
                minHeight={38}
                fontSize={13}
                fullWidth={false}
                onPress={(pressEvent) => {
                  pressEvent.stopPropagation();
                  onPress();
                }}
              />
            ) : null}
            {onSave ? (
              <ActionPillButton
                label={isSaved ? "Saved" : "Save"}
                backgroundColor={colors.background}
                textColor={isSaved ? colors.accent : colors.text}
                borderColor={colors.border}
                minHeight={38}
                fontSize={13}
                fullWidth={false}
                onPress={(pressEvent) => {
                  pressEvent.stopPropagation();
                  onSave();
                }}
              />
            ) : null}
          </View>
        ) : null}
      </View>
    </CardSurface>
  );
});

const styles = StyleSheet.create({
  featuredImage: {
    width: "100%",
    height: 240
  },
  dateBadge: {
    position: "absolute",
    top: 14,
    left: 14,
    width: 58,
    borderRadius: 18,
    alignItems: "center",
    paddingVertical: 8
  },
  dayLabel: {
    fontSize: 20,
    fontWeight: "800"
  },
  monthLabel: {
    fontSize: 12,
    fontWeight: "800"
  },
  featuredCopy: {
    padding: 18,
    gap: 8
  },
  badgeRow: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap"
  },
  featuredTitle: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "700"
  },
  featuredBody: {
    fontSize: 15,
    lineHeight: 22
  },
  featuredMeta: {
    fontSize: 13,
    fontWeight: "700"
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 2
  },
  compactImage: {
    width: "100%",
    height: 160
  },
  compactCopy: {
    padding: 16,
    gap: 8
  },
  compactTitle: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: "700"
  },
  compactBody: {
    fontSize: 14,
    lineHeight: 20
  }
});
