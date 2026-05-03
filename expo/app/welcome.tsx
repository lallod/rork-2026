import React, { useEffect, useRef, useState } from "react";
import {
  View, Text, StyleSheet, TouchableOpacity, Dimensions,
  ScrollView, Animated, Platform,
} from "react-native";
import { Stack, router } from "expo-router";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Heart, MessageCircle, ShoppingBag, Calendar, Users, Star } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAuth } from "@/contexts/AuthContext";

const { width, height } = Dimensions.get("window");

const FEATURE_SLIDES = [
  {
    id: "match",
    image: "https://images.unsplash.com/photo-1529333166437-7750a6dd5a70?w=800&h=1100&fit=crop&crop=face",
    title: "Find your match",
    subtitle: "Swipe through verified Kurdish singles around the world",
    icon: Heart,
    color: "#C2185B",
    badge: "💕 Dating",
  },
  {
    id: "community",
    image: "https://images.unsplash.com/photo-1529156069898-49953e39b3ac?w=800&h=1100&fit=crop",
    title: "Join the community",
    subtitle: "Share stories, connect with Kurds in your city and beyond",
    icon: Users,
    color: "#7B2D8B",
    badge: "🌍 Community",
  },
  {
    id: "market",
    image: "https://images.unsplash.com/photo-1555529771-7888783a18d3?w=800&h=1100&fit=crop",
    title: "Kurdish marketplace",
    subtitle: "Buy, sell and discover Kurdish products and services",
    icon: ShoppingBag,
    color: "#1565C0",
    badge: "🛍️ Market",
  },
  {
    id: "events",
    image: "https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=800&h=1100&fit=crop",
    title: "Discover events",
    subtitle: "Newroz, weddings, cultural nights — find your people",
    icon: Calendar,
    color: "#2E7D32",
    badge: "🎉 Events",
  },
];

const STATS = [
  { value: "50K+", label: "Members" },
  { value: "80+", label: "Countries" },
  { value: "12K+", label: "Matches" },
];

