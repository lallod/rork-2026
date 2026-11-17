import { Pressable, StyleSheet, Text, View } from "react-native";
import { radius } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

type SegmentedTabItem = {
  id: string;
  label: string;
};

export function SegmentedTabs({
  items,
  activeId,
  onChange
}: {
  items: SegmentedTabItem[];
  activeId: string;
  onChange: (id: string) => void;
}) {
  const { colors } = useTheme();

  return (
    <View style={[styles.root, { backgroundColor: colors.card, borderColor: colors.border }]}>
      {items.map((item) => {
        const selected = item.id === activeId;
        return (
          <Pressable
            key={item.id}
            accessibilityRole="tab"
            accessibilityLabel={item.label}
            accessibilityState={{ selected }}
            style={[
              styles.tab,
              {
                backgroundColor: selected ? colors.accent : "transparent"
              }
            ]}
            onPress={() => onChange(item.id)}
          >
            <Text style={[styles.label, { color: selected ? "#FFFFFF" : colors.text }]}>{item.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: 4,
    flexDirection: "row",
    gap: 4
  },
  tab: {
    flex: 1,
    minHeight: 42,
    borderRadius: radius.lg,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12
  },
  label: {
    fontSize: 13,
    fontWeight: "700"
  }
});
