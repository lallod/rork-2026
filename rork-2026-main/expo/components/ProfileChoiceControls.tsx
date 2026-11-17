import React, { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text, LocalizedTextInput as TextInput } from "@/components/LocalizedText";

import {
  BookOpen,
  BriefcaseBusiness,
  Camera,
  ChefHat,
  ChevronDown,
  CircleDot,
  Clapperboard,
  Coffee,
  Dumbbell,
  Flame,
  Footprints,
  Heart,
  House,
  Landmark,
  Languages,
  Laptop,
  Mic2,
  Mountain,
  MapPin,
  Music2,
  Plane,
  Search,
  Shirt,
  Sparkles,
  Utensils,
  UsersRound,
  X,
} from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import type { ProfileChoiceIconName, ProfileChoiceOption } from "@/lib/profile/profileOptions";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";

type ChoiceGridProps = {
  label: string;
  options: ProfileChoiceOption[] | string[];
  value?: string;
  values?: string[];
  onChange?: (value: string) => void;
  onToggle?: (value: string) => void;
  disabled?: boolean;
  clearable?: boolean;
  minSelected?: number;
  searchable?: boolean;
  searchPlaceholder?: string;
  initialVisibleCount?: number;
  compact?: boolean;
  defaultIcon?: ProfileChoiceIconName;
  testIDPrefix: string;
};

function normalizeOptions(options: ProfileChoiceOption[] | string[]): ProfileChoiceOption[] {
  return options.map((option) => typeof option === "string" ? { label: option, value: option } : option);
}

const CHOICE_ICON_COMPONENTS: Record<ProfileChoiceIconName, typeof BookOpen> = {
  book: BookOpen,
  briefcase: BriefcaseBusiness,
  camera: Camera,
  chef: ChefHat,
  cinema: Clapperboard,
  coffee: Coffee,
  dance: Footprints,
  fitness: Dumbbell,
  flame: Flame,
  food: Utensils,
  football: CircleDot,
  history: Landmark,
  heart: Heart,
  home: House,
  language: Languages,
  "map-pin": MapPin,
  microphone: Mic2,
  music: Music2,
  nature: Mountain,
  plane: Plane,
  shirt: Shirt,
  sparkles: Sparkles,
  technology: Laptop,
  users: UsersRound,
};

function ClearChoiceButton({ label, disabled, onClear, testIDPrefix }: { label: string; disabled?: boolean; onClear: () => void; testIDPrefix: string }) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  return (
    <TouchableOpacity
      testID={`${testIDPrefix}-clear`}
      accessibilityRole="button"
      accessibilityLabel={`${t("Clear")}: ${t(label)}`}
      accessibilityState={{ disabled }}
      aria-disabled={disabled}
      disabled={disabled}
      style={[styles.clearButton, disabled && styles.disabled]}
      onPress={() => { if (!disabled) onClear(); }}
      activeOpacity={disabled ? 1 : 0.75}
    >
      <X size={16} color={colors.primary} />
      <Text style={[styles.clearText, { color: colors.primary }]}>Clear</Text>
    </TouchableOpacity>
  );
}

