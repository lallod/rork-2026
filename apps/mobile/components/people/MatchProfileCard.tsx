import { ImageBackground, Pressable, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { useThemeV2 } from "@/hooks/use-theme-v2";
import type { PersonCard as PersonCardType, StatusBadge } from "@/types";

type MatchProfileCardProps = {
  person: PersonCardType;
  compatibility: number;
  insight: string;
  isFollowed?: boolean;
  isConnected?: boolean;
  isSaved?: boolean;
  statusBadges?: StatusBadge[];
  onPress?: () => void;
};

export function MatchProfileCard({
  person,
  compatibility,
  insight,
  isFollowed = false,
  isConnected = false,
  isSaved = false,
  statusBadges = [],
  onPress
}: MatchProfileCardProps) {
  const { palette, radius, typography } = useThemeV2();

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${person.profile.name} profile`} onPress={onPress} style={({ pressed }) => [styles.wrap, pressed ? styles.pressed : null]}>
      <GlassPanel glow="match" style={styles.panel} contentStyle={styles.panelContent}>
        <ImageBackground source={{ uri: person.profile.avatar }} style={styles.heroImage} imageStyle={{ borderRadius: radius.lg }}>
          <LinearGradient colors={["rgba(5,5,12,0.05)", "rgba(7,7,15,0.72)", "rgba(6,6,14,0.96)"]} style={styles.heroOverlay}>
            <View style={styles.topRow}>
              <BadgeLabel
                label={`${compatibility}% match`}
                textColor={palette.white}
                backgroundColor="rgba(255,107,122,0.22)"
                borderColor="rgba(255,255,255,0.14)"
              />
              {isConnected ? (
                <BadgeLabel
                  label="Connected"
                  textColor={palette.ink}
                  backgroundColor={palette.mint}
                />
              ) : isFollowed ? (
                <BadgeLabel
                  label="Liked"
                  textColor={palette.ink}
                  backgroundColor={palette.ice}
                />
              ) : null}
            </View>

            <View style={styles.bottomCopy}>
              <AIInsightChip label={insight} tone="ice" />
              <View style={styles.nameRow}>
                <Text style={[styles.name, { color: palette.white, fontSize: typography.display.md }]}>{person.profile.name}</Text>
                {person.profile.age ? <Text style={[styles.age, { color: palette.white }]}>{person.profile.age}</Text> : null}
              </View>
              <Text style={[styles.meta, { color: palette.mist }]}>
                {person.profile.city}, {person.profile.country} · {person.distanceLabel}
              </Text>
              <Text style={[styles.bio, { color: palette.white }]} numberOfLines={3}>
                {person.profile.bio}
              </Text>
              <View style={styles.badgeRow}>
                <BadgeLabel label={person.sharedReason} textColor={palette.white} backgroundColor="rgba(255,255,255,0.08)" borderColor="rgba(255,255,255,0.08)" />
                {person.profile.languages.slice(0, 2).map((language) => (
                  <BadgeLabel
                    key={`${person.id}-${language}`}
                    label={language}
                    textColor={palette.white}
                    backgroundColor="rgba(255,255,255,0.06)"
                    borderColor="rgba(255,255,255,0.08)"
                  />
                ))}
                {isSaved ? (
                  <BadgeLabel label="Saved" textColor={palette.ink} backgroundColor={palette.lime} />
                ) : null}
                {statusBadges.slice(0, 2).map((badge) => (
                  <BadgeLabel
                    key={`${person.id}-${badge.label}`}
                    label={badge.label}
                    textColor={palette.white}
                    backgroundColor="rgba(255,255,255,0.06)"
                    borderColor="rgba(255,255,255,0.08)"
                  />
                ))}
              </View>
            </View>
          </LinearGradient>
        </ImageBackground>
      </GlassPanel>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: "100%"
  },
  pressed: {
    opacity: 0.9
  },
  panel: {
    width: "100%"
  },
  panelContent: {
    padding: 0
  },
  heroImage: {
    width: "100%",
    minHeight: 520,
    justifyContent: "flex-end"
  },
  heroOverlay: {
    flex: 1,
    borderRadius: 28,
    padding: 18,
    justifyContent: "space-between"
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10
  },
  bottomCopy: {
    gap: 10
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 10
  },
  name: {
    fontWeight: "800",
    lineHeight: 38
  },
  age: {
    fontSize: 22,
    fontWeight: "700",
    marginBottom: 4
  },
  meta: {
    fontSize: 13,
    lineHeight: 18
  },
  bio: {
    fontSize: 15,
    lineHeight: 22
  },
  badgeRow: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap"
  }
});
