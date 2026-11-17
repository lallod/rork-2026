import { Pressable, StyleSheet, Text, View } from "react-native";

type QuickPresetItem = {
  key: "fresh-user" | "busy-community" | "events-heavy" | "services-heavy";
  label: string;
  city: string;
  destination: string;
};

type QuickPresetStripProps = {
  presets: readonly QuickPresetItem[];
  activePreset: QuickPresetItem | null;
  onApplyPreset: (preset: QuickPresetItem["key"]) => void;
  onOpenPreset: (preset: QuickPresetItem["key"]) => void;
};

export function QuickPresetStrip({ presets, activePreset, onApplyPreset, onOpenPreset }: QuickPresetStripProps) {
  return (
    <View style={styles.section}>
      <Text style={styles.label}>Quick Presets</Text>
      <View style={styles.row}>
        {presets.map((preset) => {
          const isActive = activePreset?.key === preset.key;

          return (
            <View key={preset.key} style={styles.item}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Apply ${preset.label} preset`}
                accessibilityState={{ selected: isActive }}
                style={[styles.chip, isActive ? styles.chipActive : null]}
                onPress={() => {
                  onApplyPreset(preset.key);
                }}
              >
                <Text style={[styles.chipText, isActive ? styles.chipTextActive : null]}>{preset.label}</Text>
                <Text style={[styles.metaText, isActive ? styles.metaTextActive : null]}>
                  {`${preset.city} | ${preset.destination}`}
                </Text>
              </Pressable>
              {isActive ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${preset.label} preset`}
                  style={styles.openChip}
                  onPress={() => {
                    onOpenPreset(preset.key);
                  }}
                >
                  <Text style={styles.openChipText}>Open</Text>
                </Pressable>
              ) : null}
            </View>
          );
        })}
      </View>
      <Text style={styles.footnote}>Apply a ready community setup instantly without leaving the launcher.</Text>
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
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8
  },
  chip: {
    minHeight: 40,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#ECE7E1",
    backgroundColor: "#FFF8F0",
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
    gap: 2
  },
  chipActive: {
    borderColor: "#FF8A00",
    backgroundColor: "#FFF1E2"
  },
  chipText: {
    color: "#171717",
    fontSize: 12,
    fontWeight: "800"
  },
  chipTextActive: {
    color: "#E97800"
  },
  metaText: {
    color: "#6F6F73",
    fontSize: 10,
    fontWeight: "700"
  },
  metaTextActive: {
    color: "#A85A00"
  },
  openChip: {
    minHeight: 36,
    borderRadius: 999,
    backgroundColor: "#FF8A00",
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center"
  },
  openChipText: {
    color: "#FFF8F0",
    fontSize: 11,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.6
  },
  footnote: {
    color: "#6F6F73",
    fontSize: 11,
    lineHeight: 16
  }
});
