import React, { useEffect, useRef } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Animated, Modal } from "react-native";
import { Image } from "expo-image";
import { Heart, MessageCircle, X } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "@/contexts/ThemeContext";
import { UserProfile, currentUser } from "@/mocks/users";

interface MatchOverlayProps {
  visible: boolean;
  matchedUser: UserProfile | null;
  onClose: () => void;
  onMessage: () => void;
}

export default React.memo(function MatchOverlay({ visible, matchedUser, onClose, onMessage }: MatchOverlayProps) {
  const { colors } = useTheme();
  const scaleAnim = useRef(new Animated.Value(0)).current;
  const heartScale = useRef(new Animated.Value(0)).current;
  const avatar1Anim = useRef(new Animated.Value(-120)).current;
  const avatar2Anim = useRef(new Animated.Value(120)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const glowAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    scaleAnim.setValue(0);
    heartScale.setValue(0);
    avatar1Anim.setValue(-120);
    avatar2Anim.setValue(120);
    fadeAnim.setValue(0);
    glowAnim.setValue(0);
    pulseAnim.setValue(0);

    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 1, duration: 220, useNativeDriver: true }),
      Animated.parallel([
        Animated.spring(avatar1Anim, { toValue: 0, speed: 9, bounciness: 10, useNativeDriver: true }),
        Animated.spring(avatar2Anim, { toValue: 0, speed: 9, bounciness: 10, useNativeDriver: true }),
      ]),
      Animated.parallel([
        Animated.spring(heartScale, { toValue: 1, speed: 8, bounciness: 12, useNativeDriver: true }),
        Animated.timing(glowAnim, { toValue: 1, duration: 500, useNativeDriver: true }),
      ]),
      Animated.spring(scaleAnim, { toValue: 1, speed: 8, bounciness: 8, useNativeDriver: true }),
    ]).start(() => {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1, duration: 900, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 0, duration: 900, useNativeDriver: true }),
        ])
      ).start();
    });
  }, [visible, scaleAnim, heartScale, avatar1Anim, avatar2Anim, fadeAnim, glowAnim, pulseAnim]);

  if (!visible || !matchedUser) return null;

  const overlayBg = colors.isDark ? colors.overlay : colors.glass;
  const panelBg = colors.isDark ? colors.cardAlt : colors.card;
  const subtitleColor = colors.textSecondary;
  const keepTextColor = colors.mutedForeground;
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[styles.overlay, { opacity: fadeAnim }]}>
        <LinearGradient colors={[overlayBg, colors.glassMedium, overlayBg]} style={StyleSheet.absoluteFill} />

        <Animated.View style={[styles.panel, { backgroundColor: panelBg, borderColor: colors.cardBorder, shadowColor: colors.shadowColor, transform: [{ scale: scaleAnim }] }]}>
          <TouchableOpacity style={styles.closeBtn} onPress={onClose} activeOpacity={0.7}>
            <X size={20} color={colors.foreground} />
          </TouchableOpacity>

          <Animated.View style={[styles.heroWrap, { transform: [{ scale: heartScale }, { rotate: pulseAnim.interpolate({ inputRange: [0, 1], outputRange: ["-4deg", "4deg"] }) }], opacity: glowAnim }]}>
            <View style={[styles.heroGlow, { backgroundColor: colors.accent + "22" }]} />
            <LinearGradient colors={[colors.primary, colors.accent]} style={styles.heroIcon}>
              <Heart size={34} color="#FFFFFF" fill="#FFFFFF" />
            </LinearGradient>
          </Animated.View>

          <Animated.View style={[styles.titleWrap, { opacity: scaleAnim }]}>
            <Text style={[styles.matchTitle, { color: colors.foreground }]}>It{