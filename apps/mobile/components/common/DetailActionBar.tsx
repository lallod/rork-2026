import { StyleSheet, View } from "react-native";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { useTheme } from "@/hooks/use-theme";

type ActionItem = {
  id: string;
  label: string;
  onPress: () => void;
  tone?: "primary" | "secondary" | "danger";
};

type DetailActionBarProps = {
  items: ActionItem[];
};

export function DetailActionBar({ items }: DetailActionBarProps) {
  const { colors } = useTheme();

  return (
    <View style={styles.row}>
      {items.map((item) => {
        const isPrimary = item.tone === "primary";
        const isDanger = item.tone === "danger";

        return (
          <ActionPillButton
            key={item.id}
            label={item.label}
            onPress={() => item.onPress()}
            backgroundColor={isPrimary ? colors.accent : isDanger ? "#D9534F" : colors.card}
            textColor={isPrimary || isDanger ? "#FFFFFF" : colors.text}
            borderColor={isPrimary || isDanger ? undefined : colors.border}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12
  }
});
