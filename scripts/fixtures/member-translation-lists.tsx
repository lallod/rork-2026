import React, { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemberTranslationProvider, useMemberTranslation } from "../../rork-2026-main/expo/contexts/MemberTranslationContext";
import { EventCard, FeaturedEventCard } from "b01-event-lists";
import { PostRow } from "b01-social-list";
import { controls, stats, syntheticFetch, uid } from "./member-translation-runtime-ports";
import { locale, useLanguage, useTheme, navigation } from "./member-translation-lists-ports";
import { translateTextNode } from "../../rork-2026-main/expo/lib/i18n";

const event = { id: uid(10), organizerId: uid(2), title: "Original community event", description: "  Music and conversation with friends at a community evening.  ",
  status: "published", city: "Stockholm", date: "Oct 18, 2026", time: "18:00", price: "EUR 25", cover: "/photo.png",
  organizer: "Original Organizer", organizerAvatar: "/photo.png", attendees: 3, maxAttendees: 20, isRsvp: false };
const post = { id: uid(11), authorId: uid(3), caption: "  A full original caption in this profile post preview.  ",
  mediaUrl: "/photo.png", likes: 7, comments: 2, createdAt: "2026-10-18T12:00:00.000Z" };
let held: (() => void) | null = null, mode = "approved";
const api = { ...controls, stats, locale, navigation, runtime: null as any, calls: [] as any[], aborts: 0,
  uiText: (value: string) => value,
  rows: [] as any[], rsvpCalls: [] as string[], set: (_patch: Record<string,unknown>) => {}, mode(value: string) { mode = value; },
  release() { const finish=held;held=null;finish?.(); }, unmount: () => {} };
(window as any).listsFixture=api;
window.fetch=async(input,init)=>{
  if(!String(input).endsWith("/functions/v1/member-translation"))return syntheticFetch(input,init);
  const reference=JSON.parse(String(init?.body)),session=api.runtime.session;
  const scope=session.getScope(),consent=session.getSnapshot();
  const original=api.rows.find(row=>row.id===reference.id&&row.field===reference.field)!.original;
  const result=mode==="review"?{status:"review-required",memberDisplayApproved:false}:{
    status:"translated",memberDisplayApproved:true,source:reference.target==="en"?"ckb":"en",
    translation:reference.target==="ckb"?"\u0626\u06d5\u0645\u06d5 \u062a\u06d5\u0646\u0647\u0627 \u0648\u06d5\u0631\u06af\u06ce\u0695\u0627\u0646\u06cc \u062a\u0627\u0642\u06cc\u06a9\u0631\u062f\u0646\u06d5\u0648\u06d5\u06cc\u06d5.":"Synthetic translated text for this list preview.",
    binding:{project:scope.project,memberId:scope.memberId,policyVersion:consent.version,consentId:consent.receiptId,...reference,original},
  };
  api.calls.push(reference);init?.signal?.addEventListener("abort",()=>{api.aborts++;},{once:true});
  if(mode==="hold")await new Promise<void>(resolve=>{held=resolve;});
  return new Response(JSON.stringify(result),{headers:{"Content-Type":"application/json"}});
};
function Content(){
  const runtime=useMemberTranslation(),{isRTL,language}=useLanguage(),{colors}=useTheme();
  const [state,setState]=useState({accessible:true,scope:"first",owner:uid(2),memberId:uid(1),synthetic:false,live:true,
    published:true,busy:false,error:false,going:false,caption:post.caption,visible:true});
  api.runtime=runtime;
  api.uiText=value=>translateTextNode(value,language,true);
  useEffect(()=>{api.set=patch=>setState(previous=>({...previous,...patch}));},[]);
  const item={...event,organizerId:state.owner,isSynthetic:state.synthetic,status:state.published?"published":"hidden",isRsvp:state.going};
  const featured={...item,id:uid(12)};
  const actualPost=state.live?{...post,authorId:state.owner,isSynthetic:state.synthetic,caption:state.caption}
    :{id:post.id,userId:post.authorId,content:state.caption,media:post.mediaUrl,likes:post.likes,comments:post.comments,timeAgo:"1d"};
  api.rows=[item,featured].flatMap(row=>[
    {id:row.id,field:"title",original:row.title},{id:row.id,field:"description",original:row.description},
  ]).concat([{id:post.id,field:"body",original:state.caption}]);
  const translation={memberId:state.memberId,eligible:state.live&&!state.synthetic&&state.published,isAccessible:()=>state.accessible};
  const shared={isRsvpPending:state.busy,rsvpDisabled:state.busy,rsvpError:state.error,translation,
    onToggleRsvp:(id:string)=>{api.rsvpCalls.push(id);setState(previous=>({...previous,going:!previous.going}));}};
  return <View style={{paddingVertical:8,gap:12,direction:isRTL?"rtl":"ltr"}}>
    {state.visible&&<>
      <View testID="regular-event"><EventCard key={state.scope} item={item} {...shared}/></View>
      <View testID="featured-event"><FeaturedEventCard key={state.scope} item={featured} {...shared}/></View>
      <View testID="profile-post" style={{paddingHorizontal:16}}><PostRow key={state.scope} post={actualPost} colors={colors} translation={translation}/></View>
    </>}
  </View>;
}
const query=new QueryClient(),root=createRoot(document.getElementById("root")!);api.unmount=()=>root.unmount();
root.render(<StrictMode><QueryClientProvider client={query}><MemberTranslationProvider><Content/></MemberTranslationProvider></QueryClientProvider></StrictMode>);
