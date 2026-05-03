import React, { useCallback, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Share, Alert, Platform,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import {
  ArrowLeft, Calendar, MapPin, Clock, Users, Check, Ticket,
  Share2, Bookmark, Star, ChevronRight,
} from "lucide-react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import { mockEvents } from "@/mocks/events";

export default function EventDetailScreen() {
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [saved, setSaved] = useState(false);
  const [isRsvp, setIsRsvp] = useState(false);
  const [attendees, setAttendees] = useState(0);

  const event = mockEvents.find((e) => e.id === eventId);

  const handleMount = useCallback(() => {
    if (event) {
      setIsRsvp(event.isRsvp);
      setAttendees(event.attendees);
    }
  }, [event]);

  React.useEffect(() => { handleMount(); }, [handleMount]);

  if (!event) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background, justifyContent: "center", alignItems: "center" }]}>
        <Calendar size={48} color={colors.border} />
        <Text style={[styles.notFoundText, { color: colors.foreground }]}>Event not found</Text>
        <TouchableOpacity onPress={() => router.back()} style={[styles.backLink, { backgroundColor: colors.primary }]}>
          <Text style={[styles.backLinkText, { color: colors.primaryButtonText }]}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const fillPercent = event.maxAttendees > 0 ? Math.min((attendees / event.maxAttendees) * 100, 100) : 0;
  const paddingTop = Platform.OS === "ios" ? insets.top : insets.top + 8;

  const handleRsvp = () => {
    setIsRsvp((v) => {
      setAttendees((a) => v ? a - 1 : a + 1);
      return !v;
    });
  };

  const handleShare = async () => {
    await Share.share({ message: `Join me at ${event.title} on ${event.date} in ${event.city}! – via KurdLove` });
  };

  const handleReport = () => {
    Alert.alert("Report event", "What would you like to report?", [
      { text: "Inappropriate content", onPress: () => Alert.alert("Thanks", "We've received your report.") },
      { text: "Misleading information", onPress: () => Alert.alert("Thanks", "We've received your report.") },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + 110 }}>
        {/* Hero image */}
        <View style={styles.heroWrap}>
          <Image source={{ uri: event.cover }} style={styles.heroImage} contentFit="cover" transition={200} />
          <LinearGradient
            colors={["rgba(23,15,33,0)", "rgba(23,15,33,0.55)", "rgba(23,15,33,0.95)"]}
            locations={[0.3, 0.65, 1]}
            style={StyleSheet.absoluteFill}
          />
          <View style={[styles.topBar, { paddingTop: paddingTop + 4 }]}>
            <TouchableOpacity style={[styles.circleBtn, { backgroundColor: colors.card + "C8" }]} onPress={() => router.back()} activeOpacity={0.8}>
              <ArrowLeft size={20} color={colors.foreground} />
            </TouchableOpacity>
            <View style={styles.topRight}>
              <TouchableOpacity style={[styles.circleBtn, { backgroundColor: colors.card + "C8" }]} onPress={handleShare} activeOpacity={0.8}>
                <Share2 size={18} color={colors.foreground} />
              </TouchableOpacity>
              <TouchableOpacity style={[styles.circleBtn, { backgroundColor: colors.card + "C8" }]} onPress={() => setSaved((s) => !s)} activeOpacity={0.8}>
                <Bookmark size={18} color={saved ? colors.accent : colors.foreground} fill={saved ? colors.accent : "none"} />
              </TouchableOpacity>
            </View>
          </View>
          <View style={styles.heroBadges}>
            {event.price !== "Free" && (
              <View style={[styles.priceBadge, { backgroundColor: colors.primary }]}>
                <Ticket size={12} color="#fff" />
                <Text style={styles.priceBadgeText}>{event.price}</Text>
              </View>
            )}
            {event.isRsvp && (
              <View style={[styles.goingBadge, { backgroundColor: colors.success }]}>
                <Check size={12} color="#fff" />
                <Text style={styles.priceBadgeText}>Going</Text>
              </View>
            )}
          </View>
        </View>

        {/* Body */}
        <View style={styles.body}>
          <Text style={[styles.title, { color: colors.foreground }]}>{event.title}</Text>

          <View style={styles.metaGrid}>
            <View style={[styles.metaCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <Calendar size={18} color={colors.primary} />
              <Text style={[styles.metaLabel, { color: colors.mutedForeground }]}>Date</Text>
              <Text style={[styles.metaValue, { color: colors.foreground }]}>{event.date}</Text>
            </View>
            <View style={[styles.metaCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <Clock size={18} color={colors.accent} />
              <Text style={[styles.metaLabel, { color: colors.mutedForeground }]}>Time</Text>
              <Text style={[styles.metaValue, { color: colors.foreground }]}>{event.time}</Text>
            </View>
            <View style={[styles.metaCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <MapPin size={18} color={colors.info} />
              <Text style={[styles.metaLabel, { color: colors.mutedForeground }]}>Location</Text>
              <Text style={[styles.metaValue, { color: colors.foreground }]} numberOfLines={2}>{event.location}</Text>
            </View>
            <View style={[styles.metaCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <Users size={18} color={colors.success} />
              <Text style={[styles.metaLabel, { color: colors.mutedForeground }]}>Attendees</Text>
              <Text style={[styles.metaValue, { color: colors.foreground }]}>{attendees}{event.maxAttendees > 0 ? `/${event.maxAttendees}` : ""}</Text>
            </View>
          </View>

          {event.maxAttendees > 0 && (
            <View style={styles.attendeeBarWrap}>
              <View style={[styles.attendeeBarBg, { backgroundColor: colors.border }]}>
                <View style={[styles.attendeeBarFill, { width: `${fillPercent}%`, backgroundColor: fillPercent > 80 ? colors.warning : colors.primary }]} />
              </View>
              <Text style={[styles.attendeeBarLabel, { color: colors.mutedForeground }]}>
                {Math.round(fillPercent)}% full · {Math.max(0, event.maxAttendees - attendees)} spots left
              </Text>
            </View>
          )}

          {/* Description */}
          <View style={[styles.section, { borderTopColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>About this event</Text>
            <Text style={[styles.description, { color: colors.textSecondary }]}>{event.description}</Text>
          </View>

          {/* Organizer */}
          <View style={[styles.section, { borderTopColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Organizer</Text>
            <TouchableOpacity
              style={[styles.organizerCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
              activeOpacity={0.8}
              onPress={() => {}}
            >
              <Image source={{ uri: event.organizerAvatar }} style={styles.organizerAvatar} contentFit="cover" />
              <View style={styles.organizerInfo}>
                <Text style={[styles.organizerName, { color: colors.foreground }]}>{event.organizer}</Text>
                <View style={styles.organizerMeta}>
                  <Star size={11} color={colors.gold} fill={colors.gold} />
                  <Text style={[styles.organizerMetaText, { color: colors.mutedForeground }]}>Verified organizer</Text>
                </View>
              </View>
              <ChevronRight size={18} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>

          {/* Category */}
          <View style={styles.tagsRow}>
            <View style={[styles.tag, { backgroundColor: colors.primary + "18" }]}>
              <Text style={[styles.tagText, { color: colors.primary }]}>{event.category}</Text>
            </View>
            <View style={[styles.tag, { backgroundColor: colors.accent + "18" }]}>
              <Text style={[styles.tagText, { color: colors.accent }]}>{event.city}</Text>
            </View>
            {event.price === "Free" && (
              <View style={[styles.tag, { backgroundColor: colors.success + "18" }]}>
                <Text style={[styles.tagText, { color: colors.success }]}>Free</Text>
              </View>
            )}
          </View>

          <TouchableOpacity style={styles.reportRow} onPress={handleReport} activeOpacity={0.7}>
            <Text style={[styles.reportText, { color: colors.mutedForeground }]}>Report this event</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Bottom action bar */}
      <View style={[styles.bottomBar, { backgroundColor: colors.background, borderTopColor: colors.border, paddingBottom: insets.bottom + 8 }]}>
        <View style={styles.bottomInfo}>
          <Text style={[styles.bottomDate, { color: colors.foreground }]}>{event.date}</Text>
          <Text style={[styles.bottomLocation, { color: colors.mutedForeground }]}>{event.city} · {event.time}</Text>
        </View>
        <TouchableOpacity
          style={[styles.rsvpBtn, { backgroundColor: isRsvp ? colors.success : colors.primary }]}
          onPress={handleRsvp}
          activeOpacity={0.88}
        >
          {isRsvp && <Check size={18} color="#fff" />}
          <Text style={styles.rsvpBtnText}>{isRsvp ? "Going ✓" : "RSVP Now"}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  heroWrap: { position: "relative", height: 300 },
  heroImage: { width: "100%", height: "100%" },
  topBar: { position: "absolute", top: 0, left: 0, right: 0, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 14, zIndex: 10 },
  topRight: { flexDirection: "row", gap: 8 },
  circleBtn: { width: 38, height: 38, borderRadius: 19, justifyContent: "center", alignItems: "center" },
  heroBadges: { position: "absolute", bottom: 14, left: 14, flexDirection: "row", gap: 8, zIndex: 10 },
  priceBadge: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  goingBadge: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  priceBadgeText: { color: "#fff", fontSize: 11, fontWeight: "700" as const },
  body: { padding: 16 },
  title: { fontSize: 22, fontWeight: "900" as const, lineHeight: 28, marginBottom: 16 },
  metaGrid: { flexDirection: "row", flexWrap: "wrap" as const, gap: 10, marginBottom: 14 },
  metaCard: { width: "47%", borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 12, gap: 4 },
  metaLabel: { fontSize: 11, fontWeight: "600" as const, textTransform: "uppercase" as const, letterSpacing: 0.3 },
  metaValue: { fontSize: 13, fontWeight: "700" as const, lineHeight: 18 },
  attendeeBarWrap: { marginBottom: 16 },
  attendeeBarBg: { height: 6, borderRadius: 3, overflow: "hidden" },
  attendeeBarFill: { height: "100%", borderRadius: 3 },
  attendeeBarLabel: { fontSize: 11, marginTop: 5 },
  section: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 16, marginBottom: 16 },
  sectionTitle: { fontSize: 15, fontWeight: "700" as const, marginBottom: 10 },
  description: { fontSize: 14, lineHeight: 22 },
  organizerCard: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 12 },
  organizerAvatar: { width: 44, height: 44, borderRadius: 22 },
  organizerInfo: { flex: 1 },
  organizerName: { fontSize: 14, fontWeight: "700" as const, marginBottom: 3 },
  organizerMeta: { flexDirection: "row", alignItems: "center", gap: 4 },
  organizerMetaText: { fontSize: 11 },
  tagsRow: { flexDirection: "row", flexWrap: "wrap" as const, gap: 8, marginBottom: 16 },
  tag: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12 },
  tagText: { fontSize: 12, fontWeight: "600" as const },
  reportRow: { paddingVertical: 6 },
  reportText: { fontSize: 13 },
  bottomBar: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  bottomInfo: { gap: 2 },
  bottomDate: { fontSize: 14, fontWeight: "700" as const },
  bottomLocation: { fontSize: 12 },
  rsvpBtn: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 26, paddingVertical: 13, borderRadius: 22 },
  rsvpBtnText: { color: "#fff", fontSize: 15, fontWeight: "800" as const },
  notFoundText: { fontSize: 18, fontWeight: "700" as const, marginTop: 16, marginBottom: 20 },
  backLink: { paddingHorizontal: 24, paddingVertical: 12, borderRadius: 20 },
  backLinkText: { fontSize: 15, fontWeight: "700" as const },
});
