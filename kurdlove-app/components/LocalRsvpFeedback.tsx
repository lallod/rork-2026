import React from "react";
import { StyleSheet, View } from "react-native";
import { RefreshCw } from "lucide-react-native";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";

export default function LocalRsvpFeedback({ readError, writeError = false, fetching, onRetry }: {
  readError: boolean; writeError?: boolean; fetching: boolean; onRetry: () => void;
}) {
  const { colors } = useTheme();
  if (!readError && !writeError) return null;
  return <View style={styles.row} testID="local-rsvp-error">
    <Text accessibilityRole="alert" style={[styles.message, { color: colors.destructive }]}>
      {readError ? "Could not load your RSVP status on this device." : "Could not confirm RSVP. Try again."}
    </Text>
    {readError && <TouchableOpacity testID="local-rsvp-retry" accessibilityRole="button" accessibilityLabel="Retry loading RSVP status" accessibilityState={{ disabled: fetching, busy: fetching }} disabled={fetching} onPress={onRetry} style={styles.retry}>
      <RefreshCw size={18} color={colors.primary} />
    </TouchableOpacity>}
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 4 },
  message: { flex: 1, flexShrink: 1, fontSize: 12, lineHeight: 18 },
  retry: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
});
