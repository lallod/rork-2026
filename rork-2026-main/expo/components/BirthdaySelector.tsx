import React, { useMemo, useState } from "react";
import { Modal, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { LocalizedPressable as Pressable, LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";

import { Calendar, X } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";
import { buildBirthDate, calculateAgeFromBirthDate, formatBirthDate, MAX_PROFILE_AGE, MIN_PROFILE_AGE, parseBirthDateParts } from "@/lib/profile/birthday";

type Part = "day" | "month" | "year";

type Props = {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  label?: string;
  testIDPrefix?: string;
};

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function optionValues(part: Part) {
  const currentYear = new Date().getUTCFullYear();
  if (part === "day") {
    return Array.from({ length: 31 }, (_, index) => index + 1);
  }
  if (part === "month") {
    return Array.from({ length: 12 }, (_, index) => index + 1);
  }
  return Array.from({ length: MAX_PROFILE_AGE - MIN_PROFILE_AGE + 1 }, (_, index) => currentYear - MIN_PROFILE_AGE - index);
}

export default function BirthdaySelector({ value, onChange, disabled = false, label = "Birthday", testIDPrefix = "birthday" }: Props) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const reducedMotion = useReducedMotion();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const pickerHeight = Math.max(1, height - Math.max(insets.top, 14) - Math.max(insets.bottom, 14));
  const [openPart, setOpenPart] = useState<Part | null>(null);
  const parts = parseBirthDateParts(value);
  const age = calculateAgeFromBirthDate(value);
  const values = useMemo(() => (openPart ? optionValues(openPart) : []), [openPart]);
  const selectedValue = openPart ? parts[openPart] : 0;

  const setPart = (part: Part, nextValue: number) => {
    const next = {
      year: parts.year || new Date().getUTCFullYear() - 29,
      month: parts.month || 1,
      day: parts.day || 1,
      [part]: nextValue,
    };
    const nextBirthDate = buildBirthDate(next.year, next.month, next.day);
    if (nextBirthDate) {
      onChange(nextBirthDate);
    }
    setOpenPart(null);
  };

  const renderValue = (part: Part) => {
    if (part === "day") return parts.day ? String(parts.day).padStart(2, "0") : "Day";
    if (part === "month") return parts.month ? MONTHS[parts.month - 1] : "Month";
    return parts.year ? String(parts.year) : "Year";
  };

  return (
    <View style={styles.wrap}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <View style={styles.row}>
        {(["day", "month", "year"] as const).map((part) => (
          <TouchableOpacity
            key={part}
            testID={`${testIDPrefix}-${part}`}
            accessibilityRole="button"
            accessibilityLabel={`${label} ${part}`}
            accessibilityValue={{ text: t(renderValue(part)) }}
            accessibilityState={{ disabled }}
            aria-disabled={disabled}
            disabled={disabled}
            activeOpacity={disabled ? 1 : 0.75}
            onPress={() => setOpenPart(part)}
            style={[styles.partButton, { backgroundColor: colors.secondary, borderColor: colors.border }, disabled && styles.disabled]}
          >
            <Calendar size={14} color={colors.mutedForeground} />
            <Text style={[styles.partText, { color: parts[part] ? colors.foreground : colors.mutedForeground }]}>{renderValue(part)}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Text style={[styles.hint, { color: colors.mutedForeground }]}>
        {value ? `${formatBirthDate(value)}${age > 0 ? ` · public age ${age}` : ""}` : "Choose day, month, and year. Full birthday stays private."}
      </Text>

      <Modal transparent visible={Boolean(openPart)} animationType={reducedMotion ? "none" : "fade"} onRequestClose={() => setOpenPart(null)}>
        <View style={[styles.backdrop, { paddingTop: Math.max(insets.top, 14), paddingBottom: Math.max(insets.bottom, 14) }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpenPart(null)} />
          <View testID={`${testIDPrefix}-picker`} style={[styles.modalCard, { maxHeight: Math.min(480, pickerHeight), backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <View style={styles.modalHeading}>
                <Text style={[styles.modalTitle, { color: colors.foreground }]}>{`Choose ${openPart}`}</Text>
                <Text style={[styles.modalSubtitle, { color: colors.mutedForeground }]}>Your full birthday stays private.</Text>
              </View>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close birthday picker" onPress={() => setOpenPart(null)} style={[styles.closeButton, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <X size={18} color={colors.foreground} />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.options} contentContainerStyle={styles.optionsContent} showsVerticalScrollIndicator={openPart === "year"}>
              {values.map((item) => (
                <TouchableOpacity
                  key={item}
                  testID={`${testIDPrefix}-${openPart}-option-${item}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: selectedValue === item }}
                  style={[
                    styles.option,
                    openPart === "day" ? styles.dayOption : styles.wideOption,
                    { backgroundColor: selectedValue === item ? colors.primary : colors.secondary, borderColor: selectedValue === item ? colors.primary : colors.border },
                  ]}
                  onPress={() => openPart && setPart(openPart, item)}
                >
                  <Text style={[styles.optionText, { color: selectedValue === item ? colors.primaryButtonText : colors.foreground }]}>{openPart === "month" ? MONTHS[item - 1] : item}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 8,
  },
  label: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0,
    textTransform: "uppercase",
  },
  row: {
    flexDirection: "row",
    gap: 8,
  },
  partButton: {
    alignItems: "center",
    borderRadius: 8,
    borderWidth: 1,
    flex: 1,
    flexDirection: "row",
    gap: 5,
    minHeight: 56,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  partText: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: "800",
  },
  hint: {
    fontSize: 12,
    fontWeight: "700",
    lineHeight: 17,
  },
  disabled: {
    opacity: 0.6,
  },
  backdrop: {
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.34)",
    flex: 1,
    justifyContent: "flex-end",
    padding: 14,
  },
  modalCard: {
    borderRadius: 12,
    borderWidth: 1,
    maxWidth: 420,
    overflow: "hidden",
    width: "100%",
  },
  modalHeader: {
    alignItems: "center",
    borderBottomWidth: 1,
    flexDirection: "row",
    gap: 12,
    justifyContent: "space-between",
    padding: 14,
  },
  modalHeading: {
    flex: 1,
    gap: 2,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "900",
    textTransform: "capitalize",
  },
  modalSubtitle: {
    fontSize: 12,
    fontWeight: "600",
  },
  closeButton: {
    alignItems: "center",
    borderRadius: 8,
    borderWidth: 1,
    height: 48,
    justifyContent: "center",
    width: 48,
  },
  options: {
    flexShrink: 1,
  },
  optionsContent: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    padding: 12,
  },
  option: {
    alignItems: "center",
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 48,
    minWidth: 48,
    paddingVertical: 8,
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  dayOption: {
    flexBasis: 48,
    flexGrow: 1,
    maxWidth: 64,
  },
  wideOption: {
    flexBasis: "30%",
    flexGrow: 1,
    maxWidth: "32%",
  },
  optionText: {
    fontSize: 16,
    fontWeight: "800",
    textAlign: "center",
  },
});
