import { StyleSheet, Text, View } from "react-native";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { CardSurface } from "@/components/common/CardSurface";

type DemoControlStripProps = {
  onRefresh: () => void;
  onOpenInspector: () => void;
  onResetDemo: () => void;
  footnote: string;
};

export function DemoControlStrip({ onRefresh, onOpenInspector, onResetDemo, footnote }: DemoControlStripProps) {
  return (
    <View style={styles.section}>
      <Text style={styles.label}>Quick tools</Text>
      <CardSurface backgroundColor="#FFFFFF" borderColor="#ECE7E1" padding={14} gap={10}>
        <View style={styles.row}>
          <ActionPillButton label="Refresh status" onPress={onRefresh} backgroundColor="#FFFFFF" textColor="#171717" borderColor="#ECE7E1" fullWidth={false} minHeight={42} fontSize={12} />
          <ActionPillButton label="Open Inspector" onPress={onOpenInspector} backgroundColor="#FFFFFF" textColor="#171717" borderColor="#ECE7E1" fullWidth={false} minHeight={42} fontSize={12} />
          <ActionPillButton label="Reset session" onPress={onResetDemo} backgroundColor="#FFF8F0" textColor="#C84A2A" borderColor="#FFD9AE" fullWidth={false} minHeight={42} fontSize={12} />
        </View>
        <Text style={styles.footnote}>{footnote}</Text>
      </CardSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 10,
    marginTop: 4
  },
  label: {
    color: "#E97800",
    textTransform: "uppercase",
    letterSpacing: 1,
    fontWeight: "700",
    fontSize: 12
  },
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  footnote: {
    color: "#6F6F73",
    fontSize: 11,
    lineHeight: 16
  }
});
