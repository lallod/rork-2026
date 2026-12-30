import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Animated, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { Image, type ImageSource } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { X, type LucideIcon } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LocalizedText as Text } from "@/components/LocalizedText";
import PressableScale from "@/components/welcome/PressableScale";
import { welcomeType, type WelcomePalette, WELCOME_TILE } from "@/components/welcome/welcomeTheme";
import { useLanguage } from "@/contexts/LanguageContext";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";

type Props = {
  item: { title: string; body: string; detail: string; image: ImageSource | number; icon: LucideIcon };
  palette: WelcomePalette;
  onClose: () => void;
  onStart: () => void;
};

const nativeDriver = Platform.OS !== "web";

/** Bottom panel with the details of one tile. Drag the picture down, tap outside or use the button to close it. */
export default function WelcomeSheet({ item, palette, onClose, onStart }: Props) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { t, isRTL, language } = useLanguage();
  const reducedMotion = useReducedMotion();
  const styles = useMemo(() => createStyles(palette, language === "ckb"), [palette, language]);
  const [offset] = useState(() => new Animated.Value(reducedMotion ? 0 : height));
  const maxHeight = Math.max(1, height - insets.top - 12);
  const imageHeight = Math.min(300, maxHeight * 0.4);
  const Icon = item.icon;

  const settle = useCallback(() => {
    Animated.spring(offset, { toValue: 0, speed: 16, bounciness: 4, useNativeDriver: nativeDriver }).start();
  }, [offset]);
  const close = useCallback(() => {
    if (reducedMotion) { onClose(); return; }
    Animated.timing(offset, { toValue: height, duration: 220, useNativeDriver: nativeDriver }).start(onClose);
  }, [height, offset, onClose, reducedMotion]);

  useEffect(() => { if (!reducedMotion) settle(); }, [reducedMotion, settle]);

  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => gesture.dy > 6 && gesture.dy > Math.abs(gesture.dx),
    onPanResponderMove: (_, gesture) => offset.setValue(Math.max(0, gesture.dy)),
    onPanResponderRelease: (_, gesture) => { if (gesture.dy > 110 || gesture.vy > 0.8) close(); else settle(); },
    onPanResponderTerminate: settle,
  }), [close, offset, settle]);

  return (
    <Modal visible transparent statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={close}>
      <View style={styles.root}>
        <Animated.View style={[styles.scrim, { opacity: offset.interpolate({ inputRange: [0, height], outputRange: [1, 0], extrapolate: "clamp" }) }]}>
          <Pressable accessible={false} style={styles.fill} onPress={close} />
        </Animated.View>
        <Animated.View testID="welcome-feature-modal" accessibilityViewIsModal onAccessibilityEscape={close} style={[styles.sheet, { maxHeight, transform: [{ translateY: offset }] }]}>
          <View {...pan.panHandlers} style={[styles.imageFrame, { height: imageHeight }]}>
            <Image source={item.image} accessibilityLabel={t(`${t(item.title)} in KurdLove`)} style={styles.fill} contentFit="cover" contentPosition="top" />
            <LinearGradient colors={["rgba(27,23,23,0.28)", "rgba(27,23,23,0)", "rgba(27,23,23,0.86)"]} locations={[0, 0.35, 1]} style={styles.fill} />
            <View style={styles.grabber} />
            <PressableScale testID="welcome-feature-close" accessibilityRole="button" accessibilityLabel="Close feature details" style={[styles.closeButton, isRTL ? { left: 12 } : { right: 12 }]} onPress={close}>
              <X size={20} color="#FFFFFF" strokeWidth={2.4} />
            </PressableScale>
            <View style={styles.heading}>
              <View style={[styles.icon, isRTL && styles.iconEnd]}><Icon size={20} color="#FFFFFF" strokeWidth={2.2} /></View>
              <Text accessibilityRole="header" style={styles.title}>{item.title}</Text>
            </View>
          </View>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.copy} showsVerticalScrollIndicator={false}>
            <Text style={styles.lead}>{item.body}</Text>
            <Text style={styles.body}>{item.detail}</Text>
          </ScrollView>
          <View style={[styles.footer, { paddingBottom: Math.max(16, insets.bottom) }]}>
            <PressableScale testID="welcome-feature-start" accessibilityRole="button" accessibilityLabel="Create account" style={styles.primaryButton} onPress={onStart}>
              <Text style={styles.primaryText}>Create account</Text>
            </PressableScale>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const createStyles = (palette: WelcomePalette, isSorani: boolean) => StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  fill: { ...StyleSheet.absoluteFill },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(20,14,13,0.58)" },
  sheet: { width: "100%", maxWidth: 640, alignSelf: "center", borderTopLeftRadius: 32, borderTopRightRadius: 32, overflow: "hidden", backgroundColor: palette.sheet },
  imageFrame: { flexShrink: 0, justifyContent: "flex-end", backgroundColor: "#1B1717" },
  grabber: { position: "absolute", top: 10, alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.8)" },
  closeButton: { position: "absolute", top: 12, width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(27,23,23,0.5)", borderWidth: 1, borderColor: "rgba(255,255,255,0.28)" },
  heading: { paddingHorizontal: 22, paddingBottom: 14, gap: 8 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: WELCOME_TILE.pomegranate },
  iconEnd: { alignSelf: "flex-end" },
  title: { color: "#FFFFFF", letterSpacing: -0.6, ...welcomeType(isSorani, 34, 42, "800", 28) },
  scroll: { flexShrink: 1 },
  copy: { paddingHorizontal: 22, paddingTop: 20, paddingBottom: 8, gap: 10 },
  lead: { color: palette.ink, ...welcomeType(isSorani, 19, 27, "700", 17) },
  body: { color: palette.muted, ...welcomeType(isSorani, 16, 25, "400") },
  footer: { paddingHorizontal: 16, paddingTop: 12 },
  primaryButton: { minHeight: 58, borderRadius: 29, paddingHorizontal: 20, paddingVertical: 8, alignItems: "center", justifyContent: "center", backgroundColor: palette.button },
  primaryText: { color: palette.buttonText, textAlign: "center", ...welcomeType(isSorani, 17, 25, "700", 16) },
});
