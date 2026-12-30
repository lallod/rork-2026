import React from "react";
import { View, StyleSheet } from "react-native";
import { LocalizedText as Text } from "@/components/LocalizedText";
import BrandMark from "@/components/BrandMark";
import { KurdLoveBrand } from "@/constants/brand";

export default function AppBrandBadge({ compact = false, markOnly = false }: { compact?: boolean; markOnly?: boolean }) {
  return (
    <View accessible={markOnly || undefined} accessibilityLabel={markOnly ? "KurdLove" : undefined} style={[styles.logoBadge, compact && styles.compactBadge, markOnly && styles.markBadge]}>
      {(!compact || markOnly) && <View style={styles.sunBadge}>
        <BrandMark size={22} sun={KurdLoveBrand.sun} heart={KurdLoveBrand.surface} />
      </View>}
      {!markOnly && <Text style={styles.logoBadgeText}>KurdLove</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  markBadge: { width: 40, height: 40, paddingHorizontal: 5, gap: 0, flexShrink: 0 },
  compactBadge: { paddingHorizontal: 10, gap: 0 },
  logoBadge: {
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 19,
    paddingLeft: 5,
    paddingRight: 10,
    paddingVertical: 5,
    backgroundColor: KurdLoveBrand.surface,
    borderWidth: 1,
    borderColor: KurdLoveBrand.line,
  },
  sunBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: KurdLoveBrand.greenDeep,
  },
  logoBadgeText: {
    color: KurdLoveBrand.ink,
    fontSize: 13,
    fontWeight: "700" as const,
    letterSpacing: 0,
  },
});
