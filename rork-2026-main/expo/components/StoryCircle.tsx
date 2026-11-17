import React, { useEffect, useRef } from "react";
import { View, StyleSheet, Animated, Platform } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";
import { Plus } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "@/contexts/ThemeContext";
import type { Story } from "@/types/domain";
import Avatar from "@/components/Avatar";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";

interface StoryCircleProps {
  story: Story;
  onPress: () => void;
  busy?: boolean;
}

export default React.memo(function StoryCircle({ story, onPress, busy = false }: StoryCircleProps) {
  const { colors } = useTheme();
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const reducedMotion = useReducedMotion();

  const hasUnseenStory = !story.seen && (story.hasNew || !story.isOwn);
  const showAddButton = story.isOwn && !story.hasNew;

  useEffect(() => {
    if (reducedMotion || !hasUnseenStory) { pulseAnim.setValue(1); return; }
    if (hasUnseenStory) {
      const anim = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.06, duration: 1800, useNativeDriver: Platform.OS !== "web", isInteraction: false }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 1800, useNativeDriver: Platform.OS !== "web", isInteraction: false }),
        ])
      );
      anim.start();
      return () => anim.stop();
    }
  }, [hasUnseenStory, pulseAnim, reducedMotion]);

  const ringContent = hasUnseenStory ? (
    <LinearGradient
      colors={[colors.primary, colors.accent, colors.primary]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.gradientRing}
    >
      <View style={[styles.innerRing, { backgroundColor: colors.background }]}>
        <Avatar
          uri={story.userAvatar}
          name={story.userName}
          style={[styles.avatar, { backgroundColor: colors.card }]}
          transition={Platform.OS === "web" ? 0 : 200}
        />
      </View>
    </LinearGradient>
  ) : (
    <View style={[styles.ring, { borderColor: story.isOwn ? colors.border : colors.border }]}>
      <Avatar
        uri={story.userAvatar}
        name={story.userName}
        style={[styles.avatar, { backgroundColor: colors.card }]}
        transition={Platform.OS === "web" ? 0 : 200}
      />
    </View>
  );

  return (
    <TouchableOpacity
      style={styles.container}
      onPress={onPress}
      disabled={busy}
      accessibilityState={{ busy, disabled: busy }}
      activeOpacity={0.7}
      testID={`story-${story.id}`}
      accessibilityRole="button"
      accessibilityLabel={showAddButton ? "Create story" : story.isOwn ? "Open your story" : `Open ${story.userName} story`}
    >
      <Animated.View style={hasUnseenStory ? { transform: [{ scale: pulseAnim }] } : undefined}>
        {ringContent}
        {showAddButton && (
          <View style={[styles.addButton, { backgroundColor: colors.primary, borderColor: colors.background }]}>
            <Plus size={12} color={colors.primaryButtonText} strokeWidth={3} />
          </View>
        )}
      </Animated.View>
      <Text
        translate={Boolean(story.isOwn)}
        style={[
          styles.name,
          { color: colors.mutedForeground },
          hasUnseenStory && { color: colors.foreground, fontWeight: "600" as const },
        ]}
        numberOfLines={1}
      >
        {story.isOwn ? "Your Story" : story.userName}
      </Text>
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    marginRight: 12,
    width: 66,
  },
  gradientRing: {
    width: 62,
    height: 62,
    borderRadius: 31,
    padding: 2.5,
    justifyContent: "center",
    alignItems: "center",
  },
  innerRing: {
    width: "100%",
    height: "100%",
    borderRadius: 29,
    padding: 2,
    justifyContent: "center",
    alignItems: "center",
  },
  ring: {
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: 2.5,
    padding: 2,
    justifyContent: "center",
    alignItems: "center",
  },
  avatar: {
    width: "100%",
    height: "100%",
    borderRadius: 26,
  },
  addButton: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 20,
    height: 20,
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
  },
  name: {
    marginTop: 4,
    fontSize: 10,
    textAlign: "center",
  },
});
