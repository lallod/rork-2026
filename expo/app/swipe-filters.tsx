import React, { useState, useCallback } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Switch, Platform } from "react-native";
import { Stack, router } from "expo-router";
import { MapPin, Calendar, Heart, Globe, Sparkles, Crown, ChevronLeft } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const AGE_RANGES = ["18-24", "25-30", "31-35", "36-40", "40+"];
const DISTANCE_OPTIONS = ["5 km", "15 km", "30 km", "50 km", "100 km", "Anywhere"];
const REGIONS = ["All", "Erbil", "Sulaymaniyah", "Duhok", "Kirkuk", "Diaspora"];

export default function SwipeFiltersScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const topInset = Platform.OS === "web" ? 67 : insets.top;
  const [selectedAge, setSelectedAge] = useState("25-30");
  const [selectedDistance, setSelectedDistance] = useState("50 km");
  const [selectedRegion, setSelectedRegion] = useState("All");
  const [showVerifiedOnly, setShowVerifiedOnly] = useState(false);
  const [showOnlineOnly, setShowOnlineOnly] = useState(false);
  const [showWithPhotosOnly, setShowWithPhotosOnly] = useState(true);

  const handleApply = useCallback(() => { router.back(); }, []);
  const handleReset = useCallback(() => { setSelectedAge("25-30"); setSelectedDistance("50 km"); setSelectedRegion("All"); setShowVerifiedOnly(false); setShowOnlineOnly(false); setShowWithPhotosOnly(true); }, []);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.navHeader, { paddingTop: topInset, backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <TouchableOpacity style={styles.navBackBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <ChevronLeft size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.navTitle, { color: colors.foreground }]}>Filters</Text>
        <TouchableOpacity style={styles.navBackBtn} onPress={handleReset} activeOpacity={0.7}>
          <Text style={[styles.resetText, { color: colors.primary }]}>Reset</Text>
        </TouchableOpacity>
      </View>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {[
          { title: "Age Range", icon: Calendar, iconColor: colors.accent, options: AGE_RANGES, selected: selectedAge, setter: setSelectedAge },
          { title: "Maximum Distance", icon: MapPin, iconColor: colors.accent, options: DISTANCE_OPTIONS, selected: selectedDistance, setter: setSelectedDistance },
          { title: "Region", icon: Globe, iconColor: colors.accent, options: REGIONS, selected: selectedRegion, setter: setSelectedRegion },
        ].map((section) => (
          <View key={section.title} style={styles.section}>
            <View style={styles.sectionHeader}><section.icon size={16} color={section.iconColor} /><Text style={[styles.sectionTitle, { color: colors.foreground }]}>{section.title}</Text></View>
            <View style={styles.chipRow}>
              {section.options.map((opt) => (
                <TouchableOpacity key={opt} style={[styles.chip, { backgroundColor: colors.card, borderColor: colors.cardBorder }, section.selected === opt && { backgroundColor: colors.primary + "1F", borderColor: colors.primary }]} onPress={() => section.setter(opt)} activeOpacity={0.7}>
                  <Text style={[styles.chipText, { color: colors.mutedForeground }, section.selected === opt && { color: colors.primary }]}>{opt}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ))}

        <View style={[styles.toggleSection, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          {[
            { label: "Verified Only", desc: "Show only verified profiles", icon: <Sparkles size={16} color={colors.info} />, value: showVerifiedOnly, setter: setShowVerifiedOnly },
            { label: "Online Now", desc: "Show only people who are online", icon: <View style={[styles.onlineDot, { backgroundColor: colors.onlineGreen }]} />, value: showOnlineOnly, setter: setShowOnlineOnly },
            { label: "With Photos Only", desc: "Profiles with at least one photo", icon: <Heart size={16} color={colors.primary} />, value: showWithPhotosOnly, setter: setShowWithPhotosOnly },
          ].map((toggle, idx, arr) => (
            <View key={toggle.label}>
              <View style={styles.toggleRow}>
                <View style={styles.toggleInfo}>
                  {toggle.icon}
                  <View><Text style={[styles.toggleLabel, { color: colors.foreground }]}>{toggle.label}</Text><Text style={[styles.toggleDesc, { color: colors.mutedForeground }]}>{toggle.desc}</Text></View>
                </View>
                <Switch value={toggle.value} onValueChange={toggle.setter} trackColor={{ false: colors.border, true: colors.primary }} thumbColor={colors.isDark ? colors.foreground : "#FFFFFF"} />
              </View>
              {idx < arr.length - 1 && <View style={[styles.toggleDivider, { backgroundColor: colors.border }]} />}
            </View>
          ))}
        </View>

        <View style={[styles.premiumBanner, { backgroundColor: colors.warning + "14", borderColor: colors.warning + "33" }]}>
          <Crown size={20} color={colors.warning} />
          <View style={styles.premiumInfo}><Text style={[styles.premiumTitle, { color: colors.warning }]}>Advanced Filters</Text><Text style={[styles.premiumDesc, { color: colors.mutedForeground }]}>Education, height, religion, and more</Text></View>
          <TouchableOpacity style={[styles.premiumBtn, { backgroundColor: colors.warning }]} activeOpacity={0.7} onPress={() => router.push("/premium")}><Text style={[styles.premiumBtnText, { color: colors.background }]}>Upgrade</Text></TouchableOpacity>
        </View>
      </ScrollView>

      <View style={[styles.footer, { backgroundColor: colors.secondary, borderTopColor: colors.border }]}>
        <TouchableOpacity style={[styles.applyBtn, { backgroundColor: colors.primary }]} onPress={handleApply} activeOpacity={0.7}>
          <Text style={[styles.applyBtnText, { color: colors.primaryButtonText }]}>Apply Filters</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, scrollContent: { paddingBottom: 100 }, resetText: { fontSize: 14, fontWeight: "600" as const },
  navHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  navBackBtn: { width: 44, height: 44, justifyContent: "center", alignItems: "center" },
  navTitle: { fontSize: 17, fontWeight: "700" as const },
  section: { paddingHorizontal: 16, paddingTop: 20 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 12 },
  sectionTitle: { fontSize: 16, fontWeight: "700" as const },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderRadius: 20, paddingHorizontal: 18, paddingVertical: 10, borderWidth: 1 },
  chipText: { fontSize: 13, fontWeight: "600" as const },
  toggleSection: { marginHorizontal: 16, marginTop: 22, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  toggleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 12 },
  toggleInfo: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1 },
  toggleLabel: { fontSize: 14, fontWeight: "600" as const },
  toggleDesc: { fontSize: 11, marginTop: 1 },
  toggleDivider: { height: StyleSheet.hairlineWidth, marginLeft: 44 },
  onlineDot: { width: 16, height: 16, borderRadius: 8 },
  premiumBanner: { flexDirection: "row", alignItems: "center", marginHorizontal: 16, marginTop: 22, borderRadius: 16, padding: 16, borderWidth: 1 },
  premiumInfo: { flex: 1, marginLeft: 12 },
  premiumTitle: { fontSize: 14, fontWeight: "700" as const },
  premiumDesc: { fontSize: 11, marginTop: 2 },
  premiumBtn: { borderRadius: 16, paddingHorizontal: 16, paddingVertical: 8 },
  premiumBtnText: { fontSize: 12, fontWeight: "700" as const },
  footer: { position: "absolute", bottom: 0, left: 0, right: 0, borderTopWidth: StyleSheet.hairlineWidth, padding: 16, paddingBottom: 36 },
  applyBtn: { borderRadius: 28, paddingVertical: 16, alignItems: "center" },
  applyBtnText: { fontSize: 16, fontWeight: "700" as const },
});
