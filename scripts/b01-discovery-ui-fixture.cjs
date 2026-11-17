const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const esbuild = require('esbuild');
const root = path.resolve(__dirname, '..');
const app = path.join(root, 'rork-2026-main/expo');
const output = path.join(root, 'tmp/b01-discovery-ui');
const mode = process.argv[2];
if (!['build', 'serve'].includes(mode)) throw Error('Use build or serve; isolated fixture only.');
const mocks = {
  './appLanguagePacks': `export const appLanguagePacks={lookup:()=>undefined};`,
  '@/contexts/ThemeContext': `import {KurdLoveLight,MidnightRose} from '@/constants/colors'; export const useTheme=()=>({colors:new URLSearchParams(location.search).get('theme')==='dark'?MidnightRose:KurdLoveLight});`,
  '@/contexts/LanguageContext': `import {translate} from '@/lib/i18n'; const language=new URLSearchParams(location.search).get('language')==='ckb'?'ckb':'en'; export const useLanguage=()=>({language,isRTL:language==='ckb',fontsReady:true,t:(text,params)=>translate(text,params,language)});`,
  '@/contexts/MobileLayoutContext': `export const useMobileLayout=()=>({bottomNavHeight:0});`,
  '@/contexts/AppAccessContext': `export const useAppAccess=()=>({authUserId:'00000000-0000-4000-8000-000000000001',dataSourceMode:'live',hasLiveAuthSession:true});`,
  '@/contexts/AppDataContext': `export const useAppData=()=>({currentUser:{id:'00000000-0000-4000-8000-000000000001',gender:'female',location:'Oslo, Norway'},usingLiveData:true,isCurrentUserLoading:false,isCurrentUserError:false});`,
  '@/components/AppBottomNav': `export default ()=>null;`,
  '@/components/AppBrandBadge': `import React from 'react'; import {Text} from 'react-native'; export default ()=> <Text>KurdLove</Text>;`,
  '@/components/LiveCurrentUserState': `export default ()=>null;`,
  'expo-router': `
    import React,{useEffect} from 'react'; import {View,Text} from 'react-native';
    export const router={replace:route=>{document.getElementById('result').textContent=JSON.stringify(route)},push:route=>{document.getElementById('result').textContent=JSON.stringify(route)}};
    export const useFocusEffect=callback=>useEffect(callback,[callback]);
    export const Stack={Screen:({options})=><View style={{padding:12,flexDirection:'row',alignItems:'center',justifyContent:'space-between',...options.headerStyle}}>
      {options.headerLeft?.()}<Text style={{fontSize:17,fontWeight:'600',color:options.headerTintColor}}>{options.title}</Text>{options.headerRight?.()}</View>};
  `,
  '@/components/HeaderBackButton': `import React from 'react';import {Text} from 'react-native';export default ()=> <Text>‹</Text>;`,
  '@/lib/api/profileOptions': `export const fetchLiveProfileOptionGroups=async()=>[];export const profileOptionsForGroup=(groups,slug,fallback)=>fallback;`,
  '@/lib/api/settings': `
    const defaults={userId:'00000000-0000-4000-8000-000000000001',ageRange:'24-34',distance:'80 km',genderPreference:'Men',intent:'Any',region:'All',withPhotosOnly:true,
      privacyPreferences:{retainedFixtureSetting:true,discoveryFilters:{language:'Norwegian',dialect:'Sorani',education:"Master's degree",smoking:'never'}}};
    export const fetchLiveUserPreferences=async()=>({...defaults,...JSON.parse(sessionStorage.getItem('fixture.preferences')||'{}')});
    export const updateLiveUserPreferences=async updates=>{
      if(new URLSearchParams(location.search).get('state')==='save-error')throw Error('Fixture failure');
      const next={...defaults,...updates,privacyPreferences:{...defaults.privacyPreferences,...updates.privacyPreferences}};
      sessionStorage.setItem('fixture.preferences',JSON.stringify(next));return next;
    };
  `,
  '@/lib/settings/localPreferences': `export const fetchLocalUserPreferences=()=>{throw Error('Unexpected local path')};export const updateLocalUserPreferences=fetchLocalUserPreferences;`,
  '@/lib/api/incomingLikes': `
    export const fetchIncomingLikes=async(userId,cursor)=>{
      const state=new URLSearchParams(location.search).get('state');
      if(state==='error')throw Error('Fixture unavailable');
      if(state==='loading')return new Promise(()=>{});
      return {items:state==='empty'?[]:(cursor?[3]:[1,2]).map(n=>({
        profileId:'00000000-0000-4000-8000-'+String(n+1).padStart(12,'0'),
        name:n===1?'Test profile A':'Test profile '+n,age:25+n,verified:n===1,action:n===2?'superlike':'like',
        createdAt:'2026-10-20T10:00:00Z',avatar:''})),nextCursor:cursor||state==='empty'?null:{createdAt:'2026-10-20T10:00:00Z',profileId:'00000000-0000-4000-8000-000000000003'}};
    };
  `,
  'expo-image': `import React from 'react';export const Image=({source,style})=><img src={source.uri} style={style}/>;`,
};
async function build() {
  fs.mkdirSync(output, { recursive: true });
  await esbuild.build({
    stdin: { contents: `
      import React from 'react';import {createRoot} from 'react-dom/client';import {View} from 'react-native';
      import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
      import Filters from '@/app/swipe-filters';import Likes from '@/app/incoming-likes';
      import rudaw from '@/assets/fonts/Rudaw-Regular.ttf';import bold from '@/assets/fonts/NotoSansArabic-Bold.ttf';
      const params=new URLSearchParams(location.search),rtl=params.get('language')==='ckb',width=Number(params.get('width'))||390;
      const style=document.createElement('style');style.textContent='@font-face{font-family:RudawRegular;src:url('+rudaw+')}@font-face{font-family:SoraniBold;src:url('+bold+')}';document.head.append(style);
      document.documentElement.lang=rtl?'ckb':'en';document.documentElement.dir=rtl?'rtl':'ltr';
      const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
      createRoot(document.getElementById('root')).render(<QueryClientProvider client={client}>
        <View dir={rtl?'rtl':'ltr'} style={{height:844,width,maxWidth:'100%',marginHorizontal:'auto'}}>{params.get('screen')==='likes'?<Likes/>:<Filters/>}</View>
      </QueryClientProvider>);`,
      resolveDir: app, sourcefile: 'discovery-fixture.tsx', loader: 'tsx' },
    outfile: path.join(output, 'fixture.js'), bundle: true, platform: 'browser', format: 'iife',
    define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false' }, loader: { '.ttf': 'dataurl' }, logLevel: 'warning',
    plugins: [{ name: 'isolated-discovery-ui', setup(build) {
      build.onResolve({ filter: /.*/ }, args => {
        if (Object.hasOwn(mocks, args.path)) return { path: args.path, namespace: 'fixture' };
        if (args.path === 'react-native') return { path: require.resolve('react-native-web', { paths: [app] }) };
        if (args.path === 'lucide-react-native') return { path: require.resolve('lucide-react', { paths: [path.join(root, 'apps/web')] }) };
        if (/^react(?:\/|$)|^react-dom(?:\/|$)|^@tanstack\/react-query$/.test(args.path)) return { path: require.resolve(args.path, { paths: [app] }) };
        if (args.path.startsWith('@/')) {
          const base = path.join(app, args.path.slice(2));
          const file = [base, base + '.ts', base + '.tsx', path.join(base, 'index.ts')].find(file => fs.existsSync(file) && fs.statSync(file).isFile());
          if (!file) throw Error('Unresolved import ' + args.path);
          return { path: file };
        }
      });
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: mocks[args.path], loader: 'tsx', resolveDir: app }));
    } }],
  });
  fs.writeFileSync(path.join(output, 'index.html'), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>B01 local discovery fixture</title><style>html,body{margin:0;font-family:Arial,sans-serif;background:#ddd}#root{min-height:844px}aside{font-size:12px;text-align:center;padding:8px}#result{display:block;overflow-wrap:anywhere}</style></head><body><aside>LOCAL FIXTURE ONLY. No real profiles or backend connection.</aside><div id="root"></div><output id="result"></output><script src="/fixture.js"></script></body></html>`);
  console.log(JSON.stringify({ output, backend: false }));
}
if (mode === 'build') build().catch(error => { console.error(error); process.exitCode = 1; });
else {
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    const name = pathname === '/' ? 'index.html' : pathname === '/fixture.js' ? 'fixture.js' : null;
    if (!name) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': name.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'; frame-ancestors 'none'" });
    fs.createReadStream(path.join(output, name)).pipe(res);
  });
  server.listen(0, '127.0.0.1', () => console.log(JSON.stringify({ url: `http://127.0.0.1:${server.address().port}`, pid: process.pid })));
}
