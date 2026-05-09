import React from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Platform, Linking } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { ArrowLeft, BadgeCheck, Camera, HeartHandshake, MapPin, MessageCircle, Navigation, Send, Star } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { serviceProviders } from "@/mocks/services";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";

const CITY_MAP_INFO: Record<string, { area: string; address: string; coordinates: string; query: string }> = {
  Oslo: { area: "Oslo center", address: "Sentrum, Oslo", coordinates: "59.9139, 10.7522", query: "Sentrum Oslo" },
  Berlin: { area: "Berlin city", address: "Mitte, Berlin", coordinates: "52.5200, 13.4050", query: "Mitte Berlin" },
  Stockholm: { area: "Stockholm city", address: "Norrmalm, Stockholm", coordinates: "59.3293, 18.0686", query: "Norrmalm Stockholm" },
  Online: { area: "Online service", address: "Available through in-app chat", coordinates: "Remote", query: "Online service" },
};

function getMapInfo(location: string) {
  return CITY_MAP_INFO[location] ?? { area: location, address: `${location} area`, coordinates: "Approximate", query: location };
}

export default function ServiceProfileScreen() {
  const { providerId } = useLocalSearchParams<{ providerId?: string }>();
  const { colors } = useTheme();
  const provider = serviceProviders.find((item) => item.id === providerId) ?? serviceProviders[0];
  const mapInfo = getMapInfo(provider.location);
  const openProviderMessage = () => {
    router.push({ pathname: "/messages/chat", params: { userId: provider.id, userName: provider.businessName } });
  };
  const shareProvider = () => {
    router.push({
      pathname: "/messages/chat",
      params: {
        userId: "1",
        userName: "Dara Hawrami",
        sharedServiceId: provider.id,
        sharedServiceName: provider.businessName,
        sharedServiceImage: provider.coverImage,
        draftMessage: `Want to try ${provider.businessName} together?`,
      },
    });
  };
  const openMap = () => {
    if (provider.location === "Online") return;
    const encodedQuery = encodeURIComponent(`${provider.businessName}, ${mapInfo.query}`);
    void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodedQuery}`);
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <Image source={{ uri: provider.coverImage }} style={[styles.cover, { backgroundColor: colors.secondary }]} contentFit="cover" />
          <LinearGradient colors={["rgba(0,0,0,0.1)", "rgba(0,0,0,0.65)"]} style={styles.heroOverlay} />
          <TouchableOpacity style={styles.backButton} activeOpacity={0.75} onPress={() => router.back()}>
            <ArrowLeft size={21} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={styles.brandOverlay}>
            <AppBrandBadge />
          </View>
          <View style={styles.heroInfo}>
            <Image source={{ uri: provider.profileImage }} style={[styles.logo, { borderColor: colors.background, backgroundColor: colors.secondary }]} contentFit="cover" />
            <View style={styles.heroText}>
              <View style={styles.nameRow}>
                <Text style={styles.name} numberOfLines={1}>{provider.businessName}</Text>
                {provider.verified && <BadgeCheck size={18} color={colors.info} />}
              </View>
              <View style={styles.heroMeta}>
                <MapPin size={13} color={colors.accent} />
                <Text style={styles.heroMetaText}>{provider.location}</Text>
                <Star size={13} color={colors.warning} fill={colors.warning} />
                <Text style={styles.heroMetaText}>{provider.rating} ({provider.reviews})</Text>
              </View>
            </View>
          </View>
        </View>

        <View style={styles.actions}>
          <TouchableOpacity style={[styles.primaryAction, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={openProviderMessage}>
            <MessageCircle size={17} color={colors.primaryButtonText} />
            <Text style={[styles.primaryActionText, { color: colors.primaryButtonText }]}>Send Message</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.secondaryAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.75} onPress={shareProvider}>
            <Send size={17} color={colors.primary} />
            <Text style={[styles.secondaryActionText, { color: colors.foreground }]}>Share with match</Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.cardHeader}>
            <HeartHandshake size={17} color={colors.accent} />
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>About</Text>
          </View>
          <Text style={[styles.bio, { color: colors.textSecondary }]}>{provider.bio}</Text>
          <View style={styles.tagRow}>
            {provider.tags.map((tag) => (
              <View key={tag} style={[styles.tag, { backgroundColor: colors.accent + "12" }]}>
                <Text style={[styles.tagText, { color: colors.accent }]}>{tag}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Services offered</Text>
          {provider.servicesOffered.map((service, index) => (
            <View key={service.name} style={[styles.serviceRow, index > 0 && { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
              <View style={styles.serviceInfo}>
                <Text style={[styles.serviceName, { color: colors.foreground }]}>{service.name}</Text>
                {service.duration && <Text style={[styles.serviceDuration, { color: colors.mutedForeground }]}>{service.duration}</Text>}
              </View>
              <Text style={[styles.servicePrice, { color: colors.primary }]}>{service.price}</Text>
            </View>
          ))}
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.cardHeader}>
            <MapPin size={17} color={colors.accent} />
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>Location</Text>
          </View>
          <View style={[styles.mapPreview, { backgroundColor: colors.secondary }]}>
            <View style={[styles.mapGridLineHorizontal, { backgroundColor: colors.border }]} />
            <View style={[styles.mapGridLineHorizontalAlt, { backgroundColor: colors.border }]} />
            <View style={[styles.mapGridLineVertical, { backgroundColor: colors.border }]} />
            <View style={[styles.mapGridLineVerticalAlt, { backgroundColor: colors.border }]} />
            <View style={[styles.mapRoadPrimary, { backgroundColor: colors.primary + "33" }]} />
            <View style={[styles.mapRoadSecondary, { backgroundColor: colors.accent + "33" }]} />
            <View style={[styles.mapPinMarker, { backgroundColor: colors.primary }]}>
              <MapPin size={18} color={colors.primaryButtonText} />
            </View>
            <View style={[styles.mapLabel, { backgroundColor: colors.card }]}>
              <Text style={[styles.mapLabelText, { color: colors.foreground }]} numberOfLines={1}>{provider.businessName}</Text>
            </View>
          </View>
          <View style={styles.locationInfo}>
            <View style={styles.locationCopy}>
              <Text style={[styles.locationArea, { color: colors.foreground }]}>{mapInfo.area}</Text>
              <Text style={[styles.locationAddress, { color: colors.mutedForeground }]}>{mapInfo.address}</Text>
              <Text style={[styles.locationCoordinates, { color: colors.mutedForeground }]}>{mapInfo.coordinates}</Text>
            </View>
            <TouchableOpacity style={[styles.openMapButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={openMap}>
              <Navigation size={15} color={colors.primary} />
              <Text style={[styles.openMapText, { color: colors.primary }]}>{provider.location === "Online" ? "Online" : "Map"}</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.cardHeader}>
            <Camera size={17} color={colors.accent} />
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>Gallery</Text>
          </View>
          <View style={styles.gallery}>
            {provider.gallery.map((photo) => (
              <Image key={photo} source={{ uri: photo }} style={[styles.galleryImage, { backgroundColor: colors.secondary }]} contentFit="cover" />
            ))}
          </View>
        </View>

        <View style={[styles.reviewCard, { backgroundColor: colors.secondary }]}>
          <Star size={18} color={colors.warning} fill={colors.warning} />
          <Text style={[styles.reviewText, { color: colors.foreground }]}>{provider.rating} average from {provider.reviews} reviews</Text>
        </View>
      </ScrollView>
      <AppBottomNav active="feed" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingBottom: 112 },
  hero: { height: 330, position: "relative" },
  cover: { width: "100%", height: "100%" },
  heroOverlay: { ...StyleSheet.absoluteFillObject },
  backButton: { position: "absolute", top: Platform.OS === "web" ? 16 : 48, left: 16, width: 38, height: 38, borderRadius: 19, backgroundColor: "rgba(0,0,0,0.35)", alignItems: "center", justifyContent: "center" },
  brandOverlay: { position: "absolute", top: Platform.OS === "web" ? 18 : 50, right: 16 },
  heroInfo: { position: "absolute", left: 16, right: 16, bottom: 18, flexDirection: "row", alignItems: "center", gap: 12 },
  logo: { width: 68, height: 68, borderRadius: 22, borderWidth: 3 },
  heroText: { flex: 1 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { flex: 1, color: "#FFFFFF", fontSize: 24, fontWeight: "900" as const },
  heroMeta: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 6 },
  heroMetaText: { color: "rgba(255,255,255,0.86)", fontSize: 12, fontWeight: "700" as const },
  actions: { flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingVertical: 14 },
  primaryAction: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 22, paddingVertical: 12 },
  primaryActionText: { fontSize: 14, fontWeight: "800" as const },
  secondaryAction: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 22, paddingVertical: 12, borderWidth: 1 },
  secondaryActionText: { fontSize: 13, fontWeight: "800" as const },
  card: { marginHorizontal: 16, marginBottom: 12, borderRadius: 20, borderWidth: 1, padding: 15 },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 },
  cardTitle: { fontSize: 16, fontWeight: "900" as const },
  bio: { fontSize: 14, lineHeight: 21 },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 12 },
  tag: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  tagText: { fontSize: 11, fontWeight: "800" as const },
  serviceRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 12 },
  serviceInfo: { flex: 1 },
  serviceName: { fontSize: 14, fontWeight: "800" as const },
  serviceDuration: { fontSize: 12, marginTop: 3 },
  servicePrice: { fontSize: 13, fontWeight: "900" as const },
  mapPreview: { height: 132, borderRadius: 18, overflow: "hidden", position: "relative", marginTop: 2 },
  mapGridLineHorizontal: { position: "absolute", left: 0, right: 0, top: 38, height: StyleSheet.hairlineWidth, opacity: 0.55 },
  mapGridLineHorizontalAlt: { position: "absolute", left: 0, right: 0, bottom: 34, height: StyleSheet.hairlineWidth, opacity: 0.55 },
  mapGridLineVertical: { position: "absolute", top: 0, bottom: 0, left: "30%", width: StyleSheet.hairlineWidth, opacity: 0.55 },
  mapGridLineVerticalAlt: { position: "absolute", top: 0, bottom: 0, right: "24%", width: StyleSheet.hairlineWidth, opacity: 0.55 },
  mapRoadPrimary: { position: "absolute", left: -18, right: -18, top: 62, height: 16, borderRadius: 999, transform: [{ rotate: "-11deg" }] },
  mapRoadSecondary: { position: "absolute", top: -18, bottom: -18, left: 126, width: 14, borderRadius: 999, transform: [{ rotate: "23deg" }] },
  mapPinMarker: { position: "absolute", left: "50%", top: "48%", width: 42, height: 42, marginLeft: -21, marginTop: -21, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  mapLabel: { position: "absolute", left: 16, right: 16, bottom: 12, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  mapLabelText: { fontSize: 12, fontWeight: "900" as const, textAlign: "center" as const },
  locationInfo: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 12 },
  locationCopy: { flex: 1 },
  locationArea: { fontSize: 15, fontWeight: "900" as const },
  locationAddress: { fontSize: 12, fontWeight: "700" as const, marginTop: 3 },
  locationCoordinates: { fontSize: 11, marginTop: 2 },
  openMapButton: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 16, paddingHorizontal: 11, paddingVertical: 8 },
  openMapText: { fontSize: 12, fontWeight: "900" as const },
  gallery: { flexDirection: "row", gap: 7 },
  galleryImage: { flex: 1, height: 104, borderRadius: 14 },
  reviewCard: { marginHorizontal: 16, borderRadius: 18, padding: 14, flexDirection: "row", alignItems: "center", gap: 8 },
  reviewText: { fontSize: 14, fontWeight: "800" as const },
});
