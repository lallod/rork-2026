import type { ComponentType, ReactNode } from "react";
import { Platform, Pressable, StyleSheet, View, type ViewProps, type ViewStyle } from "react-native";
import { radius } from "@/constants/theme";

type CardSurfaceProps = {
  backgroundColor: string;
  borderColor: string;
  children: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  padding?: number;
  gap?: number;
  overflowHidden?: boolean;
  direction?: "column" | "row";
  style?: ViewStyle;
};

type WebActivationEvent = {
  key?: string;
  preventDefault?: () => void;
  stopPropagation?: () => void;
};

type WebClickableViewProps = ViewProps & {
  onClick?: (event: WebActivationEvent) => void;
  onKeyDown?: (event: WebActivationEvent) => void;
  role?: string;
  tabIndex?: number;
};

const WebClickableView = View as ComponentType<WebClickableViewProps>;

export function CardSurface({
  backgroundColor,
  borderColor,
  children,
  onPress,
  accessibilityLabel,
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

  if (onPress && Platform.OS === "web") {
    return (
      <WebClickableView
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        onClick={(event) => {
          event.stopPropagation?.();
          onPress();
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") {
            return;
          }
          event.preventDefault?.();
          event.stopPropagation?.();
          onPress();
        }}
        role="button"
        style={style}
        tabIndex={0}
      >
        {children}
      </WebClickableView>
    );
  }

  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        style={style}
        onPress={onPress}
      >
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
