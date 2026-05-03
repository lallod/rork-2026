import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Dimensions,
  Platform,
  Animated,
} from "react-native";
import AuthGate from "@/components/AuthGate";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { Image } from "expo-image";
import {
  BadgeCheck,
  Crown,
  Grid3x3,
  Bookmark,
  Heart,
  Menu,
  Plus,
  ChevronDown,
  Settings,
  ChevronRight,
  CircleAlert,
  Sparkles,
} from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import { getProfileHealthReport } from "@/constants/profile-health";
import { mockPosts } from "@/mocks/posts";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const GRID_GAP = 2;
const GRID_COLS = 3;
const PHOTO_SIZE = (SCREEN_WIDTH - GRID_GAP * (GRID_COLS - 1)) / GRID_COLS;

const EXTRA_PHOTOS = [
  "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=400&h=400&fit=crop",
  "https://images.unsplash.com/photo-1570168007204-dfb528c6958f?w=400&h=400&fit=crop",
  "https://images.unsplash.com/photo-1487958449943-2429e8be8625?w=400&h=400&fit=crop",
  "https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=400&h=400&fit=crop",
  "https://images.unsplash.com/photo-1519125323398-675f0ddb6308?w=400&h=400&fit=crop",
  "https://images.unsplash.com/photo-1463453091185-61582044d556?w=400&h=400&fit=crop",
];

type TabKey = "grid" | "saved" | "tagged";

const TABS: { key: TabKey; icon: typeof Grid3x3; label: string }[] = [
  { key: "grid", icon: Grid3x3, label: "Posts" },
  { key: "saved", icon: Bookmark, label: "Saved" },
  { key: "tagged", icon: Heart, label: "Liked" },
];

