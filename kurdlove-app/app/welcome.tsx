import React, { useEffect, useMemo, useRef } from "react";
import { Animated, I18nManager, Modal, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Stack, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, CalendarHeart, Heart, ShieldCheck, Store } from "lucide-react-native";
import { KurdLoveBrand } from "@/constants/brand";
import type { ThemeColors } from "@/constants/colors";
import { useTheme } from "@/contexts/ThemeContext";
import { fetchLiveAppContentBlocks, getDefaultWelcomeContentBlocks, type LiveAppContentBlock } from "@/lib/api/content";
import { queryKeys } from "@/lib/api/queryKeys";
import { useLanguage } from "@/contexts/LanguageContext";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";
import { APP_LANGUAGES } from "@/lib/i18n";
import PublicDocumentLinks from "@/components/PublicDocumentLinks";

const DATING_IMAGE = require("@/assets/images/welcome-bento-dating.jpg");
const COMMUNITY_IMAGE = require("@/assets/images/welcome-user-community-music.png");
const SERVICES_IMAGE = require("@/assets/images/welcome-bento-services.jpg");
const EVENTS_IMAGE = require("@/assets/images/welcome-bento-events.jpg");

const WELCOME_VISUALS = {
  dating: {
    detail: "Meet people who share your culture and values. Add photos and a short introduction, explore profiles, and choose who you would like to connect with.",
    icon: Heart,
    image: DATING_IMAGE,
  },
  services: {
    detail: "Explore Kurdish businesses and services. Read each listing for details and contact the provider with questions before making plans.",
    icon: Store,
    image: SERVICES_IMAGE,
  },
  events: {
    detail: "Discover concerts, cultural gatherings, and community events. Check the date, location, organizer, and attendance details before joining.",
    icon: CalendarHeart,
    image: EVENTS_IMAGE,
  },
  safety: {
    detail: "Choose what you share, respect other people's boundaries, and use reporting or blocking when needed. If you are in immediate danger, contact local emergency services.",
    icon: ShieldCheck,
    image: COMMUNITY_IMAGE,
  },
};

type WelcomeVisualKey = keyof typeof WELCOME_VISUALS;
type WelcomeFunction = LiveAppContentBlock & (typeof WELCOME_VISUALS)[WelcomeVisualKey];

function getWelcomeVisualKey(block: LiveAppContentBlock): WelcomeVisualKey | undefined {
  const key = `${block.slug} ${block.title}`.toLowerCase();
  if (key.includes("service")) return "services";
  if (key.includes("event")) return "events";
  if (key.includes("safety")) return "safety";
  if (key.includes("dating")) return "dating";
  return undefined;
}

// Every tile has a fixed place, so a block missing from the live content uses its default text.
function getWelcomeFunction(blocks: LiveAppContentBlock[], key: WelcomeVisualKey): WelcomeFunction {
  const matches = (block: LiveAppContentBlock) => getWelcomeVisualKey(block) === key;
  const block = blocks.find(matches) ?? getDefaultWelcomeContentBlocks().find(matches);
  return { slug: `welcome-${key}`, area: "welcome", title: "", body: "", ...block, ...WELCOME_VISUALS[key] };
}

// Colors used only on this screen.
const WELCOME_LIGHT = {
  canvas: "#FAF8F5", ink: "#1B1717", accent: "#C92F45", muted: "#5F5753", pill: "#EEE9E4",
  button: "#1B1717", buttonText: "#FFFFFF",
};
const WELCOME_DARK: typeof WELCOME_LIGHT = {
  canvas: "#171211", ink: "#FAF5F0", accent: "#FF8492", muted: "#C2B7B0", pill: "#2B2422",
  button: "#FAF5F0", buttonText: "#1B1717",
};
const TILE_GREEN = "#1F5B45";
const TILE_SAFFRON = "#F4B740";
const TILE_INK = "#1B1717";
const WELCOME_VALUES = ["Respect", "Honesty", "Family", "Safety"];

