import React, { useRef, useEffect, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  Alert,
  Platform,
} from "react-native";
import { Swipeable } from "react-native-gesture-handler";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import { BadgeCheck, VolumeX, Trash2, Flag, Ban } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { Conversation } from "@/mocks/conversations";

interface ConversationItemProps {
  conversation: Conversation;
  onPress: () => void;
  onDelete?: (id: string) => void;
  onReport?: (id: string) => void;
  onBlock?: (id: string) => void;
  index?: number;
}

export default React.memo(function ConversationItem({
  conversation,
  onPress,
  onDelete,
  onReport,
  onBlock,
  index = 0,
}: ConversationItemProps) {
  const { colors } = useTheme();
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(16)).current;
  const swipeableRef = useRef<Swipeable>(null);

  useEffect(() => {
    const delay = Math.min(index * 60, 300);
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 300, delay, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: 0, duration: 300, delay, useNativeDriver: true }),
    ]).start();
  }, [fadeAnim, slideAnim, index]);

  const closeSwipeable = useCallback(() => {
    swipeableRef.current?.close();
  }, []);

  const handleDelete = useCallback(() => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    closeSwipeable();
    Alert.alert(
      "Delete Conversation",
      `Remove conversation with ${conversation.userName}?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => onDelete?.(conversation.id),
        },
      ]
    );
  }, [conversation.id, conversation.userName, onDelete, closeSwipeable]);

  const handleReport = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    closeSwipeable();
    Alert.alert(
      "Report",
      `Report ${conversation.userName}?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Report",
          style: "destructive",
          onPress: () => {
            onReport?.(conversation.id);
            Alert.alert("Reported", "Thank you. We'll review this report.");
          },
        },
      ]
    );
  }, [conversation.id, conversation.userName, onReport, closeSwipeable]);

  const handleBlock = useCallback(() => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    closeSwipeable();
    Alert.alert(
      "Block User",
      `Block ${conversation.userName}? They won't be able to contact you.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Block",
          style: "destructive",
          onPress: () => {
            onBlock?.(conversation.id);
            onDelete?.(conversation.id);
          },
        },
      ]
    );
  }, [conversation.id, conversation.userName, onBlock, onDelete, closeSwipeable]);

  const handleLongPress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(conversation.userName, undefined, [
      { text: "Delete", style: "destructive", onPress: handleDelete },
      { text: "Report", onPress: handleReport },
      { text: "Block", style: "destructive", onPress: handleBlock },
      { text: "Cancel", style: "cancel" },
    ]);
  }, [conversation.userName, handleDelete, handleReport, handleBlock]);

  const renderRightActions = useCallback(
    (progress: Animated.AnimatedInterpolation<number>) => {
      const blockScale = progress.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] });
      const reportScale = progress.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] });
      const deleteScale = progress.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] });

      return (
        <View style={styles.actionsRow}>
          <Animated.View style={{ transform: [{ scale: blockScale }] }}>
            <TouchableOpacity style={[styles.actionBtn, { backgroundColor: "#6B7280" }]} onPress={handleBlock} activeOpacity={0.8}>
              <Ban size={20} color="#fff" strokeWidth={2} />
              <Text style={styles.actionLabel}>Block</Text>
            </TouchableOpacity>
          </Animated.View>
          <Animated.View style={{ transform: [{ scale: reportScale }] }}>
            <TouchableOpacity style={[styles.actionBtn, { backgroundColor: "#F59E0B" }]} onPress={handleReport} activeOpacity={0.8}>
              <Flag size={20} color="#fff" strokeWidth={2} />
              <Text style={styles.actionLabel}>Report</Text>
            </TouchableOpacity>
          </Animated.View>
          <Animated.View style={{ transform: [{ scale: deleteScale }] }}>
            <TouchableOpacity style={[styles.actionBtn, { backgroundColor: "#EF4444" }]} onPress={handleDelete} activeOpacity={0.8}>
              <Trash2 size={20} color="#fff" strokeWidth={2} />
              <Text style={styles.actionLabel}>Delete</Text>
            </TouchableOpacity>
          </Animated.View>
        </View>
      );
    },
    [handleBlock, handleReport, handleDelete]
  );

  return (
    <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }] }}>
      <Swipeable
        ref={swipeableRef}
        renderRightActions={renderRightActions}
        rightThreshold={40}
        overshootRight={false}
        friction={2}
        onSwipeableOpen={() =>
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
        }
      >
        <TouchableOpacity
          style={[styles.container, { backgroundColor: colors.background }]}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onPress();
          }}
          onLongPress={handleLongPress}
          delayLongPress={400}
          activeOpacity={0.6}
          testID={`conversation-${conversation.id}`}
        >
          <View style={styles.avatarContainer}>
            <Image
              source={{ uri: conversation.userAvatar }}
              style={[styles.avatar, { backgroundColor: colors.secondary }]}
              contentFit="cover"
              transition={200}
            />
            {conversation.online && (
              <View style={[styles.onlineDot, { backgroundColor: colors.onlineGreen, borderColor: colors.background }]} />
            )}
          </View>
          <View style={styles.content}>
            <View style={styles.topRow}>
              <View style={styles.nameRow}>
                <Text
                  style={[
                    styles.name,
                    { color: colors.foreground },
                    conversation.unreadCount > 0 && styles.nameUnread,
                  ]}
                  numberOfLines={1}
                >
                  {conversation.userName}
                </Text>
                {conversation.verified && <BadgeCheck size={14} color={colors.info} />}
                {conversation.muted && <VolumeX size={13} color={colors.mutedForeground} />}
              </View>
              <Text style={[styles.time, { color: colors.mutedForeground }]}>
                {conversation.lastMessageTime}
              </Text>
            </View>
            <View style={styles.bottomRow}>
              <Text
                style={[
                  styles.message,
                  { color: colors.mutedForeground },
                  conversation.unreadCount > 0 && { color: colors.textSecondary, fontWeight: "500" as const },
                ]}
                numberOfLines={1}
              >
                {conversation.isTyping ? "typing..." : conversation.lastMessage}
              </Text>
              {conversation.unreadCount > 0 && (
                <View style={[styles.unreadBadge, { backgroundColor: colors.primary }]}>
                  <Text style={[styles.unreadText, { color: colors.primaryButtonText }]}>
                    {conversation.unreadCount}
                  </Text>
                </View>
              )}
            </View>
          </View>
        </TouchableOpacity>
      </Swipeable>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  container: { flexDirection: "row", alignItems: "center", paddingLeft: 12, paddingRight: 16, paddingVertical: 10 },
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
  actionsRow: { flexDirection: "row", alignItems: "center" },
  actionBtn: { width: 72, alignSelf: "stretch", justifyContent: "center", alignItems: "center", gap: 4 },
  actionLabel: { fontSize: 11, fontWeight: "600" as const, color: "#fff", marginTop: 2 },
});