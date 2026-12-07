import React, { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ImagePlus, Calendar, Store, UserRound } from "lucide-react-native";
import { MemberTranslationProvider, useMemberTranslation } from "../../rork-2026-main/expo/contexts/MemberTranslationContext";
import { ServiceRequestChoice } from "b01-service-choices";
import { ChatAttachment, ChatSharedPreview } from "b01-chat-extras";
import { controls, stats, syntheticFetch, uid } from "./member-translation-runtime-ports";
import { useLanguage, useTheme } from "./member-translation-chat-extras-ports";
import { translateTextNode } from "../../rork-2026-main/expo/lib/i18n";

let held: (() => void) | null = null, mode = "approved";
const api = { ...controls, stats, runtime: null as any, calls: [] as any[], rows: [] as any[], aborts: 0, selected: [] as string[], navigation: [] as string[],
  sourceReads: [] as any[], sourceRows: {} as any, sourceAborts: 0, sourceDenied: false, holdSource: false, sourcePending: [] as any[], memberId: uid(1),
  aiActivity: {} as any, sourceHidden: false, shareMismatch: false, holdRpc: "",
  uiText: (s: string) => s, set: (_patch: Record<string, unknown>) => {}, mode: (value: string) => { mode = value; },
  release: () => { const done = held; held = null; done?.(); }, releaseSources: () => { api.sourcePending.splice(0).forEach(done => done()); },
  sourceCacheCount: () => 0, sourceFetching: () => 0, unmount: () => {} };
