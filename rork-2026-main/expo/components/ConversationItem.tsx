import React, { useRef, useEffect } from "react";
import { View, StyleSheet, Animated, Platform } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";
import * as Haptics from "@/lib/ui/haptics";
import { BadgeCheck, VolumeX } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import type { Conversation } from "@/types/domain";
import Avatar from "@/components/Avatar";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";

const USE_NATIVE_DRIVER = Platform.OS !== "web";

interface ConversationItemProps {
  conversation: Conversation;
  onPress: () => void;
  index?: number;
}

export default React.memo(function ConversationItem({ conversation, onPress, index = 0 }: ConversationItemProps) {
  const reducedMotion = useReducedMotion();
  const { colors } = useTheme();
  const fadeAnim = useRef(new Animated.Value(Platform.OS === "web" ? 1 : 0)).current;
  const slideAnim = useRef(new Animated.Value(Platform.OS === "web" ? 0 : 16)).current;

  useEffect(() => {
    if (Platform.OS === "web" || reducedMotion) {
      fadeAnim.setValue(1);
      slideAnim.setValue(0);
      return;
    }
    const delay = Math.min(index * 60, 300);
    const animation = Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 300, delay, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(slideAnim, { toValue: 0, duration: 300, delay, useNativeDriver: USE_NATIVE_DRIVER }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [fadeAnim, slideAnim, index, reducedMotion]);

  return (
    <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }] }}>
    <TouchableOpacity
      style={styles.container}
      onPress={() => {
        onPress();
        if (Platform.OS !== "web") {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        }
      }}
      activeOpacity={0.6}
      testID={`conversation-${conversation.id}`}
      accessibilityRole="button"
      accessibilityLabel={`Open chat with ${conversation.userName}`}
    >
      <View style={styles.avatarContainer}>
        <Avatar uri={conversation.userAvatar} name={conversation.userName} style={[styles.avatar, { backgroundColor: colors.secondary }]} transition={Platform.OS === "web" ? 0 : 200} />
        {conversation.online && <View style={[styles.onlineDot, { backgroundColor: colors.onlineGreen, borderColor: colors.background }]} />}
      </View>
      <View style={styles.content}>
        <View style={styles.topRow}>
          <View style={styles.nameRow}>
            <Text translate={false} style={[styles.name, { color: colors.foreground }, conversation.unreadCount > 0 && styles.nameUnread]} numberOfLines={1}>{conversation.userName}</Text>
            {conversation.verified && <BadgeCheck size={14} color={colors.info} />}
            {conversation.muted && <VolumeX size={13} color={colors.mutedForeground} />}
          </View>
          <Text style={[styles.time, { color: colors.mutedForeground }]}>{conversation.lastMessageTime}</Text>
        </View>
        <View style={styles.bottomRow}>
          <Text translate={Boolean(conversation.isTyping || conversation.lastMessageIsSystem)} style={[styles.message, { color: colors.mutedForeground }, conversation.unreadCount > 0 && { color: colors.textSecondary, fontWeight: "500" as const }]} numberOfLines={1}>
            {conversation.isTyping ? "typing..." : conversation.lastMessage}
          </Text>
          {conversation.unreadCount > 0 && (
            <View testID={`conversation-unread-${conversation.id}`} style={[styles.unreadBadge, { backgroundColor: colors.primary }]}>
              <Text style={[styles.unreadText, { color: colors.primaryButtonText }]}>{conversation.unreadCount}</Text>
            </View>
          )}
        </View>
      </View>
    </TouchableOpacity>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  container: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10 },
  avatarContainer: { position: "relative" },
  avatar: { width: 50, height: 50, borderRadius: 25 },
  onlineDot: { position: "absolute", bottom: 1, right: 1, width: 14, height: 14, borderRadius: 7, borderWidth: 2.5 },
  content: { flex: 1, marginLeft: 12 },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 5, flex: 1, marginRight: 8 },
  name: { fontSize: 15, fontWeight: "500" as const },
  nameUnread: { fontWeight: "700" as const },
  time: { fontSize: 12 },
  bottomRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  message: { fontSize: 13, flex: 1, marginRight: 8 },
  unreadBadge: { borderRadius: 10, minWidth: 20, height: 20, justifyContent: "center", alignItems: "center", paddingHorizontal: 6 },
  unreadText: { fontSize: 11, fontWeight: "700" as const },
});
