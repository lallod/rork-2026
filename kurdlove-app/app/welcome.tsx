import React, { useEffect, useMemo, useState } from "react";
import { Animated, I18nManager, Platform, ScrollView, StyleSheet, Text as NativeText, useWindowDimensions, View } from "react-native";
import { LocalizedText as Text } from "@/components/LocalizedText";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Stack, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, ArrowUpLeft, ArrowUpRight, CalendarHeart, Heart, ShieldCheck, Store } from "lucide-react-native";
import PressableScale from "@/components/welcome/PressableScale";
import WelcomeSheet from "@/components/welcome/WelcomeSheet";
import { WELCOME_DARK, WELCOME_LIGHT, WELCOME_TILE, welcomeType, type WelcomePalette } from "@/components/welcome/welcomeTheme";
import { useTheme } from "@/contexts/ThemeContext";
import { fetchLiveAppContentBlocks, getDefaultWelcomeContentBlocks, type LiveAppContentBlock } from "@/lib/api/content";
import { queryKeys } from "@/lib/api/queryKeys";
import { useLanguage } from "@/contexts/LanguageContext";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";
import { APP_LANGUAGES } from "@/lib/i18n";
import { impactAsync, ImpactFeedbackStyle, selectionAsync } from "@/lib/ui/haptics";
import PublicDocumentLinks from "@/components/PublicDocumentLinks";

const DATING_IMAGE = require("@/assets/images/welcome-bento-dating.jpg");
const COMMUNITY_IMAGE = require("@/assets/images/welcome-user-community-music.jpg");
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

const WELCOME_VALUES = ["Respect", "Honesty", "Family", "Safety"];

const nativeDriver = Platform.OS !== "web";

