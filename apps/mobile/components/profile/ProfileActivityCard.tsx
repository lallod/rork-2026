import { StyleSheet, Text, View } from "react-native";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { CardSurface } from "@/components/common/CardSurface";
import { SignalTypeIcon } from "@/components/common/SignalTypeIcon";
import { useTheme } from "@/hooks/use-theme";

type ProfileActivityCardProps = {
  badgeLabel: string;
  title: string;
  body?: string;
  actionLabel?: string;
  onPress?: () => void;
};

export function ProfileActivityCard({ badgeLabel, title, body, actionLabel = "Open", onPress }: ProfileActivityCardProps) {
  const { colors } = useTheme();

  return (
    <CardSurface
      backgroundColor={colors.card}
      borderColor={colors.border}
      style={styles.card}
      padding={18}
      gap={8}
    >
      <View style={styles.headerRow}>
        <SignalTypeIcon kind={badgeLabel} />
        <BadgeLabel
          label={badgeLabel}
          textColor={colors.accent}
          backgroundColor={colors.background}
          borderColor={colors.border}
        />
      </View>
      <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
        {title}
      </Text>
      {body ? <Text style={[styles.body, { color: colors.muted }]}>{body}</Text> : null}
      {onPress ? (
        <View style={styles.actionRow}>
          <ActionPillButton
            label={actionLabel}
            onPress={(event) => {
              event.stopPropagation();
              onPress();
            }}
            backgroundColor={colors.background}
            textColor={colors.text}
            borderColor={colors.border}
            fullWidth={false}
            minHeight={38}
            fontSize={13}
          />
        </View>
      ) : null}
    </CardSurface>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 24,
    padding: 18,
    gap: 8
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10
  },
  title: {
    fontSize: 17,
    fontWeight: "700",
    lineHeight: 24
  },
  body: {
    lineHeight: 22
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 4
  }
});
