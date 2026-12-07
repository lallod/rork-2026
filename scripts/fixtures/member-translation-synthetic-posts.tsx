import React, { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Image, View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemberTranslationProvider, useMemberTranslation } from "../../rork-2026-main/expo/contexts/MemberTranslationContext";
import { LocalizedText as Text } from "../../rork-2026-main/expo/components/LocalizedText";
import { PostPanel } from "b01-synthetic-post";
import { CommentPanel } from "b01-synthetic-comment";
import { controls, stats, syntheticFetch, uid } from "./member-translation-runtime-ports";
import { useLanguage, useTheme } from "./member-translation-synthetic-posts-ports";
import { translateTextNode } from "../../rork-2026-main/expo/lib/i18n";

let held: (() => void) | null = null, mode = "approved";
const queryClient = new QueryClient();
const original = "A quiet afternoon with friends, sharing stories and making time for one another. #Newroz";
const memberMode = new URLSearchParams(location.search).get("member") === "1";
const api = { ...controls, stats, runtime: null as any, calls: [] as any[], activities: {} as any, memberComments: {} as any, memberId: uid(1),
  sourceReads: [] as any[], sourceAborts: 0, sourceDenied: false, holdSource: false, hiddenId: null as string | null, sourcePending: [] as (() => void)[],
  aborts: 0, actions: [] as any[], queryClient, uiText: (s: string) => s, set: (_patch: Record<string, unknown>) => {},
  mode: (s: string) => { mode = s; }, release: () => { const done = held; held = null; done?.(); }, unmount: () => {} };
(window as any).syntheticPostsFixture = api;
window.fetch = async (input, init) => {
  if (!String(input).endsWith("/functions/v1/member-translation")) return syntheticFetch(input, init);
  const reference = JSON.parse(String(init?.body)), session = api.runtime.session, scope = session.getScope(), consent = session.getSnapshot();
  const result = mode === "review" ? { status: "review-required", translation: "MUST NOT DISPLAY" } : { status: "translated", memberDisplayApproved: true,
    source: reference.target === "en" ? "ckb" : "en", translation: reference.target === "ckb"
      ? "\u0626\u06ce\u0648\u0627\u0631\u06d5\u06cc\u06d5\u06a9\u06cc \u0626\u0627\u0631\u0627\u0645 \u0644\u06d5\u06af\u06d5\u06b5 \u0647\u0627\u0648\u0695\u06ce\u06cc\u0627\u0646\u060c \u06af\u06ce\u0695\u0627\u0646\u06d5\u0648\u06d5\u06cc \u0686\u06cc\u0695\u06c6\u06a9 \u0648 \u0628\u06d5\u0633\u06d5\u0631\u0628\u0631\u062f\u0646\u06cc \u06a9\u0627\u062a \u067e\u06ce\u06a9\u06d5\u0648\u06d5. #Newroz"
      : "An afternoon with friends and stories. Synthetic translated component-test text. #Newroz",
    binding: { project: scope.project, memberId: scope.memberId, policyVersion: consent.version, consentId: consent.receiptId, ...reference,
      original: mode === "wrong-original" ? "Wrong original" : (reference.kind === "ai-post-member-comment" ? api.memberComments : api.activities)[reference.id][reference.field] } };
  api.calls.push(reference); init?.signal?.addEventListener("abort", () => api.aborts++, { once: true });
  if (mode === "hold") await new Promise<void>(resolve => { held = resolve; });
  return new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json" } });
};
function Content() {
  const runtime = useMemberTranslation(), { language, isRTL } = useLanguage(), { colors } = useTheme();
  const [state, setState] = useState({ visible: true, accessible: true, live: true, synthetic: !memberMode, pending: false,
    memberId: uid(1), ownerId: uid(3), idOverride: null as string | null, parentId: "ai:" + uid(2), type: memberMode ? "post_comment" : "post", original,
    action: "report",
    captionOverride: null as string | null, actorName: "Original Person" });
  api.runtime = runtime; api.memberId = state.memberId; api.uiText = text => translateTextNode(text, language, true);
  const base = { isSynthetic: true, syntheticDisclosure: "Disclosed AI test", occurredAt: "2026-10-18T10:00:00Z", actor: { id: uid(3), isSynthetic: true } };
  api.activities = { [uid(2)]: { ...base, id: "ai:" + uid(2), activityType: "post", parentId: null, caption: state.original },
    [uid(5)]: { ...base, id: "ai:" + uid(5), activityType: "post_comment", parentId: "ai:" + uid(2), body: state.original } };
  api.memberComments = { [uid(6)]: { id: uid(6), post_activity_id: uid(2), author_id: uid(3), body: state.original,
    created_at: "2026-10-18T10:00:00Z", parent_actor_id: uid(7), parent_occurred_at: "2026-10-18T09:00:00Z", parent_disclosure: "Disclosed AI post" } };
  useEffect(() => { api.set = patch => setState(old => ({ ...old, ...patch })); }, []);
  const caption = state.captionOverride ?? (memberMode ? state.original : "AI test \u00b7 " + state.original);
  const row = { ...state, id: state.idOverride ?? (memberMode ? uid(6) : "ai:" + uid(state.type === "post" ? 2 : 5)), caption, colors,
    ordinaryText: state.type === "post" ? caption.replace(/#[\p{L}\p{N}_]+/gu, "").trim() : caption };
  return <View style={{ minHeight: "100vh", padding: 12, backgroundColor: colors.background, direction: isRTL ? "rtl" : "ltr" }}>
    <Text style={{ color: colors.foreground, fontSize: 18, fontWeight: "700", marginVertical: 16 }}>{state.type === "post" ? "Feed" : "Comments"}</Text>
    <View style={{ backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 8, overflow: "hidden" }}>
      <Text translate={false} testID="author" style={{ color: colors.foreground, fontSize: 14, fontWeight: "700", padding: 14 }}>{state.actorName}</Text>
      {state.visible && <View testID="surface" style={state.type === "post_comment" ? { paddingHorizontal: 12 } : undefined}>
        {state.type === "post" ? <PostPanel state={row} action={(value: unknown) => api.actions.push(value)} />
          : <CommentPanel state={row} action={(value: unknown) => api.actions.push(value)} />}
      </View>}
      {state.type === "post" && <><Text translate={false} testID="hashtag" style={{ padding: 14, color: colors.accent }}>#Newroz</Text>
        <Image testID="post-image" source={{ uri: "/sample.png" }} resizeMode="cover" style={{ width: "100%", aspectRatio: 1.2 }} /></>}
      <Text style={{ color: colors.mutedForeground, fontSize: 12, padding: 14 }}>{state.type === "post" ? "Comments" : "Reply"}</Text>
    </View>
  </View>;
}
const root = createRoot(document.getElementById("root")!); api.unmount = () => root.unmount();
root.render(<StrictMode><QueryClientProvider client={queryClient}><MemberTranslationProvider><Content /></MemberTranslationProvider></QueryClientProvider></StrictMode>);
