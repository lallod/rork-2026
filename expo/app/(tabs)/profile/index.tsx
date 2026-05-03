import React, { useState, useRef, useEffect } from "react";
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Dimensions, Platform, Animated,
} from "react-native";
import AuthGate from "@/components/AuthGate";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { Image } from "expo-image";
import { BadgeCheck, Crown, Grid3x3, Bookmark, Heart, Menu, Plus, ChevronDown, UserPlus, ShieldCheck, Settings, Users, Calendar, ChevronRight, CircleAlert } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { getProfileHealthReport } from "@/constants/profile-health";
import { mockPosts } from "@/mocks/posts";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const GRID_GAP = 2;
const GRID_COLS = 3;
const PHOTO_SIZE = (SCREEN_WIDTH - GRID_GAP * (GRID_COLS - 1)) / GRID_COLS;

const EXTRA_PROFILE_PHOTOS = [
  "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=400&h=400&fit=crop",
  "https://images.unsplash.com/photo-1570168007204-dfb528c6958f?w=400&h=400&fit=crop",
  "https://images.unsplash.com/photo-1487958449943-2429e8be8625?w=400&h=400&fit=crop",
  "https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=400&h=400&fit=crop",
];

type TabKey = "grid" | "saved" | "tagged";

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const { currentUser } = useAppData();
  const { isAdmin, dataSourceMode } = useAppAccess();
  const [activeTab, setActiveTab] = useState<TabKey>("grid");
  const allPhotos = [...currentUser.photos, ...EXTRA_PROFILE_PHOTOS, ...mockPosts.filter((p) => p.media).map((p) => p.media as string)];
  const healthReport = getProfileHealthReport(currentUser);
  const topIssues = healthReport.issues.slice(0, 3);
  const { colors } = useTheme();
  const headerFade = useRef(new Animated.Value(0)).current;
  const contentSlide = useRef(new Animated.Value(20)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(headerFade, { toValue: 1, duration: 400, useNativeDriver: true }),
      Animated.timing(contentSlide, { toValue: 0, duration: 400, useNativeDriver: true }),
    ]).start();
  }, [headerFade, contentSlide]);

  const headerContent = (
    <>
      <View style={styles.headerLeft}>
        <Text style={[styles.username, { color: colors.foreground }]}>{currentUser.name.replace(" ", ".").toLowerCase()}</Text>
        {currentUser.verified && <BadgeCheck size={17} color={colors.info} />}
        {currentUser.premium && <Crown size={15} color={colors.gold} />}
        <ChevronDown size={15} color={colors.mutedForeground} />
      </View>
      <View style={styles.headerRight}>
        <TouchableOpacity style={styles.headerBtn} onPress={() => router.push("/create-post")} activeOpacity={0.7}><Plus size={22} color={colors.foreground} /></TouchableOpacity>
        <TouchableOpacity style={styles.headerBtn} onPress={() => router.push("/(tabs)/profile/settings")} activeOpacity={0.7}><Menu size={22} color={colors.foreground} /></TouchableOpacity>
      </View>
    </>
  );

  return (
    <AuthGate message="Sign in to view your profile">
      <View style={[styles.screen, { backgroundColor: colors.background }]}> 
        {Platform.OS === "web" ? (
          <View style={[styles.header, { paddingTop: insets.top + 6, backgroundColor: colors.glass }]}>{headerContent}</View>
        ) : (
          <BlurView tint={colors.blurTint} intensity={60} style={[styles.header, { paddingTop: insets.top + 6 }]}>{headerContent}</BlurView>
        )}
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
          <Animated.View style={[styles.profileInfoSection, { opacity: headerFade, transform: [{ translateY: contentSlide }] }]}>
            <View style={styles.avatarContainer}>
              <View style={[styles.avatarRing, { borderColor: colors.accent }]}>
                <Image source={{ uri: currentUser.avatar }} style={[styles.avatar, { backgroundColor: colors.secondary }]} contentFit="cover" transition={200} />
              </View>
              <TouchableOpacity style={[styles.addStoryBadge, { backgroundColor: colors.primary, borderColor: colors.background }]} activeOpacity={0.7}>
                <Plus size={12} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            <View style={styles.statsContainer}>
              <View style={styles.statItem}><Text style={[styles.statNumber, { color: colors.foreground }]}>{currentUser.stats.posts}</Text><Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Posts</Text></View>
              <View style={styles.statItem}><Text style={[styles.statNumber, { color: colors.foreground }]}>{currentUser.stats.followers}</Text><Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Followers</Text></View>
              <View style={styles.statItem}><Text style={[styles.statNumber, { color: colors.foreground }]}>{currentUser.stats.following}</Text><Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Following</Text></View>
            </View>
          </Animated.View>
          <View style={styles.bioSection}>
            <Text style={[styles.displayName, { color: colors.foreground }]}>{currentUser.name}</Text>
            <Text style={[styles.bioCategory, { color: colors.mutedForeground }]}>{currentUser.bioCategory}</Text>
            <Text style={[styles.bioText, { color: colors.foreground }]}>{currentUser.bio}</Text>
            <Text style={[styles.bioLocation, { color: colors.mutedForeground }]}>{currentUser.location}</Text>
          </View>
          <View style={styles.actionRow}>
            <TouchableOpacity style={[styles.editProfileBtn, { backgroundColor: colors.primary }]} onPress={() => router.push("/edit-profile")}>
              <Text style={[styles.editProfileText, { color: colors.primaryButtonText }]}>Edit profile</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.shareProfileBtn, { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1 }]}>
              <Text style={[styles.shareProfileText, { color: colors.foreground }]}>Share profile</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.healthCard}><Text style={[styles.healthTitle, { color: colors.foreground }]}>Profile health</Text></View>
          <View style={styles.tabBar}>
            <TouchableOpacity onPress={() => setActiveTab("grid")}><Text>Grid</Text></TouchableOpacity>
          </View>
          <View style={styles.photoGrid}>
            {allPhotos.slice(0, 9).map((uri, index) => (<Image key={`${uri}-${index}`} source={{ uri }} style={styles.gridPhoto} contentFit="cover" />))}
          </View>
        </ScrollView>
      </View>
    </AuthGate>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 0, zIndex: 10 },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 5 },
  username: { fontSize: 20, fontWeight: "800" as const, letterSpacing: -0.3 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 14 },
  headerBtn: { padding: 2 },
  scrollContent: { paddingBottom: 28 },
  profileInfoSection: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6 },
  avatarContainer: { position: "relative", marginRight: 22 },
  avatarRing: { width: 84, height: 84, borderRadius: 42, borderWidth: 2.5, padding: 2.5, justifyContent: "center", alignItems: "center" },
  avatar: { width: 74, height: 74, borderRadius: 37 },
  addStoryBadge: { position: "absolute", bottom: 0, right: 0, width: 24, height: 24, borderRadius: 12, justifyContent: "center", alignItems: "center", borderWidth: 2.5 },
  statsContainer: { flex: 1, flexDirection: "row", justifyContent: "space-around" },
  statItem: { alignItems: "center" },
  statNumber: { fontSize: 17, fontWeight: "700" as const },
  statLabel: { fontSize: 12, marginTop: 1 },
  bioSection: { paddingHorizontal: 16, paddingBottom: 6 },
  displayName: { fontSize: 14, fontWeight: "700" as const },
  bioCategory: { fontSize: 13, marginTop: 1 },
  bioText: { fontSize: 14, lineHeight: 20, marginTop: 4 },
  bioLocation: { fontSize: 13, marginTop: 4 },
  actionRow: { flexDirection: "row", paddingHorizontal: 16, gap: 6, paddingBottom: 8 },
  editProfileBtn: { flex: 1, borderRadius: 22, paddingVertical: 9, alignItems: "center" },
  editProfileText: { fontSize: 14, fontWeight: "600" as const },
  shareProfileBtn: { flex: 1, borderRadius: 22, paddingVertical: 9, alignItems: "center" },
  shareProfileText: { fontSize: 14, fontWeight: "600" as const },
  healthCard: { marginHorizontal: 16, marginBottom: 8, borderRadius: 22, borderWidth: 1, padding: 12, gap: 10 },
  healthTitle: { fontSize: 15, fontWeight: "800" as const },
  tabBar: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  photoGrid: { flexDirection: "row", flexWrap: "wrap", gap: GRID_GAP },
  gridPhoto: { width: PHOTO_SIZE, height: PHOTO_SIZE },
});
