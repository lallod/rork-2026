import React, { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Image, View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemberTranslationProvider, useMemberTranslation } from "../../rork-2026-main/expo/contexts/MemberTranslationContext";
import { LocalizedText as Text } from "../../rork-2026-main/expo/components/LocalizedText";
import { StoryPanel, styles } from "b01-story";
import { controls, stats, syntheticFetch, uid } from "./member-translation-runtime-ports";
import { useLanguage } from "./member-translation-story-ports";
import { translateTextNode } from "../../rork-2026-main/expo/lib/i18n";

let held: (() => void) | null = null, mode = "approved";
const queryClient = new QueryClient();
const original = "A quiet afternoon with friends, sharing stories and making time for one another.";
const api = { ...controls, stats, runtime: null as any, calls: [] as any[], row: {} as any, activity: {} as any, memberId: uid(1),
  sourceReads: [] as any[], sourceAborts: 0, sourceDenied: false, holdSource: false, sourcePending: [] as (() => void)[],
  aborts: 0, stopped: 0, paused: null as string | null, queryClient,
  uiText: (s: string) => s, set: (_patch: Record<string, unknown>) => {}, mode: (s: string) => { mode = s; },
  release: () => { const done = held; held = null; done?.(); }, unmount: () => {} };
(window as any).storyFixture = api;
window.fetch = async (input, init) => {
  if (!String(input).endsWith("/functions/v1/member-translation")) return syntheticFetch(input, init);
  const reference = JSON.parse(String(init?.body)), session = api.runtime.session, scope = session.getScope(), consent = session.getSnapshot();
  const result = mode === "review" ? { status: "review-required", translation: "MUST NOT DISPLAY" } : { status: "translated", memberDisplayApproved: true,
    source: reference.target === "en" ? "ckb" : "en", translation: reference.target === "ckb"
      ? "\u0626\u06ce\u0648\u0627\u0631\u06d5\u06cc\u06d5\u06a9\u06cc \u0626\u0627\u0631\u0627\u0645 \u0644\u06d5\u06af\u06d5\u06b5 \u0647\u0627\u0648\u0695\u06ce\u06cc\u0627\u0646\u060c \u06af\u06ce\u0695\u0627\u0646\u06d5\u0648\u06d5\u06cc \u0686\u06cc\u0695\u06c6\u06a9 \u0648 \u0628\u06d5\u0633\u06d5\u0631\u0628\u0631\u062f\u0646\u06cc \u06a9\u0627\u062a \u067e\u06ce\u06a9\u06d5\u0648\u06d5."
      : "An afternoon with friends and stories. Synthetic translated component-test text.",
    binding: { project: scope.project, memberId: scope.memberId, policyVersion: consent.version, consentId: consent.receiptId, ...reference,
      original: mode === "wrong-original" ? "Wrong original" : reference.kind === "synthetic-story" ? api.activity.caption : api.row.caption } };
  api.calls.push(reference); init?.signal?.addEventListener("abort", () => api.aborts++, { once: true });
  if (mode === "hold") await new Promise<void>(resolve => { held = resolve; });
  return new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json" } });
};
function Content() {
  const runtime = useMemberTranslation(), { language, isRTL } = useLanguage();
  const [state, setState] = useState({ visible: true, accessible: true, live: true, photo: false, fetching: false, memberId: uid(1), ownerId: uid(3),
    id: uid(2), synthetic: false, original, captionOverride: null as string | null, expiresAt: new Date(Date.now() + 60000).toISOString() });
  const [paused, setPaused] = useState<string | null>(null);
  api.runtime = runtime; api.memberId = state.memberId; api.uiText = text => translateTextNode(text, language, true); api.paused = paused;
  api.row = { id: state.id.replace(/^ai:/, ""), caption: state.original, author_id: uid(3), status: "approved", deleted_at: null, expires_at: state.expiresAt };
  api.activity = { id: "ai:" + uid(2), caption: state.original, activityType: "story", parentId: null, isSynthetic: true,
    syntheticDisclosure: "Disclosed AI test", occurredAt: "2026-10-18T10:00:00Z", actor: { id: uid(3), isSynthetic: true } };
  useEffect(() => { api.set = patch => setState(old => ({ ...old, ...patch })); }, []);
  useEffect(() => { setPaused(null); }, [state.id]);
  const caption = state.captionOverride ?? (state.synthetic ? "AI test \u00b7 " : "") + state.original;
  return <View style={[styles.screen, { height: "100vh", direction: isRTL ? "rtl" : "ltr" }]}>
    <Image testID="story-image" source={{ uri: "/story.png" }} resizeMode="cover" style={[styles.storyImage, { width: "100%", height: "100%" }]} />
    <View style={[styles.topSection, { top: 22 }]}><View style={styles.userRow}><Text translate={false} style={styles.userName}>Original Person</Text></View></View>
    {state.visible && <View testID="story-bottom" style={[styles.bottomSection, { bottom: 20 }]}>
      {state.synthetic && <View testID="story-ai-test-disclosure" style={styles.syntheticStoryNotice}>
        <Text style={styles.syntheticStoryNoticeText}>AI test story. Replies are saved in a one-way test chat; no real person receives or answers them.</Text>
      </View>}
      <View testID="caption"><StoryPanel state={{ ...state, caption }} pause={(value: string) => value === "stop" ? api.stopped++ : setPaused(value)} /></View>
      <View testID="reply-row" style={styles.replyRow}><View style={[styles.replyInputWrap, { borderColor: "#FFFFFF" }]}>
        <Text style={[styles.replyInput, { paddingVertical: 12 }]}>Story reply</Text></View></View>
    </View>}
  </View>;
}
const root = createRoot(document.getElementById("root")!); api.unmount = () => root.unmount();
root.render(<StrictMode><QueryClientProvider client={queryClient}><MemberTranslationProvider><Content /></MemberTranslationProvider></QueryClientProvider></StrictMode>);
