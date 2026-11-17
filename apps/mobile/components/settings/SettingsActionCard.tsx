import { Pressable, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { BlurView } from "expo-blur";
import { useThemeV2 } from "@/hooks/use-theme-v2";

type SettingsActionCardProps = {
  title: string;
  body: string;
  onPress: () => void;
  backgroundColor: string;
  borderColor: string;
  titleColor: string;
  bodyColor: string;
  disabled?: boolean;
  busy?: boolean;
  active?: boolean;
  activeColor?: string;
  metaLabel?: string;
};

export function SettingsActionCard({
  title,
  body,
  onPress,
  backgroundColor,
  borderColor,
  titleColor,
  bodyColor,
  disabled = false,
  busy = false,
  active = false,
  activeColor = "#FF8A00",
  metaLabel = "Open"
}: SettingsActionCardProps) {
  const { colors, gradients, radius, typography } = useThemeV2();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled, busy, selected: active }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.shell,
        {
          opacity: disabled || pressed ? 0.72 : 1
        }
      ]}
    >
      <LinearGradient
        colors={active ? gradients.matchGlow : gradients.panelGlow}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.gradient, { borderRadius: radius.md }]}
      >
        <BlurView
          intensity={28}
          tint="dark"
          style={[
            styles.card,
            {
              backgroundColor: active ? colors.panelStrong : backgroundColor,
              borderColor: active ? activeColor : borderColor,
              borderRadius: radius.md
            }
          ]}
        >
          <View style={styles.headerRow}>
            <Text style={[styles.title, { color: titleColor, fontSize: typography.title.sm }]}>{title}</Text>
            {active ? (
              <View style={[styles.activeBadge, { backgroundColor: activeColor }]}>
                <Text style={styles.activeBadgeText}>Active</Text>
              </View>
            ) : metaLabel ? (
              <Text style={[styles.meta, { color: colors.accentAlt }]}>{metaLabel}</Text>
            ) : null}
          </View>
          <Text style={[styles.body, { color: bodyColor }]}>{body}</Text>
        </BlurView>
      </LinearGradient>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  shell: {
    borderRadius: 20
  },
  gradient: {
    padding: 1
  },
  card: {
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 8,
    overflow: "hidden"
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10
  },
  title: {
    fontWeight: "800",
    flex: 1
  },
  body: {
    fontSize: 13,
    lineHeight: 18
  },
  meta: {
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.8
  },
  activeBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6
  },
  activeBadgeText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.6
  }
});
