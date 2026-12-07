const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');
const app = path.join(root, 'rork-2026-main/expo');
const output = path.join(root, 'tmp/h07-premium-catalog-ui');
const mode = process.argv[2];
if (!['build', 'serve'].includes(mode)) throw new Error('Use build or serve. This fixture never connects to a backend.');

const mocks = {
  './appLanguagePacks': `export const appLanguagePacks={lookup:()=>undefined};`,
  '@/contexts/ThemeContext': `import {KurdLoveLight} from '@/constants/colors'; export const useTheme=()=>({colors:KurdLoveLight});`,
  '@/contexts/LanguageContext': `import {translate} from '@/lib/i18n'; const language=new URLSearchParams(location.search).get('language')==='ckb'?'ckb':'en'; export const useLanguage=()=>({language,isRTL:language==='ckb',fontsReady:true,t:text=>translate(text,undefined,language)});`,
  '@/contexts/MotionPreferenceContext': `export const useReducedMotion=()=>true;`,
  '@/contexts/MobileLayoutContext': `export const useMobileLayout=()=>({bottomNavHeight:0});`,
  '@/contexts/AppDataContext': `export const useAppData=()=>({currentUser:{id:'fixture-member'},usingLiveData:true,isCurrentUserLoading:false,isCurrentUserError:false});`,
  '@/components/AppBottomNav': `export default ()=>null;`,
  '@/components/AppBrandBadge': `import React from 'react'; import {Text} from 'react-native'; export default ()=> <Text>KurdLove</Text>;`,
  '@/components/LiveCurrentUserState': `export default ()=>null;`,
  'expo-router': `export const Stack={Screen:()=>null};`,
  'expo-linear-gradient': `import React from 'react'; import {View} from 'react-native'; export const LinearGradient=({children,style,colors})=><View style={[style,{backgroundColor:colors[0]}]}>{children}</View>;`,
  '@/lib/api/userIds': `export const toLiveUserId=id=>id;`,
  '@/lib/api/queryKeys': `export const queryKeys={membership:{current:id=>['membership',id],plans:['plans'],storeProducts:id=>['products',id],receipts:id=>['receipts',id]}};`,
  '@/lib/payments/config': `export const hasConfiguredPaymentProvider=()=>new URLSearchParams(location.search).get('state')!=='unavailable'; export const hasConfiguredRestoreProvider=()=>true;`,
  '@/lib/payments/nativePurchases': `export const fetchNativeMembershipProducts=()=>[]; export const isNativePurchaseCancelled=error=>error?.userCancelled===true;`,
  '@/lib/api/membership': `
    export const fetchLiveMembership=()=>null,fetchLiveMembershipPlans=()=>[],fetchLivePaymentReceipts=()=>[];
    export async function checkoutLiveMembership(product,userId){
      document.getElementById('fixture-result').textContent=JSON.stringify({product,userId});
      return {userId,plan:'premium',status:'active'};
    }
    export async function restoreLiveMembership(userId){return {userId,plan:'gold',status:'restored'};}
  `,
  '@tanstack/react-query': `
    import {useState} from 'react';
    const state=new URLSearchParams(location.search).get('state')||'ready';
    const products=['monthly','annual'].map(billingPeriod=>({plan:'premium',billingPeriod,productId:'fixture-'+billingPeriod,
      packageId:'package-'+billingPeriod,offeringId:'fixture',priceLabel:billingPeriod==='monthly'?'99,00 kr':'999,00 kr',
      priceAmount:billingPeriod==='monthly'?99:999,currencyCode:'NOK'}));
    const data={
      membership:{userId:'fixture-member',plan:'free',status:'inactive'},
      plans:state==='empty'?[]:[{slug:'premium',name:'Premium',priceLabel:'DO NOT DISPLAY DATABASE PRICE',features:[],limits:{}},{slug:'gold',name:'Gold',features:[],limits:{}}],
      products:state==='missing'?products.slice(0,1):products, receipts:[],
    };
    export const useQuery=({queryKey,enabled})=>({data:enabled===false?undefined:data[queryKey[0]],isLoading:state==='loading'&&queryKey[0]==='products',isError:state==='error'&&queryKey[0]==='products'});
    export const useQueryClient=()=>({setQueryData(key,value){data[key[0]]=value;},invalidateQueries(){}});
    export function useMutation(options){
      const [isPending,setPending]=useState(false);
      return {isPending,mutate:async variables=>{setPending(true);try{const value=await options.mutationFn(variables);options.onSuccess?.(value,variables);}catch(error){options.onError?.(error,variables);}finally{setPending(false);}}};
    }
  `,
};

