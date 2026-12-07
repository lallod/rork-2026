const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const app = 'rork-2026-main/expo/';
const helper = app + 'lib/translation/memberTranslationField.ts';
const { memberFieldInput } = loadSource(helper);
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const results = [];
function check(name, run) { run(); results.push({ name, status: 'PASS' }); }
const original = '  A complete synthetic original, including #community.  ';
const source = { kind: 'post', id: uid(10), field: 'body', original, memberId: uid(1), eligible: true };
check('Seven exact fields support EN/Sorani/Norwegian without transforming stored text', () => {
  for (const [kind, field] of [['post','body'],['comment','body'],['message','body'],['profile','bio'],['profile','about'],['event','title'],['event','description']]) {
    for (const target of ['en','ckb','nb']) {
      const input = memberFieldInput({ ...source, kind, field, parentId: uid(20) }, target);
      assert.equal(input.original, original); assert.equal(input.field, field); assert.equal(input.target, target);
      assert.ok(input.accessKey.length <= 256); assert.ok(Object.isFrozen(input));
    }
  }
});
check('Local, synthetic, alias and optimistic references never become ordinary IDs', () => {
  for (const id of ['local-post-1', 'local-comment-' + uid(10), 'ai:' + uid(10), uid(10) + '-page-2', 'u1', '', null]) {
    assert.equal(memberFieldInput({ ...source, id }, 'ckb'), null);
  }
});
check('Comment and message parent references are required and cannot be synthetic', () => {
  for (const kind of ['comment','message']) for (const parentId of [undefined,'', 'ai:' + uid(20), 'local-thread-1']) {
    assert.equal(memberFieldInput({ ...source, kind, parentId }, 'en'), null);
  }
});
check('No fallback for absent member, ineligible record, unsupported field, kind or target', () => {
  for (const change of [{memberId:''}, {memberId:'me'}, {eligible:false}, {kind:'service'}, {kind:'story'}, {kind:'__proto__'}, {field:'description'}]) {
    assert.equal(memberFieldInput({ ...source, ...change }, 'en'), null);
  }
  for (const target of ['ar','Same as app','ckb-IQ','',null]) assert.equal(memberFieldInput(source,target),null);
});
check('Empty, oversized and control-character text is kept original without translation', () => {
  for (const text of ['', '  ', 'x'.repeat(2001), 'test\u0000text', null]) assert.equal(memberFieldInput({...source,original:text},'en'),null);
});
check('Account, parent and record changes have distinct view bindings', () => {
  const a = memberFieldInput({...source,kind:'comment',parentId:uid(20)},'en');
  for (const patch of [{memberId:uid(2)}, {id:uid(11)}, {parentId:uid(21)}]) {
    assert.notEqual(memberFieldInput({...source,kind:'comment',parentId:uid(20),...patch},'en').accessKey,a.accessKey);
  }
});
const routeFiles = ['components/PostCard.tsx','components/CommentsSheet.tsx','app/(tabs)/messages/chat.tsx','app/user-profile.tsx','app/event-detail.tsx'];
const bindings = [];
for (const relative of routeFiles) {
  const file = app + relative, sourceText = fs.readFileSync(file,'utf8');
  const parsed = ts.createSourceFile(file,sourceText,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  function visit(node) {
    if (ts.isJsxOpeningElement(node) && ['MemberTranslationField','EventTranslationField'].includes(node.tagName.getText(parsed))) {
      const values = Object.fromEntries(node.attributes.properties.filter(ts.isJsxAttribute).map(prop => [prop.name.getText(parsed),prop.initializer?.getText(parsed)]));
      // Attachments and service-intro choices have separate suites; retain the original text consumer.
      if (relative === 'app/(tabs)/messages/chat.tsx' && (!values.eligible || values.kind !== '"message"')) return;
      bindings.push({file,values});
      assert.ok(values.id && values.original); assert.ok(values.kind && values.field);
      assert.ok(node.parent.children.some(ts.isJsxExpression),file + ' preserves the route render function');
    }
    ts.forEachChild(node,visit);
  }
  visit(parsed);
}
check('Actual route sources bind all seven implemented fields', () => {
  assert.deepEqual(bindings.map(row => JSON.parse(row.values.kind)+'.'+JSON.parse(row.values.field)).sort(),
    ['post.body','comment.body','message.body','profile.bio','profile.about','event.title','event.description'].sort());
});
check('Post body retains its full stored source independently of stripped display hashtags', () => {
  for (const file of ['app/(tabs)/(feed)/index.tsx','app/post-detail.tsx']) {
    const text = fs.readFileSync(app+file,'utf8');
    assert.match(text,/content: stripHashtags\(post.caption\),\s+translationBody: post.caption,/);
    assert.match(text,/isSynthetic: post.isSynthetic === true/);
  }
  const post = bindings.find(row=>row.values.kind === '"post"').values;
  assert.equal(post.displayText,'{contentText}'); assert.match(post.eligible,/translationBody.*string/);
});
check('Route guards retain real record, read, owner and conversation checks', () => {
  const get = name => fs.readFileSync(app+name,'utf8');
  assert.match(get('components/PostCard.tsx'),/reactionAccount.isCurrent\(\) && !hidden && !isAuthorHiddenByAdmin/);
  assert.match(get('components/CommentsSheet.tsx'),/isTranslationCurrent=\{\(\) => threadAccount.isCurrent\(\) && visible && !activeCommentsQuery.isError/);
  assert.match(get('components/CommentsSheet.tsx'),/isTranslationCurrent=\{isTranslationCurrent\}/);
  assert.match(get('app/(tabs)/messages/chat.tsx'),/parentId=\{item.conversationId\}/);
  assert.match(get('app/(tabs)/messages/chat.tsx'),/!isSyntheticConversation && item.type === "text" && Boolean\(activeConversationId\) && item.conversationId === activeConversationId/);
  assert.match(get('app/user-profile.tsx'),/profile === liveProfile && !profile.isSynthetic/);
  assert.match(get('app/event-detail.tsx'),/eventUsesLiveApi && isPublicEventStatus\(event\?\.status\)/);
  assert.match(get('app/event-detail.tsx'),/EventTranslationField .*isSynthetic=\{isSyntheticEvent\}/);
});
const expression = (kind,attribute,globals) => {
  const binding=bindings.find(row=>row.values.kind===JSON.stringify(kind));
  return evaluate('export const result = ('+binding.values[attribute].slice(1,-1)+');',binding.file,{globals}).result;
};
check('Actual PostCard eligibility and access expressions reject stale/non-live/synthetic/hidden records',()=>{
  const base={useLivePostInteractions:true,post:{isSynthetic:false,translationBody:original},canUseLiveIdentity:true};
  assert.equal(expression('post','eligible',base),true);
  for(const patch of [{useLivePostInteractions:false},{post:{isSynthetic:true,translationBody:original}},{post:{}},{canUseLiveIdentity:false}])
    assert.equal(expression('post','eligible',{...base,...patch}),false);
  const access={reactionAccount:{isCurrent:()=>true},hidden:false,isAuthorHiddenByAdmin:false};
  assert.equal(expression('post','isAccessible',access)(),true);
  for(const patch of [{reactionAccount:{isCurrent:()=>false}},{hidden:true},{isAuthorHiddenByAdmin:true}])
    assert.equal(expression('post','isAccessible',{...access,...patch})(),false);
});
check('Actual CommentItem expressions reject pending/synthetic/local/foreign/closed-thread access',()=>{
  const base={usesLiveDeletion:true,canUseLiveIdentity:true,comment:{isSynthetic:false},isPendingLiveComment:false};
  assert.equal(expression('comment','eligible',base),true);
  for(const patch of [{usesLiveDeletion:false},{canUseLiveIdentity:false},{comment:{isSynthetic:true}},{isPendingLiveComment:true}])
    assert.equal(expression('comment','eligible',{...base,...patch}),false);
  assert.equal(expression('comment','isAccessible',{commentAccount:{isCurrent:()=>true},isTranslationCurrent:()=>false})(),false);
  assert.equal(expression('comment','isAccessible',{commentAccount:{isCurrent:()=>false},isTranslationCurrent:()=>true})(),false);
});
check('Actual chat expressions require current ordinary text in the exact current conversation',()=>{
  const base={isLiveMode:true,isSyntheticConversation:false,item:{type:'text',conversationId:uid(30)},activeConversationId:uid(30)};
  assert.equal(expression('message','eligible',base),true);
  for(const patch of [{isLiveMode:false},{isSyntheticConversation:true},{activeConversationId:uid(31)},{activeConversationId:''},{item:{type:'voice',conversationId:uid(30)}}])
    assert.equal(expression('message','eligible',{...base,...patch}),false);
  for(const query of [{isError:true,isFetching:false},{isError:false,isFetching:true}])
    assert.equal(expression('message','isAccessible',{isMessageCurrent:()=>true,liveMessagesQuery:query})(),false);
  assert.equal(expression('message','isAccessible',{isMessageCurrent:()=>false,liveMessagesQuery:{}})(),false);
});
check('Actual profile binding rejects fallback records and blocks access while safety/read state changes',()=>{
  const file=app+'app/user-profile.tsx',parsed=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  let object;function visit(node){if(ts.isCallExpression(node)&&node.expression.getText(parsed)==='renderAboutTab')object=node.arguments[3].getText(parsed);ts.forEachChild(node,visit);}visit(parsed);
  const profile={isSynthetic:false},base={liveCurrentUserId:uid(1),isLiveMode:true,profile,liveProfile:profile,isCurrentUserLoading:false,isCurrentUserError:false,
    safetyAccount:{isCurrent:()=>true},isBlocked:false,isHiddenFromProfile:false,liveProfileQuery:{isSuccess:true,isFetching:false},preferencesQuery:{isSuccess:true,isFetching:false}};
  const run=patch=>evaluate('export const result=('+object+');',file,{globals:{...base,...patch}}).result;
  assert.equal(run({}).eligible,true);assert.equal(run({}).isAccessible(),true);
  for(const patch of [{isLiveMode:false},{liveProfile:{}},{isCurrentUserLoading:true},{isCurrentUserError:true}])assert.equal(run(patch).eligible,false);
  for(const patch of [{isBlocked:true},{isHiddenFromProfile:true},{safetyAccount:{isCurrent:()=>false}},{liveProfileQuery:{isSuccess:false}},{preferencesQuery:{isSuccess:true,isFetching:true}}])assert.equal(run(patch).isAccessible(),false);
});
check('Actual event binding rejects pending/foreign/deleting/blocked-organizer access and dispatches synthetic records separately',()=>{
  const file=app+'app/event-detail.tsx',init=variableInitializer(file,'eventTranslation');
  const base={authUserId:uid(1),usingLiveEvents:true,eventUsesLiveApi:true,isSyntheticEvent:false,event:{status:'published'},
    isPublicEventStatus:loadSource(app+'lib/events/publicEventVisibility.ts').isPublicEventStatus,
    translationAccount:{isCurrent:()=>true},isDeletingEvent:false,isCurrentUserLoading:false,isCurrentUserError:false,
    liveEventQuery:{isSuccess:true,isFetching:false},preferencesQuery:{isSuccess:true,isFetching:false},excludedShareProfileIds:[],organizerUserId:uid(2),isSameLiveUserId:(a,b)=>a===b};
  const run=patch=>evaluate('export const result=('+init.node.getText(init.source)+');',file,{globals:{...base,...patch}}).result;
  assert.equal(run({}).eligible,true);assert.equal(run({}).isAccessible(),true);
  for(const patch of [{usingLiveEvents:false},{eventUsesLiveApi:false},{event:{status:'pending'}}])assert.equal(run(patch).eligible,false);
  assert.equal(run({isSyntheticEvent:true}).eligible,true);
  assert.equal(memberFieldInput({kind:'event',id:'ai:'+uid(10),field:'title',original,memberId:uid(1),eligible:true},'ckb'),null);
  for(const patch of [{translationAccount:{isCurrent:()=>false}},{isDeletingEvent:true},{isCurrentUserError:true},{liveEventQuery:{isSuccess:false}},{excludedShareProfileIds:[uid(2)]}])assert.equal(run(patch).isAccessible(),false);
});
check('Settings uses the existing session, no unapproved disclosure or legacy preference grant', () => {
  const text = fs.readFileSync(app+'components/translation/MemberTranslationField.tsx','utf8');
  assert.match(text,/MemberTranslationConsent session=\{runtime.session\} disclosure=\{null\}/);
  assert.doesNotMatch(text,/autoTranslate|session.grant|fetch\(/);
  assert.match(fs.readFileSync(app+'app/settings-detail.tsx','utf8'),/<MemberTranslationSettings \/>/);
  assert.match(fs.readFileSync(app+'app/settings-detail.tsx','utf8'),/const COMMUNITY_LANGUAGE_TOOLS_AVAILABLE = false;/);
  assert.match(fs.readFileSync(app+'contexts/MemberTranslationContext.tsx','utf8'),/MEMBER_TRANSLATION_RUNTIME_ENABLED = false;/);
});
check('Post/comment accessible summaries follow displayed text while actions keep the original record',()=>{
  assert.match(fs.readFileSync(app+'components/PostCard.tsx','utf8'),/text === contentText \? postLabel/);
  assert.match(fs.readFileSync(app+'components/CommentsSheet.tsx','utf8'),/getCommentA11ySummary\(\{ \.\.\.comment, text \}\)/);
  assert.match(fs.readFileSync(app+'components/CommentsSheet.tsx','utf8'),/onOpenActions\(comment, availableAction\)/);
});
const sources = [helper, app+'components/translation/MemberTranslationField.tsx',app+'components/translation/MemberTranslationControls.tsx',
  ...routeFiles.map(file=>app+file),app+'app/settings-detail.tsx',app+'app/(tabs)/(feed)/index.tsx',app+'app/post-detail.tsx',app+'types/domain.ts'];
const receipt = {recordedAt:new Date().toISOString(),taskId:'B01',status:'LOCAL_ROUTE_BINDINGS_PASS',results,bindings,
  sourceFiles:sources.map(file=>({path:file,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')})),
  testSha256:crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),
  activation:false,deployment:false,realMemberData:false,
  limits:['Pure field-input checks and actual route AST/source contracts. Not a full mounted-route or hosted acceptance test.',
    'Seven visible field types only. Service provider/offerings cannot be relabelled as services.title/description; those two server selectors have no complete route consumer yet.',
    'List previews, swipe overlay, attachment labels, other fields and synthetic content remain original. Approved disclosure and hosted language/privacy acceptance remain absent.']};
if(process.argv.includes('--write-receipt')) fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-route-fields-2026-10-18.json',JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify(receipt,null,2));
