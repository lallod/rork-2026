import { StyleSheet, Text, View } from "react-native";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { CardSurface } from "@/components/common/CardSurface";
import { SignalTypeIcon } from "@/components/common/SignalTypeIcon";
import { useTheme } from "@/hooks/use-theme";
import type { ResolvedAppNotification } from "@/types";

type NotificationCardProps = {
  notification: ResolvedAppNotification;
  onOpen?: () => void;
  onMarkRead?: () => void;
};

function getPrimaryLabel(notification: ResolvedAppNotification) {
  switch (notification.type) {
    case "answer":
      return "View answer";
    case "follow":
    case "connect":
      return "See profile";
    case "event":
      return "Open event";
    case "service":
      return "Open service";
    case "like":
    case "comment":
    case "post":
      return "Open post";
    case "question":
      return "Open question";
    default:
      return "Open";
  }
}

export function NotificationCard({ notification, onOpen, onMarkRead }: NotificationCardProps) {
  const { colors } = useTheme();

  return (
    <CardSurface
      backgroundColor={colors.card}
      borderColor={notification.read ? colors.border : colors.accent}
      gap={10}
    >
      <View style={styles.topRow}>
        <View style={styles.titleRow}>
          <SignalTypeIcon kind={notification.type} />
          <Text style={[styles.title, { color: colors.text }]}>{notification.title}</Text>
        </View>
        {!notification.read ? <View style={[styles.unreadDot, { backgroundColor: colors.accent }]} /> : null}
      </View>
      <View style={styles.badgeRow}>
        <BadgeLabel label={notification.type} textColor={colors.accent} backgroundColor={colors.background} borderColor={colors.border} />
        {!notification.read ? (
          <BadgeLabel label="New" textColor={colors.accentAlt} backgroundColor={colors.background} borderColor={colors.border} />
        ) : null}
      </View>
      {notification.entityTitle ? <Text style={[styles.entityTitle, { color: colors.text }]}>{notification.entityTitle}</Text> : null}
      <Text style={[styles.body, { color: colors.muted }]}>{notification.body}</Text>
      <Text style={[styles.meta, { color: notification.read ? colors.muted : colors.accent }]}>
        {notification.entityMeta ? `${notification.entityMeta} | ` : ""}
        {notification.read ? "Read" : "New"} - {new Date(notification.createdAt).toLocaleString()}
      </Text>
      <View style={styles.actionRow}>
        {onOpen && notification.route && notification.entityId ? (
          <ActionPillButton
            label={getPrimaryLabel(notification)}
            backgroundColor={colors.background}
            textColor={colors.text}
            borderColor={colors.border}
            fullWidth={false}
            minHeight={38}
            fontSize={13}
            onPress={(event) => {
              event.stopPropagation();
              onOpen();
            }}
          />
        ) : null}
        {!notification.read && onMarkRead ? (
          <ActionPillButton
            label="Mark read"
            backgroundColor={colors.background}
            textColor={colors.text}
            borderColor={colors.border}
            fullWidth={false}
            minHeight={38}
            fontSize={13}
            onPress={(event) => {
              event.stopPropagation();
              onMarkRead();
            }}
          />
        ) : null}
      </View>
    </CardSurface>
  );
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12
  },
  titleRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10
  },
  unreadDot: {
    width: 10,
    height: 10,
    borderRadius: 5
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8
  },
  title: {
    flex: 1,
    fontSize: 18,
    fontWeight: "700"
  },
  entityTitle: {
    fontSize: 14,
    fontWeight: "700"
  },
  body: {
    fontSize: 14,
    lineHeight: 20
  },
  meta: {
    fontSize: 12,
    fontWeight: "700"
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  }
});
