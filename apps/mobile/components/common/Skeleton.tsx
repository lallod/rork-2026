import { StyleSheet, View, type ViewStyle } from "react-native";
import { radius } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

type SkeletonProps = {
  width?: number | `${number}%`;
  height?: number;
  radiusValue?: number;
  style?: ViewStyle;
};

export function Skeleton({ width = "100%", height = 16, radiusValue = radius.md, style }: SkeletonProps) {
  const { colors } = useTheme();

  return <View style={[styles.base, { width, height, borderRadius: radiusValue, backgroundColor: colors.border }, style]} />;
}

const styles = StyleSheet.create({
  base: {
    overflow: "hidden"
  }
});
