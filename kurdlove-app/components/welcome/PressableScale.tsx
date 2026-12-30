import React, { useState } from "react";
import { Animated, Platform, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import { LocalizedPressable } from "@/components/LocalizedText";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";

const AnimatedPressable = Animated.createAnimatedComponent(LocalizedPressable);

type Props = Omit<PressableProps, "style" | "children"> & { style?: StyleProp<ViewStyle>; children: React.ReactNode };

/** A button that gives slightly under the finger and springs back. */
export default function PressableScale({ style, children, ...props }: Props) {
  const reducedMotion = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const springTo = (toValue: number) => {
    if (reducedMotion) return;
    Animated.spring(scale, { toValue, speed: 40, bounciness: toValue === 1 ? 9 : 0, useNativeDriver: Platform.OS !== "web" }).start();
  };
  return (
    <AnimatedPressable {...props} onPressIn={() => springTo(0.965)} onPressOut={() => springTo(1)} style={[style, { transform: [{ scale }] }]}>
      {children}
    </AnimatedPressable>
  );
}
