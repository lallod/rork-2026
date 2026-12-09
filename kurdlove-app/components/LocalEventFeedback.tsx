import React from "react";
import { StyleSheet, View } from "react-native";
import { RefreshCw } from "lucide-react-native";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";

export default function LocalEventFeedback({ readError, fetching, onRetry }: {
  readError: boolean; fetching: boolean; onRetry: () => void;
}) {
  const { colors } = useTheme();
  if (!readError) return null;
  return <View style={styles.row} testID="local-events-error">
    <Text accessibilityRole="alert" style={[styles.message, { color: colors.destructive }]}>
      Could not load events on this device. Your saved data has not been changed.
    </Text>
    <TouchableOpacity testID="local-events-retry" accessibilityRole="button" accessibilityLabel="Retry loading events" accessibilityState={{ disabled: fetching, busy: fetching }} disabled={fetching} onPress={onRetry} style={styles.retry}>
      <RefreshCw size={18} color={colors.primary} />
    </TouchableOpacity>
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 4 },
  message: { flex: 1, flexShrink: 1, fontSize: 12, lineHeight: 18 },
  retry: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
});
