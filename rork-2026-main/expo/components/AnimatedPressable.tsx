import React, { useRef, useCallback } from "react";
import { Animated, StyleSheet, ViewStyle, Platform, AccessibilityRole } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import * as Haptics from "@/lib/ui/haptics";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";

const USE_NATIVE_DRIVER = Platform.OS !== "web";

interface AnimatedPressableProps {
  onPress: () => void;
  style?: ViewStyle | ViewStyle[];
  children: React.ReactNode;
  activeOpacity?: number;
  scaleDown?: number;
  haptic?: boolean;
  disabled?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityRole?: AccessibilityRole;
}

export default React.memo(function AnimatedPressable({
  onPress,
  style,
  children,
  activeOpacity = 0.85,
  scaleDown = 0.97,
  haptic = true,
  disabled = false,
  testID,
  accessibilityLabel,
  accessibilityRole = "button",
}: AnimatedPressableProps) {
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const reducedMotion = useReducedMotion();

  const handlePressIn = useCallback(() => {
    if (reducedMotion || disabled) { scaleAnim.setValue(1); return; }
    Animated.spring(scaleAnim, {
      toValue: scaleDown,
      speed: 50,
      bounciness: 0,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [scaleAnim, scaleDown, reducedMotion, disabled]);

  const handlePressOut = useCallback(() => {
    if (reducedMotion || disabled) { scaleAnim.setValue(1); return; }
    Animated.spring(scaleAnim, {
      toValue: 1,
      speed: 18,
      bounciness: 6,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [scaleAnim, reducedMotion, disabled]);

  const handlePress = useCallback(() => {
    if (haptic) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    onPress();
  }, [onPress, haptic]);

  return (
    <Animated.View style={[{ transform: [{ scale: scaleAnim }] }, style && StyleSheet.flatten(style)]}>
      <TouchableOpacity
        onPress={handlePress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        activeOpacity={activeOpacity}
        disabled={disabled}
        testID={testID}
        accessibilityRole={accessibilityRole}
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled }}
        aria-disabled={disabled}
        style={styles.inner}
      >
        {children}
      </TouchableOpacity>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  inner: {
    width: "100%",
    height: "100%",
    justifyContent: "center",
    alignItems: "center",
  },
});
