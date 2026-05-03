import React, { useMemo, useState, useCallback } from "react";
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ScrollView, Alert, TextInput, Modal } from "react-native";
import { Stack, router } from "expo-router";
import { Image } from "expo-image";
import { Calendar, MapPin, Clock, Users, Check, Ticket, Star, ChevronRight, Database, ShieldCheck, Sparkles, Plus, X, UserCheck, Filter } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { Event, mockEvents } from "@/mocks/events";

type NewEventForm = {
  title: string;
  city: string;
  country: string;
  date: string;
  time: string;
  location: string;
  price: string;
  category: string;
  description: string;
  images: string[];
};

type FilterGroup = {
  label: string;
  value: string;
  items: string[];
};

const FILTER_GROUPS: FilterGroup[] = [
  { label: "Country", value: "country", items: ["All", "Norway", "Sweden", "Denmark", "Germany", "Turkey"] },
  { label: "City", value: "city", items: ["All", "Oslo", "Bergen", "Stockholm", "Copenhagen", "Berlin"] },
  { label: "Date", value: "date", items: ["All", "Today", "This week", "This month"] },
  { label: "Mine", value: "joined", items: ["All", "Joined by me", "My events", "Saved"] },
  { label: "Near me", value: "near", items: ["All", "Near me", "Within 10 km", "Within 50 km"] },
];

