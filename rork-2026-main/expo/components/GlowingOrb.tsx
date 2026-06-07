import React, { useEffect, useRef, useMemo } from "react";
import { StyleSheet, Animated, Platform } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";

const USE_NATIVE_DRIVER = Platform.OS !== "web";

interface GlowingOrbProps {
  size?: number;
  color?: string;
  position?: { top?: number; left?: number; right?: number; bottom?: number };
  intensity?: number;
  pulseSpeed?: number;
}

export default React.memo(function GlowingOrb({
  size = 120,
  color,
  position,
  intensity = 0.35,
  pulseSpeed = 5000,
}: GlowingOrbProps) {
  const { colors } = useTheme();
  const orbColor = color ?? colors.accent;
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const floatAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: pulseSpeed,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: pulseSpeed,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]),
    );

    const floatLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, {
          toValue: 1,
          duration: pulseSpeed * 1.7,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(floatAnim, {
          toValue: 0,
          duration: pulseSpeed * 1.7,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]),
    );

    pulseLoop.start();
    floatLoop.start();

    return () => {
      pulseLoop.stop();
      floatLoop.stop();
    };
  }, [pulseAnim, floatAnim, pulseSpeed]);

  const opacity = pulseAnim.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [intensity * 0.6, intensity, intensity * 0.6],
  });

  const scale = pulseAnim.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0.85, 1.1, 0.85],
  });

  const translateY = floatAnim.interpolate({
    inputRange: [0, 0.25, 0.5, 0.75, 1],
    outputRange: [0, -8, 0, 6, 0],
  });

  const styleProps = useMemo(
    () => ({
      width: size,
      height: size,
      borderRadius: size / 2,
      backgroundColor: orbColor,
      opacity,
      transform: [{ scale }, { translateY }],
      ...position,
    }),
    [size, orbColor, opacity, scale, translateY, position],
  );

  return <Animated.View style={[styles.orb, styleProps]} pointerEvents="none" />;
});

const styles = StyleSheet.create({
  orb: {
    position: "absolute",
    zIndex: 0,
  },
});
