import { memo } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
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
  onOpenProvider?: () => void;
  statusBadges?: StatusBadge[];
};

function formatListingStatus(status?: ServiceItem["listingStatus"]) {
  if (status === "pending_payment") return "Payment pending";
  if (status === "active_preview") return "Preview listing";
  return undefined;
}

export const ServiceCard = memo(function ServiceCard({
  service,
  onPress,
  isSaved = false,
  onSave,
  onOpenProvider,
  statusBadges = []
}: ServiceCardProps) {
  const { colors } = useTheme();
  const hasInlineActions = Boolean(onPress || onSave || onOpenProvider);
  const listingStatusLabel = formatListingStatus(service.listingStatus);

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
    <CardSurface backgroundColor={colors.card} borderColor={colors.border} onPress={hasInlineActions ? undefined : onPress} accessibilityLabel={`Open service ${service.name}`} gap={10} overflowHidden>
      {service.coverImage ? <Image source={{ uri: service.coverImage }} style={styles.coverImage} /> : null}
      <View style={styles.header}>
        <View style={styles.titleRow}>
          {service.profileImage ? <Image source={{ uri: service.profileImage }} style={styles.logoImage} /> : null}
          <Text style={[styles.name, { color: colors.text }]}>{service.name}</Text>
        </View>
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
      {service.priceIndication ? (
        <Text style={[styles.price, { color: colors.accent }]}>{service.priceIndication}</Text>
      ) : null}
      {service.listingPeriod ? (
        <Text style={[styles.meta, { color: colors.muted }]}>Listing period: {service.listingPeriod === "day" ? "daily" : service.listingPeriod === "week" ? "weekly" : service.listingPeriod === "month" ? "monthly" : "yearly"}</Text>
      ) : null}
      {listingStatusLabel ? (
        <Text style={[styles.meta, { color: service.listingStatus === "pending_payment" ? colors.accent : colors.muted }]}>{listingStatusLabel}</Text>
      ) : null}
      {service.subcategories?.length ? (
        <Text style={[styles.meta, { color: colors.muted }]} numberOfLines={1}>
          {service.subcategories.slice(0, 3).join(" - ")}
        </Text>
      ) : null}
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
          {onOpenProvider ? (
            <ActionPillButton
              label="Provider"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              minHeight={38}
              fontSize={13}
              fullWidth={false}
              onPress={(pressEvent) => {
                pressEvent.stopPropagation();
                onOpenProvider();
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
    gap: 12,
    paddingHorizontal: 0
  },
  coverImage: {
    width: "100%",
    height: 150,
    borderRadius: 16,
    marginBottom: 4
  },
  titleRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10
  },
  logoImage: {
    width: 42,
    height: 42,
    borderRadius: 14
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
  price: {
    fontSize: 14,
    fontWeight: "800"
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 2
  }
});
