import { StyleSheet, Text, View } from "react-native";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { CardSurface } from "@/components/common/CardSurface";
import { SignalTypeIcon } from "@/components/common/SignalTypeIcon";
import { useTheme } from "@/hooks/use-theme";
import type { ResolvedSavedEntry } from "@/types";

type SavedItemCardProps = {
  item: ResolvedSavedEntry;
  onOpen?: () => void;
  onRemove?: () => void;
};

function getOpenLabel(item: ResolvedSavedEntry) {
  switch (item.entityType) {
    case "question":
      return "Open question";
    case "service":
      return "Open service";
    case "event":
      return "Open event";
    case "person":
    case "profile":
      return "See profile";
    default:
      return "Open";
  }
}

export function SavedItemCard({ item, onOpen, onRemove }: SavedItemCardProps) {
  const { colors } = useTheme();

  return (
    <CardSurface backgroundColor={colors.card} borderColor={colors.border} gap={8}>
      <View style={styles.headerRow}>
        <SignalTypeIcon kind={item.entityType} />
        <View style={styles.badgeRow}>
        <BadgeLabel
          label={item.entityMeta ?? item.entityType}
          textColor={colors.accent}
          backgroundColor={colors.background}
          borderColor={colors.border}
        />
        <BadgeLabel
          label="Saved"
          textColor={colors.accentAlt}
          backgroundColor={colors.background}
          borderColor={colors.border}
        />
        </View>
      </View>
      <Text style={[styles.title, { color: colors.text }]}>{item.entityTitle ?? "Saved item"}</Text>
      <Text style={[styles.meta, { color: colors.muted }]}>Saved on {new Date(item.createdAt).toLocaleDateString()}</Text>
      <View style={styles.actionRow}>
        {item.route && item.entityId && onOpen ? (
          <ActionPillButton
            label={getOpenLabel(item)}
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
        {onRemove ? (
          <ActionPillButton
            label="Remove"
            backgroundColor={colors.background}
            textColor={colors.text}
            borderColor={colors.border}
            fullWidth={false}
            minHeight={38}
            fontSize={13}
            onPress={(event) => {
              event.stopPropagation();
              onRemove();
            }}
          />
        ) : null}
      </View>
    </CardSurface>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8
  },
  title: {
    fontSize: 18,
    fontWeight: "700"
  },
  meta: {
    fontSize: 13
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  }
});
