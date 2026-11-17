import { memo } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { CardSurface } from "@/components/common/CardSurface";
import { useTheme } from "@/hooks/use-theme";
import type { PersonCard as PersonCardType, StatusBadge, StatusBadgeTone } from "@/types";

type PersonCardProps = {
  person: PersonCardType;
  isFollowed?: boolean;
  isConnected?: boolean;
  isSaved?: boolean;
  onPress?: () => void;
  onFollow?: () => void;
  onConnect?: () => void;
  onSave?: () => void;
  statusBadges?: StatusBadge[];
};

export const PersonCard = memo(function PersonCard({
  person,
  isFollowed = false,
  isConnected = false,
  isSaved = false,
  onPress,
  onFollow,
  onConnect,
  onSave,
  statusBadges = []
}: PersonCardProps) {
  const { colors } = useTheme();
  const hasInlineActions = Boolean(onPress || onFollow || onConnect || onSave);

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
    <CardSurface backgroundColor={colors.card} borderColor={colors.border} onPress={hasInlineActions ? undefined : onPress} accessibilityLabel={`Open ${person.profile.name} profile`} direction="row" gap={14}>
      <Image source={{ uri: person.profile.avatar }} style={styles.avatar} />
      <View style={styles.copy}>
        <Text style={[styles.name, { color: colors.text }]}>{person.profile.name}</Text>
        <Text style={[styles.meta, { color: colors.muted }]}>
          {person.profile.city}, {person.profile.country}
        </Text>
        {statusBadges.length ? (
          <View style={styles.badgeRow}>
            {statusBadges.map((badge) => (
              <BadgeLabel key={`${person.id}-${badge.label}`} label={badge.label} {...getBadgeColors(badge.tone)} />
            ))}
          </View>
        ) : null}
        <Text style={[styles.body, { color: colors.text }]} numberOfLines={3}>
          {person.profile.bio}
        </Text>
        <Text style={[styles.reason, { color: colors.accent }]}>{person.sharedReason}</Text>
        <Text style={[styles.meta, { color: colors.text }]}>
          {person.distanceLabel} - {person.profile.languages.join(", ")}
        </Text>
        <View style={styles.actionRow}>
          {onPress ? (
            <ActionPillButton
              label="Profile"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              minHeight={38}
              fontSize={13}
              fullWidth={false}
              onPress={(event) => {
                event.stopPropagation();
                onPress();
              }}
            />
          ) : null}
          {onConnect ? (
            <ActionPillButton
              label={isConnected ? "Connected" : "Connect"}
              backgroundColor={colors.accent}
              textColor="#FFFFFF"
              minHeight={38}
              fontSize={13}
              fullWidth={false}
              onPress={(event) => {
                event.stopPropagation();
                onConnect();
              }}
            />
          ) : null}
          {onFollow ? (
            <ActionPillButton
              label={isFollowed ? "Following" : "Follow"}
              backgroundColor={colors.background}
              textColor={isFollowed ? colors.accent : colors.text}
              borderColor={colors.border}
              minHeight={38}
              fontSize={13}
              fullWidth={false}
              onPress={(event) => {
                event.stopPropagation();
                onFollow();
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
              onPress={(event) => {
                event.stopPropagation();
                onSave();
              }}
            />
          ) : null}
        </View>
      </View>
    </CardSurface>
  );
});

const styles = StyleSheet.create({
  avatar: {
    width: 74,
    height: 74,
    borderRadius: 24
  },
  copy: {
    flex: 1,
    gap: 6
  },
  badgeRow: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap"
  },
  name: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: "700"
  },
  meta: {
    fontSize: 13,
    lineHeight: 18
  },
  body: {
    fontSize: 14,
    lineHeight: 20
  },
  reason: {
    fontSize: 13,
    fontWeight: "700"
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 4
  }
});
