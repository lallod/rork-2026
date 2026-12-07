import React, { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemberTranslationProvider, useMemberTranslation } from "../../rork-2026-main/expo/contexts/MemberTranslationContext";
import { ServiceDurationText } from "../../rork-2026-main/expo/components/translation/ServiceDurationText";
import { LocalizedText as Text } from "../../rork-2026-main/expo/components/LocalizedText";
import { ServiceReviewBody, ServiceTagButton, styles } from "b01-service-secondary";
import { controls, stats, syntheticFetch, uid } from "./member-translation-runtime-ports";
import { useLanguage, useTheme } from "./member-translation-service-secondary-ports";
import { translateTextNode } from "../../rork-2026-main/expo/lib/i18n";

let held: (() => void) | null = null, mode = "approved";
const api = { ...controls, stats, runtime: null as any, calls: [] as any[], rows: [] as any[], aborts: 0, searches: [] as string[],
  uiText: (s: string) => s, set: (_patch: Record<string, unknown>) => {}, mode: (s: string) => { mode = s; },
  release: () => { const done = held; held = null; done?.(); }, unmount: () => {} };
(window as any).secondaryFixture = api;
window.fetch = async (input, init) => {
  if (!String(input).endsWith("/functions/v1/member-translation")) return syntheticFetch(input, init);
  const reference = JSON.parse(String(init?.body)), session = api.runtime.session, scope = session.getScope(), consent = session.getSnapshot();
  const original = api.rows.find(row => row.id === reference.id && row.field === reference.field)!.original;
  const result = mode === "review" ? { status: "review-required", translation: "SHOULD NEVER DISPLAY" } : { status: "translated", memberDisplayApproved: true,
    source: reference.target === "en" ? "ckb" : "en", translation: reference.target === "ckb"
      ? "\u0626\u06d5\u0645\u06d5 \u062a\u06d5\u0646\u0647\u0627 \u0648\u06d5\u0631\u06af\u06ce\u0695\u0627\u0646\u06cc \u062a\u0627\u0642\u06cc\u06a9\u0631\u062f\u0646\u06d5\u0648\u06d5\u06cc\u06d5." : "Synthetic translated text for the component test.",
    binding: { project: scope.project, memberId: scope.memberId, policyVersion: consent.version, consentId: consent.receiptId, ...reference,
      original: mode === "wrong-original" ? "Wrong original" : original } };
  api.calls.push(reference); init?.signal?.addEventListener("abort", () => api.aborts++, { once: true });
  if (mode === "hold") await new Promise<void>(resolve => { held = resolve; });
  return new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json" } });
};
function Content() {
  const runtime = useMemberTranslation(), { language, isRTL } = useLanguage(), { colors } = useTheme();
  const [state, setState] = useState({ visible: true, accessible: true, eligible: true, memberId: uid(1), providerId: uid(2),
    body: "Original review from a member about a welcoming service.", status: "published", provenance: true });
  api.runtime = runtime; api.uiText = text => translateTextNode(text, language, true);
  useEffect(() => { api.set = patch => setState(old => ({ ...old, ...patch })); }, []);
  const translation = { memberId: state.memberId, eligible: state.eligible, isAccessible: () => state.accessible };
  const services = [{ name: "First service", duration: "One hour including preparation", price: "Free", translationSource: { kind: "service-offering", field: "name", id: uid(10), providerId: uid(2) } },
    { name: "Second service", duration: "Two hours including preparation", price: "EUR 30", translationSource: { kind: "service", field: "title", id: uid(11), providerId: uid(2) } }];
  const review = { id: uid(12), authorId: uid(3), status: state.status, body: state.body,
    translationSource: state.provenance ? { id: uid(12), providerId: uid(2), serviceId: uid(11), authorId: uid(3) } : undefined };
  api.rows = [...services.map(service => ({ id: service.translationSource.id, field: "duration_label", original: service.duration })),
    { id: review.id, field: "body", original: review.body }];
  return <View style={{ padding: 16, minHeight: "100vh", gap: 20, direction: isRTL ? "rtl" : "ltr", backgroundColor: colors.background }}>{state.visible && <>
    <View testID="review"><Text translate={false} style={[styles.reviewAuthor, { color: colors.foreground }]}>Original Person</Text>
      <ServiceReviewBody review={review} providerId={state.providerId} translation={translation} /></View>
    {services.map((service, index) => <View key={index} testID={`duration-${index}`}>
      <Text translate={false} style={{ color: colors.foreground }}>{service.name}</Text>
      <ServiceDurationText service={service} providerId={state.providerId} translation={translation}>
        {text => <Text translate={false} style={[styles.serviceDuration, { color: colors.mutedForeground }]}>{text}</Text>}
      </ServiceDurationText><Text translate={false} style={{ color: colors.primary }}>{service.price}</Text></View>)}
    <View testID="tags" style={styles.tagRow}>{['#romanticcafes', '#couplesmassage', '#UnknownBrand'].map(tag =>
      <ServiceTagButton key={tag} tag={tag} onSearch={(raw: string) => api.searches.push(raw)} />)}</View>
  </>}</View>;
}
const root = createRoot(document.getElementById("root")!); api.unmount = () => root.unmount();
root.render(<StrictMode><QueryClientProvider client={new QueryClient()}><MemberTranslationProvider><Content /></MemberTranslationProvider></QueryClientProvider></StrictMode>);
