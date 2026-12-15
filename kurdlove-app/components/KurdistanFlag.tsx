import React from "react";
import { Platform, StyleSheet, View } from "react-native";
import Svg, { Polygon, Rect } from "react-native-svg";
import { KurdLoveFlag } from "@/constants/brand";

// 3:2 flag with three equal horizontal bands and a centered, upright 21-ray sun.
// Keep the existing brand palette; flag geometry must not follow text direction.
const SUN_POINTS = Array.from({ length: 42 }, (_, index) => {
  const angle = -Math.PI / 2 + index * Math.PI / 21;
  const radius = index % 2 === 0 ? 6 : 3;
  return `${(18 + Math.cos(angle) * radius).toFixed(3)},${(12 + Math.sin(angle) * radius).toFixed(3)}`;
}).join(" ");

export default function KurdistanFlag() {
  return (
    <View style={styles.flag} pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={36} height={24} viewBox="0 0 36 24" accessible={Platform.OS === "web" ? undefined : false} aria-hidden>
        <Rect width={36} height={8} fill={KurdLoveFlag.red} />
        <Rect y={8} width={36} height={8} fill={KurdLoveFlag.white} />
        <Rect y={16} width={36} height={8} fill={KurdLoveFlag.green} />
        <Polygon points={SUN_POINTS} fill={KurdLoveFlag.sun} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  flag: { width: 36, height: 24, flexShrink: 0 },
});
