import React, { useEffect, useMemo, useRef } from "react";
import { Animated, Modal, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Stack, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, CalendarHeart, Heart, Languages, ShieldCheck, Store, Sun } from "lucide-react-native";
import AppBrandBadge from "@/components/AppBrandBadge";
import { KurdLoveBrand } from "@/constants/brand";
import type { ThemeColors } from "@/constants/colors";
import { useTheme } from "@/contexts/ThemeContext";
import { fetchLiveAppContentBlocks, getDefaultWelcomeContentBlocks, type LiveAppContentBlock } from "@/lib/api/content";
import { queryKeys } from "@/lib/api/queryKeys";
import { useLanguage } from "@/contexts/LanguageContext";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";
import { APP_LANGUAGES } from "@/lib/i18n";
import PublicDocumentLinks from "@/components/PublicDocumentLinks";

const HERO_IMAGE = require("@/assets/images/welcome-kurdistan-map-hero.png");
const COMMUNITY_IMAGE = require("@/assets/images/welcome-user-community-music.png");
const SERVICES_MARKET_IMAGE = require("@/assets/images/welcome-services-market-function.png");
const KURDISH_DANCE_CONCERT_IMAGE = require("@/assets/images/welcome-kurdish-dance-concert-function.png");

const WELCOME_VISUALS = {
  dating: {
    detail: "Meet people who share your culture and values. Add photos and a short introduction, explore profiles, and choose who you would like to connect with.",
    icon: Heart,
    image: HERO_IMAGE,
  },
  services: {
    detail: "Explore Kurdish businesses and services. Read each listing for details and contact the provider with questions before making plans.",
    icon: Store,
    image: SERVICES_MARKET_IMAGE,
  },
  events: {
    detail: "Discover concerts, cultural gatherings, and community events. Check the date, location, organizer, and attendance details before joining.",
    icon: CalendarHeart,
    image: KURDISH_DANCE_CONCERT_IMAGE,
  },
  safety: {
    detail: "Choose what you share, respect other people's boundaries, and use reporting or blocking when needed. If you are in immediate danger, contact local emergency services.",
    icon: ShieldCheck,
    image: COMMUNITY_IMAGE,
  },
};

type WelcomeVisualKey = keyof typeof WELCOME_VISUALS;
type WelcomeFunction = LiveAppContentBlock & (typeof WELCOME_VISUALS)[WelcomeVisualKey];

function getWelcomeVisualKey(block: LiveAppContentBlock): WelcomeVisualKey {
  const key = `${block.slug} ${block.title}`.toLowerCase();
  if (key.includes("service")) return "services";
  if (key.includes("event")) return "events";
  if (key.includes("safety")) return "safety";
  return "dating";
}

