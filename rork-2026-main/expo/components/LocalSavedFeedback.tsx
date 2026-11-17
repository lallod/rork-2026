import React from "react";
import { StyleSheet, View } from "react-native";
import { RefreshCw } from "lucide-react-native";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";

interface Props {
  readError: boolean;
  writeError?: boolean;
  fetching: boolean;
  onRetry: () => void;
}

export default function LocalSavedFeedback({ readError, writeError, fetching, onRetry }: Props) {
  const { colors } = useTheme();
  if (!readError && !writeError) return null;
  return (
    <View style={styles.row} testID="local-saved-error">
      <Text accessibilityRole="alert" style={[styles.message, { color: colors.destructive }]}>
        {readError ? "Could not load saved items on this device." : "Could not confirm saved item. Try again."}
      </Text>
      {readError && <TouchableOpacity testID="local-saved-retry" accessibilityRole="button" accessibilityLabel="Retry loading saved items" accessibilityState={{ disabled: fetching, busy: fetching }} disabled={fetching} onPress={onRetry} style={styles.retry}>
        <RefreshCw size={18} color={colors.primary} />
      </TouchableOpacity>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 4 },
  message: { flex: 1, flexShrink: 1, fontSize: 12, lineHeight: 18 },
  retry: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
});