(window as any).extrasFixture = api;
window.fetch = async (input, init) => {
  if (!String(input).endsWith("/functions/v1/member-translation")) return syntheticFetch(input, init);
  const reference = JSON.parse(String(init?.body)), session = api.runtime.session, scope = session.getScope(), consent = session.getSnapshot();
  const original = api.rows.find(row => row.id === reference.id && row.field === reference.field)!.original;
  const result = mode === "review" ? { status: "review-required", memberDisplayApproved: false } : { status: "translated", memberDisplayApproved: true,
    source: reference.target === "en" ? "ckb" : "en", translation: reference.target === "ckb"
      ? "\u0626\u06d5\u0645\u06d5 \u062a\u06d5\u0646\u0647\u0627 \u0648\u06d5\u0631\u06af\u06ce\u0695\u0627\u0646\u06cc \u062a\u0627\u0642\u06cc\u06a9\u0631\u062f\u0646\u06d5\u0648\u06d5\u06cc\u06d5." : "Synthetic translated text for this reading preview.",
    binding: { project: scope.project, memberId: scope.memberId, policyVersion: consent.version, consentId: consent.receiptId, ...reference,
      original: mode === "wrong-original" ? "Mismatched source text" : original } };
  api.calls.push(reference); init?.signal?.addEventListener("abort", () => { api.aborts++; }, { once: true });
  if (mode === "hold") await new Promise<void>(resolve => { held = resolve; });
  return new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json" } });
};
function Content() {
  const runtime = useMemberTranslation(), { language, isRTL } = useLanguage(), { colors } = useTheme();
  const [state, setState] = useState({ visible: true, accessible: true, ownerAllowed: true, live: true, synthetic: false, scope: "first", memberId: uid(1),
    caption: "  Original caption attached to a photograph.  ", providerId: uid(2), selected: "", disabled: false, stale: false, isMe: false,
    aiId: uid(32), aiCaption: "  Complete shared AI post " + "including the original caption and spacing. ".repeat(10) });
  const sharedAi = new URLSearchParams(location.search).has("shared-ai");
  api.runtime = runtime; api.memberId = state.memberId; api.uiText = value => translateTextNode(value, language, true);
  useEffect(() => { api.set = patch => setState(previous => ({ ...previous, ...patch })); }, []);
  const translation = { memberId: state.memberId, eligible: state.live && !state.synthetic, isAccessible: () => state.accessible };
  const services = [{ name: "Original offering for family celebrations", price: "EUR 25", translationSource: { kind: "service-offering", field: "name", id: uid(10), providerId: uid(2) } },
    { name: "Original service title fallback", price: "EUR 30", translationSource: { kind: "service", field: "title", id: uid(11), providerId: uid(2) } }];
  const originalPost = "  Complete shared post " + "including the original text and spacing. ".repeat(10);
  const shares = sharedAi ? [{ kind: "post", id: "ai:" + state.aiId, label: "Shared post", name: state.stale ? "AI test: Old content" : Array.from("AI test: " + state.aiCaption).slice(0, 300).join(""), nameIsOriginal: true, icon: ImagePlus },
    { kind: "event", id: "ai:" + uid(13), label: "Shared event", name: "AI test: Original event title", nameIsOriginal: true, icon: Calendar },
    { kind: "service", id: "ai:" + uid(14), label: "Shared service", name: "AI test: Original Business", nameIsOriginal: true, icon: Store },
    { kind: "profile", id: uid(15), label: "Shared profile", name: "Original Person", nameIsOriginal: true, icon: UserRound }]
    : [{ kind: "post", id: uid(12), label: "Shared post", name: state.stale ? "A stale title" : Array.from(originalPost).slice(0, 300).join(""), nameIsOriginal: true, icon: ImagePlus },
    { kind: "event", id: uid(13), label: "Shared event", name: "Original event title", nameIsOriginal: true, icon: Calendar },
    { kind: "service", id: uid(14), label: "Shared service", name: "Original Business", nameIsOriginal: true, icon: Store },
    { kind: "profile", id: uid(15), label: "Shared profile", name: "Original Person", nameIsOriginal: true, icon: UserRound }];
  api.sourceRows = { [uid(12)]: { id: uid(12), body: originalPost, author_id: uid(3), status: "approved", deleted_at: null },
    [uid(13)]: { id: uid(13), title: "Original event title", organizer_id: uid(3), status: "approved", deleted_at: null } };
  api.aiActivity = { id: "ai:" + state.aiId, activityType: "post", parentId: null, actor: { id: uid(3), isSynthetic: true },
    isSynthetic: true, syntheticDisclosure: "Disclosed AI test post", occurredAt: "2026-10-18T12:00:00Z", caption: state.aiCaption };
  const attachments = [{ id: uid(16), type: "image", text: state.caption, mediaUri: "/photo.png" },
    { id: uid(17), type: "voice", text: "Original voice attachment caption", mediaUri: "https://example.invalid/voice" },
    { id: uid(18), type: "image", text: "Shared an image", mediaUri: "/photo.png" },
    { id: uid(19), type: "voice", text: "Voice message - 1:05", mediaUri: "https://example.invalid/voice" }];
  api.rows = [...services.map(s => ({ ...s.translationSource, original: s.name })), { id: uid(12), field: "body", original: originalPost },
    { id: state.aiId, field: "caption", original: state.aiCaption },
    { id: uid(13), field: "title", original: "Original event title" }, ...attachments.map(a => ({ id: a.id, field: "body", original: a.text }))];
  return <View style={{ padding: 16, gap: 12, direction: isRTL ? "rtl" : "ltr" }}>{state.visible && <>
    {!sharedAi && services.map((service, index) => <View key={index} testID={'choice-' + index}><ServiceRequestChoice key={state.scope} service={service}
      providerId={state.providerId} selected={state.selected === service.name} disabled={state.disabled} translation={translation}
      onSelect={(name: string) => { api.selected.push(name); setState(s => ({ ...s, selected: name })); }} /></View>)}
    {shares.map(preview => <View key={preview.kind} testID={'shared-' + preview.kind} style={{ padding: 10, maxWidth: '100%', backgroundColor: state.isMe ? colors.primary : colors.card, borderRadius: 8 }}>
      <ChatSharedPreview key={state.scope} itemId={uid(20)} conversationId={uid(30)} preview={{ ...preview, image: "/photo.png", onPress: () => api.navigation.push(preview.id) }}
        isMe={state.isMe} translation={translation} isOwnerAccessible={() => state.ownerAllowed} />
    </View>)}
    {!sharedAi && attachments.map(item => <View key={item.id} testID={'attachment-' + item.id} style={{ padding: 10, maxWidth: '100%', backgroundColor: state.isMe ? colors.primary : colors.card, borderRadius: 8 }}>
      <ChatAttachment key={state.scope} item={{ ...item, conversationId: uid(30) }} isMe={state.isMe} translation={translation} onOpenVoice={(uri: string) => api.navigation.push(uri)} />
    </View>)}
  </>}</View>;
}
const root = createRoot(document.getElementById("root")!), query = new QueryClient(); api.unmount = () => root.unmount();
api.sourceCacheCount = () => query.getQueryCache().findAll().filter(item => ["member-translation-shared-source", "member-translation-shared-ai-post-source"].includes(String(item.queryKey[0]))).length;
api.sourceFetching = () => query.isFetching({ queryKey: ["member-translation-shared-ai-post-source"] });
root.render(<StrictMode><QueryClientProvider client={query}><MemberTranslationProvider><Content /></MemberTranslationProvider></QueryClientProvider></StrictMode>);
