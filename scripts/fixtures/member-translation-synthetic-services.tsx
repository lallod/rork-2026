import React, { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemberTranslationProvider, useMemberTranslation } from "../../rork-2026-main/expo/contexts/MemberTranslationContext";
import { ServiceDurationText } from "../../rork-2026-main/expo/components/translation/ServiceDurationText";
import { ServiceBioTranslation, ServiceOfferingTranslation } from "../../rork-2026-main/expo/components/translation/ServiceOfferingTranslation";
import { LocalizedText as Text } from "../../rork-2026-main/expo/components/LocalizedText";
import { ServiceReviewBody, ServiceRequestChoice, ServiceTagButton, styles } from "b01-synthetic-services";
import { controls, stats, syntheticFetch, uid } from "./member-translation-runtime-ports";
import { useLanguage, useTheme } from "./member-translation-synthetic-services-ports";
import { translateTextNode } from "../../rork-2026-main/expo/lib/i18n";

let held: (() => void) | null = null, mode = "approved";
const api = { ...controls, stats, runtime: null as any, calls: [] as any[], rows: [] as any[], aborts: 0, searches: [] as string[], choices: [] as string[],
  memberId: uid(1), service: null as any, review: null as any, memberReview: null as any, sourceReads: [] as any[], sourceAborts: 0,
  sourceDenied: false, sourceHidden: false, holdSource: false, sourcePending: [] as (() => void)[],
  uiText: (s: string) => s, set: (_patch: Record<string, unknown>) => {}, mode: (s: string) => { mode = s; },
  release: () => { const done = held; held = null; done?.(); }, unmount: () => {} };