export default function WelcomeScreen() {
  const { colors } = useTheme();
  const { sessionStatus } = useAuth();
  const [activeSlide, setActiveSlide] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  const autoTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const fadeAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (sessionStatus === "authenticated") {
      router.replace("/(tabs)/profile");
    }
  }, [sessionStatus]);

  useEffect(() => {
    autoTimer.current = setInterval(() => {
      setActiveSlide((prev) => {
        const next = (prev + 1) % FEATURE_SLIDES.length;
        scrollRef.current?.scrollTo({ x: next * width, animated: true });
        return next;
      });
    }, 3500);
    return () => { if (autoTimer.current) clearInterval(autoTimer.current); };
  }, []);

  if (sessionStatus === "loading") {
    return <View style={[styles.screen, { backgroundColor: colors.background }]} />;
  }
  if (sessionStatus === "authenticated") return null;

  const slide = FEATURE_SLIDES[activeSlide];

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* Sliding hero images */}
      <View style={styles.heroWrap}>
        <ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onMomentumScrollEnd={(e) => {
            const idx = Math.round(e.nativeEvent.contentOffset.x / width);
            setActiveSlide(idx);
          }}
        >
          {FEATURE_SLIDES.map((s) => (
            <View key={s.id} style={{ width, height: height * 0.72 }}>
              <Image
                source={{ uri: s.image }}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                transition={400}
              />
              <LinearGradient
                colors={["transparent", "rgba(15,8,25,0.55)", "rgba(15,8,25,0.97)"]}
                locations={[0.35, 0.65, 1]}
                style={StyleSheet.absoluteFill}
              />
            </View>
          ))}
        </ScrollView>

        {/* Badge */}
        <View style={[styles.featureBadge, { backgroundColor: "rgba(255,255,255,0.12)", borderColor: "rgba(255,255,255,0.25)" }]}>
          <Text style={styles.featureBadgeText}>{slide.badge}</Text>
        </View>

        {/* Slide text */}
        <View style={styles.heroContent}>
          <Text style={styles.heroTitle}>{slide.title}</Text>
          <Text style={styles.heroSubtitle}>{slide.subtitle}</Text>
        </View>

        {/* Dots */}
        <View style={styles.dotsRow}>
          {FEATURE_SLIDES.map((_, i) => (
            <View
              key={i}
              style={[
                styles.dot,
                { backgroundColor: i === activeSlide ? "#fff" : "rgba(255,255,255,0.35)", width: i === activeSlide ? 20 : 6 },
              ]}
            />
          ))}
        </View>
      </View>

      {/* Bottom panel */}
      <View style={[styles.panel, { backgroundColor: "#0F0819" }]}>
        {/* Brand */}
        <View style={styles.brandRow}>
          <Text style={styles.brandLogo}>KurdLove</Text>
          <View style={styles.ratingRow}>
            {[...Array(5)].map((_, i) => (
              <Star key={i} size={11} color="#FFD700" fill="#FFD700" />
            ))}
            <Text style={styles.ratingText}>4.9</Text>
          </View>
        </View>

        {/* Stats */}
        <View style={styles.statsRow}>
          {STATS.map((s) => (
            <View key={s.label} style={styles.statItem}>
              <Text style={styles.statValue}>{s.value}</Text>
              <Text style={styles.statLabel}>{s.label}</Text>
            </View>
          ))}
        </View>

        {/* CTAs */}
        <TouchableOpacity
          style={styles.primaryBtn}
          activeOpacity={0.88}
          onPress={() => router.push("/signup")}
        >
          <LinearGradient
            colors={["#9B27AF", "#C2185B"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.primaryBtnGradient}
          >
            <Heart size={18} color="#fff" fill="#fff" />
            <Text style={styles.primaryBtnText}>Create free account</Text>
          </LinearGradient>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.secondaryBtn}
          activeOpacity={0.8}
          onPress={() => router.push("/login")}
        >
          <Text style={styles.secondaryBtnText}>Sign in</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.guestBtn}
          activeOpacity={0.7}
          onPress={() => router.replace("/(tabs)/(feed)")}
        >
          <Text style={styles.guestBtnText}>Browse as guest →</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#0F0819" },
  heroWrap: { height: height * 0.72, position: "relative" },
  featureBadge: {
    position: "absolute", top: Platform.OS === "ios" ? 60 : 40, left: 20,
    zIndex: 10, borderRadius: 20, borderWidth: 1,
    paddingHorizontal: 14, paddingVertical: 7,
  },
  featureBadgeText: { color: "#fff", fontSize: 13, fontWeight: "700" as const },
  heroContent: {
    position: "absolute", bottom: 64, left: 24, right: 24, zIndex: 10,
  },
  heroTitle: {
    fontSize: 34, fontWeight: "900" as const, color: "#fff",
    lineHeight: 40, marginBottom: 8, letterSpacing: -0.5,
  },
  heroSubtitle: {
    fontSize: 15, color: "rgba(255,255,255,0.80)", lineHeight: 22,
  },
  dotsRow: {
    position: "absolute", bottom: 24, left: 24, flexDirection: "row", gap: 6, alignItems: "center", zIndex: 10,
  },
  dot: { height: 6, borderRadius: 3 },
  panel: {
    flex: 1, paddingHorizontal: 24, paddingTop: 20, paddingBottom: 12,
  },
  brandRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 },
  brandLogo: { fontSize: 26, fontWeight: "900" as const, color: "#fff", letterSpacing: -0.5 },
  ratingRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  ratingText: { color: "#FFD700", fontSize: 12, fontWeight: "700" as const, marginLeft: 4 },
  statsRow: { flexDirection: "row", gap: 0, marginBottom: 18, justifyContent: "space-between" },
  statItem: { alignItems: "center", flex: 1 },
  statValue: { fontSize: 20, fontWeight: "900" as const, color: "#fff" },
  statLabel: { fontSize: 11, color: "rgba(255,255,255,0.55)", marginTop: 2 },
  primaryBtn: { borderRadius: 20, overflow: "hidden", marginBottom: 10 },
  primaryBtnGradient: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 15 },
  primaryBtnText: { color: "#fff", fontSize: 16, fontWeight: "800" as const },
  secondaryBtn: {
    borderRadius: 20, borderWidth: 1.5, borderColor: "rgba(255,255,255,0.25)",
    paddingVertical: 14, alignItems: "center", marginBottom: 8,
  },
  secondaryBtnText: { color: "#fff", fontSize: 16, fontWeight: "600" as const },
  guestBtn: { alignItems: "center", paddingVertical: 8 },
  guestBtnText: { color: "rgba(255,255,255,0.5)", fontSize: 13, fontWeight: "500" as const },
});
