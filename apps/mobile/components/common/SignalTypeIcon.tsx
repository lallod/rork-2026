import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, View } from "react-native";
import { useTheme } from "@/hooks/use-theme";

type SignalTypeIconProps = {
  kind: string;
};

function getIconName(kind: string): keyof typeof Ionicons.glyphMap {
  switch (kind.toLowerCase()) {
    case "community post":
    case "post":
    case "like":
    case "comment":
      return "chatbubble-ellipses-outline";
    case "question":
    case "answer":
      return "help-circle-outline";
    case "event":
      return "calendar-outline";
    case "service":
      return "briefcase-outline";
    case "person":
    case "profile":
    case "follow":
    case "connect":
      return "people-outline";
    case "saved":
      return "bookmark-outline";
    default:
      return "sparkles-outline";
  }
}

export function SignalTypeIcon({ kind }: SignalTypeIconProps) {
  const { colors } = useTheme();

  return (
    <View style={[styles.shell, { backgroundColor: colors.background, borderColor: colors.border }]}>
      <Ionicons name={getIconName(kind)} size={16} color={colors.accent} />
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    width: 32,
    height: 32,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center"
  }
});
