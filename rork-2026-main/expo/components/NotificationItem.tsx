import React, { useRef, useEffect } from "react";
import { View, StyleSheet, Animated, Platform } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";
import { Heart, MessageCircle, UserPlus, Star, Calendar, Sparkles, Store } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppNotification } from "@/types/domain";
import { ThemeColors } from "@/constants/colors";
import Avatar from "@/components/Avatar";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";

const USE_NATIVE_DRIVER = Platform.OS !== "web";

interface NotificationItemProps {
  notification: AppNotification;
  onPress: () => void;
  index?: number;
  disabled?: boolean;
  busy?: boolean;
}

function getNotificationIcon(type: AppNotification["type"], colors: ThemeColors) {
  const iconMap = {
    like: { icon: Heart, color: colors.primary },
    comment: { icon: MessageCircle, color: colors.info },
    message: { icon: MessageCircle, color: colors.info },
    match: { icon: Sparkles, color: colors.primary },
    follow: { icon: UserPlus, color: colors.success },
    mention: { icon: MessageCircle, color: colors.accent },
    superlike: { icon: Star, color: colors.superlike },
    event: { icon: Calendar, color: colors.warning },
    service: { icon: Store, color: colors.info },
  };
  return iconMap[type] ?? { icon: Heart, color: colors.primary };
}

export default React.memo(function NotificationItem({ notification, onPress, index = 0, disabled = false, busy = false }: NotificationItemProps) {
  const reducedMotion = useReducedMotion();
  const { colors } = useTheme();
  const { icon: IconComponent, color } = getNotificationIcon(notification.type, colors);
  const { beforeName, afterName, messageText } = getNotificationMessageParts(notification);
  const fadeAnim = useRef(new Animated.Value(Platform.OS === "web" ? 1 : 0)).current;
  const slideAnim = useRef(new Animated.Value(Platform.OS === "web" ? 0 : 14)).current;

  useEffect(() => {
    if (Platform.OS === "web" || reducedMotion) {
      fadeAnim.setValue(1);
      slideAnim.setValue(0);
      return;
    }
    const delay = Math.min(index * 50, 300);
    const animation = Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 280, delay, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(slideAnim, { toValue: 0, duration: 280, delay, useNativeDriver: USE_NATIVE_DRIVER }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [fadeAnim, slideAnim, index, reducedMotion]);

  return (
    <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }] }}>
    <TouchableOpacity
      style={[styles.container, !notification.read && { backgroundColor: colors.primary + "08" }, disabled && styles.disabled]}
      onPress={onPress}
      activeOpacity={0.6}
      disabled={disabled}
      testID={`notification-${notification.id}`}
      accessibilityRole="button"
      accessibilityLabel={`Open notification from ${notification.userName}: ${messageText}`}
      accessibilityState={{ selected: !notification.read, disabled, busy }}
      aria-disabled={disabled}
    >
      <View style={styles.avatarSection}>
        <Avatar uri={notification.userAvatar} name={notification.userName} style={[styles.avatar, { backgroundColor: colors.secondary }]} transition={Platform.OS === "web" ? 0 : 200} />
        <View style={[styles.iconBadge, { backgroundColor: color, borderColor: colors.background }]}>
          <IconComponent size={10} color={colors.primaryButtonText} />
        </View>
      </View>
      <View style={styles.content}>
        <Text numberOfLines={2} style={[styles.message, { color: colors.textSecondary }]}>
          {beforeName}{beforeName ? " " : null}
          <Text translate={false} style={[styles.userName, { color: colors.foreground }]}>{notification.userName}</Text>
          {beforeName ? "" : " "}{afterName}
        </Text>
        <Text style={[styles.time, { color: colors.mutedForeground }]}>{notification.timeAgo}</Text>
      </View>
      {!notification.read && <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} />}
    </TouchableOpacity>
    </Animated.View>
  );
});

function getNotificationMessageParts(notification: AppNotification) {
  const message = notification.message.trim();
  const userName = notification.userName.trim();
  const matchText = `You matched with ${userName}`;
  // Keep the actor separate from translated system text, including name-last templates.
  if (notification.type === "match" && userName && (message === matchText || message === `${matchText}.`)) {
    return { beforeName: "You matched with", afterName: message === matchText ? "" : ".", messageText: "New match" };
  }

  const messageText = getNotificationMessageText(notification);
  return { beforeName: "", afterName: messageText, messageText };
}

function getNotificationMessageText(notification: AppNotification) {
  const message = notification.message.trim();
  const userName = notification.userName.trim();
  if (!userName) {
    return message;
  }

  const remainder = message.slice(userName.length);
  if (message.toLowerCase().startsWith(userName.toLowerCase()) && (!remainder || /^\s/.test(remainder))) {
    return remainder.trim();
  }

  return message;
}

const styles = StyleSheet.create({
  container: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 11 },
  disabled: { opacity: 0.55 },
  avatarSection: { position: "relative" },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  iconBadge: { position: "absolute", bottom: -2, end: -2, width: 20, height: 20, borderRadius: 10, justifyContent: "center", alignItems: "center", borderWidth: 2 },
  content: { flex: 1, marginStart: 12 },
  message: { fontSize: 13, lineHeight: 19 }, // numberOfLines={2} applied inline
  userName: { fontWeight: "700" as const },
  time: { fontSize: 11, marginTop: 3 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, marginStart: 8 },
});