export default function WelcomeScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors, colors.isDark ? WELCOME_DARK : WELCOME_LIGHT), [colors]);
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
  const [dating, events, services, safety] = useMemo(() => (
    (["dating", "events", "services", "safety"] as const).map((key) => getWelcomeFunction(welcomeContentQuery.data, key))
  ), [welcomeContentQuery.data]);
  const [selectedFunction, setSelectedFunction] = React.useState<WelcomeFunction | null>(null);
  const SelectedIcon = selectedFunction?.icon;
  const datingHeight = Math.min(360, Math.max(190, height * 0.27));
  // The web page already follows the document direction; native rows are mirrored here.
  const rowStyle = { flexDirection: Platform.OS !== "web" && I18nManager.isRTL !== isRTL ? "row-reverse" as const : "row" as const };
  const compactActions = height < 500 && width > height;
  const values = WELCOME_VALUES.map((value) => t(value)).join(" · ");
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
        <View style={[styles.brandRow, rowStyle]}>
          <Text testID="welcome-wordmark" translate={false} style={styles.wordmark}>
            Kurd<Text translate={false} style={styles.wordmarkAccent}>Love</Text>
          </Text>
          <TouchableOpacity
            testID="welcome-language-toggle"
            accessibilityRole="button"
            accessibilityLabel={`Switch to ${nextLanguage.label}`}
            style={styles.languageButton}
            onPress={() => void setLanguage(nextLanguage.code)}
            activeOpacity={0.78}
          >
            <Text style={styles.languageButtonText} translate={false}>{nextLanguage.shortLabel}</Text>
          </TouchableOpacity>
        </View>

        <Animated.View testID="welcome-hero" style={[styles.hero, animatedStyle]}>
          <Text testID="welcome-hero-title" accessibilityRole="header" style={styles.title}>Bi xêr hatî.</Text>
          <Text style={styles.subtitle}>Your people are here.</Text>
        </Animated.View>

        <Animated.View style={[styles.tiles, {
          opacity: detailsAnim,
          transform: [{ translateY: detailsAnim.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
        }]}>
          <TouchableOpacity testID="welcome-read-more-welcome-dating" accessibilityRole="button" accessibilityLabel={`Read more about ${t(dating.title)}`} style={[styles.datingTile, { minHeight: datingHeight }]} onPress={() => setSelectedFunction(dating)} activeOpacity={0.88}>
            <Image source={dating.image} accessible={false} style={styles.fill} contentFit="cover" contentPosition="top" />
            <LinearGradient colors={["rgba(27,23,23,0)", "rgba(27,23,23,0.82)"]} locations={[0.42, 1]} style={styles.fill} />
            <View style={styles.datingCopy}>
              <Text style={styles.datingTitle}>{dating.title}</Text>
              <Text style={styles.datingBody}>Meet with serious intentions</Text>
            </View>
          </TouchableOpacity>

          <View style={[styles.tileRow, rowStyle]}>
            <TouchableOpacity testID="welcome-read-more-welcome-events" accessibilityRole="button" accessibilityLabel={`Read more about ${t(events.title)}`} style={[styles.smallTile, styles.eventsTile]} onPress={() => setSelectedFunction(events)} activeOpacity={0.88}>
              <View style={styles.smallImageFrame}>
                <Image source={events.image} accessible={false} style={styles.fill} contentFit="cover" contentPosition="top" />
                <LinearGradient colors={["rgba(31,91,69,0)", TILE_GREEN]} locations={[0.6, 1]} style={styles.fill} />
              </View>
              <View style={styles.smallCopy}>
                <Text style={[styles.smallTitle, styles.onGreen]}>{events.title}</Text>
                <Text style={[styles.smallBody, styles.onGreen]}>Newroz, concerts, meetups</Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity testID="welcome-read-more-welcome-services" accessibilityRole="button" accessibilityLabel={`Read more about ${t(services.title)}`} style={[styles.smallTile, styles.servicesTile]} onPress={() => setSelectedFunction(services)} activeOpacity={0.88}>
              <View style={[styles.smallImageFrame, styles.servicesImageFrame]}>
                <Image source={services.image} accessible={false} style={styles.fill} contentFit="cover" />
              </View>
              <View style={styles.smallCopy}>
                <Text style={[styles.smallTitle, styles.onSaffron]}>{services.title}</Text>
                <Text style={[styles.smallBody, styles.onSaffron]}>Kurdish businesses near you</Text>
              </View>
            </TouchableOpacity>
          </View>

          <TouchableOpacity testID="welcome-read-more-welcome-safety" accessibilityRole="button" accessibilityLabel={`Read more about ${t(safety.title)}`} style={styles.valuesButton} onPress={() => setSelectedFunction(safety)} activeOpacity={0.7}>
            <Text translate={false} style={styles.valuesText}>{values}</Text>
          </TouchableOpacity>
        </Animated.View>

        <PublicDocumentLinks testIDPrefix="welcome" />
      </ScrollView>

      <View style={[styles.actions, compactActions && rowStyle]}>
        <TouchableOpacity testID="welcome-create-account" accessibilityRole="button" accessibilityLabel="Create account" style={[styles.primaryButton, compactActions && styles.compactAction]} onPress={() => router.push("/auth")} activeOpacity={0.82}>
          <Text style={styles.primaryText}>Create account</Text>
        </TouchableOpacity>
        <TouchableOpacity testID="welcome-login" accessibilityRole="button" accessibilityLabel="Log in" style={[styles.loginButton, compactActions && styles.compactAction]} onPress={() => router.push("/auth?mode=login")} activeOpacity={0.7}>
          <Text style={styles.loginText}>Log in</Text>
        </TouchableOpacity>
      </View>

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

const createStyles = (colors: ThemeColors, palette: typeof WELCOME_LIGHT) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  scrollViewport: { flex: 1 },
  content: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 12,
    gap: 12,
  },
  fill: { ...StyleSheet.absoluteFill },
  brandRow: { flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" },
  wordmark: { color: palette.ink, fontSize: 26, lineHeight: 34, fontWeight: "800" },
  wordmarkAccent: { color: palette.accent, fontWeight: "800" },
  languageButton: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 24,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.pill,
  },
  languageButtonText: { color: palette.ink, fontSize: 14, lineHeight: 22, fontWeight: "700", textAlign: "center" },
  hero: { gap: 2 },
  title: { color: palette.ink, fontSize: 38, lineHeight: 48, fontWeight: "800" },
  subtitle: { color: palette.accent, fontSize: 25, lineHeight: 34, fontWeight: "700" },
  tiles: { gap: 12 },
  datingTile: { borderRadius: 24, overflow: "hidden", justifyContent: "flex-end", backgroundColor: TILE_INK },
  datingCopy: { paddingHorizontal: 18, paddingTop: 90, paddingBottom: 16 },
  datingTitle: { color: "#FFFFFF", fontSize: 28, lineHeight: 38, fontWeight: "800" },
  datingBody: { color: "#FFFFFF", fontSize: 16, lineHeight: 24, fontWeight: "500" },
  tileRow: { gap: 12, alignItems: "stretch" },
  smallTile: { flex: 1, minWidth: 0, borderRadius: 24, overflow: "hidden" },
  eventsTile: { backgroundColor: TILE_GREEN },
  servicesTile: { backgroundColor: TILE_SAFFRON },
  smallImageFrame: { height: 108, overflow: "hidden" },
  servicesImageFrame: { borderBottomLeftRadius: 18, borderBottomRightRadius: 18 },
  smallCopy: { flexGrow: 1, paddingHorizontal: 14, paddingTop: 6, paddingBottom: 14 },
  smallTitle: { fontSize: 20, lineHeight: 29, fontWeight: "800" },
  smallBody: { fontSize: 14, lineHeight: 21, fontWeight: "500" },
  onGreen: { color: "#FFFFFF" },
  onSaffron: { color: TILE_INK },
  valuesButton: { minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  valuesText: { color: palette.muted, fontSize: 14, lineHeight: 22, fontWeight: "600", textAlign: "center" },
  actions: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 4,
    gap: 2,
    backgroundColor: palette.canvas,
  },
  compactAction: { flex: 1 },
  primaryButton: {
    minHeight: 56,
    borderRadius: 28,
    paddingHorizontal: 20,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.button,
  },
  primaryText: { color: palette.buttonText, fontSize: 17, lineHeight: 25, fontWeight: "700", textAlign: "center" },
  loginButton: { minHeight: 48, paddingHorizontal: 20, paddingVertical: 10, alignItems: "center", justifyContent: "center" },
  loginText: { color: palette.ink, fontSize: 16, lineHeight: 24, fontWeight: "700", textAlign: "center" },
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
});
