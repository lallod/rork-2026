import { StyleSheet, Text, View } from "react-native";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { CardSurface } from "@/components/common/CardSurface";

type ActiveSessionStripProps = {
  title: string;
  city: string;
  destination: string;
  onOpen: () => void;
};

export function ActiveSessionStrip({ title, city, destination, onOpen }: ActiveSessionStripProps) {
  return (
    <CardSurface backgroundColor="#FFF8F0" borderColor="#FFD9AE" padding={16} gap={12} direction="row" style={styles.root}>
      <View style={styles.copy}>
        <Text style={styles.eyebrow}>Active session</Text>
        <Text style={styles.title}>{title}</Text>
        <View style={styles.metaRow}>
          <BadgeLabel label={city} textColor="#171717" backgroundColor="#FFFFFF" borderColor="#FFD9AE" />
          <Text style={styles.body}>| {destination}</Text>
        </View>
      </View>
      <ActionPillButton label="Open" onPress={onOpen} backgroundColor="#FF8A00" textColor="#FFF8F0" fullWidth={false} minHeight={40} fontSize={12} />
    </CardSurface>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12
  },
  copy: {
    flex: 1,
    gap: 4
  },
  eyebrow: {
    color: "#E97800",
    textTransform: "uppercase",
    letterSpacing: 1,
    fontWeight: "800",
    fontSize: 11
  },
  title: {
    color: "#171717",
    fontSize: 16,
    fontWeight: "800"
  },
  body: {
    color: "#6F6F73",
    fontSize: 12,
    lineHeight: 17
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap"
  }
});
