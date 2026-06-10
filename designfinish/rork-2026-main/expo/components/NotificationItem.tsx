import React, { useRef, useEffect } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Animated, Platform } from "react-native";
import { Image } from "expo-image";
import { Heart, MessageCircle, UserPlus, Star, Calendar, Sparkles, Store } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { AppNotification } from "@/mocks/notifications";
import { ThemeColors } from "@/constants/colors";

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
  const { colors } = useTheme();
  const { icon: IconComponent, color } = getNotificationIcon(notification.type, colors);
  const messageText = getNotificationMessageText(notification);
  const fadeAnim = useRef(new Animated.Value(Platform.OS === "web" ? 1 : 0)).current;
  const slideAnim = useRef(new Animated.Value(Platform.OS === "web" ? 0 : 14)).current;

  useEffect(() => {
    if (Platform.OS === "web") {
      return;
    }
    const delay = Math.min(index * 50, 300);
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 280, delay, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(slideAnim, { toValue: 0, duration: 280, delay, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start();
  }, [fadeAnim, slideAnim, index]);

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
        <Image source={{ uri: notification.userAvatar }} style={[styles.avatar, { backgroundColor: colors.secondary }]} contentFit="cover" transition={Platform.OS === "web" ? 0 : 200} />
        <View style={[styles.iconBadge, { backgroundColor: color, borderColor: colors.background }]}>
          <IconComponent size={10} color={colors.primaryButtonText} />
        </View>
      </View>
      <View style={styles.content}>
        <Text style={[styles.message, { color: colors.textSecondary }]}>
          <Text style={[styles.userName, { color: colors.foreground }]}>{notification.userName}</Text>
          {" "}{messageText}
        </Text>
        <Text style={[styles.time, { color: colors.mutedForeground }]}>{notification.timeAgo}</Text>
      </View>
      {!notification.read && <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} />}
    </TouchableOpacity>
    </Animated.View>
  );
});

function getNotificationMessageText(notification: AppNotification) {
  const message = notification.message.trim();
  const userName = notification.userName.trim();
  if (!userName) {
    return message;
  }

  if (message.toLowerCase().startsWith(userName.toLowerCase())) {
    return message.slice(userName.length).trim();
  }

  return message;
}

const styles = StyleSheet.create({
  container: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 11 },
  disabled: { opacity: 0.55 },
  avatarSection: { position: "relative" },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  iconBadge: { position: "absolute", bottom: -2, right: -2, width: 20, height: 20, borderRadius: 10, justifyContent: "center", alignItems: "center", borderWidth: 2 },
  content: { flex: 1, marginLeft: 12 },
  message: { fontSize: 13, lineHeight: 19 },
  userName: { fontWeight: "700" as const },
  time: { fontSize: 11, marginTop: 3 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, marginLeft: 8 },
});