(window as any).servicesFixture = api;
window.fetch = async (input, init) => {
  if (!String(input).endsWith("/functions/v1/member-translation")) return syntheticFetch(input, init);
  const reference = JSON.parse(String(init?.body)), session = api.runtime.session, scope = session.getScope(), consent = session.getSnapshot();
  const original = api.rows.find(row => row.kind === reference.kind && row.id === reference.id && row.field === reference.field)!.original;
  const result = mode === "review" ? { status: "review-required", translation: "SHOULD NEVER DISPLAY" } : { status: "translated", memberDisplayApproved: true,
    source: reference.target === "en" ? "ckb" : "en", translation: reference.target === "ckb"
      ? "\u0626\u06d5\u0645\u06d5 \u062a\u06d5\u0646\u0647\u0627 \u0648\u06d5\u0631\u06af\u06ce\u0695\u0627\u0646\u06cc \u062a\u0627\u0642\u06cc\u06a9\u0631\u062f\u0646\u06d5\u0648\u06d5\u06cc\u06d5." : "Synthetic translated text for this component test.",
    binding: { project: scope.project, memberId: scope.memberId, policyVersion: consent.version, consentId: consent.receiptId, ...reference,
      original: mode === "wrong-original" ? "Wrong original" : original } };
  api.calls.push(reference); init?.signal?.addEventListener("abort", () => api.aborts++, { once: true });
  if (mode === "hold") await new Promise<void>(resolve => { held = resolve; });
  return new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json" } });
};
function Content() {
  const runtime = useMemberTranslation(), { language, isRTL } = useLanguage(), { colors } = useTheme();
  const [state, setState] = useState({ visible: true, accessible: true, eligible: true, memberId: uid(1), providerId: 'ai:' + uid(2),
    ownerId: uid(4), reviewOwnerId: uid(5), body: 'AI test \u00b7 Original generated service review.',
    memberBody: 'Original real member review.', bio: 'Original service biography.', status: 'published', selected: '', scope: 0 });
  api.runtime = runtime; api.uiText = text => translateTextNode(text, language, true); api.memberId = state.memberId;
  useEffect(() => { api.set = patch => setState(old => ({ ...old, ...patch })); }, []);
  const services = [{ name: 'Wedding photography', duration: 'One afternoon including preparation', price: 'EUR 50' },
    { name: 'Portrait session', duration: 'Two hours including editing', price: 'EUR 25' }];
  api.service = { id: 'ai:' + uid(2), activityType: 'service', parentId: null, isSynthetic: true, actor: { id: uid(4), isSynthetic: true },
    occurredAt: '2026-10-18T10:00:00Z', syntheticDisclosure: 'Disclosed AI test', bio: 'Original service biography.', servicesOffered: services };
  api.review = { ...api.service, id: 'ai:' + uid(3), activityType: 'service_review', parentId: 'ai:' + uid(2), actor: { id: uid(5), isSynthetic: true }, body: 'Original generated service review.' };
  api.memberReview = { id: uid(6), body: 'Original real member review.', author_id: uid(7), service_activity_id: uid(2), parent_actor_id: uid(4),
    created_at: '2026-10-18T12:00:00Z', parent_occurred_at: '2026-10-18T10:00:00Z', parent_disclosure: 'Disclosed AI test' };
  api.rows = [{ kind: 'synthetic-service', id: uid(2), field: 'bio', original: api.service.bio },
    ...services.flatMap((s,index) => [{ kind:'synthetic-service',id:uid(2),field:`offering_${index}_name`,original:s.name },
      { kind:'synthetic-service',id:uid(2),field:`offering_${index}_duration`,original:s.duration }]),
    {kind:'synthetic-service-review',id:uid(3),field:'body',original:api.review.body},
    {kind:'ai-service-member-review',id:uid(6),field:'body',original:api.memberReview.body}];
  const translation = { memberId: state.memberId, eligible: state.eligible, isAccessible: () => state.accessible };
  const review = { id: 'ai:' + uid(3), authorId: state.reviewOwnerId, serviceId: 'ai:' + uid(2), isSynthetic: true, status: state.status, body: state.body };
  const real = { id: uid(6), authorId: uid(7), serviceId: 'ai:' + uid(2), isSynthetic: false, status: state.status, body: state.memberBody };
  return <View style={{ padding: 16, minHeight: '100vh', gap: 18, direction: isRTL ? 'rtl' : 'ltr', backgroundColor: colors.background }}>
    {state.visible && <View key={state.scope} style={{ gap: 18 }}>
      <Text translate={false} style={[styles.cardTitle,{color:colors.foreground}]}>AI test - Original Business</Text>
      <View testID="bio"><ServiceBioTranslation {...translation} id={state.providerId} parentId={state.ownerId} original={state.bio} isSynthetic>
        {text=><Text translate={false} style={[styles.bio,{color:colors.textSecondary}]}>{text}</Text>}
      </ServiceBioTranslation></View>
      <View testID="offerings">{services.map((service,index)=><View key={index} style={[styles.serviceRow,{borderBottomWidth:1,borderBottomColor:colors.border}]}>
        <View style={styles.serviceInfo}><ServiceOfferingTranslation service={service} providerId={state.providerId} ownerId={state.ownerId}
          index={index} isSynthetic field="name" translation={translation}>
          {text=><Text translate={false} style={[styles.serviceName,{color:colors.foreground}]} numberOfLines={2}>{text}</Text>}
        </ServiceOfferingTranslation><ServiceDurationText service={service} providerId={state.providerId} ownerId={state.ownerId} index={index} isSynthetic translation={translation}>
          {text=><Text translate={false} style={[styles.serviceDuration,{color:colors.mutedForeground}]}>{text}</Text>}
        </ServiceDurationText></View><Text translate={false} style={[styles.servicePrice,{color:colors.primary}]}>{service.price}</Text>
      </View>)}</View>
      <View testID="choices" style={styles.requestServiceGrid}>{services.map((service,index)=><ServiceRequestChoice key={index} service={service}
        providerId={state.providerId} ownerId={state.ownerId} index={index} isSynthetic selected={state.selected===service.name} disabled={false}
        translation={translation} onSelect={(value:string)=>{api.choices.push(value);setState(old=>({...old,selected:value}));}} />)}</View>
      <View testID="generated-review"><Text translate={false} style={[styles.reviewAuthor,{color:colors.foreground}]}>Original AI Author</Text>
        <ServiceReviewBody review={review} providerId={state.providerId} providerOwnerId={state.ownerId} isSyntheticProvider translation={translation} />
      </View>
      <View testID="member-review"><Text translate={false} style={[styles.reviewAuthor,{color:colors.foreground}]}>Original Member</Text>
        <ServiceReviewBody review={real} providerId={state.providerId} providerOwnerId={state.ownerId} isSyntheticProvider translation={translation} />
      </View>
      <View testID="tags" style={styles.tagRow}>{['#romanticcafes','#UnknownBrand'].map(tag=><ServiceTagButton key={tag} tag={tag} onSearch={(raw:string)=>api.searches.push(raw)} />)}</View>
    </View>}
  </View>;
}
const root=createRoot(document.getElementById('root')!);api.unmount=()=>root.unmount();
root.render(<StrictMode><QueryClientProvider client={new QueryClient()}><MemberTranslationProvider><Content /></MemberTranslationProvider></QueryClientProvider></StrictMode>);
