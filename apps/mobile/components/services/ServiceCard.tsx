import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { CardSurface } from "@/components/common/CardSurface";
import { useTheme } from "@/hooks/use-theme";
import type { ServiceItem, StatusBadge, StatusBadgeTone } from "@/types";

type ServiceCardProps = {
  service: ServiceItem;
  onPress?: () => void;
  isSaved?: boolean;
  onSave?: () => void;
  statusBadges?: StatusBadge[];
};

export const ServiceCard = memo(function ServiceCard({
  service,
  onPress,
  isSaved = false,
  onSave,
  statusBadges = []
}: ServiceCardProps) {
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

  return (
    <CardSurface backgroundColor={colors.card} borderColor={colors.border} onPress={hasInlineActions ? undefined : onPress} gap={10}>
      <View style={styles.header}>
        <Text style={[styles.name, { color: colors.text }]}>{service.name}</Text>
        {service.verified ? <BadgeLabel label="Verified" textColor={colors.accent} /> : null}
      </View>
      {statusBadges.length ? (
        <View style={styles.badgeRow}>
          {statusBadges.map((badge) => (
            <BadgeLabel key={`${service.id}-${badge.label}`} label={badge.label} {...getBadgeColors(badge.tone)} />
          ))}
        </View>
      ) : null}
      <Text style={[styles.description, { color: colors.muted }]} numberOfLines={3}>
        {service.description}
      </Text>
      <Text style={[styles.meta, { color: colors.text }]}>
        {service.category} - {service.city}, {service.country}
      </Text>
      <Text style={[styles.meta, { color: colors.muted }]}>
        {service.rating.toFixed(1)} rating from {service.reviews} reviews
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
    </CardSurface>
  );
});

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12
  },
  badgeRow: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap"
  },
  name: {
    flex: 1,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: "700"
  },
  description: {
    fontSize: 15,
    lineHeight: 22
  },
  meta: {
    fontSize: 13,
    fontWeight: "600"
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 2
  }
});
