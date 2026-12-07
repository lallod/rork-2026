const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..'), file = path.join(root, 'rork-2026-main/expo/components/PostMediaGallery.tsx');
const source = fs.readFileSync(file, 'utf8');
const compiled = ts.transpileModule(source, {fileName:file,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
function harness(rtl, reduced, translate) {
  let cursor=0, effects=[], slots=[], dependencies=[], opened=0;
  const scrolls=[];
  const React = {
    createElement:(type,props,...children)=>({type,props:{...props,children}}), Fragment:'Fragment',
    useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return[slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value;}];},
    useRef(initial){const i=cursor++;if(!(i in slots))slots[i]={current:initial};return slots[i];},
    useEffect(fn,deps){const i=cursor++;if(!dependencies[i]||deps.some((d,j)=>d!==dependencies[i][j]))effects.push(fn);dependencies[i]=deps;},
  };
  React.default = React;
  const imports={react:React,'react-native':{ScrollView:'ScrollView',View:'View',StyleSheet:{create:s=>s}},'expo-image':{Image:'Image'},'@/components/PostImage':{default:'Image'},
    'lucide-react-native':{ChevronLeft:'ChevronLeft',ChevronRight:'ChevronRight',ImageIcon:'ImageIcon'},
    '@/components/LocalizedText':{LocalizedText:'Text',LocalizedTouchableOpacity:'TouchableOpacity'},
    '@/contexts/LanguageContext':{useLanguage:()=>({isRTL:rtl,t:translate??((s,p)=>s.replace(/\{\{(\w+)\}\}/g,(_,k)=>String(p[k])))})},
    '@/contexts/ThemeContext':{useTheme:()=>({colors:{secondary:'#eee',info:'#222',textSecondary:'#444'}})},
    '@/contexts/MotionPreferenceContext':{useReducedMotion:()=>reduced},
  };
  const module={exports:{}};vm.runInNewContext(compiled,{module,exports:module.exports,require:n=>{assert(Object.hasOwn(imports,n),n);return imports[n];}},{filename:file,timeout:2000});
  const nodes=value=>!value?[]:Array.isArray(value)?value.flatMap(nodes):typeof value==='object'?[value,...nodes(value.props?.children)]:[];
  function render(count=6,component=module.exports.default,props) {
    cursor=0;effects=[];
    const tree=component(props??{postId:'test',mediaUrls:Array.from({length:count},(_,i)=>`image-${i}`),accessibilityLabel:'Open post',onOpen:()=>opened++});
    for(const n of nodes(tree))if(n.type==='ScrollView')n.props.ref.current={scrollTo:v=>scrolls.push(v)};
    for(const effect of effects)effect();
    return {tree,all:nodes(tree),find:id=>nodes(tree).find(n=>n.props?.testID===id)};
  }
  return {render,scrolls,get opened(){return opened;},reset(){slots=[];dependencies=[];}};
}
let passed=0;const check=(name,fn)=>{fn();passed++;console.log('PASS '+name);};
for(const rtl of [false,true])for(const reduced of [false,true])for(const width of [288,366,734])check(`six photos: rtl=${rtl} reduced=${reduced} width=${width}`,()=>{
  const h=harness(rtl,reduced);let r=h.render();r.tree.props.onLayout({nativeEvent:{layout:{width}}});r=h.render();
  const scroll=r.all.find(n=>n.type==='ScrollView');assert.equal(scroll.props.pagingEnabled,true);assert.equal(scroll.props.style.direction,'ltr');
  assert.equal(h.scrolls.at(-1).x,(rtl?5:0)*width);
  for(let index=0;index<6;index++) {
    r=h.render();assert.equal(r.find('post-media-count-test').props.accessibilityLabel,`Photo ${index+1} of 6`);
    const next=r.find('post-media-next-test'),previous=r.find('post-media-previous-test');
    assert.equal(next.props.disabled,index===5);assert.equal(previous.props.disabled,index===0);
    for(const b of [next,previous]){assert.equal(b.props.style[0].width,44);assert.equal(b.props.style[0].height,44);}
    const pages=r.all.filter(n=>n.type==='TouchableOpacity'&&n.props.accessibilityElementsHidden!==undefined);
    assert.equal(pages.length,6);assert.equal(pages.filter(p=>p.props.accessible).length,1);
    assert.equal(pages.find(p=>p.props.accessible).props.children[0].props.uri,`image-${index}`);
    if(index<5){next.props.onPress();assert.equal(h.scrolls.at(-1).x,(rtl?4-index:index+1)*width);assert.equal(h.scrolls.at(-1).animated,!reduced);}
  }
  r.all.find(n=>n.type==='ScrollView').props.onScroll({nativeEvent:{contentOffset:{x:(rtl?3:2)*width}}});r=h.render();
  assert.equal(r.find('post-media-count-test').props.accessibilityLabel,'Photo 3 of 6');
  r.find('post-media-open-test').props.onPress();assert.equal(h.opened,1);
  r.tree.props.onLayout({nativeEvent:{layout:{width:400}}});r=h.render();assert.equal(h.scrolls.at(-1).x,(rtl?3:2)*400);
});
check('single-image posts have no navigation chrome and still open details',()=>{
  const h=harness(false,false);let r=h.render(1);r.tree.props.onLayout({nativeEvent:{layout:{width:320}}});r=h.render(1);
  assert.equal(r.find('post-media-count-test'),undefined);assert.equal(r.find('post-media-next-test'),undefined);
  assert.equal(r.all.find(n=>n.type==='ScrollView').props.scrollEnabled,false);r.find('post-media-open-test').props.onPress();assert.equal(h.opened,1);
});
check('one failed image does not fail another photo component',()=>{
  const h=harness(false,false);let r=h.render();r.tree.props.onLayout({nativeEvent:{layout:{width:320}}});r=h.render();
  const photo=r.find('post-media-open-test').props.children[0];h.reset();r=h.render(6,photo.type,{uri:'broken'});assert.equal(r.tree.type,'Image');r.tree.props.onError();
  r=h.render(6,photo.type,{uri:'broken'});assert.equal(r.tree.type,'View');h.reset();r=h.render(6,photo.type,{uri:'good'});assert.equal(r.tree.type,'Image');
});
check('feed, detail and new local posts carry the complete array into the card',()=>{
  for(const file of ['app/(tabs)/(feed)/index.tsx','app/post-detail.tsx'])assert.match(fs.readFileSync(path.join(root,'rork-2026-main/expo',file),'utf8'),/mediaUrls: post\.mediaUrls/);
  assert.match(fs.readFileSync(path.join(root,'rork-2026-main/expo/app/create-post.tsx'),'utf8'),/mediaUrls: \[\.\.\.mediaAttachments\]/);
  assert.match(fs.readFileSync(path.join(root,'rork-2026-main/expo/app/create-post.tsx'),'utf8'),/imageReader\.preserve\(localPost\.mediaUrls \?\? \[\]\)/);
  const card=fs.readFileSync(path.join(root,'rork-2026-main/expo/components/PostCard.tsx'),'utf8');assert.match(card,/<PostMediaGallery key=\{JSON\.stringify\(\[post\.id, mediaUrls\]\)\}/);assert.match(card,/post\.media \? \[post\.media\] : \[\]/);
});
check('Sorani media descriptions translate the post label before appending the photo count, including empty captions',()=>{
  const {loadSource}=require('./lib/isolated-source-test.cjs'),base='rork-2026-main/expo/lib/i18n/';
  const manual=loadSource(base+'soraniManual.ts'),legacy=loadSource(base+'soraniLegacy.generated.ts');
  const dynamic=loadSource(base+'soraniDynamic.ts',{imports:{'./soraniManual':manual,'./soraniLegacy.generated':legacy}});
  const actual=loadSource(base+'index.ts',{imports:{
    '@/lib/i18n/soraniManual':manual,'@/lib/i18n/soraniLegacy.generated':legacy,'@/lib/i18n/soraniDynamic':dynamic,
    '@/lib/i18n/formatters':{},'./appLanguagePacks':{appLanguagePacks:{lookup:()=>undefined}},
  }}).translate;
  const t=(s,p)=>actual(s,p,'ckb');
  for(const caption of ['',': Neutral member text']){
    const label="Open media for Tester's post"+caption,props={postId:'test',mediaUrls:['one','two'],accessibilityLabel:label,onOpen:()=>{}};
    const h=harness(true,false,t);let r=h.render(2,undefined,props);r.tree.props.onLayout({nativeEvent:{layout:{width:320}}});r=h.render(2,undefined,props);
    const result=r.find('post-media-open-test').props.accessibilityLabel;
    assert.equal(result,t(label)+'. '+t('Photo {{current}} of {{total}}',{current:1,total:2}));
    assert(!result.includes("'s post"));assert(!result.includes('Open media'));assert(!result.includes('Photo '));
    if(caption)assert(result.includes('Neutral member text'));
  }
});
console.log(JSON.stringify({passed,failed:0,scope:'actual component handlers, render trees and styles in isolated hooks; not native gesture acceptance'}));
