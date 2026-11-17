import { Ionicons } from "@expo/vector-icons";
import { Image, StyleSheet, Text, View } from "react-native";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { useThemeV2 } from "@/hooks/use-theme-v2";
import { useAppStore } from "@/store/app-store";
import type { UserProfile } from "@/types";

export function ProfileHeader({ profile }: { profile: UserProfile }) {
  const { colors, palette, typography } = useThemeV2();
  const privacySettings = useAppStore((state) => state.privacySettings);
  const visibleLanguages = privacySettings.showLanguages ? profile.languages : [];
  const languageLabel = visibleLanguages.slice(0, 2).join(", ");
  const interestLabel = profile.interests.slice(0, 2).map((item) => item.label).join(", ");
  const metaLabel = privacySettings.showCity ? `${profile.city} · ${profile.origin}` : profile.origin;

  return (
    <GlassPanel glow="match" contentStyle={styles.card}>
      <View style={styles.topRow}>
        <View style={[styles.avatarWrap, { backgroundColor: "rgba(255,255,255,0.06)", borderColor: colors.border }]}>
          <Image source={{ uri: profile.avatar }} style={styles.avatar} />
        </View>
        <View style={styles.identityBlock}>
          <Text style={[styles.kicker, { color: palette.aurora }]}>KurdLove identity</Text>
          <View style={styles.nameRow}>
            <Text style={[styles.name, { color: colors.text, fontSize: typography.display.md }]}>{profile.name}</Text>
            {profile.verified ? <Ionicons name="checkmark-circle" size={18} color={palette.coral} /> : null}
          </View>
          <Text style={[styles.meta, { color: colors.muted }]}>{metaLabel}</Text>
          <AIInsightChip
            label={privacySettings.publicProfile ? "Profile visible to your community" : "Private profile mode"}
            tone={privacySettings.publicProfile ? "ice" : "accent"}
          />
          <BadgeLabel
            label={privacySettings.publicProfile ? (profile.verified ? "Verified profile" : "Community profile") : "Private profile"}
            textColor={palette.white}
            backgroundColor="rgba(255,255,255,0.08)"
            borderColor="rgba(255,255,255,0.1)"
          />
          <View style={styles.summaryRow}>
            {privacySettings.showLanguages && languageLabel ? (
              <View style={[styles.summaryChip, { backgroundColor: "rgba(255,255,255,0.06)", borderColor: colors.border }]}>
                <Text style={[styles.summaryText, { color: colors.text }]}>{languageLabel}</Text>
              </View>
            ) : null}
            <View style={[styles.summaryChip, { backgroundColor: "rgba(255,255,255,0.06)", borderColor: colors.border }]}>
              <Text style={[styles.summaryText, { color: colors.text }]}>{interestLabel}</Text>
            </View>
          </View>
        </View>
      </View>

      <Text style={[styles.bio, { color: colors.text }]}>{profile.bio}</Text>

      <View style={styles.tags}>
        {visibleLanguages.concat(profile.interests.map((item) => item.label as never)).map((tag) => (
          <View key={String(tag)} style={[styles.tag, { backgroundColor: "rgba(255,255,255,0.05)", borderColor: colors.border }]}>
            <Text style={[styles.tagText, { color: colors.muted }]}>{String(tag)}</Text>
          </View>
        ))}
      </View>
    </GlassPanel>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 14
  },
  topRow: {
    flexDirection: "row",
    gap: 16,
    alignItems: "center"
  },
  avatarWrap: {
    width: 122,
    height: 122,
    borderRadius: 61,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center"
  },
  avatar: {
    width: 110,
    height: 110,
    borderRadius: 55
  },
  identityBlock: {
    flex: 1,
    gap: 8
  },
  kicker: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase"
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap"
  },
  name: {
    fontWeight: "700"
  },
  meta: {
    fontSize: 14
  },
  summaryRow: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap"
  },
  summaryChip: {
    minHeight: 30,
    borderRadius: 999,
    justifyContent: "center",
    paddingHorizontal: 12,
    borderWidth: 1
  },
  summaryText: {
    fontSize: 12,
    fontWeight: "700"
  },
  bio: {
    textAlign: "left",
    lineHeight: 22
  },
  tags: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap",
    justifyContent: "flex-start"
  },
  tag: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6
  },
  tagText: {
    fontSize: 12,
    fontWeight: "600"
  }
});
