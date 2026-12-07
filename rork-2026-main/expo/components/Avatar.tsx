import React from "react";
import { StyleProp, StyleSheet, TextStyle, View, ViewStyle } from "react-native";
import type { ImageProps } from "expo-image";
import { LocalizedText as Text } from "@/components/LocalizedText";
import LocalEventCoverPreview from "@/components/LocalEventCoverPreview";
import { useTheme } from "@/contexts/ThemeContext";

type AvatarProps = {
  uri?: string | null;
  name?: string | null;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  backgroundColor?: string;
  textColor?: string;
  transition?: number;
  blurRadius?: number;
  cachePolicy?: ImageProps["cachePolicy"];
};

export function getAvatarInitials(name?: string | null) {
  const parts = name?.trim().split(/\s+/).filter(Boolean) ?? [];
  const initials = parts.slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");
  return initials || "?";
}

export default function Avatar({ uri, name, style, textStyle, backgroundColor, textColor, transition, blurRadius, cachePolicy }: AvatarProps) {
  const { colors } = useTheme();
  const trimmedUri = uri?.trim();

  if (trimmedUri) {
    return <LocalEventCoverPreview uri={trimmedUri} style={style as never} transition={transition} blurRadius={blurRadius} cachePolicy={cachePolicy} />;
  }

  const flattenedStyle = StyleSheet.flatten(style) ?? {};
  const width = typeof flattenedStyle.width === "number" ? flattenedStyle.width : 40;
  const height = typeof flattenedStyle.height === "number" ? flattenedStyle.height : width;
  const fontSize = Math.max(10, Math.round(Math.min(width, height) * 0.36));

  return (
    <View style={[style, styles.fallback, { backgroundColor: backgroundColor ?? colors.secondary }]}>
      <Text style={[styles.initials, { color: textColor ?? colors.primary, fontSize }, textStyle]} numberOfLines={1}>
        {getAvatarInitials(name)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
  initials: { fontWeight: "900" as const }
});