export default function WelcomeScreen() {
  const { colors } = useTheme();
  const { t, isRTL, language, setLanguage } = useLanguage();
  const isSorani = language === "ckb";
  const palette = colors.isDark ? WELCOME_DARK : WELCOME_LIGHT;
  const styles = useMemo(() => createStyles(palette, isSorani), [palette, isSorani]);
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { height, width, fontScale } = useWindowDimensions();
  const currentLanguageIndex = APP_LANGUAGES.findIndex((definition) => definition.code === language);
  const nextLanguage = APP_LANGUAGES[(currentLanguageIndex + 1) % APP_LANGUAGES.length] ?? APP_LANGUAGES[0];
  const [entrance] = useState(() => [0, 1, 2, 3].map(() => new Animated.Value(0)));
  const [breath] = useState(() => new Animated.Value(0));
  const welcomeContentQuery = useQuery({
    queryKey: queryKeys.content.blocks("welcome"),
    queryFn: () => fetchLiveAppContentBlocks("welcome"),
    initialData: getDefaultWelcomeContentBlocks(),
  });
  const [dating, events, services, safety] = useMemo(() => (
    (["dating", "events", "services", "safety"] as const).map((key) => getWelcomeFunction(welcomeContentQuery.data, key))
  ), [welcomeContentQuery.data]);
  const [selectedFunction, setSelectedFunction] = useState<WelcomeFunction | null>(null);
  const datingHeight = Math.min(380, Math.max(190, height * (isSorani ? 0.235 : 0.27)));
  // The web page already follows the document direction; native rows are mirrored here.
  const rowStyle = { flexDirection: Platform.OS !== "web" && I18nManager.isRTL !== isRTL ? "row-reverse" as const : "row" as const };
  const compactActions = height < 500 && width > height;
  const stackedTiles = fontScale > 1.5;
  const tileRowStyle = stackedTiles ? styles.stackedRow : rowStyle;
  const cornerStyle = isRTL ? { left: 10 } : { right: 10 };
  const OpenArrow = isRTL ? ArrowUpLeft : ArrowUpRight;
  const ForwardArrow = isRTL ? ArrowLeft : ArrowRight;

  const openFunction = (item: WelcomeFunction) => {
    void selectionAsync();
    setSelectedFunction(item);
  };
  const openSignUp = () => {
    void impactAsync(ImpactFeedbackStyle.Light);
    setSelectedFunction(null);
    router.push("/auth");
  };
  const switchLanguage = () => {
    void selectionAsync();
    void setLanguage(nextLanguage.code);
  };

  useEffect(() => {
    if (reducedMotion) {
      entrance.forEach((value) => value.setValue(1));
      breath.setValue(0);
      return;
    }
    const intro = Animated.stagger(80, entrance.map((value) => (
      Animated.spring(value, { toValue: 1, speed: 9, bounciness: 5, useNativeDriver: nativeDriver })
    )));
    const breathing = Animated.loop(Animated.sequence([1, 0].map((toValue) => (
      Animated.timing(breath, { toValue, duration: 9000, useNativeDriver: nativeDriver })
    ))));
    intro.start();
    breathing.start();
    return () => { intro.stop(); breathing.stop(); };
  }, [breath, entrance, reducedMotion]);

  const enter = (index: number) => ({
    opacity: entrance[index].interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: "clamp" }),
    transform: [{ translateY: entrance[index].interpolate({ inputRange: [0, 1], outputRange: [26, 0] }) }],
  });

  return (
    <View testID="welcome-screen" style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <LinearGradient colors={[palette.glow, palette.canvas]} style={styles.glow} />
      <ScrollView style={styles.scrollViewport} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={[styles.brandRow, rowStyle]}>
          <NativeText testID="welcome-wordmark" style={styles.wordmark}>
            Kurd<NativeText style={styles.wordmarkAccent}>Love</NativeText>
          </NativeText>
          <PressableScale testID="welcome-language-toggle" accessibilityRole="button" accessibilityLabel={`Switch to ${nextLanguage.label}`} style={styles.languageButton} onPress={switchLanguage}>
            <Text style={styles.languageButtonText} translate={false}>{nextLanguage.shortLabel}</Text>
          </PressableScale>
        </View>

        <Animated.View testID="welcome-hero" style={enter(0)}>
          <Text testID="welcome-hero-title" accessibilityRole="header" style={styles.title}>Bi xêr hatî.</Text>
          <Text style={styles.subtitle}>Your people are here.</Text>
        </Animated.View>

        <Animated.View style={enter(1)}>
          <PressableScale testID="welcome-read-more-welcome-dating" accessibilityRole="button" accessibilityLabel={`Read more about ${t(dating.title)}`} style={[styles.datingTile, { minHeight: datingHeight }]} onPress={() => openFunction(dating)}>
            <Animated.View style={[styles.fill, { transform: [{ scale: breath.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] }) }] }]}>
              <Image source={dating.image} accessible={false} style={styles.fill} contentFit="cover" contentPosition="top" />
            </Animated.View>
            <LinearGradient colors={["rgba(27,23,23,0)", "rgba(27,23,23,0.84)"]} locations={[0.4, 1]} style={styles.fill} />
            <View style={[styles.openMark, cornerStyle]}><OpenArrow size={19} color="#FFFFFF" strokeWidth={2.4} /></View>
            <View style={styles.datingCopy}>
              <Text style={styles.datingTitle}>{dating.title}</Text>
              <Text style={styles.datingBody}>Meet with serious intentions</Text>
            </View>
          </PressableScale>
        </Animated.View>

        <Animated.View style={[styles.tileRow, tileRowStyle, enter(2)]}>
          <PressableScale testID="welcome-read-more-welcome-events" accessibilityRole="button" accessibilityLabel={`Read more about ${t(events.title)}`} style={[styles.smallTile, stackedTiles && styles.stackedTile, styles.eventsTile]} onPress={() => openFunction(events)}>
            <View style={styles.smallImageFrame}>
              <Image source={events.image} accessible={false} style={styles.fill} contentFit="cover" contentPosition="top" />
              <LinearGradient colors={["rgba(31,91,69,0)", WELCOME_TILE.green]} locations={[0.6, 1]} style={styles.fill} />
              <View style={[styles.openMark, cornerStyle]}><OpenArrow size={17} color="#FFFFFF" strokeWidth={2.4} /></View>
            </View>
            <View style={styles.smallCopy}>
              <Text style={[styles.smallTitle, styles.onGreen]}>{events.title}</Text>
              <Text style={[styles.smallBody, styles.onGreen]}>Newroz, concerts, meetups</Text>
            </View>
          </PressableScale>

          <PressableScale testID="welcome-read-more-welcome-services" accessibilityRole="button" accessibilityLabel={`Read more about ${t(services.title)}`} style={[styles.smallTile, stackedTiles && styles.stackedTile, styles.servicesTile]} onPress={() => openFunction(services)}>
            <View style={[styles.smallImageFrame, styles.servicesImageFrame]}>
              <Image source={services.image} accessible={false} style={styles.fill} contentFit="cover" />
              <View style={[styles.openMark, cornerStyle]}><OpenArrow size={17} color="#FFFFFF" strokeWidth={2.4} /></View>
            </View>
            <View style={styles.smallCopy}>
              <Text style={[styles.smallTitle, styles.onSaffron]}>{services.title}</Text>
              <Text style={[styles.smallBody, styles.onSaffron]}>Kurdish businesses near you</Text>
            </View>
          </PressableScale>
        </Animated.View>

        <Animated.View style={enter(3)}>
          <PressableScale testID="welcome-read-more-welcome-safety" accessibilityRole="button" accessibilityLabel={`Read more about ${t(safety.title)}`} style={[styles.valuesButton, rowStyle]} onPress={() => openFunction(safety)}>
            {WELCOME_VALUES.map((value, index) => (
              <React.Fragment key={value}>
                {index > 0 ? <View style={styles.valueDiamond} /> : null}
                <Text style={styles.valuesText}>{value}</Text>
              </React.Fragment>
            ))}
          </PressableScale>
        </Animated.View>

        <PublicDocumentLinks testIDPrefix="welcome" />
      </ScrollView>

      <View style={[styles.actions, compactActions && rowStyle]}>
        <LinearGradient colors={[`${palette.canvas}00`, palette.canvas]} style={styles.actionsFade} />
        <PressableScale testID="welcome-create-account" accessibilityRole="button" accessibilityLabel="Create account" style={[styles.primaryButton, compactActions && styles.compactAction]} onPress={openSignUp}>
          <Text style={styles.primaryText}>Create account</Text>
          <View style={[styles.primaryArrow, isRTL ? { left: 7 } : { right: 7 }]}><ForwardArrow size={20} color="#FFFFFF" strokeWidth={2.4} /></View>
        </PressableScale>
        <PressableScale testID="welcome-login" accessibilityRole="button" accessibilityLabel="Log in" style={[styles.loginButton, compactActions && styles.compactAction]} onPress={() => router.push("/auth?mode=login")}>
          <Text style={styles.loginText}>Log in</Text>
        </PressableScale>
      </View>

      {selectedFunction ? (
        <WelcomeSheet key={selectedFunction.slug} item={selectedFunction} palette={palette} onClose={() => setSelectedFunction(null)} onStart={openSignUp} />
      ) : null}
    </View>
  );
}

