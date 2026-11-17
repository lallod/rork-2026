import React, { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Calendar, ImagePlus, Store, UserRound } from "lucide-react-native";
import { MemberTranslationProvider, useMemberTranslation } from "../../rork-2026-main/expo/contexts/MemberTranslationContext";
import { ServiceConversationIntro, SharedContextBanner, sharedPostBannerLabel } from "b01-chat-context";
import { controls, stats, syntheticFetch, uid } from "./member-translation-runtime-ports";
import { useLanguage } from "./member-translation-chat-context-ports";
import { translateTextNode } from "../../rork-2026-main/expo/lib/i18n";

let held: (() => void) | null = null, mode = "approved";
const api = { ...controls, stats, runtime: null as any, calls: [] as any[], rows: [] as any[], aborts: 0, prompts: [] as string[], navigation: [] as string[],
  sourceReads: [] as any[], sourceRows: {} as any, sourceAborts: 0, sourceDenied: false, holdSource: false, sourcePending: [] as any[], memberId: uid(1),
  uiText: (s: string) => s, set: (_patch: Record<string, unknown>) => {}, mode: (value: string) => { mode = value; },
  release: () => { const done = held; held = null; done?.(); }, releaseSources: () => api.sourcePending.splice(0).forEach(done => done()),
  sourceCacheCount: () => 0, unmount: () => {} };
(window as any).extrasFixture = api;
window.fetch = async (input, init) => {
  if (!String(input).endsWith("/functions/v1/member-translation")) return syntheticFetch(input, init);
  const reference = JSON.parse(String(init?.body)), session = api.runtime.session, scope = session.getScope(), consent = session.getSnapshot();
  const original = api.rows.find(row => row.id === reference.id && row.field === reference.field)!.original;
  const result = mode === "review" ? { status: "review-required", memberDisplayApproved: false } : { status: "translated", memberDisplayApproved: true,
    source: reference.target === "en" ? "ckb" : "en", translation: reference.target === "ckb"
      ? "\u0626\u06d5\u0645\u06d5 \u062a\u06d5\u0646\u0647\u0627 \u0648\u06d5\u0631\u06af\u06ce\u0695\u0627\u0646\u06cc \u062a\u0627\u0642\u06cc\u06a9\u0631\u062f\u0646\u06d5\u0648\u06d5\u06cc\u06d5." : "Synthetic translated title for this reading preview.",
    binding: { project: scope.project, memberId: scope.memberId, policyVersion: consent.version, consentId: consent.receiptId, ...reference, original } };
  api.calls.push(reference); init?.signal?.addEventListener("abort", () => api.aborts++, { once: true });
  if (mode === "hold") await new Promise<void>(resolve => { held = resolve; });
  return new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json" } });
};
const title = "Original event title including all words " + "complete source ".repeat(22);
function Content() {
  const runtime = useMemberTranslation(), { language, isRTL, t } = useLanguage();
  const [state, setState] = useState({ visible: true, accessible: true, ownerAllowed: true, live: true, synthetic: false, scope: "first", memberId: uid(1),
    providerId: uid(2), serviceName: "Flexible", disabled: false, stale: false, consumed: false });
  api.runtime = runtime; api.memberId = state.memberId; api.uiText = value => translateTextNode(value, language, true);
  useEffect(() => { api.set = patch => setState(previous => ({ ...previous, ...patch })); }, []);
  const translation = { memberId: state.memberId, eligible: state.live && !state.synthetic, isAccessible: () => state.accessible };
  const services = [{ name: state.serviceName, price: "Free", duration: "Daily", translationSource: { kind: "service-offering", field: "name", id: uid(10), providerId: uid(2) } },
    { name: "Original service title fallback for celebrations", price: "EUR 30", duration: "90 min", translationSource: { kind: "service", field: "title", id: uid(11), providerId: uid(2) } }];
  const provider = { id: state.providerId, ownerId: uid(3), businessName: "Original Business", profileImage: "/photo.png", coverImage: "/photo.png",
    location: "Stockholm, Sweden", verified: true, subcategories: [], servicesOffered: services };
  api.sourceRows = { [uid(12)]: { id: uid(12), title, organizer_id: uid(3), status: "approved", deleted_at: null } };
  api.rows = [...services.flatMap(service => [{ ...service.translationSource, original: service.name },
    { ...service.translationSource, field: "duration_label", original: service.duration }]), { id: uid(12), field: "title", original: title }];
  return <View style={{ paddingVertical: 12, gap: 8, direction: isRTL ? "rtl" : "ltr" }}>{state.visible && <>
    <View style={{ marginHorizontal: 16 }}><ServiceConversationIntro key={state.scope} provider={provider} displayRating={4.5} displayReviews={4}
      translation={translation} promptsDisabled={state.disabled} onViewProfile={() => api.navigation.push(provider.id)} onPrompt={(text: string) => api.prompts.push(text)} /></View>
    {!state.consumed && <View testID="unsent-event"><SharedContextBanner name={state.stale ? title.slice(0, 300) : title} image="/photo.png" label="Shared event"
      meta="Tap to view event details" icon={Calendar} testID="chat-shared-event-open" onOpen={() => api.navigation.push(uid(12))}
      translation={{ ...translation, kind: "event", id: uid(12), scopeId: state.scope, isOwnerAccessible: () => state.ownerAllowed }} /></View>}
    <View testID="unsent-post"><SharedContextBanner name={sharedPostBannerLabel("Flexible's post", t)} image="/photo.png" label="Shared post" meta="Tap to view post"
      icon={ImagePlus} testID="chat-shared-post-open" onOpen={() => api.navigation.push(uid(13))} /></View>
    <SharedContextBanner name="Original Business" image="/photo.png" label="Shared service" meta="Tap to view service profile" icon={Store}
      testID="chat-shared-service-open" onOpen={() => api.navigation.push(uid(2))} />
    <SharedContextBanner name="Original Person" image="/photo.png" label="Shared profile" meta="Tap to view profile" icon={UserRound}
      testID="chat-shared-profile-open" onOpen={() => api.navigation.push(uid(4))} />
  </>}</View>;
}
const root = createRoot(document.getElementById("root")!), query = new QueryClient(); api.unmount = () => root.unmount();
api.sourceCacheCount = () => query.getQueryCache().findAll({ queryKey: ["member-translation-shared-source"] }).length;
root.render(<StrictMode><QueryClientProvider client={query}><MemberTranslationProvider><Content /></MemberTranslationProvider></QueryClientProvider></StrictMode>);
