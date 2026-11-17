import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { useThemeV2 } from "@/hooks/use-theme-v2";

type DockAction = {
  id: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
};

type FloatingActionDockProps = {
  actions: DockAction[];
};

export function FloatingActionDock({ actions }: FloatingActionDockProps) {
  const { colors, palette, radius } = useThemeV2();

  return (
    <BlurView
      intensity={30}
      tint="dark"
      style={[
        styles.dock,
        {
          borderRadius: radius.pill,
          borderColor: colors.border,
          backgroundColor: colors.panelStrong
        }
      ]}
    >
      {actions.map((action) => (
        <Pressable
          key={action.id}
          testID={`floating-action-${action.id}`}
          accessibilityRole="button"
          accessibilityLabel={action.label}
          onPress={action.onPress}
          style={({ pressed }) => [styles.action, pressed ? styles.actionPressed : null]}
        >
          <View style={[styles.iconWrap, { backgroundColor: "rgba(255,255,255,0.08)" }]}>
            <Ionicons name={action.icon} size={18} color={palette.coral} />
          </View>
          <Text style={[styles.label, { color: colors.text }]}>{action.label}</Text>
        </Pressable>
      ))}
    </BlurView>
  );
}

const styles = StyleSheet.create({
  dock: {
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10
  },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 999
  },
  actionPressed: {
    opacity: 0.72
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center"
  },
  label: {
    fontSize: 12,
    fontWeight: "700"
  }
});