async function build() {
  fs.mkdirSync(output, { recursive: true });
  await esbuild.build({
    stdin: { contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; import {View} from 'react-native';
      import Premium from '@/app/premium'; import rudaw from '@/assets/fonts/Rudaw-Regular.ttf'; import bold from '@/assets/fonts/NotoSansArabic-Bold.ttf';
      const rtl=new URLSearchParams(location.search).get('language')==='ckb';
      const style=document.createElement('style'); style.textContent='@font-face{font-family:RudawRegular;src:url('+rudaw+')}@font-face{font-family:SoraniBold;src:url('+bold+')}'; document.head.append(style);
      document.documentElement.lang=rtl?'ckb':'en'; document.documentElement.dir=rtl?'rtl':'ltr';
      createRoot(document.getElementById('root')).render(<View dir={rtl?'rtl':'ltr'} style={{height:'100%',width:'100%'}}><Premium/></View>);`,
      resolveDir: app, sourcefile: 'premium-catalog-fixture.tsx', loader: 'tsx' },
    outfile: path.join(output, 'fixture.js'), bundle: true, platform: 'browser', format: 'iife',
    define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false' },
    loader: { '.ttf': 'dataurl' }, logLevel: 'warning',
    plugins: [{ name: 'isolated-premium-ui', setup(build) {
      build.onResolve({ filter: /.*/ }, args => {
        if (Object.hasOwn(mocks, args.path)) return { path: args.path, namespace: 'fixture' };
        if (args.path === 'react-native') return { path: require.resolve('react-native-web', { paths: [app] }) };
        if (args.path === 'lucide-react-native') return { path: require.resolve('lucide-react', { paths: [path.join(root,'apps/web')] }) };
        if (/^react(?:\/|$)|^react-dom(?:\/|$)/.test(args.path)) return { path: require.resolve(args.path, { paths: [app] }) };
        if (args.path.startsWith('@/')) {
          const base = path.join(app, args.path.slice(2));
          const resolved = [base, base+'.ts', base+'.tsx', path.join(base,'index.ts')].find(file => fs.existsSync(file) && fs.statSync(file).isFile());
          if (!resolved) throw new Error('Unresolved local fixture import: '+args.path);
          return { path: resolved };
        }
      });
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: mocks[args.path], loader: 'tsx', resolveDir: app }));
    } }],
  });
  fs.writeFileSync(path.join(output, 'index.html'), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>H07 local UI fixture</title><style>html,body{height:100%;margin:0}body{font-family:Arial,sans-serif}#root{height:calc(100% - 28px);max-width:430px;margin:auto}aside{height:28px;font-size:11px;display:flex;align-items:center;justify-content:center;background:#f0f0f0}#fixture-result:empty{display:none}#fixture-result{position:fixed;inset:auto 0 0;background:white;overflow-wrap:anywhere;font-size:11px;z-index:99}</style></head><body><aside>LOCAL FIXTURE: synthetic prices, no purchase or network</aside><div id="root"></div><output id="fixture-result"></output><script src="/fixture.js"></script></body></html>`);
  console.log(JSON.stringify({ output, source: 'rork-2026-main/expo/app/premium.tsx', network: 'disabled', prices: 'synthetic', nativeStoreTest: false }));
}

if (mode === 'build') build().catch(error => { console.error(error); process.exitCode = 1; });
else {
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
    const filename = pathname === '/fixture.js' ? 'fixture.js' : pathname === '/' ? 'index.html' : null;
    if (!filename) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'Content-Type': filename.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8',
      'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'; frame-ancestors 'none'" });
    fs.createReadStream(path.join(output, filename)).pipe(response);
  });
  server.listen(0, '127.0.0.1', () => console.log(JSON.stringify({ url: `http://127.0.0.1:${server.address().port}`, pid: process.pid, fixtureOnly: true })));
}
