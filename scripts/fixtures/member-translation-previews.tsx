import React, { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemberTranslationProvider, useMemberTranslation } from "../../rork-2026-main/expo/contexts/MemberTranslationContext";
import SwipeCard from "../../rork-2026-main/expo/components/SwipeCard";
import { SearchResultRow, livePostToResult, eventToResult } from "b01-search-preview";
import { controls, stats, syntheticFetch, uid } from "./member-translation-runtime-ports";
import { locale, useLanguage, navigation } from "./member-translation-previews-ports";

const post = { id: uid(10), authorId: uid(2), author: { name: "Original Name" },
  caption: "  A complete original caption for this local search preview. #community  ", city: "Stockholm", country: "Sweden" };
const event = { id: uid(11), title: "Original community event", organizerId: uid(3), status: "published",
  city: "Berlin", date: "Oct 18", price: "EUR 25", description: "Not translated by search", cover: "/photo.png" };
const profiles = [20,21].map(id => ({ id: uid(id), name: id === 20 ? "Test Profile" : "Next Profile", age: 28,
  bio: "A short original biography about culture, family and shared interests.", location: "Stockholm, Sweden",
  occupation: "Designer", photos: ["/photo.png?first", "/photo.png?second"], avatar: "/photo.png", interests: ["Music", "Cooking"],
  online: true, compatibility: 85, verified: true, premium: false, isSynthetic: false }));
let held: (() => void) | null = null, mode = "approved";
const api = { ...controls, stats, locale, navigation, runtime: null as any, calls: [] as any[], aborts: 0,
  rows: [] as any[], set: (_patch: Record<string,unknown>) => {}, mode(value: string) { mode = value; },
  release() { const finish = held; held = null; finish?.(); }, unmount: () => {} };
(window as any).previewsFixture = api;
window.fetch = async (input, init) => {
  if (!String(input).endsWith("/functions/v1/member-translation")) return syntheticFetch(input,init);
  const reference = JSON.parse(String(init?.body)), session = api.runtime.session;
  const scope = session.getScope(), consent = session.getSnapshot();
  const original = api.rows.find(row => row.id === reference.id)!.original;
  const result = mode === "review" ? {status:"review-required",memberDisplayApproved:false} : {
    status:"translated",memberDisplayApproved:true,source:reference.target === "en" ? "ckb" : "en",
    translation:reference.target === "ckb" ? "\u0626\u06d5\u0645\u06d5 \u062a\u06d5\u0646\u0647\u0627 \u0648\u06d5\u0631\u06af\u06ce\u0695\u0627\u0646\u06cc \u062a\u0627\u0642\u06cc\u06a9\u0631\u062f\u0646\u06d5\u0648\u06d5\u06cc\u06d5." : "Synthetic translated text for a local preview.",
    binding:{project:scope.project,memberId:scope.memberId,policyVersion:consent.version,consentId:consent.receiptId,...reference,original},
  };
  api.calls.push(reference); init?.signal?.addEventListener("abort",()=>{api.aborts++;},{once:true});
  if(mode === "hold") await new Promise<void>(resolve=>{held=resolve;});
  return new Response(JSON.stringify(result),{headers:{"Content-Type":"application/json"}});
};
function Content() {
  const runtime=useMemberTranslation(),{isRTL}=useLanguage();
  const [state,setState]=useState({accessible:true,scope:"first",owner:uid(2),index:0,top:true,synthetic:false,height:560,memberId:uid(1)});
  api.runtime=runtime;
  useEffect(()=>{api.set=patch=>setState(previous=>({...previous,...patch}));},[]);
  const postResult=livePostToResult({...post,authorId:state.owner});
  const eventResult=eventToResult(event,value=>value,true);
  const profile={...profiles[state.index],isSynthetic:state.synthetic};
  api.rows=[postResult.translation,eventResult.translation,{id:profile.id,original:profile.bio}];
  const translation={memberId:state.memberId,eligible:true,isAccessible:()=>state.accessible};
  return <View style={{padding:8,gap:12,direction:isRTL?"rtl":"ltr"}}>
    <View testID="search-post"><SearchResultRow key={state.scope} item={postResult} translation={translation}/></View>
    <View testID="search-event"><SearchResultRow item={eventResult} translation={translation}/></View>
    <View testID="swipe-stage" style={{height:state.height,position:"relative"}}>
      <SwipeCard profile={profile as any} isTop={state.top} preferredHeight={state.height} translation={translation}/>
    </View>
  </View>;
}
const query=new QueryClient(),root=createRoot(document.getElementById("root")!);api.unmount=()=>root.unmount();
root.render(<StrictMode><QueryClientProvider client={query}><MemberTranslationProvider><Content/></MemberTranslationProvider></QueryClientProvider></StrictMode>);