const QUICK_LINKS = [
  { label: "Swipe", color: "#E58AB7", bg: "#FFF2F8", onPress: () => router.push("/(tabs)/swipe") },
  { label: "Premium", color: "#8B7BAF", bg: "#F2EFFA", onPress: () => router.push("/premium") },
  { label: "Edit", color: "#5BBF84", bg: "#EDFAF3", onPress: () => router.push("/edit-profile") },
  { label: "Share", color: "#D7A93D", bg: "#FFF9EA", onPress: () => {} },
];

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const { currentUser } = useAppData();
  const [activeTab, setActiveTab] = useState<TabKey>("grid");
  const { colors } = useTheme();
  const headerFade = useRef(new Animated.Value(0)).current;
  const contentSlide = useRef(new Animated.Value(20)).current;

  const allPhotos = [
    ...currentUser.photos,
    ...EXTRA_PHOTOS,
    ...mockPosts.filter((p) => p.media).map((p) => p.media as string),
  ];

  const healthReport = getProfileHealthReport(currentUser);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(headerFade, { toValue: 1, duration: 420, useNativeDriver: true }),
      Animated.timing(contentSlide, { toValue: 0, duration: 420, useNativeDriver: true }),
    ]).start();
  }, [headerFade, contentSlide]);

  const handleTabPress = useCallback(
    (key: TabKey) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setActiveTab(key);
    },
    []
  );

  const headerContent = (
    <>
      <View style={styles.headerLeft}>
        <Text style={[styles.username, { color: colors.foreground }]}>
          {currentUser.name.split(" ")[0].toLowerCase()}
          {currentUser.name.split(" ").length > 1
            ? "." + currentUser.name.split(" ").slice(1).join("").toLowerCase()
            : ""}
        </Text>
        {currentUser.verified && <BadgeCheck size={17} color={colors.info} />}
        {currentUser.premium && <Crown size={15} color={colors.gold} />}
        <ChevronDown size={15} color={colors.mutedForeground} />
      </View>
      <View style={styles.headerRight}>
        <TouchableOpacity
          style={styles.headerBtn}
          onPress={() => router.push("/create-post")}
          activeOpacity={0.7}
        >
          <Plus size={22} color={colors.foreground} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.headerBtn}
          onPress={() => router.push("/(tabs)/profile/settings")}
          activeOpacity={0.7}
        >
          <Menu size={22} color={colors.foreground} />
        </TouchableOpacity>
      </View>
    </>
  );

  return (
    <AuthGate message="Sign in to view your profile">
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        {Platform.OS === "web" ? (
          <View
            style={[
              styles.header,
              { paddingTop: insets.top + 6, backgroundColor: colors.glass },
            ]}
          >
            {headerContent}
          </View>
        ) : (
          <BlurView
            tint={colors.blurTint}
            intensity={60}
            style={[styles.header, { paddingTop: insets.top + 6 }]}
          >
            {headerContent}
          </BlurView>
        )}

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: insets.bottom + 70 },
          ]}
        >
          {/* Avatar + Stats */}
          <Animated.View
            style={[
              styles.profileInfoSection,
              { opacity: headerFade, transform: [{ translateY: contentSlide }] },
            ]}
          >
            <View style={styles.avatarContainer}>
              <View style={[styles.avatarRing, { borderColor: colors.accent }]}>
                <Image
                  source={{ uri: currentUser.avatar }}
                  style={[styles.avatar, { backgroundColor: colors.secondary }]}
                  contentFit="cover"
                  transition={200}
                />
              </View>
              <TouchableOpacity
                style={[
                  styles.addStoryBadge,
                  { backgroundColor: colors.primary, borderColor: colors.background },
                ]}
                activeOpacity={0.7}
                onPress={() => router.push("/create-post")}
              >
                <Plus size={12} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            <View style={styles.statsContainer}>
              <TouchableOpacity style={styles.statItem} activeOpacity={0.7}>
                <Text style={[styles.statNumber, { color: colors.foreground }]}>
                  {allPhotos.length}
                </Text>
                <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Posts</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.statItem} activeOpacity={0.7}>
                <Text style={[styles.statNumber, { color: colors.foreground }]}>
                  {Math.floor(currentUser.compatibility * 15 + 100)}
                </Text>
                <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Followers</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.statItem} activeOpacity={0.7}>
                <Text style={[styles.statNumber, { color: colors.foreground }]}>
                  {Math.floor(currentUser.compatibility * 5 + 50)}
                </Text>
                <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Following</Text>
              </TouchableOpacity>
            </View>
          </Animated.View>

          {/* Bio */}
          <Animated.View
            style={[
              styles.bioSection,
              { opacity: headerFade, transform: [{ translateY: contentSlide }] },
            ]}
          >
            <Text style={[styles.displayName, { color: colors.foreground }]}>
              {currentUser.name}
            </Text>
            <Text style={[styles.bioCategory, { color: colors.mutedForeground }]}>
              {currentUser.occupation} · {currentUser.location}
            </Text>
            {currentUser.education ? (
              <Text style={[styles.bioCategory, { color: colors.mutedForeground }]}>
                {currentUser.education}
              </Text>
            ) : null}
            <Text style={[styles.bioText, { color: colors.foreground }]} numberOfLines={3}>
              {currentUser.bio}
            </Text>
            {currentUser.interests.length > 0 && (
              <View style={styles.interestsRow}>
                {currentUser.interests.slice(0, 4).map((interest) => (
                  <View
                    key={interest}
                    style={[styles.interestChip, { backgroundColor: colors.primary + "12" }]}
                  >
                    <Text style={[styles.interestText, { color: colors.primary }]}>{interest}</Text>
                  </View>
                ))}
              </View>
            )}
          </Animated.View>

          {/* Action buttons */}
          <View style={styles.actionRow}>
            <TouchableOpacity
              style={[styles.editProfileBtn, { backgroundColor: colors.secondary, borderColor: colors.border, borderWidth: 1 }]}
              onPress={() => router.push("/edit-profile")}
              activeOpacity={0.7}
            >
              <Text style={[styles.editProfileText, { color: colors.foreground }]}>Edit profile</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.premiumBtn, { backgroundColor: colors.primary }]}
              onPress={() => router.push("/premium")}
              activeOpacity={0.7}
            >
              <Crown size={14} color="#FFFFFF" />
              <Text style={[styles.premiumText, { color: "#FFFFFF" }]}>Premium</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.settingsBtn, { backgroundColor: colors.secondary, borderColor: colors.border, borderWidth: 1 }]}
              onPress={() => router.push("/(tabs)/profile/settings")}
              activeOpacity={0.7}
            >
              <Settings size={16} color={colors.foreground} />
            </TouchableOpacity>
          </View>

          {/* Quick Links */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.quickLinksScroll}
          >
            {QUICK_LINKS.map((link) => (
              <TouchableOpacity
                key={link.label}
                style={[styles.quickLinkCard, { backgroundColor: link.bg }]}
                activeOpacity={0.75}
                onPress={link.onPress}
              >
                <Text style={[styles.quickLinkLabel, { color: link.color }]}>{link.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* Profile Health Card */}
          {healthReport.hasIssues && (
            <TouchableOpacity
              style={[
                styles.healthCard,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
              activeOpacity={0.8}
              onPress={() => router.push("/(tabs)/profile/settings")}
            >
              <View style={styles.healthHeader}>
                <View style={[styles.healthIconWrap, { backgroundColor: colors.warning + "18" }]}>
                  <CircleAlert size={16} color={colors.warning} />
                </View>
                <View style={styles.healthTextWrap}>
                  <Text style={[styles.healthTitle, { color: colors.foreground }]}>
                    Profile {healthReport.completionScore}% complete
                  </Text>
                  <Text style={[styles.healthSub, { color: colors.mutedForeground }]}>
                    {healthReport.issues.length} improvement{healthReport.issues.length !== 1 ? "s" : ""} available
                  </Text>
                </View>
                <ChevronRight size={16} color={colors.mutedForeground} />
              </View>
              <View style={[styles.healthBar, { backgroundColor: colors.secondary }]}>
                <View
                  style={[
                    styles.healthBarFill,
                    {
                      backgroundColor: colors.primary,
                      width: `${healthReport.completionScore}%`,
                    },
                  ]}
                />
              </View>
              <View style={styles.healthIssues}>
                {healthReport.issues.slice(0, 2).map((issue) => (
                  <View
                    key={issue.key}
                    style={[
                      styles.healthChip,
                      {
                        backgroundColor:
                          issue.severity === "warning"
                            ? colors.warning + "14"
                            : colors.info + "14",
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.healthChipText,
                        {
                          color:
                            issue.severity === "warning" ? colors.warning : colors.info,
                        },
                      ]}
                    >
                      {issue.label}
                    </Text>
                  </View>
                ))}
              </View>
            </TouchableOpacity>
          )}

          {/* Premium promo if not premium */}
          {!currentUser.premium && (
            <TouchableOpacity
              style={[styles.premiumCard, { backgroundColor: colors.primary }]}
              activeOpacity={0.85}
              onPress={() => router.push("/premium")}
            >
              <View style={styles.premiumCardLeft}>
                <Sparkles size={18} color="#FFFFFF" />
                <View>
                  <Text style={styles.premiumCardTitle}>Upgrade to Premium</Text>
                  <Text style={styles.premiumCardSub}>Unlimited likes · See who likes you</Text>
                </View>
              </View>
              <ChevronRight size={16} color="#FFFFFF" />
            </TouchableOpacity>
          )}

          {/* Tab Bar */}
          <View style={[styles.tabBar, { borderColor: colors.border }]}>
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  style={[
                    styles.tabItem,
                    isActive && { borderBottomColor: colors.foreground, borderBottomWidth: 1.5 },
                  ]}
                  activeOpacity={0.7}
                  onPress={() => handleTabPress(tab.key)}
                >
                  <Icon
                    size={20}
                    color={isActive ? colors.foreground : colors.tabInactive}
                    strokeWidth={isActive ? 2.2 : 1.7}
                  />
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Photo Grid */}
          {activeTab === "grid" && (
            <View style={styles.photoGrid}>
              {allPhotos.map((uri, index) => (
                <TouchableOpacity
                  key={`${uri}-${index}`}
                  activeOpacity={0.85}
                  style={styles.gridPhotoWrap}
                >
                  <Image
                    source={{ uri }}
                    style={styles.gridPhoto}
                    contentFit="cover"
                    transition={150}
                  />
                </TouchableOpacity>
              ))}
            </View>
          )}

          {activeTab === "saved" && (
            <View style={styles.emptyTab}>
              <Bookmark size={36} color={colors.tabInactive} />
              <Text style={[styles.emptyTabTitle, { color: colors.mutedForeground }]}>
                No saved posts yet
              </Text>
              <Text style={[styles.emptyTabSub, { color: colors.tabInactive }]}>
                Posts you save will appear here
              </Text>
            </View>
          )}

          {activeTab === "tagged" && (
            <View style={styles.emptyTab}>
              <Heart size={36} color={colors.tabInactive} />
              <Text style={[styles.emptyTabTitle, { color: colors.mutedForeground }]}>
                No liked posts yet
              </Text>
              <Text style={[styles.emptyTabSub, { color: colors.tabInactive }]}>
                Posts you like will appear here
              </Text>
            </View>
          )}
        </ScrollView>
      </View>
    </AuthGate>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 10,
    zIndex: 10,
  },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 5 },
  username: { fontSize: 20, fontWeight: "800" as const, letterSpacing: -0.3 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 14 },
  headerBtn: { padding: 2 },
  scrollContent: {},
  profileInfoSection: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 4,
  },
  avatarContainer: { position: "relative", marginRight: 24 },
  avatarRing: {
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 2.5,
    padding: 3,
    justifyContent: "center",
    alignItems: "center",
  },
  avatar: { width: 78, height: 78, borderRadius: 39 },
  addStoryBadge: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 26,
    height: 26,
    borderRadius: 13,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2.5,
  },
  statsContainer: { flex: 1, flexDirection: "row", justifyContent: "space-around" },
  statItem: { alignItems: "center", gap: 2 },
  statNumber: { fontSize: 18, fontWeight: "800" as const },
  statLabel: { fontSize: 12 },
  bioSection: { paddingHorizontal: 16, paddingBottom: 8, gap: 2 },
  displayName: { fontSize: 15, fontWeight: "700" as const },
  bioCategory: { fontSize: 12, marginBottom: 2 },
  bioText: { fontSize: 13, lineHeight: 18 },
  interestsRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
  interestChip: { borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4 },
  interestText: { fontSize: 11, fontWeight: "600" as const },
  actionRow: {
    flexDirection: "row",
    paddingHorizontal: 16,
    gap: 8,
    paddingBottom: 10,
    alignItems: "center",
  },
  editProfileBtn: { flex: 1, borderRadius: 22, paddingVertical: 9, alignItems: "center" },
  editProfileText: { fontSize: 14, fontWeight: "600" as const },
  premiumBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 22,
    paddingVertical: 9,
    paddingHorizontal: 14,
  },
  premiumText: { fontSize: 14, fontWeight: "600" as const },
  settingsBtn: { borderRadius: 22, padding: 9, justifyContent: "center", alignItems: "center" },
  quickLinksScroll: { paddingHorizontal: 16, gap: 10, paddingBottom: 12 },
  quickLinkCard: {
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minWidth: 72,
    alignItems: "center",
  },
  quickLinkLabel: { fontSize: 13, fontWeight: "700" as const },
  healthCard: {
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: 20,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  healthHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  healthIconWrap: { width: 34, height: 34, borderRadius: 17, justifyContent: "center", alignItems: "center" },
  healthTextWrap: { flex: 1 },
  healthTitle: { fontSize: 14, fontWeight: "700" as const },
  healthSub: { fontSize: 12, marginTop: 1 },
  healthBar: { height: 5, borderRadius: 3, overflow: "hidden" },
  healthBarFill: { height: "100%", borderRadius: 3 },
  healthIssues: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  healthChip: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  healthChipText: { fontSize: 11, fontWeight: "600" as const },
  premiumCard: {
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: 20,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  premiumCardLeft: { flexDirection: "row", alignItems: "center", gap: 10 },
  premiumCardTitle: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" as const },
  premiumCardSub: { color: "rgba(255,255,255,0.8)", fontSize: 12, marginTop: 1 },
  tabBar: {
    flexDirection: "row",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: GRID_GAP,
  },
  tabItem: {
    flex: 1,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  photoGrid: { flexDirection: "row", flexWrap: "wrap", gap: GRID_GAP },
  gridPhotoWrap: { width: PHOTO_SIZE, height: PHOTO_SIZE },
  gridPhoto: { width: "100%", height: "100%" },
  emptyTab: { alignItems: "center", paddingVertical: 56, gap: 10 },
  emptyTabTitle: { fontSize: 16, fontWeight: "600" as const },
  emptyTabSub: { fontSize: 13 },
});
