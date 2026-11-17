import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useThemeV2 } from "@/hooks/use-theme-v2";

type AIInsightChipProps = {
  label: string;
  tone?: "accent" | "ice" | "mint";
};

export function AIInsightChip({ label, tone = "accent" }: AIInsightChipProps) {
  const { colors, palette, radius } = useThemeV2();

  const chipColor = tone === "ice" ? palette.ice : tone === "mint" ? palette.mint : palette.coral;

  return (
    <View
      style={[
        styles.chip,
        {
          borderRadius: radius.pill,
          borderColor: "rgba(255,255,255,0.12)",
          backgroundColor: "rgba(255,255,255,0.06)"
        }
      ]}
    >
      <Ionicons name="sparkles" size={13} color={chipColor} />
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 34,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "flex-start"
  },
  label: {
    fontSize: 12,
    fontWeight: "700"
  }
});