export default function WelcomeScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { height, width, fontScale } = useWindowDimensions();
  const { t, isRTL, language, setLanguage } = useLanguage();
  const currentLanguageIndex = APP_LANGUAGES.findIndex((definition) => definition.code === language);
  const nextLanguage = APP_LANGUAGES[(currentLanguageIndex + 1) % APP_LANGUAGES.length] ?? APP_LANGUAGES[0];
  const introAnim = useRef(new Animated.Value(0)).current;
  const detailsAnim = useRef(new Animated.Value(0)).current;
  const welcomeContentQuery = useQuery({
    queryKey: queryKeys.content.blocks("welcome"),
    queryFn: () => fetchLiveAppContentBlocks("welcome"),
    initialData: getDefaultWelcomeContentBlocks(),
  });
  const functions = useMemo<WelcomeFunction[]>(() => (
    welcomeContentQuery.data.map((block) => ({
      ...block,
      ...WELCOME_VISUALS[getWelcomeVisualKey(block)],
    }))
  ), [welcomeContentQuery.data]);
  const [selectedFunction, setSelectedFunction] = React.useState<WelcomeFunction | null>(null);
  const SelectedIcon = selectedFunction?.icon;
  const heroHeight = Math.min(460, Math.max(380, height * 0.54));
  const actionWidthStyle = { flexBasis: 120 * Math.max(1, fontScale) };
  const modalMaxHeight = Math.max(1, height - Math.max(14, insets.top) - Math.max(14, insets.bottom));
  const modalImageHeight = Math.min(220, modalMaxHeight * 0.3);
  const ForwardArrow = isRTL ? ArrowLeft : ArrowRight;

  const openAuthFromModal = () => {
    setSelectedFunction(null);
    router.push("/auth");
  };

  useEffect(() => {
    if (reducedMotion) { introAnim.setValue(1); detailsAnim.setValue(1); return; }
    const animation = Animated.stagger(90, [
      Animated.timing(introAnim, {
        toValue: 1,
        duration: 420,
        useNativeDriver: Platform.OS !== "web",
      }),
      Animated.timing(detailsAnim, {
        toValue: 1,
        duration: 360,
        useNativeDriver: Platform.OS !== "web",
      }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [detailsAnim, introAnim, reducedMotion]);

  const animatedStyle = {
    opacity: introAnim,
    transform: [{
      translateY: introAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [12, 0],
      }),
    }],
  };

  return (
    <View testID="welcome-screen" style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView style={styles.scrollViewport} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.brandRow}>
          <View style={styles.brandPill}>
            <AppBrandBadge compact={width < 480} />
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity
              testID="welcome-language-toggle"
              accessibilityRole="button"
              accessibilityLabel={`Switch to ${nextLanguage.label}`}
              style={styles.languageButton}
              onPress={() => void setLanguage(nextLanguage.code)}
              activeOpacity={0.78}
            >
              <Languages size={17} color={colors.primary} strokeWidth={2.2} />
              <Text style={styles.languageButtonText} translate={false}>{nextLanguage.shortLabel}</Text>
            </TouchableOpacity>
            <TouchableOpacity testID="welcome-header-join" accessibilityRole="button" accessibilityLabel="Join KurdLove" style={styles.headerButton} onPress={() => router.push("/auth")} activeOpacity={0.82}>
              <Text style={styles.headerButtonText}>Join</Text>
            </TouchableOpacity>
          </View>
        </View>

        <Animated.View testID="welcome-hero" style={[styles.heroCard, { minHeight: heroHeight }, animatedStyle]}>
          <Image source={HERO_IMAGE} accessibilityLabel={t("Kurdish couple overlooking a mountain landscape")} style={styles.heroImage} contentFit="cover" />
          <LinearGradient colors={["rgba(24,37,29,0.06)", "rgba(24,37,29,0.24)", "rgba(24,37,29,0.84)"]} locations={[0, 0.46, 1]} style={styles.heroOverlay} />
          <View style={styles.heroFlagBand}>
            <View style={styles.heroFlagRed} />
            <View style={styles.heroFlagWhite} />
            <View style={styles.heroFlagSun}><Sun size={12} color={KurdLoveBrand.redDeep} strokeWidth={2.4} /></View>
            <View style={styles.heroFlagGreen} />
          </View>

          <View style={styles.heroTopText}>
            <View style={styles.heroKicker}>
              <Sun size={15} color={KurdLoveBrand.sun} strokeWidth={2.4} />
              <Text style={styles.heroKickerText}>Rooted in Kurdish culture</Text>
            </View>
            <Text testID="welcome-hero-title" style={styles.title}>Kurdish love,{" "}real culture.</Text>
            <Text style={styles.subtitle}>Dating, services, events, and safety for Kurdish hearts and diaspora communities.</Text>
          </View>

          <View style={styles.heroBottom}>
            <View style={styles.cultureRow}>
              <Text style={styles.cultureChip}>Kurmanci</Text>
              <Text style={styles.cultureChip}>Sorani</Text>
              <Text style={styles.cultureChip}>Diaspora</Text>
            </View>

            <View style={styles.actions}>
              <TouchableOpacity testID="welcome-create-account" accessibilityRole="button" accessibilityLabel="Get started: create account" style={[styles.primaryButton, actionWidthStyle]} onPress={() => router.push("/auth")} activeOpacity={0.82}>
                <Text style={styles.primaryText}>Get started</Text>
              </TouchableOpacity>

              <TouchableOpacity testID="welcome-login" accessibilityRole="button" accessibilityLabel="Sign in" style={[styles.secondaryButton, actionWidthStyle]} onPress={() => router.push("/auth?mode=login")} activeOpacity={0.75}>
                <Text style={styles.secondaryText}>Login</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Animated.View>

        <Animated.View style={[styles.functionPanel, {
          opacity: detailsAnim,
          transform: [{ translateY: detailsAnim.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
        }]}>
          <View style={styles.sectionMarker}>
            <View style={styles.sectionMarkerRed} />
            <View style={styles.sectionMarkerSun} />
            <View style={styles.sectionMarkerGreen} />
          </View>
          <Text style={styles.functionTitle}>Everything needed to connect</Text>
          <Text style={styles.functionIntro}>One profile for dating, Kurdish culture, services, events, and safer community tools.</Text>

          <View style={styles.functionGrid}>
            {functions.map((item) => {
              const Icon = item.icon;
              return (
                <TouchableOpacity key={item.slug} testID={`welcome-read-more-${item.slug.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`} accessibilityRole="button" accessibilityLabel={`Read more about ${t(item.title)}`} style={styles.functionCard} onPress={() => setSelectedFunction(item)} activeOpacity={0.86}>
                  <View style={styles.functionImageFrame}>
                    <Image source={item.image} accessibilityLabel={t(`${t(item.title)} in KurdLove`)} style={styles.functionImage} contentFit="cover" />
                    <LinearGradient colors={["rgba(16,23,19,0.02)", "rgba(16,23,19,0.62)"]} style={styles.functionImageOverlay} />
                    <View style={styles.functionIcon}>
                      <Icon size={15} color={KurdLoveBrand.greenDeep} />
                    </View>
                  </View>
                  <View style={styles.functionCardCopy}>
                    <Text style={styles.functionCardTitle}>{item.title}</Text>
                    <Text style={styles.functionCardBody}>{item.body}</Text>
                    <Text style={styles.readMoreText}>Read more</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </Animated.View>

        <View style={styles.footer}>
          <Text style={styles.footerTitle}>Ready to start your Kurdish connection?</Text>
          <TouchableOpacity testID="welcome-footer-create-account" accessibilityRole="button" accessibilityLabel="Create account" style={styles.footerButton} onPress={() => router.push("/auth")} activeOpacity={0.82}>
            <Text style={styles.footerButtonText}>Create account</Text>
            <ForwardArrow size={16} color="#ffffff" />
          </TouchableOpacity>

          <Text style={styles.footerMeta}>Kurmanci / Sorani / Diaspora</Text>
          <PublicDocumentLinks testIDPrefix="welcome" />
        </View>
      </ScrollView>

      <Modal visible={!!selectedFunction} transparent animationType="fade" onRequestClose={() => setSelectedFunction(null)}>
        <View style={[styles.modalBackdrop, { paddingTop: Math.max(14, insets.top), paddingBottom: Math.max(14, insets.bottom) }]}>
          <TouchableOpacity style={styles.modalDismissLayer} activeOpacity={1} onPress={() => setSelectedFunction(null)} />
          {selectedFunction ? (
            <View testID="welcome-feature-modal" style={[styles.modalCard, { maxHeight: modalMaxHeight }]}>
              <View style={[styles.modalImageFrame, { height: modalImageHeight }]}>
                <Image source={selectedFunction.image} accessibilityLabel={t(`${t(selectedFunction.title)} in KurdLove`)} style={styles.modalImage} contentFit="cover" />
                <LinearGradient colors={["rgba(16,23,19,0.02)", "rgba(16,23,19,0.78)"]} style={styles.modalImageOverlay} />
                <View style={styles.modalBadge}>
                  {SelectedIcon ? <SelectedIcon size={17} color={KurdLoveBrand.greenDeep} /> : null}
                  <Text style={styles.modalBadgeText}>{selectedFunction.title}</Text>
                </View>
              </View>

              <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalCopy} showsVerticalScrollIndicator={false}>
                <Text style={styles.modalTitle}>{selectedFunction.title}</Text>
                <Text style={styles.modalLead}>{selectedFunction.body}</Text>
                <Text style={styles.modalBody}>{selectedFunction.detail}</Text>
                <View style={styles.modalActions}>
                  <TouchableOpacity testID="welcome-feature-close" accessibilityRole="button" accessibilityLabel="Close feature details" style={[styles.modalCloseButton, actionWidthStyle]} onPress={() => setSelectedFunction(null)} activeOpacity={0.8}>
                    <Text style={styles.modalCloseText}>Close</Text>
                  </TouchableOpacity>
                  <TouchableOpacity testID="welcome-feature-start" accessibilityRole="button" accessibilityLabel="Create account" style={[styles.modalPrimaryButton, actionWidthStyle]} onPress={openAuthFromModal} activeOpacity={0.82}>
                    <Text style={styles.modalPrimaryText}>Start</Text>
                    <ForwardArrow size={15} color="#ffffff" />
                  </TouchableOpacity>
                </View>
              </ScrollView>
            </View>
          ) : null}
        </View>
      </Modal>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollViewport: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 1160,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 30,
    gap: 18,
  },
  brandRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 2,
  },
  brandPill: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  languageButton: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 8,
    paddingHorizontal: 9,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  languageButtonText: {
    color: colors.primary,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0,
  },
  headerButton: {
    minHeight: 48,
    borderRadius: 8,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: KurdLoveBrand.redDeep,
    shadowColor: KurdLoveBrand.shadow,
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  headerButtonText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0,
  },
  heroCard: {
    justifyContent: "space-between",
    paddingTop: 24,
    paddingBottom: 16,
    gap: 40,
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: KurdLoveBrand.ink,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: KurdLoveBrand.shadow,
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 14 },
    elevation: 7,
  },
  heroImage: {
    ...StyleSheet.absoluteFill,
  },
  heroOverlay: {
    ...StyleSheet.absoluteFill,
  },
  heroFlagBand: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 7,
    flexDirection: "row",
    overflow: "hidden",
    pointerEvents: "none",
  },
  heroFlagRed: { flex: 1, backgroundColor: KurdLoveBrand.red },
  heroFlagWhite: { flex: 1, backgroundColor: KurdLoveBrand.surface },
  heroFlagSun: {
    width: 28,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: KurdLoveBrand.sun,
  },
  heroFlagGreen: { flex: 1, backgroundColor: KurdLoveBrand.green },
  heroTopText: {
    marginHorizontal: 16,
    gap: 8,
  },
  heroKicker: {
    alignSelf: "flex-start",
    minHeight: 34,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: "rgba(32,39,32,0.72)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)",
  },
  heroKickerText: {
    flexShrink: 1,
    color: "#ffffff",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0,
  },
  title: {
    color: "#ffffff",
    fontSize: 30,
    lineHeight: 42,
    fontWeight: "700",
    letterSpacing: 0,
  },
  subtitle: {
    color: "rgba(255,255,255,0.88)",
    fontSize: 14,
    lineHeight: 22,
    fontWeight: "400",
    maxWidth: 360,
  },
  heroBottom: {
    marginHorizontal: 16,
    gap: 12,
  },
  cultureRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  cultureChip: {
    minHeight: 31,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingTop: 7,
    color: "#ffffff",
    backgroundColor: "rgba(32,39,32,0.62)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  primaryButton: {
    flexGrow: 1,
    flexBasis: 120,
    minWidth: 120,
    maxWidth: "100%",
    minHeight: 48,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: KurdLoveBrand.redDeep,
    shadowColor: KurdLoveBrand.shadow,
    shadowOpacity: 0.18,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  primaryText: {
    flexShrink: 1,
    textAlign: "center",
    color: "#ffffff",
    fontSize: 14,
    lineHeight: 24,
    fontWeight: "900",
    letterSpacing: 0,
  },
  secondaryButton: {
    flexGrow: 1,
    flexBasis: 120,
    minWidth: 120,
    maxWidth: "100%",
    minHeight: 48,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.48)",
    backgroundColor: "rgba(32,39,32,0.68)",
    paddingHorizontal: 10,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: {
    flexShrink: 1,
    textAlign: "center",
    color: "#ffffff",
    fontSize: 14,
    lineHeight: 24,
    fontWeight: "900",
    letterSpacing: 0,
  },
  functionPanel: {
    paddingHorizontal: 2,
    paddingVertical: 10,
    gap: 10,
  },
  sectionMarker: {
    width: 60,
    height: 5,
    borderRadius: 3,
    overflow: "hidden",
    flexDirection: "row",
  },
  sectionMarkerRed: { flex: 1, backgroundColor: KurdLoveBrand.red },
  sectionMarkerSun: { flex: 1, backgroundColor: KurdLoveBrand.sun },
  sectionMarkerGreen: { flex: 1, backgroundColor: KurdLoveBrand.green },
  functionTitle: {
    color: colors.foreground,
    fontSize: 22,
    lineHeight: 27,
    fontWeight: "900",
    letterSpacing: 0,
  },
  functionIntro: {
    color: colors.mutedForeground,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: "400",
    maxWidth: 620,
  },
  functionGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  functionCard: {
    flexBasis: 136,
    flexGrow: 1,
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: KurdLoveBrand.shadow,
    shadowOpacity: 0.07,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 7 },
    elevation: 2,
  },
  functionImageFrame: {
    height: 112,
    backgroundColor: KurdLoveBrand.ink,
  },
  functionImage: {
    ...StyleSheet.absoluteFill,
  },
  functionImageOverlay: {
    ...StyleSheet.absoluteFill,
  },
  functionIcon: {
    position: "absolute",
    left: 10,
    bottom: 10,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: KurdLoveBrand.greenSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  functionCardCopy: {
    padding: 12,
    gap: 5,
  },
  functionCardTitle: {
    color: colors.foreground,
    fontSize: 14,
    fontWeight: "900",
    letterSpacing: 0,
  },
  functionCardBody: {
    color: colors.mutedForeground,
    fontSize: 13,
    lineHeight: 20,
    fontWeight: "400",
  },
  readMoreText: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(23,34,27,0.48)",
    justifyContent: "center",
    padding: 14,
  },
  modalDismissLayer: {
    ...StyleSheet.absoluteFill,
  },
  modalCard: {
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: KurdLoveBrand.shadow,
    shadowOpacity: 0.24,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 18 },
    elevation: 10,
  },
  modalImageFrame: {
    flexShrink: 0,
    backgroundColor: KurdLoveBrand.ink,
  },
  modalImage: {
    ...StyleSheet.absoluteFill,
  },
  modalImageOverlay: {
    ...StyleSheet.absoluteFill,
  },
  modalBadge: {
    position: "absolute",
    left: 16,
    bottom: 16,
    minHeight: 38,
    borderRadius: 999,
    paddingHorizontal: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(255,255,255,0.94)",
  },
  modalBadgeText: {
    color: KurdLoveBrand.greenDeep,
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 0,
  },
  modalScroll: {
    flexShrink: 1,
  },
  modalCopy: {
    padding: 16,
    gap: 8,
  },
  modalTitle: {
    color: colors.foreground,
    fontSize: 24,
    lineHeight: 28,
    fontWeight: "900",
  },
  modalLead: {
    color: colors.accent,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "900",
  },
  modalBody: {
    color: colors.mutedForeground,
    fontSize: 13,
    lineHeight: 20,
    fontWeight: "400",
  },
  modalActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    paddingTop: 4,
  },
  modalCloseButton: {
    flexGrow: 1,
    minWidth: 120,
    maxWidth: "100%",
    minHeight: 48,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.secondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalCloseText: {
    flexShrink: 1,
    textAlign: "center",
    color: colors.foreground,
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 0,
  },
  modalPrimaryButton: {
    flexGrow: 1,
    minWidth: 120,
    maxWidth: "100%",
    minHeight: 48,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    backgroundColor: KurdLoveBrand.redDeep,
  },
  modalPrimaryText: {
    flexShrink: 1,
    textAlign: "center",
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 0,
  },
  footer: {
    alignItems: "center",
    paddingTop: 4,
    paddingBottom: 4,
    gap: 10,
  },
  footerTitle: {
    color: colors.foreground,
    fontSize: 17,
    lineHeight: 22,
    fontWeight: "900",
    textAlign: "center",
  },
  footerButton: {
    maxWidth: "100%",
    minHeight: 48,
    borderRadius: 8,
    paddingHorizontal: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: KurdLoveBrand.green,
    shadowColor: KurdLoveBrand.shadow,
    shadowOpacity: 0.12,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  footerButtonText: {
    flexShrink: 1,
    textAlign: "center",
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 0,
  },
  footerMeta: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: "900",
  },
});