export default function EventsScreen() {
  const { colors } = useTheme();
  const { isAdmin, dataSourceMode } = useAppAccess();
  const [selectedGroup, setSelectedGroup] = useState<FilterGroup["value"]>("country");
  const [selectedValues, setSelectedValues] = useState<Record<string, string>>({
    country: "All",
    city: "All",
    date: "All",
    joined: "All",
    near: "All",
  });
  const [events, setEvents] = useState<Event[]>(mockEvents);
  const [createOpen, setCreateOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [newEvent, setNewEvent] = useState<NewEventForm>({
    title: "",
    city: "",
    country: "Norway",
    date: "",
    time: "",
    location: "",
    price: "Free",
    category: "",
    description: "",
    images: ["", ""],
  });

  const filteredEvents = useMemo(() => events.filter((event) => {
    if (event.status === "pending") return false;
    const matchesCountry = selectedValues.country === "All" || event.country === selectedValues.country;
    const matchesCity = selectedValues.city === "All" || event.city === selectedValues.city;
    const matchesDate = selectedValues.date === "All" || selectedValues.date === "Today" || selectedValues.date === "This week" || selectedValues.date === "This month";
    const matchesJoined = selectedValues.joined === "All" || (selectedValues.joined === "Joined by me" && event.isRsvp) || (selectedValues.joined === "My events" && event.joined) || (selectedValues.joined === "Saved" && event.saved);
    const matchesNearMe = selectedValues.near === "All" || selectedValues.near === "Near me" || selectedValues.near === "Within 10 km" || selectedValues.near === "Within 50 km";
    return matchesCountry && matchesCity && matchesDate && matchesJoined && matchesNearMe;
  }), [events, selectedValues]);

  const featuredEvent = filteredEvents[0];
  const regularEvents = filteredEvents.slice(1);
  const pendingCount = useMemo(() => events.filter((e) => e.status === "pending").length, [events]);

  const toggleRsvp = useCallback((eventId: string) => {
    setEvents((prev) => prev.map((e) => e.id === eventId ? { ...e, isRsvp: !e.isRsvp, attendees: e.isRsvp ? e.attendees - 1 : e.attendees + 1 } : e));
  }, []);

  const submitEvent = () => {
    if (!newEvent.title.trim() || !newEvent.city.trim() || !newEvent.date.trim() || !newEvent.time.trim() || !newEvent.location.trim() || !newEvent.category.trim()) {
      Alert.alert("Missing fields", "Fill in the required event details.");
      return;
    }
    const created: Event = {
      id: `pending-${Date.now()}`,
      status: "pending",
      title: newEvent.title,
      description: newEvent.description || "Pending admin approval.",
      cover: newEvent.images[0] || "https://images.unsplash.com/photo-1511578314322-379afb476865?w=800&h=400&fit=crop",
      images: newEvent.images.filter(Boolean),
      date: newEvent.date,
      time: newEvent.time,
      location: newEvent.location,
      city: newEvent.city,
      country: newEvent.country,
      region: newEvent.city,
      attendees: 0,
      maxAttendees: 0,
      organizer: "You",
      organizerAvatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop&crop=face",
      category: newEvent.category,
      isRsvp: false,
      saved: false,
      joined: true,
      price: newEvent.price || "Free",
      createdByUserId: "me",
    };
    setEvents((prev) => [created, ...prev]);
    setCreateOpen(false);
    Alert.alert("Submitted", "Your event is now pending admin approval.");
  };

  const renderEvent = useCallback(({ item }: { item: Event }) => {
    const fillPercent = item.maxAttendees > 0 ? Math.min((item.attendees / item.maxAttendees) * 100, 100) : 0;
    return (
      <TouchableOpacity style={[styles.eventCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.8}>
        <Image source={{ uri: item.cover }} style={[styles.eventCoverSmall, { backgroundColor: colors.secondary }]} contentFit="cover" transition={200} />
        <View style={styles.eventBody}>
          <View style={[styles.eventDateColumn, { backgroundColor: colors.accent + "14" }]}>
            <Text style={[styles.eventDateMonth, { color: colors.accent }]}>{item.date.split(" ")[0]}</Text>
            <Text style={[styles.eventDateDay, { color: colors.foreground }]}>{item.date.split(" ")[1]?.replace(",", "")}</Text>
          </View>
          <View style={styles.eventInfo}>
            <Text style={[styles.eventTitle, { color: colors.foreground }]} numberOfLines={1}>{item.title}</Text>
            <View style={styles.eventDetailRow}>
              <Clock size={11} color={colors.mutedForeground} /><Text style={[styles.eventDetailText, { color: colors.mutedForeground }]}>{item.time}</Text>
              <View style={[styles.eventDetailDot, { backgroundColor: colors.mutedForeground }]} />
              <MapPin size={11} color={colors.mutedForeground} /><Text style={[styles.eventDetailText, { color: colors.mutedForeground }]}>{item.city}</Text>
            </View>
            <View style={styles.eventFooter}>
              <View style={[styles.attendeeBar, { backgroundColor: colors.border }]}><View style={[styles.attendeeFill, { width: `${fillPercent}%`, backgroundColor: colors.primary }]} /></View>
              <View style={styles.attendeeRow}><Users size={11} color={colors.mutedForeground} /><Text style={[styles.attendeeText, { color: colors.mutedForeground }]}>{item.status === "pending" ? "Pending admin approval" : `${item.attendees}/${item.maxAttendees}`}</Text></View>
            </View>
          </View>
          <TouchableOpacity style={[styles.rsvpBtnSmall, { backgroundColor: colors.primary + "18", borderColor: colors.primary + "33" }, item.isRsvp && { backgroundColor: colors.success + "18", borderColor: colors.success + "33" }]} onPress={() => toggleRsvp(item.id)} activeOpacity={0.7}>
            {item.isRsvp ? <Check size={16} color={colors.success} /> : <ChevronRight size={16} color={colors.primary} />}
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    );
  }, [toggleRsvp, colors]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}> 
      <Stack.Screen options={{ headerShown: true, title: "", headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground, headerShadowVisible: false }} />
      <View style={[styles.brandHeader, { backgroundColor: colors.background, borderBottomColor: colors.cardBorder }]}>
        <View style={styles.brandRow}>
          <Text style={[styles.brandKurd, { color: colors.primary }]}>Kurd</Text>
          <Text style={[styles.brandLove, { color: colors.accent }]}>Love</Text>
        </View>
      </View>
      <View style={styles.navBarWrap}>
        <TouchableOpacity style={[styles.navPill, { backgroundColor: colors.primary + "18", borderColor: colors.primary }]} activeOpacity={0.7}>
          <Calendar size={15} color={colors.primary} />
          <Text style={[styles.navPillText, { color: colors.primary }]}>Events</Text>
        </TouchableOpacity>
        {isAdmin && (
          <TouchableOpacity onPress={() => setCreateOpen(true)} style={[styles.navPill, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.7}>
            <Plus size={15} color={colors.foreground} />
            <Text style={[styles.navPillText, { color: colors.foreground }]}>Create event</Text>
          </TouchableOpacity>
        )}
      </View>
      <FlatList
        data={regularEvents}
        keyExtractor={(item) => item.id}
        renderItem={renderEvent}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View>
            <View style={styles.topNavWrap}>
              <TouchableOpacity style={[styles.topNavButton, { backgroundColor: colors.primary + "18", borderColor: colors.primary }]} activeOpacity={0.7}>
                <Calendar size={15} color={colors.primary} />
                <Text style={[styles.topNavButtonText, { color: colors.primary }]}>Events</Text>
              </TouchableOpacity>
              {isAdmin && (
                <TouchableOpacity onPress={() => setCreateOpen(true)} style={[styles.topNavButton, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                  <Plus size={15} color={colors.foreground} />
                  <Text style={[styles.topNavButtonText, { color: colors.foreground }]}>Create event</Text>
                </TouchableOpacity>
              )}
            </View>

            <TouchableOpacity onPress={() => setFiltersOpen(true)} style={[styles.filterLauncher, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.8}>
              <Filter size={15} color={colors.foreground} />
              <Text style={[styles.filterLauncherText, { color: colors.foreground }]}>Quick filters</Text>
              <Text style={[styles.filterLauncherHint, { color: colors.mutedForeground }]}>Faster filtering</Text>
            </TouchableOpacity>

            {isAdmin && (
              <TouchableOpacity style={[styles.statusCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.7} onPress={() => router.push("/admin-dashboard")}>
                <View style={[styles.statusIconWrap, { backgroundColor: (dataSourceMode === "live" ? colors.success : colors.warning) + "18" }]}>
                  {dataSourceMode === "live" ? <ShieldCheck size={16} color={colors.success} /> : <Sparkles size={16} color={colors.warning} />}
                </View>
                <View style={styles.statusContent}>
                  <Text style={[styles.statusTitle, { color: colors.foreground }]}>{dataSourceMode === "live" ? "Events are ready for live sync" : "Events still run on demo data"}</Text>
                  <Text style={[styles.statusSubtitle, { color: colors.mutedForeground }]}>Open admin dashboard to approve submitted events and publish them.</Text>
                </View>
                <Database size={16} color={dataSourceMode === "live" ? colors.success : colors.warning} />
              </TouchableOpacity>
            )}

            {pendingCount > 0 && (
              <View style={[styles.pendingCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                <UserCheck size={16} color={colors.warning} />
                <Text style={[styles.pendingText, { color: colors.foreground }]}>{pendingCount} event(s) waiting for admin approval</Text>
              </View>
            )}

            {featuredEvent && (
              <View style={styles.featuredSection}>
                <TouchableOpacity style={[styles.featuredCard, { backgroundColor: colors.card }]} activeOpacity={0.85}>
                  <Image source={{ uri: featuredEvent.cover }} style={[styles.featuredImage, { backgroundColor: colors.secondary }]} contentFit="cover" transition={200} />
                  <LinearGradient colors={["transparent", "rgba(23,15,33,0.4)", "rgba(23,15,33,0.95)"]} locations={[0, 0.4, 1]} style={styles.featuredGradient} />
                  <View style={styles.featuredTopBadges}>
                    <View style={[styles.featuredStarBadge, { backgroundColor: colors.warning + "33", borderColor: colors.warning + "4D" }]}>
                      <Star size={11} color={colors.warning} fill={colors.warning} /><Text style={[styles.featuredStarText, { color: colors.warning }]}>Featured</Text>
                    </View>
                    {featuredEvent.price !== "Free" && <View style={[styles.featuredPriceBadge, { backgroundColor: colors.primary + "D9" }]}><Ticket size={11} color="#F0EDE8" /><Text style={styles.featuredPriceText}>{featuredEvent.price}</Text></View>}
                  </View>
                  <View style={styles.featuredContent}>
                    <Text style={styles.featuredTitle}>{featuredEvent.title}</Text>
                    <View style={styles.featuredMeta}>
                      <View style={styles.featuredMetaItem}><Calendar size={13} color={colors.accent} /><Text style={styles.featuredMetaText}>{featuredEvent.date}</Text></View>
                      <View style={styles.featuredMetaDot} />
                      <View style={styles.featuredMetaItem}><MapPin size={13} color={colors.accent} /><Text style={styles.featuredMetaText}>{featuredEvent.city}</Text></View>
                    </View>
                    <View style={styles.featuredBottom}>
                      <View style={styles.featuredAttendees}><Users size={13} color="#8A8690" /><Text style={styles.featuredAttendeesText}>{featuredEvent.attendees} attending</Text></View>
                      <TouchableOpacity style={[styles.featuredRsvpBtn, { backgroundColor: colors.primary }, featuredEvent.isRsvp && { backgroundColor: colors.success + "26", borderWidth: 1, borderColor: colors.success + "4D" }]} onPress={() => toggleRsvp(featuredEvent.id)} activeOpacity={0.7}>
                        {featuredEvent.isRsvp && <Check size={14} color={colors.success} />}
                        <Text style={[styles.featuredRsvpText, featuredEvent.isRsvp && { color: colors.success }]}>{featuredEvent.isRsvp ? "Going" : "RSVP"}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </TouchableOpacity>
              </View>
            )}
            <View style={styles.upcomingHeader}><Calendar size={14} color={colors.accent} /><Text style={[styles.upcomingTitle, { color: colors.foreground }]}>Upcoming Events</Text></View>
          </View>
        }
        ListEmptyComponent={<View style={styles.emptyState}><Calendar size={40} color={colors.border} /><Text style={[styles.emptyTitle, { color: colors.foreground }]}>No events found</Text><Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>Check back later for upcoming events</Text></View>}
      />

      <Modal visible={filtersOpen} transparent animationType="fade" onRequestClose={() => setFiltersOpen(false)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setFiltersOpen(false)}>
          <TouchableOpacity activeOpacity={1} style={[styles.filterSheet, { backgroundColor: colors.background, borderColor: colors.cardBorder }]}>
            <View style={styles.filterSheetHeader}>
              <Text style={[styles.filterSheetTitle, { color: colors.foreground }]}>Quick filters</Text>
              <TouchableOpacity onPress={() => setFiltersOpen(false)}><X size={18} color={colors.foreground} /></TouchableOpacity>
            </View>
            {FILTER_GROUPS.map((group) => (
              <View key={group.value} style={styles.filterGroup}>
                <Text style={[styles.filterGroupLabel, { color: colors.mutedForeground }]}>{group.label}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
                  {group.items.map((item) => {
                    const active = selectedValues[group.value] === item;
                    return (
                      <TouchableOpacity
                        key={item}
                        onPress={() => setSelectedValues((prev) => ({ ...prev, [group.value]: item }))}
                        style={[styles.filterChip, { backgroundColor: colors.card, borderColor: colors.cardBorder }, active && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.filterChipText, { color: active ? colors.primaryButtonText : colors.foreground }]}>{item}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            ))}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      <Modal visible={createOpen} animationType="slide" transparent onRequestClose={() => setCreateOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.background, borderColor: colors.cardBorder }]}> 
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>Create event</Text>
              <TouchableOpacity onPress={() => setCreateOpen(false)}><X size={18} color={colors.foreground} /></TouchableOpacity>
            </View>
            <Text style={[styles.modalNote, { color: colors.mutedForeground }]}>Submitted events stay pending until admin approves them.</Text>
            <TextInput value={newEvent.title} onChangeText={(t) => setNewEvent((p) => ({ ...p, title: t }))} placeholder="Title" placeholderTextColor={colors.mutedForeground} style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary, borderColor: colors.border }]} />
            <TextInput value={newEvent.city} onChangeText={(t) => setNewEvent((p) => ({ ...p, city: t }))} placeholder="City" placeholderTextColor={colors.mutedForeground} style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary, borderColor: colors.border }]} />
            <TextInput value={newEvent.country} onChangeText={(t) => setNewEvent((p) => ({ ...p, country: t }))} placeholder="Country" placeholderTextColor={colors.mutedForeground} style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary, borderColor: colors.border }]} />
            <TextInput value={newEvent.date} onChangeText={(t) => setNewEvent((p) => ({ ...p, date: t }))} placeholder="Date" placeholderTextColor={colors.mutedForeground} style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary, borderColor: colors.border }]} />
            <TextInput value={newEvent.time} onChangeText={(t) => setNewEvent((p) => ({ ...p, time: t }))} placeholder="Time" placeholderTextColor={colors.mutedForeground} style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary, borderColor: colors.border }]} />
            <TextInput value={newEvent.location} onChangeText={(t) => setNewEvent((p) => ({ ...p, location: t }))} placeholder="Location" placeholderTextColor={colors.mutedForeground} style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary, borderColor: colors.border }]} />
            <TextInput value={newEvent.price} onChangeText={(t) => setNewEvent((p) => ({ ...p, price: t }))} placeholder="Price" placeholderTextColor={colors.mutedForeground} style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary, borderColor: colors.border }]} />
            <TextInput value={newEvent.category} onChangeText={(t) => setNewEvent((p) => ({ ...p, category: t }))} placeholder="Category" placeholderTextColor={colors.mutedForeground} style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary, borderColor: colors.border }]} />
            <TextInput value={newEvent.description} onChangeText={(t) => setNewEvent((p) => ({ ...p, description: t }))} placeholder="Description" placeholderTextColor={colors.mutedForeground} style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary, borderColor: colors.border, minHeight: 88 }]} multiline />
            <Text style={[styles.photoLabel, { color: colors.foreground }]}>Photos</Text>
            <Text style={[styles.modalNote, { color: colors.mutedForeground }]}>Up to 2 photos.</Text>
            <TextInput value={newEvent.images[0]} onChangeText={(t) => setNewEvent((p) => ({ ...p, images: [t, p.images[1]] }))} placeholder="Photo URL 1" placeholderTextColor={colors.mutedForeground} style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary, borderColor: colors.border }]} />
            <TextInput value={newEvent.images[1]} onChangeText={(t) => setNewEvent((p) => ({ ...p, images: [p.images[0], t] }))} placeholder="Photo URL 2" placeholderTextColor={colors.mutedForeground} style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary, borderColor: colors.border }]} />
            <TouchableOpacity onPress={submitEvent} style={[styles.submitBtn, { backgroundColor: colors.primary }]} activeOpacity={0.85}>
              <Text style={styles.submitText}>Submit for approval</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topNavWrap: { flexDirection: "row", paddingHorizontal: 16, gap: 10, marginBottom: 12 },
  topNavButton: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1 },
  topNavButtonText: { fontSize: 13, fontWeight: "700" as const },
  filterLauncher: { marginHorizontal: 16, marginBottom: 12, borderRadius: 18, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  filterLauncherText: { fontSize: 13, fontWeight: "700" as const },
  filterLauncherHint: { marginLeft: "auto", fontSize: 11 },
  statusCard: { marginHorizontal: 16, marginBottom: 12, borderRadius: 18, borderWidth: 1, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  statusIconWrap: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  statusContent: { flex: 1 },
  statusTitle: { fontSize: 14, fontWeight: "700" as const, marginBottom: 3 },
  statusSubtitle: { fontSize: 12, lineHeight: 17 },
  pendingCard: { marginHorizontal: 16, marginBottom: 12, borderRadius: 16, borderWidth: 1, padding: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  pendingText: { fontSize: 12, fontWeight: "700" as const },
  featuredSection: { paddingHorizontal: 16, marginBottom: 16 },
  featuredCard: { borderRadius: 20, overflow: "hidden", height: 220 },
  featuredImage: { width: "100%", height: "100%" },
  featuredGradient: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  featuredTopBadges: { position: "absolute", top: 14, left: 14, right: 14, flexDirection: "row", justifyContent: "space-between" },
  featuredStarBadge: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1 },
  featuredStarText: { fontSize: 11, fontWeight: "700" as const },
  featuredPriceBadge: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5 },
  featuredPriceText: { color: "#F0EDE8", fontSize: 11, fontWeight: "700" as const },
  featuredContent: { position: "absolute", bottom: 0, left: 0, right: 0, padding: 16 },
  featuredTitle: { color: "#F0EDE8", fontSize: 20, fontWeight: "800" as const, letterSpacing: -0.3, marginBottom: 6 },
  featuredMeta: { flexDirection: "row", alignItems: "center", marginBottom: 10 },
  featuredMetaItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  featuredMetaText: { color: "#B8B3AC", fontSize: 12 },
  featuredMetaDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: "#8A8690", marginHorizontal: 8 },
  featuredBottom: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  featuredAttendees: { flexDirection: "row", alignItems: "center", gap: 5 },
  featuredAttendeesText: { color: "#8A8690", fontSize: 12 },
  featuredRsvpBtn: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 18, paddingHorizontal: 18, paddingVertical: 8 },
  featuredRsvpText: { color: "#F0EDE8", fontSize: 13, fontWeight: "700" as const },
  upcomingHeader: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16, paddingBottom: 10 },
  upcomingTitle: { fontSize: 16, fontWeight: "700" as const },
  brandHeader: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  brandRow: { flexDirection: "row", alignItems: "baseline", gap: 1 },
  brandKurd: { fontSize: 24, fontWeight: "800" as const, letterSpacing: -0.9 },
  brandLove: { fontSize: 24, fontWeight: "800" as const, letterSpacing: -0.9 },
  navBarWrap: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8 },
  navPill: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8 },
  navPillText: { fontSize: 13, fontWeight: "700" as const },
  list: { paddingBottom: 24 },
  eventCard: { marginHorizontal: 16, marginBottom: 10, borderRadius: 16, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", height: 110 },
  eventCoverSmall: { width: 100, height: "100%" },
  eventBody: { flex: 1, flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 10, gap: 10 },
  eventDateColumn: { alignItems: "center", borderRadius: 10, paddingHorizontal: 8, paddingVertical: 6, minWidth: 42 },
  eventDateMonth: { fontSize: 10, fontWeight: "600" as const, textTransform: "uppercase" as const },
  eventDateDay: { fontSize: 18, fontWeight: "800" as const },
  eventInfo: { flex: 1, justifyContent: "center" },
  eventTitle: { fontSize: 14, fontWeight: "700" as const, marginBottom: 4 },
  eventDetailRow: { flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 6 },
  eventDetailText: { fontSize: 11 },
  eventDetailDot: { width: 2, height: 2, borderRadius: 1, marginHorizontal: 2 },
  eventFooter: { gap: 3 },
  attendeeBar: { height: 3, borderRadius: 2, overflow: "hidden" },
  attendeeFill: { height: "100%", borderRadius: 2 },
  attendeeRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  attendeeText: { fontSize: 10 },
  rsvpBtnSmall: { width: 36, height: 36, borderRadius: 18, justifyContent: "center", alignItems: "center", borderWidth: 1 },
  emptyState: { alignItems: "center", paddingTop: 60, paddingHorizontal: 32 },
  emptyTitle: { fontSize: 18, fontWeight: "700" as const, marginTop: 16 },
  emptySubtitle: { fontSize: 14, textAlign: "center", marginTop: 6 },
  modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.35)" },
  filterSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, padding: 16, gap: 12, maxHeight: "80%" },
  filterSheetHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  filterSheetTitle: { fontSize: 18, fontWeight: "800" as const },
  filterGroup: { gap: 8 },
  filterGroupLabel: { fontSize: 12, fontWeight: "700" as const, textTransform: "uppercase" as const },
  filterRow: { gap: 8, paddingBottom: 4 },
  filterChip: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9, borderWidth: 1 },
  filterChipText: { fontSize: 12, fontWeight: "700" as const },
  modalCard: { borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, padding: 16, gap: 10, maxHeight: "85%" },
  modalHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  modalTitle: { fontSize: 18, fontWeight: "800" as const },
  modalNote: { fontSize: 12, lineHeight: 17 },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 11, fontSize: 13 },
  photoLabel: { fontSize: 13, fontWeight: "700" as const, marginTop: 4 },
  submitBtn: { borderRadius: 16, alignItems: "center", paddingVertical: 13, marginTop: 4 },
  submitText: { color: "#fff", fontSize: 14, fontWeight: "700" as const },
});