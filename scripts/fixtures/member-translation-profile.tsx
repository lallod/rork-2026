import React, { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemberTranslationProvider, useMemberTranslation } from "../../rork-2026-main/expo/contexts/MemberTranslationContext";
import { ProfileGridPost, ProfileSavedRow, ProfileLikedRow } from "b01-profile-previews";
import { MyEventCard } from "b01-my-events";
import { controls, stats, syntheticFetch, uid } from "./member-translation-runtime-ports";
import { locale, useLanguage, navigation } from "./member-translation-lists-ports";
import { translateTextNode } from "../../rork-2026-main/expo/lib/i18n";

let held: (()=>void)|null=null,mode="approved";
const api={...controls,stats,locale,navigation,runtime:null as any,calls:[] as any[],rows:[] as any[],aborts:0,removed:[] as string[],
  uiText:(s:string)=>s,set:(_patch:Record<string,unknown>)=>{},mode:(value:string)=>{mode=value;},release:()=>{const finish=held;held=null;finish?.();},unmount:()=>{}};
(window as any).profileFixture=api;
window.fetch=async(input,init)=>{
  if(!String(input).endsWith("/functions/v1/member-translation"))return syntheticFetch(input,init);
  const reference=JSON.parse(String(init?.body)),session=api.runtime.session,scope=session.getScope(),consent=session.getSnapshot();
  const original=api.rows.find(row=>row.id===reference.id&&row.field===reference.field)!.original;
  const result=mode==="review"?{status:"review-required",memberDisplayApproved:false}:{status:"translated",memberDisplayApproved:true,
    source:reference.target==="en"?"ckb":"en",translation:reference.target==="ckb"
      ?"\u0626\u06d5\u0645\u06d5 \u062a\u06d5\u0646\u0647\u0627 \u0648\u06d5\u0631\u06af\u06ce\u0695\u0627\u0646\u06cc \u062a\u0627\u0642\u06cc\u06a9\u0631\u062f\u0646\u06d5\u0648\u06d5\u06cc\u06d5.":"Synthetic translated preview text with its original preserved.",
    binding:{project:scope.project,memberId:scope.memberId,policyVersion:consent.version,consentId:consent.receiptId,...reference,original}};
  api.calls.push(reference);init?.signal?.addEventListener("abort",()=>{api.aborts++},{once:true});
  if(mode==="hold")await new Promise<void>(resolve=>{held=resolve;});
  return new Response(JSON.stringify(result),{headers:{"Content-Type":"application/json"}});
};
function Content(){
  const runtime=useMemberTranslation(),{language,isRTL}=useLanguage();
  const [state,setState]=useState({accessible:true,scope:"first",owner:uid(1),memberId:uid(1),live:true,synthetic:false,published:true,
    pending:false,visible:true,original:"  Complete original text in a profile grid tile.  "});
  api.runtime=runtime;api.uiText=value=>translateTextNode(value,language,true);
  useEffect(()=>{api.set=patch=>setState(previous=>({...previous,...patch}));},[]);
  const translation={memberId:state.memberId,eligible:state.live&&!state.synthetic,isAccessible:()=>state.accessible};
  const sourcePost={id:uid(10),authorId:state.owner,caption:state.original,isSynthetic:state.synthetic};
  const grid={id:sourcePost.id,content:sourcePost.caption,sourcePost};
  const liked={id:uid(11),userName:"Original Author",content:"  Complete liked post caption.  ",sourcePost:{...sourcePost,id:uid(11)}};
  const saved=[
    {id:"post",entityType:"post",entityId:uid(12),entityTitle:"A shortened saved post",entityMeta:"Post",translationSource:{kind:"post",id:uid(12),field:"body",original:"  A shortened saved post with its complete stored original.  ",parentId:state.owner,ownerId:state.owner,memberId:uid(1),slot:"title"}},
    {id:"bio",entityType:"profile",entityId:uid(13),entityTitle:"Original Member",entityMeta:"Original biography",translationSource:{kind:"profile",id:uid(13),field:"bio",original:"Original biography",parentId:uid(13),ownerId:uid(13),memberId:uid(1),slot:"meta"}},
    {id:"event",entityType:"event",entityId:uid(14),entityTitle:"Original saved event",entityMeta:"Stockholm, Sweden",translationSource:{kind:"event",id:uid(14),field:"title",original:"Original saved event",parentId:state.owner,ownerId:state.owner,memberId:uid(1),slot:"title"}},
    {id:"service",entityType:"service",entityId:uid(16),entityTitle:"Original saved service",entityMeta:"EUR 25 · Stockholm",translationSource:{kind:"service",id:uid(15),field:"title",original:"Original saved service",parentId:uid(16),ownerId:state.owner,memberId:uid(1),slot:"title"}},
    {id:"business",entityType:"service",entityId:uid(16),entityTitle:"Original Business",entityMeta:"Stockholm, Sweden"},
  ].map(item=>({...item,entityTitleIsOriginal:true,entityMetaIsOriginal:item.id!=="post"}));
  const event={id:uid(17),organizerId:state.owner,title:"Original own event",status:state.published?"published":"pending",isSynthetic:state.synthetic,
    category:"Music",date:"Oct 18, 2026",time:"18:00",city:"Stockholm",location:"Stockholm",attendees:3,maxAttendees:20,cover:"/photo.png"};
  api.rows=[{id:grid.id,field:"body",original:grid.content},{id:liked.id,field:"body",original:liked.content},
    ...saved.flatMap(row=>row.translationSource?[row.translationSource]:[]),{id:event.id,field:"title",original:event.title}];
  return <View style={{paddingVertical:12,gap:12,direction:isRTL?"rtl":"ltr"}}>{state.visible&&<>
    <View testID="profile-grid" style={{flexDirection:"row",gap:2}}>
      <ProfileGridPost key={state.scope} post={grid} index={0} size={(Math.min(innerWidth,430)-4)/3} translation={translation}/>
      <ProfileGridPost post={{id:uid(18),content:"Image-only tile",media:"/photo.png"}} index={1} size={(Math.min(innerWidth,430)-4)/3} translation={translation}/>
    </View>
    <View testID="liked-preview" style={{paddingHorizontal:16}}><ProfileLikedRow key={state.scope} post={liked} translation={translation}/></View>
    {saved.map(item=><View key={item.id} testID={'saved-'+item.id} style={{paddingHorizontal:16}}><ProfileSavedRow key={state.scope} item={item}
      translation={translation} onOpen={()=>navigation.push({pathname:item.entityType==='service'?'/service-profile':item.entityType==='profile'?'/user-profile':item.entityType==='event'?'/event-detail':'/post-detail',params:{id:item.entityId}})}/></View>)}
    <View testID="own-event" style={{paddingHorizontal:16}}><MyEventCard key={state.scope} event={event} pending={state.pending} canRemove={!state.pending}
      onRemove={(row:any)=>api.removed.push(row.id)} translation={{...translation,eligible:translation.eligible&&state.published,isAccessible:()=>state.accessible&&!state.pending}}/></View>
  </>}</View>;
}
const root=createRoot(document.getElementById("root")!),query=new QueryClient();api.unmount=()=>root.unmount();
root.render(<StrictMode><QueryClientProvider client={query}><MemberTranslationProvider><Content/></MemberTranslationProvider></QueryClientProvider></StrictMode>);
