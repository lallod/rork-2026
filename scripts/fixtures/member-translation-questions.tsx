import React, { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemberTranslationProvider, useMemberTranslation } from "../../rork-2026-main/expo/contexts/MemberTranslationContext";
import { QuestionContentTranslation } from "../../rork-2026-main/expo/components/translation/QuestionTextTranslation";
import { LocalizedText as Text } from "../../rork-2026-main/expo/components/LocalizedText";
import { QuestionCard } from "b01-questions";
import { AnswerCard, styles } from "b01-question-detail";
import { SearchResultRow } from "b01-question-search";
import { ProfileSavedRow } from "b01-question-saved";
import { controls, stats, syntheticFetch, uid } from "./member-translation-runtime-ports";
import { useLanguage, useTheme } from "./member-translation-questions-ports";
import { translateTextNode } from "../../rork-2026-main/expo/lib/i18n";

let held: (() => void) | null = null, mode = "approved";
const api = { ...controls, stats, runtime: null as any, queryClient: new QueryClient(), calls: [] as any[], rows: [] as any[], aborts: 0, opens: [] as any[],
  memberId: uid(1), questions: [] as any[], answers: [] as any[], activities: [] as any[], memberAnswers: [] as any[],
  sourceReads: [] as any[], sourceAborts: 0, sourceDenied: false, sourceHidden: false, holdSource: false, sourcePending: [] as (() => void)[],
  uiText: (s: string) => s, set: (_patch: Record<string, unknown>) => {}, mode: (s: string) => { mode = s; },
  release: () => { const done = held; held = null; done?.(); }, unmount: () => {} };
