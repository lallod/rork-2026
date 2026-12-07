import React, { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemberTranslationProvider, useMemberTranslation } from "../../rork-2026-main/expo/contexts/MemberTranslationContext";
import { MemberTranslationField, MemberTranslationSettings } from "../../rork-2026-main/expo/components/translation/MemberTranslationField";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity, LocalizedPressable as Pressable } from "../../rork-2026-main/expo/components/LocalizedText";
import { controls, stats, syntheticFetch, uid } from "./member-translation-runtime-ports";
import { locale, useTheme, useLanguage } from "./member-translation-fields-ports";
import type { MemberFieldKind } from "../../rork-2026-main/expo/lib/translation/memberTranslationField";

const fields = [["post","body"],["comment","body"],["message","body"],["profile","bio"],["profile","about"],["event","title"],["event","description"],
  ["service-provider","bio"],["service-offering","name"],["service","title"]] as const;
const rows = fields.map(([kind,field],i) => ({kind,field,id:uid(10+i),original:`  Synthetic ${kind} ${field} kept in its complete original form. #community  `}));
const query = new QueryClient();
declare const __SERVICE_ROUTE_STYLES__: Record<string, any>;
const serviceStyles = __SERVICE_ROUTE_STYLES__;
let held: (() => void) | null = null, mode = "approved";
const api = { ...controls, stats, query, locale, runtime: null as any, calls: [] as any[], open: 0, longPress: 0, ask: 0,
  set: (_patch: Record<string,unknown>) => {}, unmount: () => {}, mode(value: string) { mode = value; },
  release() { const finish = held; held = null; finish?.(); }, rows, aborts: 0 };
(window as any).fieldsFixture = api;
window.fetch = async (input, init) => {
  if (!String(input).endsWith("/functions/v1/member-translation")) return syntheticFetch(input,init);
  const reference = JSON.parse(String(init?.body)), session = api.runtime.session;
  const scope = session.getScope(), consent = session.getSnapshot();
  const row = rows.find(row=>row.id === reference.id)!;
  const original = row.original;
  const result = mode === "review" ? {status:"review-required",memberDisplayApproved:false} : {
    status:"translated",memberDisplayApproved:true,source:reference.target === "en" ? "ckb" : "en",
    translation:reference.target === "ckb" ? "\u0626\u06d5\u0645\u06d5 \u062a\u06d5\u0646\u0647\u0627 \u0648\u06d5\u0631\u06af\u06ce\u0695\u0627\u0646\u06cc \u062a\u0627\u0642\u06cc\u06a9\u0631\u062f\u0646\u06d5\u0648\u06d5\u06cc\u06d5." : "Synthetic translated text for this local field test.",
    binding:{project:scope.project,memberId:scope.memberId,policyVersion:consent.version,consentId:consent.receiptId,...reference,original},
  };
  api.calls.push(reference); init?.signal?.addEventListener("abort",()=>{api.aborts++;},{once:true});
  if (mode === "hold") await new Promise<void>(resolve=>{held=resolve;});
  return new Response(JSON.stringify(result),{headers:{"Content-Type":"application/json"}});
};
function Content() {
  const runtime = useMemberTranslation(), {colors} = useTheme(), {isRTL} = useLanguage();
  const [state,setState] = useState({accessible:true,deleted:false,eligible:true,memberId:uid(1),edit:"",serviceParent:uid(30)});
  api.runtime=runtime;
  useEffect(()=>{api.set=patch=>setState(previous=>({...previous,...patch}));},[]);
  return <View style={{padding:16,gap:16,direction:isRTL?"rtl":"ltr"}}>
    <View testID="settings"><MemberTranslationSettings /></View>
    {rows.map((row,i)=>{
      if(state.deleted&&i===0)return null;
      const field=<MemberTranslationField kind={row.kind as MemberFieldKind} id={row.id} field={row.field} parentId={i>=7?state.serviceParent:uid(30)}
        memberId={state.memberId} original={i===0&&state.edit?state.edit:row.original}
        displayText={i===0 ? (state.edit||row.original.replace(" #community","")).trim() : undefined}
        eligible={state.eligible} isAccessible={()=>state.accessible} actionColor={i===2?"#FFFFFF":undefined}>
        {text=>i===0 ? <TouchableOpacity testID="original-post" accessibilityRole="button" accessibilityLabel="Open original post"
          onPress={()=>{api.open++;}} style={{minHeight:48,justifyContent:"center"}}>
          <Text translate={false} style={{fontSize:16,lineHeight:24,color:colors.foreground}}>{text}</Text>
        </TouchableOpacity> : i===1 ? <Pressable testID="original-comment" accessibilityRole="button" accessibilityLabel="Comment actions"
          delayLongPress={450} onLongPress={()=>{api.longPress++;}} style={{minHeight:48,justifyContent:"center"}}>
          <Text translate={false} style={{fontSize:16,lineHeight:24,color:colors.foreground}}><Text translate={false}>Test member </Text>{text}</Text>
        </Pressable> : <Text translate={false} testID={`original-${i}`} numberOfLines={i>=8?2:undefined}
          style={[i>=8?serviceStyles.serviceName:{fontSize:i===5?24:16,lineHeight:i===5?32:24},{color:i===2?"#FFFFFF":colors.foreground}]}>{text}</Text>}
      </MemberTranslationField>;
      return <View key={row.id} testID={`field-${i}`}
        style={{padding:12,borderWidth:1,borderColor:colors.border,minWidth:0,backgroundColor:i===2?"#205c42":"transparent"}}>
        {i<8?field:<View style={serviceStyles.serviceRow}>
          <View testID={`service-info-${i}`} style={serviceStyles.serviceInfo}>{field}</View>
          <View testID={`service-actions-${i}`} style={serviceStyles.serviceActionWrap}>
            <Text translate={false} style={[serviceStyles.servicePrice,{color:colors.primary}]}>EUR 25</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Ask about original service" onPress={()=>{api.ask++;}}
              style={[serviceStyles.serviceMessageButton,{backgroundColor:colors.secondary}]}>
              <Text style={[serviceStyles.serviceMessageText,{color:colors.primary}]}>Ask</Text>
            </TouchableOpacity>
          </View>
        </View>}
      </View>;
    })}
  </View>;
}
const root=createRoot(document.getElementById("root")!); api.unmount=()=>root.unmount();
root.render(<StrictMode><QueryClientProvider client={query}><MemberTranslationProvider><Content /></MemberTranslationProvider></QueryClientProvider></StrictMode>);
