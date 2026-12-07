import React, { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Calendar } from "lucide-react-native";
import { MemberTranslationProvider, useMemberTranslation } from "../../rork-2026-main/expo/contexts/MemberTranslationContext";
import { EventCard, FeaturedEventCard } from "b01-events-list";
import { EventDetailText } from "b01-events-detail";
import { SearchResultRow, eventToResult } from "b01-events-search";
import { ProfileSavedRow } from "b01-events-saved";
import { ChatSharedPreview, SharedContextBanner } from "b01-events-chat";
import { controls, stats, syntheticFetch, uid } from "./member-translation-runtime-ports";
import { locale, useLanguage, navigation, router } from "./member-translation-synthetic-events-ports";
import { translateTextNode } from "../../rork-2026-main/expo/lib/i18n";

const query = new QueryClient();
const initial = { id: "ai:" + uid(44), activityType: "event", parentId: null, isSynthetic: true,
  title: "Original community evening", description: "  Music and conversation with friends at a community evening.  ",
  actor: { id: uid(2), isSynthetic: true }, occurredAt: "2026-10-18T10:00:00Z", syntheticDisclosure: "Disclosed AI test" };
let held: (() => void) | null = null, mode = "approved";
const api = { ...controls, stats, locale, navigation, runtime: null as any, memberId: uid(1), activity: initial,
  sourceReads: [] as any[], sourceAborts: 0, sourcePending: [] as (() => void)[], sourceDenied: false, sourceHidden: false,
  shareMismatch: false, holdSource: false, calls: [] as any[], aborts: 0, rsvpCalls: [] as string[],
  uiText: (v: string) => v, set: (_patch: any) => {}, mode(v: string) { mode = v; },
  release() { const done = held; held = null; done?.(); }, releaseSource() { this.sourcePending.splice(0).forEach(done => done()); },
  sourceFetching: () => query.isFetching(), unmount: () => {} };
(window as any).eventsFixture = api;
window.fetch = async (input, init) => {
  if (!String(input).endsWith("/functions/v1/member-translation")) return syntheticFetch(input, init);
  const ref = JSON.parse(String(init?.body)), session = api.runtime.session, scope = session.getScope(), consent = session.getSnapshot();
  const original = api.activity[ref.field as "title" | "description"];
  api.calls.push(ref); init?.signal?.addEventListener("abort", () => api.aborts++, { once: true });
  const result = mode === "review" ? { status: "review-required", memberDisplayApproved: false } : {
    status: "translated", memberDisplayApproved: true, source: ref.target === "en" ? "ckb" : "en",
    translation: ref.target === "ckb" ? "\u0626\u06d5\u0645\u06d5 \u062a\u06d5\u0646\u0647\u0627 \u0648\u06d5\u0631\u06af\u06ce\u0695\u0627\u0646\u06cc \u062a\u0627\u0642\u06cc\u06a9\u0631\u062f\u0646\u06d5\u0648\u06d5\u06cc\u06d5." : "Synthetic translated community event text.",
    binding: { project: scope.project, memberId: scope.memberId, policyVersion: consent.version, consentId: consent.receiptId, ...ref, original },
  };
  if (mode === "hold") await new Promise<void>(done => { held = done; });
  return new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json" } });
};
function Content() {
  const runtime = useMemberTranslation(), { isRTL, language } = useLanguage();
  const [state, setState] = useState({ accessible: true, ownerAllowed: true, visible: true, scope: "first", memberId: uid(1),
    eligible: true, going: false, title: initial.title, description: initial.description, ownerId: uid(2), stalePreview: false });
  api.runtime = runtime; api.memberId = state.memberId; api.uiText = v => translateTextNode(v, language, true);
  useEffect(() => { api.set = patch => setState(previous => ({ ...previous, ...patch })); }, []);
  const event = { ...initial, title: "AI test \u00b7 " + state.title, description: state.description, organizerId: state.ownerId,
    status: "published", city: "Stockholm", date: "Oct 18, 2026", time: "18:00", price: "EUR 25", cover: "/photo.png",
    organizer: "Original Organizer", organizerAvatar: "/photo.png", attendees: 3, maxAttendees: 20, isRsvp: state.going };
  const translation = { memberId: state.memberId, eligible: state.eligible, isAccessible: () => state.accessible };
  const owner = (id: string) => state.ownerAllowed && id === uid(2);
  const direct = { ...translation, isAccessible: () => state.accessible && owner(state.ownerId) };
  const shared = { translation: direct, isRsvpPending: false, rsvpDisabled: false, rsvpError: false,
    onToggleRsvp: (id: string) => { api.rsvpCalls.push(id); setState(previous => ({ ...previous, going: !previous.going })); } };
  const open = () => router.push({ pathname: "/event-detail", params: { eventId: event.id } });
  const previewTitle = state.stalePreview ? "Old preview title" : state.title;
  return <View style={{ paddingVertical: 8, gap: 16, direction: isRTL ? "rtl" : "ltr" }} key={state.scope}>
    {state.visible && <>
      <View testID="regular-event"><EventCard item={event} {...shared} /></View>
      <View testID="featured-event"><FeaturedEventCard item={event} {...shared} /></View>
      <View testID="detail-event" style={{ padding: 16 }}><EventDetailText event={event} eventTranslation={direct} isSyntheticEvent /></View>
      <View testID="search-event" style={{ paddingHorizontal: 16 }}><SearchResultRow item={eventToResult(event, (v: string) => v, true)} translation={direct} /></View>
      <View testID="saved-event" style={{ paddingHorizontal: 16 }}><ProfileSavedRow
        item={{ id: "event:" + event.id, entityId: event.id, entityType: "event", entityTitle: Array.from(previewTitle).slice(0, 180).join(""), entityMeta: "Stockholm" }}
        onOpen={open} translation={translation} isOwnerAccessible={owner} /></View>
      <View testID="shared-event" style={{ paddingHorizontal: 16 }}><ChatSharedPreview itemId={uid(55)} conversationId={uid(56)} isMe={false}
        preview={{ kind: "event", id: event.id, name: Array.from("AI test: " + previewTitle).slice(0, 300).join(""), nameIsOriginal: true,
          label: "Event", icon: Calendar, image: "/photo.png", onPress: open }} translation={translation} isOwnerAccessible={owner} /></View>
      <View testID="banner-event"><SharedContextBanner name={event.title} image="/photo.png" label="Event" meta="Tap to view event details"
        icon={Calendar} testID="event-banner-open" onOpen={open} translation={{ ...translation, kind: "event", id: event.id,
          scopeId: state.scope, isOwnerAccessible: owner }} /></View>
    </>}
  </View>;
}
const root = createRoot(document.getElementById("root")!); api.unmount = () => root.unmount();
root.render(<StrictMode><QueryClientProvider client={query}><MemberTranslationProvider><Content /></MemberTranslationProvider></QueryClientProvider></StrictMode>);
