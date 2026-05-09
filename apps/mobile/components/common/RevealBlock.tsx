import { useEffect, useRef, type PropsWithChildren } from "react";
import { Animated, Easing, type ViewStyle } from "react-native";

type RevealBlockProps = PropsWithChildren<{
  delay?: number;
  distance?: number;
  duration?: number;
  style?: ViewStyle;
}>;

export function RevealBlock({ children, delay = 0, distance = 12, duration = 320, style }: RevealBlockProps) {
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(distance)).current;

  useEffect(() => {
    const animation = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration,
        delay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration,
        delay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true
      })
    ]);

    animation.start();

    return () => {
      animation.stop();
    };
  }, [delay, duration, opacity, translateY]);

  return (
    <Animated.View
      style={[
        style,
        {
          opacity,
          transform: [{ translateY }]
        }
      ]}
    >
      {children}
    </Animated.View>
  );
}
