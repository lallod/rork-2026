import { Pressable, StyleSheet, Text, View } from "react-native";
import { radius } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

type DemoGuideBannerProps = {
  title: string;
  body: string;
  onDismiss: () => void;
};

export function DemoGuideBanner({ title, body, onDismiss }: DemoGuideBannerProps) {
  const { colors } = useTheme();

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.accent }]}>
      <Text style={[styles.label, { color: colors.accent }]}>Quick Guide</Text>
      <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
      <Text style={[styles.body, { color: colors.muted }]}>{body}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close guide"
        onPress={onDismiss}
        style={({ pressed }) => [
          styles.button,
          {
            backgroundColor: colors.background,
            borderColor: colors.border,
            opacity: pressed ? 0.72 : 1
          }
        ]}
      >
        <Text style={[styles.buttonText, { color: colors.text }]}>Close guide</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: 18,
    gap: 8
  },
  label: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase"
  },
  title: {
    fontSize: 18,
    fontWeight: "800"
  },
  body: {
    fontSize: 14,
    lineHeight: 20
  },
  button: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 4
  },
  buttonText: {
    fontSize: 13,
    fontWeight: "800"
  }
});
