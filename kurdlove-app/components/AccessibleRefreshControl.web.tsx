import React, { useEffect, useRef, type ComponentProps } from "react";
import { Animated, PanResponder, View, type RefreshControl , type HostInstance } from "react-native";
import { LocalizedActivityIndicator as ActivityIndicator } from "@/components/LocalizedText";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";

type RefreshControlProps = ComponentProps<typeof RefreshControl> & {
  accessibilityLabel?: string;
};

export default function AccessibleRefreshControl({
  accessibilityLabel = "Refresh content",
  children,
  style,
  refreshing,
  enabled = true,
  onRefresh,
  tintColor,
  colors,
  progressViewOffset = 0,
}: RefreshControlProps) {
  const containerRef = useRef<HostInstance | null>(null);
  const pull = useRef(new Animated.Value(0)).current;
  const reachedThreshold = useRef(false);
  const pendingRefresh = useRef(false);
  const reducedMotion = useReducedMotion();
  const latest = useRef({ enabled, refreshing, onRefresh, reducedMotion });
  latest.current = { enabled, refreshing, onRefresh, reducedMotion };

  useEffect(() => {
    pendingRefresh.current = false;
    reachedThreshold.current = false;
    pull.stopAnimation();
    const target = refreshing && !reducedMotion ? 44 : 0;
    if (reducedMotion) { pull.setValue(target); return; }
    const animation = Animated.timing(pull, { toValue: target, duration: 180, useNativeDriver: false, isInteraction: false });
    animation.start();
    return () => animation.stop();
  }, [pull, reducedMotion, refreshing]);

  const responder = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (event, gesture) => {
      if (!latest.current.enabled || latest.current.refreshing || pendingRefresh.current || gesture.dy < 12 || gesture.dy < Math.abs(gesture.dx) * 2) return false;
      const container = containerRef.current as unknown as HTMLElement | null;
      let target = event.target as unknown as HTMLElement | null;
      // Respect the nearest scrolling area, including nested comment lists.
      while (target && target !== container) {
        if (/auto|scroll/.test(getComputedStyle(target).overflowY) && target.scrollHeight > target.clientHeight) return target.scrollTop <= 0;
        target = target.parentElement;
      }
      return false;
    },
    onPanResponderGrant: () => { pull.stopAnimation(); reachedThreshold.current = false; },
    onPanResponderMove: (_, gesture) => {
      if (!latest.current.enabled || latest.current.refreshing) return;
      const distance = Math.max(0, gesture.dy);
      reachedThreshold.current = distance >= 72;
      if (!latest.current.reducedMotion) pull.setValue(Math.min(76, distance * 0.5));
    },
    onPanResponderRelease: () => {
      if (reachedThreshold.current && latest.current.enabled && !latest.current.refreshing && !pendingRefresh.current && latest.current.onRefresh) {
        pendingRefresh.current = true;
        latest.current.onRefresh();
      }
      reachedThreshold.current = false;
      pull.setValue(0);
    },
    onPanResponderTerminationRequest: () => true,
    onPanResponderTerminate: () => { reachedThreshold.current = false; pull.setValue(0); },
  })).current;

  return (
    <View ref={containerRef} style={[style, { overflow: "hidden" }]} {...responder.panHandlers}>
      {refreshing && (
        <View style={{ position: "absolute", top: progressViewOffset, start: 0, end: 0, height: 44, alignItems: "center", justifyContent: "center", zIndex: 1 }} pointerEvents="none">
          <ActivityIndicator accessibilityLabel={accessibilityLabel} color={tintColor || colors?.[0]} />
        </View>
      )}
      <Animated.View style={{ flex: 1, minHeight: 0, transform: [{ translateY: pull }] }}>
        {children}
      </Animated.View>
    </View>
  );
}