(window as any).questionsFixture = api;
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
  const [state, setState] = useState({ visible: true, accessible: true, eligible: true, memberId: uid(1), questionId: uid(60),
    ownerId: uid(2), answerOwnerId: uid(3), blockedOwner: '', title: 'Original community question?', status: 'published' });
  api.runtime = runtime; api.uiText = text => translateTextNode(text, language, true); api.memberId = state.memberId;
  useEffect(() => { api.set = patch => setState(old => ({ ...old, ...patch })); }, []);
  const date = '2026-10-18T12:00:00Z', body = 'Full original question body with more than eighty characters. This text must be resolved in full before translating the saved preview.';
  api.questions = [{id:uid(60),title:'Original community question?',body,author_id:uid(2),is_anonymous:false,created_at:date},
    {id:uid(62),title:'Original anonymous question?',body:'Original anonymous body.',author_id:null,is_anonymous:true,created_at:date}];
  api.answers = [false,true].map(anonymous=>({id:uid(anonymous?63:61),body:anonymous?'Original answer on anonymous question.':'Original member answer.',author_id:uid(3),question_id:uid(anonymous?62:60),
    created_at:date,parent_author_id:anonymous?null:uid(2),parent_is_anonymous:anonymous,parent_created_at:date}));
  api.activities = [{id:'ai:'+uid(64),activityType:'question',parentId:null,actor:{id:uid(23),isSynthetic:true},isSynthetic:true,occurredAt:date,syntheticDisclosure:'AI test',title:'Original generated question?',body:'Original generated question body.'},
    {id:'ai:'+uid(65),activityType:'answer',parentId:'ai:'+uid(64),actor:{id:uid(24),isSynthetic:true},isSynthetic:true,occurredAt:date,syntheticDisclosure:'AI test',body:'Original generated answer.'}];
  api.memberAnswers = [{id:uid(66),body:'Original real answer on AI question.',author_id:uid(3),question_activity_id:uid(64),created_at:date,parent_actor_id:uid(23),parent_occurred_at:date,parent_disclosure:'AI test'}];
  api.rows = [...api.questions.flatMap(q=>['title','body'].map(field=>({kind:'question',id:q.id,field,original:q[field]}))),
    ...api.answers.map(a=>({kind:'answer',id:a.id,field:'body',original:a.body})),
    ...api.activities.flatMap(a=>(a.activityType==='question'?['title','body']:['body']).map(field=>({kind:a.activityType==='question'?'synthetic-question':'synthetic-answer',id:a.id.slice(3),field,original:a[field]}))),
    ...api.memberAnswers.map(a=>({kind:'ai-question-member-answer',id:a.id,field:'body',original:a.body}))];
  const translation={memberId:state.memberId,eligible:state.eligible,isAccessible:()=>state.accessible,isOwnerAccessible:(id:string)=>id!==state.blockedOwner};
  const question={id:state.questionId,authorId:state.ownerId,title:state.title,body,category:'Community',city:'Berlin',country:'Germany',language:'English',answersCount:3,createdAt:date,status:state.status,author:{name:'Original Author'}};
  const anonymous={...question,id:uid(62),authorId:'',isAnonymous:true,title:api.questions[1].title,body:api.questions[1].body,author:undefined};
  const generated={...question,id:'ai:'+uid(64),authorId:uid(23),isSynthetic:true,title:'AI test \u00b7 '+api.activities[0].title,body:api.activities[0].body,author:{name:'Original AI Author'}};
  const answers=[{id:uid(61),questionId:uid(60),authorId:state.answerOwnerId,body:api.answers[0].body,parent:question},
    {id:uid(63),questionId:uid(62),authorId:uid(3),body:api.answers[1].body,parent:anonymous},
    {id:'ai:'+uid(65),questionId:'ai:'+uid(64),authorId:uid(24),body:'AI test \u00b7 '+api.activities[1].body,isSynthetic:true,parent:generated},
    {id:uid(66),questionId:'ai:'+uid(64),authorId:uid(3),body:api.memberAnswers[0].body,parent:generated}];
  return <View style={{paddingVertical:16,minHeight:'100vh',gap:18,direction:isRTL?'rtl':'ltr',backgroundColor:colors.background}}>
    {state.visible&&<>
      <View testID="ordinary-question"><QuestionCard item={question} translation={translation}/></View>
      <View testID="generated-question"><QuestionCard item={generated} translation={translation}/></View>
      <View testID="anonymous-question" style={{paddingHorizontal:16}}><Text style={{color:colors.foreground}}>Anonymous</Text>
        {(['title','body'] as const).map(field=><QuestionContentTranslation key={field} question={anonymous} field={field} translation={translation}>
          {text=><Text translate={false} style={[field==='title'?styles.questionTitle:styles.questionBody,{color:colors.foreground}]}>{text}</Text>}
        </QuestionContentTranslation>)}
      </View>
      {answers.map((answer,index)=><View key={index} testID={['ordinary-answer','anonymous-answer','generated-answer','member-answer'][index]} style={{paddingHorizontal:16}}>
        <AnswerCard answer={{...answer,status:state.status,likes:0,createdAt:date}} question={answer.parent} translation={translation}
          authorName="Original Answer Author" translateAuthor={false} canReport onReport={()=>api.opens.push('report')}/>
      </View>)}
      {[question,generated].map((q,index)=><View key={index} testID={index?'search-ai-question':'search-question'} style={{paddingHorizontal:16}}>
        <SearchResultRow item={{id:'question-'+q.id,type:'question',title:q.title,subtitle:'Community - Berlin - 3 replies',route:()=>api.opens.push(q.id),
          translation:{kind:'question',id:q.id,field:'title',original:q.title,ownerId:q.authorId,slot:'title',isSynthetic:q.isSynthetic}}} translation={translation}/>
      </View>)}
      {[question,generated].map((q,index)=><View key={index} testID={index?'saved-ai-question':'saved-question'} style={{paddingHorizontal:16}}>
        <ProfileSavedRow item={{entityType:'question',entityId:q.id,entityTitle:index?api.activities[0].title:q.title,
          entityMeta:index?'AI test Q&A':q.body.slice(0,80),entityTitleIsOriginal:true,entityMetaIsOriginal:!index}}
          onOpen={()=>api.opens.push(q.id)} translation={translation} isOwnerAccessible={translation.isOwnerAccessible}/>
      </View>)}
    </>}
  </View>;
}
const root=createRoot(document.getElementById('root')!);api.unmount=()=>root.unmount();
root.render(<StrictMode><QueryClientProvider client={api.queryClient}><MemberTranslationProvider><Content/></MemberTranslationProvider></QueryClientProvider></StrictMode>);