export function ChoiceGrid({ label, options, value, values, onChange, onToggle, disabled, clearable = false, minSelected, searchable = false, searchPlaceholder, initialVisibleCount = 16, compact = false, defaultIcon, testIDPrefix }: ChoiceGridProps) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const normalizedOptions = useMemo(() => normalizeOptions(options), [options]);
  const selectedValues = values ?? (value ? [value] : []);
  const normalizedQuery = query.trim().toLowerCase();
  const visibleOptions = (() => {
    if (!searchable) return normalizedOptions;
    if (normalizedQuery) {
      return normalizedOptions.filter((option) => {
        const searchableText = [option.label, t(option.label), option.value, ...(option.keywords ?? [])].join(" ").toLowerCase();
        return searchableText.includes(normalizedQuery);
      });
    }
    if (showAll || normalizedOptions.length <= initialVisibleCount) return normalizedOptions;

    const selected = normalizedOptions.filter((option) => selectedValues.includes(option.value));
    return [...selected, ...normalizedOptions]
      .filter((option, index, all) => all.findIndex((candidate) => candidate.value === option.value) === index)
      .slice(0, Math.max(initialVisibleCount, selected.length));
  })();

  return (
    <View style={[styles.group, compact && styles.groupCompact]}>
      <View style={styles.labelRow}>
        <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
        {clearable && !values && value && onChange ? (
          <ClearChoiceButton label={label} disabled={disabled} onClear={() => onChange("")} testIDPrefix={testIDPrefix} />
        ) : null}
        {minSelected !== undefined ? (
          <Text style={[styles.hint, { color: selectedValues.length >= minSelected ? colors.mutedForeground : colors.warning }]}>
            {selectedValues.length}/{minSelected} minimum
          </Text>
        ) : null}
      </View>
      {searchable ? (
        <View style={[styles.searchBox, compact && styles.searchBoxCompact, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
          <Search size={16} color={colors.mutedForeground} />
          <TextInput
            testID={`${testIDPrefix}-search`}
            accessibilityLabel={`${t("Search")}: ${t(label)}`}
            style={[styles.searchInput, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]}
            value={query}
            onChangeText={disabled ? () => {} : setQuery}
            placeholder={searchPlaceholder ? t(searchPlaceholder) : `${t("Search")}: ${t(label)}`}
            placeholderTextColor={colors.mutedForeground}
            editable={!disabled}
          />
        </View>
      ) : null}
      <View
        accessibilityRole={values ? undefined : "radiogroup"}
        accessibilityLabel={values ? undefined : `${t(label)}: ${t("choices")}`}
        style={styles.grid}
      >
        {visibleOptions.map((option) => {
          const selected = selectedValues.includes(option.value);
          const iconName = option.icon ?? defaultIcon;
          const OptionIcon = iconName ? CHOICE_ICON_COMPONENTS[iconName] : null;
          const handlePress = () => {
            if (disabled) return;
            if (values) {
              onToggle?.(option.value);
              return;
            }
            onChange?.(option.value);
          };

          return (
            <TouchableOpacity
              key={option.value}
              testID={`${testIDPrefix}-${option.value.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              accessibilityRole={values ? "checkbox" : "radio"}
              accessibilityLabel={`${t(label)}: ${t(option.label)}`}
              accessibilityState={{ checked: selected, disabled }}
              aria-checked={selected}
              aria-disabled={disabled}
              disabled={disabled}
              style={[
                styles.chip,
                compact && styles.chipCompact,
                {
                  backgroundColor: selected ? colors.primary : colors.card,
                  borderColor: selected ? colors.primary : colors.primary + "33",
                  borderWidth: selected ? 2 : 1,
                  opacity: disabled ? 0.55 : 1,
                },
              ]}
              onPress={handlePress}
              activeOpacity={disabled ? 1 : 0.75}
            >
              <View style={styles.chipContent}>
                {OptionIcon ? <OptionIcon size={compact ? 13 : 14} strokeWidth={1.9} color={selected ? colors.primaryButtonText : colors.primary} /> : null}
                <Text style={[styles.chipText, compact && styles.chipTextCompact, { color: selected ? colors.primaryButtonText : colors.primary }]}>{option.label}</Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
      {searchable && !normalizedQuery && normalizedOptions.length > initialVisibleCount ? (
        <TouchableOpacity
          testID={`${testIDPrefix}-toggle-all`}
          accessibilityRole="button"
          accessibilityLabel={showAll ? `Show fewer ${label.toLowerCase()} choices` : `Show all ${label.toLowerCase()} choices`}
          accessibilityState={{ disabled, expanded: showAll }}
          aria-disabled={disabled}
          aria-expanded={showAll}
          disabled={disabled}
          onPress={() => setShowAll((current) => !current)}
          activeOpacity={disabled ? 1 : 0.75}
        >
          <Text style={[styles.selectedText, { color: colors.primary }]}>
            {showAll ? "Show fewer" : `View all ${normalizedOptions.length} choices`}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

type SearchableChoicePickerProps = {
  label: string;
  value: string;
  options: ProfileChoiceOption[];
  onChange: (value: string) => void;
  placeholder: string;
  disabled?: boolean;
  testIDPrefix: string;
};

export function SearchableChoicePicker({ label, value, options, onChange, placeholder, disabled, testIDPrefix }: SearchableChoicePickerProps) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLowerCase();
  const filteredOptions = useMemo(() => {
    if (!normalizedQuery) return options.slice(0, 16);
    return options
      .filter((option) => {
        const searchable = [option.label, t(option.label), option.value, ...(option.keywords ?? [])].join(" ").toLowerCase();
        return searchable.includes(normalizedQuery);
      })
      .slice(0, 20);
  }, [normalizedQuery, options, t]);

  return (
    <View style={styles.group}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <View style={[styles.searchBox, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
        <Search size={16} color={colors.mutedForeground} />
        <TextInput
          testID={`${testIDPrefix}-search`}
          accessibilityLabel={`${t("Search")}: ${t(label)}`}
          style={[styles.searchInput, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]}
          value={query}
          onChangeText={disabled ? () => {} : setQuery}
          placeholder={t(placeholder)}
          placeholderTextColor={colors.mutedForeground}
          editable={!disabled}
        />
      </View>
      {value ? (
        <Text style={[styles.selectedText, { color: colors.mutedForeground }]}>Selected: {value}</Text>
      ) : null}
      <View accessibilityRole="radiogroup" accessibilityLabel={`${t(label)}: ${t("choices")}`} style={styles.grid}>
        {filteredOptions.map((option) => {
          const selected = option.value === value;
          const OptionIcon = option.icon ? CHOICE_ICON_COMPONENTS[option.icon] : null;
          return (
            <TouchableOpacity
              key={option.value}
              testID={`${testIDPrefix}-${option.value.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              accessibilityRole="radio"
              accessibilityLabel={`${t(label)}: ${t(option.label)}`}
              accessibilityState={{ checked: selected, disabled }}
              aria-checked={selected}
              aria-disabled={disabled}
              disabled={disabled}
              style={[
                styles.chip,
                {
                  backgroundColor: selected ? colors.primary : colors.card,
                  borderColor: selected ? colors.primary : colors.primary + "33",
                  borderWidth: selected ? 2 : 1,
                  opacity: disabled ? 0.55 : 1,
                },
              ]}
              onPress={() => onChange(option.value)}
              activeOpacity={disabled ? 1 : 0.75}
            >
              <View style={styles.chipContent}>
                {OptionIcon ? <OptionIcon size={14} strokeWidth={2.2} color={selected ? colors.primaryButtonText : colors.primary} /> : null}
                <Text style={[styles.chipText, { color: selected ? colors.primaryButtonText : colors.primary }]}>{option.label}</Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

type DropdownChoicePickerProps = {
  label: string;
  value: string;
  options: ProfileChoiceOption[];
  onChange: (value: string) => void;
  placeholder: string;
  disabled?: boolean;
  clearable?: boolean;
  searchable?: boolean;
  compact?: boolean;
  icon?: ProfileChoiceIconName;
  testIDPrefix: string;
};

export function DropdownChoicePicker({ label, value, options, onChange, placeholder, disabled, clearable = false, searchable = false, compact = false, icon, testIDPrefix }: DropdownChoicePickerProps) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = options.find((option) => option.value === value);
  const normalizedQuery = query.trim().toLowerCase();
  const filteredOptions = useMemo(() => {
    if (!searchable || !normalizedQuery) return options;
    return options.filter((option) => {
      const searchableText = [option.label, t(option.label), option.value, ...(option.keywords ?? [])].join(" ").toLowerCase();
      return searchableText.includes(normalizedQuery);
    });
  }, [normalizedQuery, options, searchable, t]);
  const LeadingIcon = icon ? CHOICE_ICON_COMPONENTS[icon] : null;

  return (
    <View style={[styles.group, compact && styles.groupCompact]}>
      <View style={styles.labelRow}>
        <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
        {clearable && value ? (
          <ClearChoiceButton label={label} disabled={disabled} testIDPrefix={testIDPrefix} onClear={() => {
            onChange("");
            setOpen(false);
            setQuery("");
          }} />
        ) : null}
      </View>
      <TouchableOpacity
        testID={`${testIDPrefix}-dropdown`}
        accessibilityRole="button"
        accessibilityLabel={`${t(label)}: ${t("choices")}`}
        accessibilityState={{ expanded: open, disabled }}
        disabled={disabled}
        style={[styles.dropdownButton, compact && styles.dropdownButtonCompact, { backgroundColor: colors.card, borderColor: open ? colors.primary : colors.cardBorder }, disabled && styles.disabled]}
        onPress={() => { if (!disabled) setOpen((current) => !current); }}
        activeOpacity={disabled ? 1 : 0.75}
      >
        <View style={styles.dropdownValue}>
          {LeadingIcon ? <LeadingIcon size={15} strokeWidth={1.9} color={colors.primary} /> : null}
          <Text style={[styles.dropdownText, { color: selected ? colors.foreground : colors.mutedForeground }]} numberOfLines={1}>
            {selected?.label ?? (value || placeholder)}
          </Text>
        </View>
        <ChevronDown size={18} color={colors.primary} />
      </TouchableOpacity>
      {open ? (
        <View style={[styles.dropdownMenu, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          {searchable ? (
            <View style={[styles.searchBox, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
              <Search size={15} color={colors.mutedForeground} />
              <TextInput
                testID={`${testIDPrefix}-search`}
                accessibilityLabel={`${t("Search")}: ${t(label)}`}
                style={[styles.searchInput, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]}
                value={query}
                onChangeText={disabled ? () => {} : setQuery}
                editable={!disabled}
                placeholder="Search..."
                placeholderTextColor={colors.mutedForeground}
              />
            </View>
          ) : null}
          <View accessibilityRole="menu" accessibilityLabel={`${t(label)}: ${t("choices")}`} style={styles.dropdownOptions}>
            {filteredOptions.slice(0, 24).map((option) => {
              const isSelected = option.value === value;
              return (
                <TouchableOpacity
                  key={option.value}
                  testID={`${testIDPrefix}-${option.value.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                  accessibilityRole="menuitem"
                  accessibilityLabel={`${t(label)}: ${t(option.label)}`}
                  accessibilityState={{ disabled }}
                  aria-disabled={disabled}
                  disabled={disabled}
                  style={[styles.dropdownOption, { backgroundColor: isSelected ? colors.primary + "14" : "transparent" }]}
                  onPress={() => {
                    if (disabled) return;
                    onChange(option.value);
                    setOpen(false);
                    setQuery("");
                  }}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.dropdownOptionText, { color: isSelected ? colors.primary : colors.foreground }]}>{option.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 10, marginTop: 12 },
  groupCompact: { gap: 7, marginTop: 8 },
  labelRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 },
  label: { flexShrink: 1, fontSize: 12, fontWeight: "800" as const, letterSpacing: 0, textTransform: "uppercase" as const },
  clearButton: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
  clearText: { fontSize: 12, fontWeight: "600" as const },
  hint: { fontSize: 11, fontWeight: "700" as const },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8, rowGap: 9 },
  chip: {
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1.3,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  chipCompact: { minHeight: 36, borderRadius: 8, paddingHorizontal: 10 },
  chipContent: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%" },
  chipText: { flexShrink: 1, fontSize: 13, fontWeight: "600" as const, letterSpacing: 0 },
  chipTextCompact: { fontSize: 12 },
  searchBox: {
    minHeight: 50,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  searchInput: { flex: 1, minHeight: 42, fontSize: 14, fontWeight: "600" as const },
  searchBoxCompact: { minHeight: 44, paddingHorizontal: 12 },
  selectedText: { fontSize: 11.5, fontWeight: "700" as const },
  dropdownButton: { minHeight: 56, borderRadius: 8, borderWidth: 1, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  dropdownButtonCompact: { minHeight: 44, paddingHorizontal: 12 },
  dropdownValue: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8 },
  dropdownText: { flex: 1, fontSize: 14, fontWeight: "600" as const },
  dropdownMenu: { borderRadius: 8, borderWidth: 1, padding: 8, gap: 8 },
  dropdownOptions: { gap: 4 },
  dropdownOption: { minHeight: 44, borderRadius: 6, paddingHorizontal: 12, justifyContent: "center" },
  dropdownOptionText: { fontSize: 13, fontWeight: "600" as const },
  disabled: { opacity: 0.55 },
});
