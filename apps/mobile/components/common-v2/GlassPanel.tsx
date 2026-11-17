import type { PropsWithChildren, ReactNode } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { BlurView } from "expo-blur";
import { useThemeV2 } from "@/hooks/use-theme-v2";

type GlassPanelProps = PropsWithChildren<{
  header?: ReactNode;
  footer?: ReactNode;
  style?: ViewStyle;
  contentStyle?: ViewStyle;
  glow?: "default" | "match" | "forum" | "event";
}>;

export function GlassPanel({ children, header, footer, style, contentStyle, glow = "default" }: GlassPanelProps) {
  const { colors, gradients, radius, shadows } = useThemeV2();

  const glowColors =
    glow === "match"
      ? gradients.matchGlow
      : glow === "forum"
        ? gradients.forumGlow
        : glow === "event"
          ? gradients.eventGlow
          : gradients.heroGlow;

  return (
    <LinearGradient colors={glowColors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.shell, shadows.soft, style]}>
      <BlurView
        intensity={28}
        tint="dark"
        style={[
          styles.panel,
          {
            backgroundColor: colors.panel,
            borderColor: colors.border,
            borderRadius: radius.lg
          }
        ]}
      >
        <View style={[styles.content, contentStyle]}>
          {header}
          {children}
          {footer}
        </View>
      </BlurView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  shell: {
    borderRadius: 30,
    padding: 1
  },
  panel: {
    borderWidth: 1,
    overflow: "hidden"
  },
  content: {
    gap: 12,
    padding: 18
  }
});
