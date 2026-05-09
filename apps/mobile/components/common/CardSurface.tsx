import type { ReactNode } from "react";
import { Pressable, StyleSheet, View, type ViewStyle } from "react-native";
import { radius } from "@/constants/theme";

type CardSurfaceProps = {
  backgroundColor: string;
  borderColor: string;
  children: ReactNode;
  onPress?: () => void;
  padding?: number;
  gap?: number;
  overflowHidden?: boolean;
  direction?: "column" | "row";
  style?: ViewStyle;
};

export function CardSurface({
  backgroundColor,
  borderColor,
  children,
  onPress,
  padding = 18,
  gap = 12,
  overflowHidden = false,
  direction = "column",
  style: customStyle
}: CardSurfaceProps) {
  const surfaceStyle: ViewStyle = {
    backgroundColor,
    borderColor,
    padding,
    gap,
    overflow: overflowHidden ? "hidden" : "visible",
    flexDirection: direction
  };
  const style = [styles.base, surfaceStyle, customStyle];

  if (onPress) {
    return (
      <Pressable style={style} onPress={onPress}>
        {children}
      </Pressable>
    );
  }

  return <View style={style}>{children}</View>;
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.xl,
    borderWidth: 1
  }
});