const createStyles = (palette: WelcomePalette, isSorani: boolean) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  glow: { position: "absolute", top: 0, left: 0, right: 0, height: 320 },
  scrollViewport: { flex: 1 },
  content: { flexGrow: 1, width: "100%", maxWidth: 640, alignSelf: "center", paddingHorizontal: 16, paddingTop: 4, paddingBottom: 24, gap: 12 },
  fill: { ...StyleSheet.absoluteFill },
  brandRow: { flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" },
  wordmark: { color: palette.ink, fontSize: 26, lineHeight: 34, fontWeight: "800", letterSpacing: -0.6 },
  wordmarkAccent: { color: palette.accent },
  languageButton: { minWidth: 48, minHeight: 48, borderRadius: 24, paddingHorizontal: 18, alignItems: "center", justifyContent: "center", backgroundColor: palette.pill },
  languageButtonText: { color: palette.ink, fontSize: 14, fontWeight: "700", textAlign: "center" },
  title: { color: palette.ink, letterSpacing: -1.2, ...welcomeType(isSorani, 42, 50, "800", 30) },
  subtitle: { color: palette.accent, letterSpacing: -0.5, ...welcomeType(isSorani, 25, 33, "700", 19) },
  datingTile: { borderRadius: 30, overflow: "hidden", justifyContent: "flex-end", backgroundColor: WELCOME_TILE.ink },
  datingCopy: { paddingHorizontal: 20, paddingTop: 80, paddingBottom: isSorani ? 10 : 18 },
  datingTitle: { color: "#FFFFFF", letterSpacing: -0.6, ...welcomeType(isSorani, 30, 38, "800", 22) },
  datingBody: { color: "#FFFFFF", ...welcomeType(isSorani, 16, 23, "500") },
  openMark: { position: "absolute", top: 10, width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(27,23,23,0.46)", borderWidth: 1, borderColor: "rgba(255,255,255,0.3)" },
  tileRow: { gap: 12, alignItems: "stretch" },
  stackedRow: { flexDirection: "column" },
  smallTile: { flex: 1, minWidth: 0, borderRadius: 30, overflow: "hidden" },
  stackedTile: { flexGrow: 0, flexShrink: 0, flexBasis: "auto" },
  eventsTile: { backgroundColor: WELCOME_TILE.green },
  servicesTile: { backgroundColor: WELCOME_TILE.saffron },
  smallImageFrame: { height: 116, overflow: "hidden" },
  servicesImageFrame: { borderBottomLeftRadius: 22, borderBottomRightRadius: 22 },
  smallCopy: { flexGrow: 1, paddingHorizontal: 16, paddingTop: isSorani ? 0 : 6, paddingBottom: isSorani ? 8 : 14 },
  smallTitle: { letterSpacing: -0.3, ...welcomeType(isSorani, 21, 28, "800", 17) },
  smallBody: welcomeType(isSorani, 14, 20, "500"),
  onGreen: { color: "#FFFFFF" },
  onSaffron: { color: WELCOME_TILE.ink },
  valuesButton: { minHeight: 44, flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  valuesText: { color: palette.muted, textAlign: "center", ...welcomeType(isSorani, 14, 20, "600", 13) },
  valueDiamond: { width: 6, height: 6, backgroundColor: palette.accent, transform: [{ rotate: "45deg" }] },
  actions: { width: "100%", maxWidth: 640, alignSelf: "center", paddingHorizontal: 16, paddingTop: 4, gap: 2, backgroundColor: palette.canvas },
  actionsFade: { position: "absolute", top: -22, left: 0, right: 0, height: 22, pointerEvents: "none" },
  compactAction: { flex: 1 },
  primaryButton: { minHeight: 58, borderRadius: 29, paddingHorizontal: 58, paddingVertical: 8, alignItems: "center", justifyContent: "center", backgroundColor: palette.button },
  primaryText: { color: palette.buttonText, textAlign: "center", ...welcomeType(isSorani, 17, 25, "700", 16) },
  primaryArrow: { position: "absolute", top: 7, width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: WELCOME_TILE.pomegranate },
  loginButton: { minHeight: 48, paddingHorizontal: 20, paddingVertical: 4, alignItems: "center", justifyContent: "center" },
  loginText: { color: palette.ink, textAlign: "center", ...welcomeType(isSorani, 16, 24, "700", 15) },
});
