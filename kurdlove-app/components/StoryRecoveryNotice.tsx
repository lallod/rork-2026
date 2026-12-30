import { StyleSheet, View } from "react-native";
import { HelpCircle, RotateCcw, X } from "lucide-react-native";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";

type Props = { visible: boolean; error: boolean; busy: boolean; canRemove: boolean; needsHelp?: boolean;
  onResume: () => void; onRemove: () => void; onHelp?: () => void };

export default function StoryRecoveryNotice({ visible, error, busy, canRemove, needsHelp, onResume, onRemove, onHelp }: Props) {
  const { colors } = useTheme();
  if (!visible) return null;
  return <View testID="story-recovery-notice" style={[styles.row, { borderColor: colors.border }]}>
    <Text style={[styles.label, needsHelp && styles.fullWidth, { color: colors.foreground }]}>{needsHelp ? "Story recovery paused" : error ? "Could not restore story" : "Unfinished story"}</Text>
    {needsHelp ? <Text testID="story-recovery-help-description" style={[styles.description, { color: colors.mutedForeground }]}>
      We could not read the saved story status on this device. Your saved attempts are unchanged. Contact support before creating another story.
    </Text> : null}
    <TouchableOpacity testID="story-recovery-resume" accessibilityRole="button" accessibilityLabel={error ? "Retry story recovery" : "Continue unfinished story"}
      accessibilityState={{ busy, disabled: busy }} disabled={busy} onPress={onResume} style={[styles.action, { backgroundColor: colors.secondary }]}>
      <RotateCcw size={17} color={colors.primary} />
      <Text style={{ color: colors.foreground, fontSize: 13 }}>{error ? "Retry" : "Continue"}</Text>
    </TouchableOpacity>
    {needsHelp && onHelp ? <TouchableOpacity testID="story-recovery-help" accessibilityRole="button" accessibilityLabel="Contact support"
      accessibilityState={{ disabled: busy }} disabled={busy} onPress={onHelp} style={[styles.action, { backgroundColor: colors.secondary }]}>
      <HelpCircle size={17} color={colors.primary} />
      <Text style={{ color: colors.foreground, fontSize: 13 }}>Contact support</Text>
    </TouchableOpacity> : null}
    {canRemove && !needsHelp ? <TouchableOpacity testID="story-recovery-remove" accessibilityRole="button" accessibilityLabel="Remove story recovery from this device"
      accessibilityState={{ disabled: busy }} disabled={busy} onPress={onRemove} style={styles.remove}>
      <X size={19} color={colors.mutedForeground} />
    </TouchableOpacity> : null}
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, marginHorizontal: 16, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  label: { flex: 1, minWidth: 110, fontSize: 13 },
  fullWidth: { flexBasis: "100%" },
  description: { width: "100%", fontSize: 13, lineHeight: 20 },
  action: { flexDirection: "row", alignItems: "center", justifyContent: "center", minHeight: 48, gap: 6, paddingHorizontal: 10, borderRadius: 999 },
  remove: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
});
