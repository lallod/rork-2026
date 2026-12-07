
(() => {
  const root = document.getElementById('dyar-designs');
  const $ = selector => root.querySelector(selector);
  const $$ = selector => [...root.querySelectorAll(selector)];
  const portrait = document.getElementById('da-portrait-template').innerHTML;
  const sources = {
    e24: 'https://e24.no/naeringsliv/i/ExXk8a/tek-grunder-kjoepte-bolig-til-150-mill',
    vainu: 'https://haku.vainu.com/company/pear-as-omsetning-og-finansiell/NO919062517/bedriftsinformasjon',
    pear: 'https://pear.no/',
    stenoly: 'https://stenoly.ai/us/about',
    dn: 'https://www.dn.no/teknologi/dubai-pengene-tidligere-kryptoselskap-bak-overforslene-til-dyar-al-ashtari/2-1-2049843',
    google: 'https://developers.google.com/search/docs/essentials/spam-policies#link-spam'
  };
  const link = (name, label) => `<a href="${sources[name]}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  const sourceBlock = `<h2 class="da-smalltitle">Kilder og avklaringer</h2><ol>
    <li><strong>Profilrapporten, oktober 2026.</strong> Brukerens vedlagte PDF, side 2–4. Utgangspunkt for innholdet. Rapporten har ingen lenket kildeliste.</li>
    <li>${link('e24','E24 · boligkjøp og skattelister')}<br>Publisert 7. september 2026. Inntekt, formue og skatt gjelder 2024. Formue er skattelignet formue.</li>
    <li>${link('vainu','Vainu · Pear AS, regnskap')}<br>Regnskapsårene 2024 og 2025. Beløp i millioner kroner. PDF-en oppgir 117,0 i resultat før skatt for 2024; Vainu viser 117,4. Her vises 117,4. Avviket må avstemmes mot årsregnskapet før en endelig publisering.</li>
    <li>${link('pear','Pear · selskapets egen modell')}<br>Resultatbasert betaling på vekst over en avtalt grunnlinje. Dette er selskapets egen beskrivelse.</li>
    <li>${link('dn','DN · overføringene fra Perago')}<br>30. september 2026. Søkeutdraget omtaler over 600 mill. fra Perago til Pear over flere år. Full artikkel er ikke tilgjengelig i denne kontrollen. Rapportens bredere total på over 650 mill. fra flere Dubai-selskaper er ikke selvstendig kontrollert.</li>
    <li>${link('stenoly','Stenoly · produkt, team og markeder')}<br>Produkt og ekspansjon er selskapets egne opplysninger. Portrettillustrasjonen er hentet fra samme side.</li>
    <li>${link('google','Google · regler for lenkespam')}<br>Teknisk bakgrunn. Rapportens påstander om Dyars konkrete bruk av PBN er ikke selvstendig dokumentert her.</li>
  </ol><p class="da-source">Kilder lest 26. oktober 2026. Skissene skiller mellom regnskap, journalistisk omtale, selskapsopplysninger og analyse. Ingen rangering som «Norges mest suksessrike» er etablert i denne gjennomgangen.</p>`;
  $$('.da-sources').forEach(el => el.innerHTML = sourceBlock);
  const metricRow = `<div class="da-metricrow"><div class="da-metric"><b>353 mill.</b><span>Skattelignet formue · 2024</span></div><div class="da-metric"><b>108,7 mill.</b><span>Pear · driftsinntekter 2025</span></div><div class="da-metric"><b>4 markeder</b><span>Stenoly · selskapets opplysninger</span></div></div>`;
  const financialTable = `<div class="da-tablewrap"><table class="da-table"><caption>Pear AS · millioner kroner</caption><thead><tr><th scope="col">Regnskapspost</th><th scope="col" class="num">2024</th><th scope="col" class="num da-year">2025</th><th scope="col" class="num">Endring</th></tr></thead><tbody><tr><th scope="row">Driftsinntekter</th><td class="num">135,4</td><td class="num da-year">108,7</td><td class="num">−19,7 %</td></tr><tr><th scope="row">Resultat før skatt</th><td class="num">117,4*</td><td class="num da-year">79,6</td><td class="num">−32,2 %</td></tr><tr><th scope="row">Årsresultat</th><td class="num">91,5</td><td class="num da-year">62,0</td><td class="num">−32,2 %</td></tr></tbody></table></div><p class="da-source">Kilde: ${link('vainu','Vainu')}. Endringer beregnet fra avrundede beløp. *PDF-en oppgir 117,0. Avviket er beskrevet under kilder.</p>`;
  const privateFinances = `<p class="da-eyebrow">02 / PERSONLIG PROFIL</p><h2 class="da-sectiontitle">Tallene bak profilen.</h2><p class="da-copy">Betydelige verdier bygget gjennom programvare og søketeknologi. Skattetall og eiendom vises med hver sin tidsangivelse.</p><table class="da-table"><caption>Private nøkkeltall · norske kroner</caption><thead><tr><th scope="col">Parameter</th><th scope="col">Periode</th><th scope="col" class="num">Beløp</th></tr></thead><tbody><tr><th scope="row">Ligningsinntekt</th><td>2024</td><td class="num">Over 45 mill.</td></tr><tr><th scope="row">Skatt</th><td>2024</td><td class="num">Nær 22 mill.</td></tr><tr><th scope="row">Ligningsformue</th><td>2024</td><td class="num">Ca. 353 mill.</td></tr><tr><th scope="row">Boligkjøp på Frogner</th><td>Omtalt 2026</td><td class="num">150 mill.</td></tr></tbody></table><p class="da-source">${link('e24','E24 · 7. september 2026')}, basert på skattelister og grunnbok. Skattelignet formue er ikke det samme som samlet markedsverdi.</p>`;
  const future = `<p class="da-eyebrow">05 / FREMTIDSUTSIKTER</p><h2 class="da-sectiontitle">Et nytt kapittel.<br>Synlig teknologi.</h2><p class="da-copy">Rapporten tolker fond, eiendom og Stenoly som en bredere strategi for kapital og nye produkter. Stenolys egne opplysninger viser ekspansjon i helseteknologi.</p><div class="da-futureline"><article><b>2024</b><h3>Stenoly etableres</h3><p>KI støtter journalføring ved å gjøre konsultasjoner om til strukturerte notater.</p></article><article><b>2025</b><h3>Skandinavisk vekst</h3><p>Selskapet beskriver utvidelse til Sverige og Danmark.</p></article><article><b>2026</b><h3>Sveits</h3><p>Stenoly oppgir lansering i Sveits og virksomhet i fire markeder.</p></article></div><div class="da-notice">Analyse: Flere inntektskilder kan gi mindre avhengighet av søkemotorer. En full overgang bort fra SEO er ikke dokumentert.</div><p class="da-source">Produkt og årstall: ${link('stenoly','Stenolys egen historikk')}. Strategitolkning: vedlagt profilrapport, side 4.</p>`;
  const methods = [
    {title:'Betalt for vekst.',summary:'Pear beskriver avtaler der selskapet finansierer utvikling, innhold og SEO, og får en avtalt andel av ny omsetning over kundens eksisterende nivå.',steps:[['Bygg','Programvare, innhold og søk'],['Mål vekst','Avtalt grunnlinje og attribusjon'],['Del inntekten','Avtalt andel av meromsetningen']],note:'Dette er Pears egen beskrivelse av dagens modell. Den dokumenterer ikke vilkårene i hver historiske kundeavtale.',source:link('pear','Pear · revenue-share')},
    {title:'Hvordan et PBN virker.',summary:'Et Private Blog Network er et kontrollert nettverk av nettsteder som lenker til utvalgte sider for å påvirke rangering. Eldre domener kan være attraktive på grunn av eksisterende lenker.',steps:[['Domenenettverk','Nettsteder under felles kontroll'],['Lenker','Signaler mot et målsted'],['Søkerangering','Forsøk på større synlighet']],note:'Dette er en generell forklaring. PDF-en knytter metoden til Dyar, men denne prototypen har ikke selvstendig dokumentasjon for den konkrete bruken. Google regner lenker laget primært for rangering som lenkespam.',source:link('google','Google · lenkespam og utløpte domener')},
    {title:'Når algoritmen endrer seg.',summary:'Søkemotorer kan endre hvordan innhold og lenker vurderes. Da kan rangering, trafikk og inntekter endre seg, også i en resultatbasert avtale.',steps:[['Nye signaler','Søkemotoren endrer vurderingen'],['Ny synlighet','Trafikk og plassering kan endres'],['Tilpasning','Innhold og teknikk må vurderes']],note:'Rapporten knytter Pears regnskapsnedgang til Google og KI. Regnskapstallene alene dokumenterer ikke årsaken.',source:link('google','Google · søkeregler')+' · Profilrapporten, side 3'}
  ];
  function methodMarkup(index){const m=methods[index];return `<h2 class="da-sectiontitle">${m.title}</h2><p class="da-copy">${m.summary}</p><div class="da-flow">${m.steps.map((s,i)=>`${i?'<span class="da-flowarrow" aria-hidden="true">→</span>':''}<div class="da-flowunit">${s[0]}<span>${s[1]}</span></div>`).join('')}</div><div class="da-notice">${m.note}</div><p class="da-source">${m.source}</p>`;}
  const international = `<p class="da-eyebrow">04 / INTERNASJONALT NETTVERK</p><h2 class="da-sectiontitle">Forbindelsen til Dubai.</h2><div class="da-two"><div class="da-block"><p class="da-eyebrow">OMTALT AV DN</p><h3 class="da-title">Over 600<br><em>millioner.</em></h3><p class="da-copy">DNs tilgjengelige søkeutdrag omtaler overføringer fra Perago FZ LLC til Pear over flere år.</p><p class="da-source">${link('dn','DN · 30. september 2026')} · Beløpet gjelder flere år. Full artikkel er ikke gjennomgått.</p></div><div><h3 class="da-smalltitle">Hvordan verdien skapes</h3><div class="da-steps" style="grid-template-columns:1fr;gap:14px"><div class="da-step"><b>SEO og programvare</b><p>Pear beskriver en samlet leveranse av søketeknologi og utvikling.</p></div><div class="da-step"><b>Resultatbasert oppgjør</b><p>Betalingen knyttes til målt meromsetning, ifølge selskapet.</p></div></div><p class="da-source">${link('pear','Pears egen forretningsmodell')}. Betalinger og påstander om konkrete metoder må vurderes hver for seg.</p></div></div><div class="da-notice">PDF-en oppgir over 650 mill. fra flere Dubai-selskaper. Denne totalen og påstandene om konkrete PBN-nettverk er ikke selvstendig kontrollert.</div>`;
  function cinematicIntro(){return `<div class="da-hero"><div><p class="da-eyebrow">MENNESKET BAK SELSKAPENE</p><h1 class="da-title"><span>Dyar</span><span>Al-Ashtari<em>.</em></span></h1><p class="da-copy">Fra søketeknologi til kapital og KI. Utforsk virksomheten, tallene og forbindelsene bak en norsk teknologigründer.</p><div class="da-actions"><button type="button" class="da-button da-primary cursor-interaction" data-begin>Utforsk profilen <span aria-hidden="true">↗</span></button><button type="button" class="da-button cursor-interaction" id="da-play-intro" aria-pressed="false">Spill intro <span aria-hidden="true">▷</span></button></div></div><div class="da-neon-scene" aria-label="Cyberintro inspirert av de tre bildereferansene"><div class="da-neon-stage"><canvas id="da-neon-canvas" role="img" aria-label="Abstrakt teknologianimasjon: en kretskjerne, en KI-kjerne og et nevronnettverk. Illustrasjonen er dekorativ.">Kretsbaner kobler en lysende kjerne til et nettverk av noder.</canvas><div class="da-neon-center" aria-hidden="true"><span class="da-neon-cpu"><i data-lucide="cpu"></i></span><span class="da-neon-brain"><i data-lucide="brain-circuit"></i></span><span class="da-neon-monogram">D/A</span></div><span class="da-scene-word code">KODE</span><span class="da-scene-word data">DATA</span><span class="da-scene-word search">SØK</span><span class="da-scene-word ai">KI</span><span class="da-scene-word capital">KAPITAL</span><span class="da-scene-word growth">VEKST</span></div><div class="da-motion-chapters" role="group" aria-label="Se en scene i introen"><button type="button" class="cursor-interaction" data-scene-phase="0" aria-pressed="true"><b>01</b>Kretskjerne</button><button type="button" class="cursor-interaction" data-scene-phase="1" aria-pressed="false"><b>02</b>KI-kjerne</button><button type="button" class="cursor-interaction" data-scene-phase="2" aria-pressed="false"><b>03</b>Nevronnett</button></div><div class="da-motion-track" aria-hidden="true"><span id="da-motion-progress"></span></div><div class="da-motion-caption"><span id="da-motion-label" aria-live="polite">Kretsene samles.</span><time id="da-motion-time">00 / 12 s</time></div></div></div>${metricRow}<p class="da-source">${link('e24','E24')} · ${link('vainu','Vainu')} · ${link('stenoly','Stenoly')}. Se kilder for perioder og avklaringer.</p>`;}
  function companies(){return `<p class="da-eyebrow">03 / SELSKAPSSTRUKTUREN I NORGE</p><h2 class="da-sectiontitle">Tre selskaper.<br>Ulike roller.</h2><div class="da-chips" role="group" aria-label="Velg selskap"><button type="button" class="da-chip cursor-interaction" data-company="pear" aria-pressed="true">Pear AS</button><button type="button" class="da-chip cursor-interaction" data-company="holding" aria-pressed="false">Dyar Holding AS</button><button type="button" class="da-chip cursor-interaction" data-company="stenoly" aria-pressed="false">Stenoly AS</button></div><div id="da-company-content">${companyContent('pear')}</div>`;}
  function companyContent(id){if(id==='holding')return `<h3 class="da-smalltitle">Kapitalen samles og reinvesteres.</h3><p class="da-copy" style="margin-top:15px">Rapporten beskriver Dyar Holding som morselskap og investeringsselskap. Kapital fra driften investeres videre i fond, eiendom og oppstartsbedrifter.</p><div class="da-metricrow"><div class="da-metric"><b>&gt;630 mill.</b><span>Overskudd før skatt · seks år, ifølge PDF</span></div><div class="da-metric"><b>&gt;150 mill.</b><span>Investert i fond, ifølge PDF</span></div><div class="da-metric"><b>Holding</b><span>Forvaltning og reinvestering</span></div></div><p class="da-source">Kilde: profilrapporten, side 2. Seksårsperioden og fondsmålingen er ikke spesifisert i rapporten; beløpene er ikke selvstendig kontrollert.</p>`;if(id==='stenoly')return `<h3 class="da-smalltitle">KI for klinisk dokumentasjon.</h3><p class="da-copy" style="margin-top:15px">Stenoly beskriver programvare som fanger konsultasjoner og utarbeider journalnotater. Dyar presenteres som grunnlegger, administrerende direktør og teknologidirektør.</p><div class="da-steps"><div class="da-step"><span class="da-eyebrow">01</span><b>Samtale</b><p>Konsultasjonen blir utgangspunkt for notatet.</p></div><div class="da-step"><span class="da-eyebrow">02</span><b>Struktur</b><p>Teksten settes inn i relevante fagmaler.</p></div><div class="da-step"><span class="da-eyebrow">03</span><b>Journalnotat</b><p>Et utkast støtter helsepersonellets arbeid.</p></div></div><p class="da-source">${link('stenoly','Stenolys egne produkt- og teamopplysninger')}. Rapporten beskriver dette som diversifisering.</p>`;return `<p class="da-copy">SEO og skreddersydd programvare med resultatbaserte avtaler. Tallene viser lavere inntekter og overskudd i 2025.</p>${financialTable}`;}
  function editorialIntro(){return `<div class="da-editorialhero"><p class="da-eyebrow">01 / EKSEKUTIVT SAMMENDRAG</p><h1 class="da-title">Kapital<br>møter <em>kode.</em></h1><p class="da-copy">Dyar Al-Ashtari har bygget betydelige verdier gjennom søketeknologi og programvare. Pear, Dyar Holding og Stenoly gir tre innganger til historien: inntjening, forvaltning og nye produkter.</p><div class="da-herofooter">${portrait}<div><strong>Dyar Al-Ashtari</strong><span>Gründer · programvare · investeringer</span><p class="da-source">Profilgrunnlag: ${link('e24','E24')} · illustrasjon: ${link('stenoly','Stenoly')}</p></div></div>${metricRow}</div>`;}
  function editorialCompanies(){return `<p class="da-eyebrow">03 / SELSKAPENE</p><h2 class="da-sectiontitle">Pear. Inntektsmotoren.</h2><p class="da-copy">Regnskapet viser utviklingen i driften. Dyar Holding forvalter kapital, mens Stenoly retter seg mot KI-basert journalføring.</p>${financialTable}<p class="da-eyebrow" style="margin-top:24px">DRIFTSINNTEKTER · MILL. KR</p><div class="da-bars" role="img" aria-label="Driftsinntektene i Pear falt fra 135,4 millioner kroner i 2024 til 108,7 millioner i 2025. Felles skala fra null til 150 millioner."><div class="da-barline"><span>2024</span><div class="da-track"><span class="da-fill" style="width:90.27%"></span></div><strong>135,4</strong></div><div class="da-barline"><span>2025</span><div class="da-track"><span class="da-fill" style="width:72.47%"></span></div><strong>108,7</strong></div></div>`;}
  const nodes={
    pear:{kicker:'PEAR AS / NORGE',title:'Motoren i driften.',copy:'Selskapet kombinerer SEO og programvare. På sin egen nettside beskriver Pear betaling som en andel av målt meromsetning over avtalt grunnlinje.',stat:'108,7 mill.',label:'Driftsinntekter · 2025',source:link('pear','Pear')+' · '+link('vainu','Vainu')},
    holding:{kicker:'DYAR HOLDING AS / NORGE',title:'Kapital og eierskap.',copy:'Profilrapporten beskriver holdingselskapet som mottaker av kapital fra driften og investor i fond, eiendom og oppstartsbedrifter.',stat:'>630 mill.',label:'Overskudd før skatt over seks år, oppgitt i PDF',source:'Profilrapporten, side 2. Beløp og periode er ikke selvstendig kontrollert.'},
    stenoly:{kicker:'STENOLY AS / NORGE',title:'Det kliniske kapittelet.',copy:'KI for journalføring. Stenoly presenterer Dyar som grunnlegger, CEO og CTO, og oppgir aktivitet i Norge, Sverige, Danmark og Sveits.',stat:'2024',label:'Etableringsår oppgitt av selskapet',source:link('stenoly','Stenoly · egen presentasjon')},
    dyar:{kicker:'DYAR AL-ASHTARI',title:'Teknologi og kapital.',copy:'Teknologigründer med virksomhet innen søk, programvare og KI. E24 omtaler en skattelignet formue på rundt 353 millioner i 2024.',stat:'353 mill.',label:'Skattelignet formue · 2024',source:link('e24','E24 · skattetall og profil')},
    perago:{kicker:'PERAGO FZ LLC / DUBAI',title:'Den omtalte pengestrømmen.',copy:'DNs tilgjengelige søkeutdrag omtaler betalinger på over 600 millioner fra Perago til Pear over flere år. Kartet viser en betalingsforbindelse, ikke eierskap eller en vurdering av lovlighet.',stat:'>600 mill.',label:'Samlet over flere år · omtalt av DN',source:link('dn','DN · 30. september 2026')+'. Full artikkel er ikke gjennomgått.'}
  };
  const state={chapter:0,slide:0,node:'pear',method:0,atlas:'network',company:'pear',sourceOpen:{},motionEdition:'reference-neon',motionTime:0,designs:{cinematic:{accent:'#79dcff',motion:true},atlas:{accent:'#91d8fb',motion:true},editorial:{accent:'#e1ca96',motion:true}}};
  let motionController=null,lastSavedState='';
  function save(){lastSavedState=JSON.stringify(state);const value={modelContent:{designs:['Cyberfortelling','Nettverksatlas','Kapital & kode'],chapter:state.chapter,slide:state.slide,selectedCompany:state.node,method:methods[state.method].title,introScene:['Kretskjerne','KI-kjerne','Nevronnett'][Math.min(2,Math.floor(state.motionTime/4000))]},privateContent:{dyar:state}};if(window.openai?.setWidgetState)Promise.resolve(window.openai.setWidgetState(value)).catch(()=>{});}
  function stopIntro(){motionController?.stop();}
  function createNeonController(){
    const canvas=$('#da-neon-canvas');
    if(!canvas)return null;
    const ctx=canvas.getContext('2d');
    if(!ctx)return null;
    const stage=canvas.parentElement;
    stage.parentElement.setAttribute('aria-live','off');
    const cpu=$('.da-neon-cpu'),brain=$('.da-neon-brain'),monogram=$('.da-neon-monogram');
    const play=$('#da-play-intro'),progress=$('#da-motion-progress'),label=$('#da-motion-label'),time=$('#da-motion-time');
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    let raf=0,elapsed=Number.isFinite(state.motionTime)?state.motionTime:0,running=false,start=0,width=0,height=0,lastPhase=-1,disposed=false;
    let cyan='#79dcff',violet='#b78bff';
    const duration=12000;
    const clamp=(v,min=0,max=1)=>Math.max(min,Math.min(max,v));
    const ease=(a,b,v)=>{const t=clamp((v-a)/(b-a));return t*t*(3-2*t);};
    const rgb=(hex,alpha)=>{const n=parseInt(hex.slice(1),16);return `rgba(${n>>16&255},${n>>8&255},${n&255},${alpha})`;};
    const phases=['Kretsene samles.','KI-kjernen aktiveres.','Nettverket kobles sammen.'];
    const stars=Array.from({length:65},(_,i)=>({x:((i*73+19)%397)/397,y:((i*131+43)%383)/383,r:i%4===0?1.1:.65}));
    const mesh=[];
    for(let side=-1;side<=1;side+=2){
      for(let i=0;i<72;i++){
        const u=(i+.5)/72,phi=Math.acos(1-2*u),theta=i*2.399963;
        const lobe=1+.075*Math.sin(theta*4)*Math.sin(phi*3);
        mesh.push({x:side*30+Math.sin(phi)*Math.cos(theta)*45*lobe,y:Math.cos(phi)*72-8,z:Math.sin(phi)*Math.sin(theta)*40,side});
      }
    }
    for(let i=0;i<19;i++){const a=i*2.399963,r=Math.sqrt((i+.5)/19);mesh.push({x:30+Math.cos(a)*r*32,y:55+Math.sin(a)*r*23,z:Math.cos(a*2)*20,side:1});}
    const meshEdges=[];
    mesh.forEach((p,i)=>{const nearest=mesh.map((q,j)=>({j,d:Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)})).filter(q=>q.j!==i&&q.d<42).sort((a,b)=>a.d-b.d).slice(0,4);nearest.forEach(q=>{if(q.j>i)meshEdges.push([i,q.j]);});});
    function line(points,color,lw=1){ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));ctx.strokeStyle=color;ctx.lineWidth=lw;ctx.stroke();}
    function dot(x,y,r,color){ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();}
    function sample(points,t){const distances=points.slice(1).map((p,i)=>Math.hypot(p[0]-points[i][0],p[1]-points[i][1]));let rem=t*distances.reduce((a,b)=>a+b,0);for(let i=0;i<distances.length;i++){if(rem<=distances[i]){const k=distances[i]?rem/distances[i]:0;return[points[i][0]+(points[i+1][0]-points[i][0])*k,points[i][1]+(points[i+1][1]-points[i][1])*k];}rem-=distances[i];}return points[points.length-1];}
    function updateControls(){
      const phase=Math.min(2,Math.floor(elapsed/4000));
      if(phase!==lastPhase){lastPhase=phase;label.textContent=phases[phase];$$('[data-scene-phase]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.scenePhase===phase)));}
      progress.style.width=`${elapsed/duration*100}%`;
      const clock=`${String(Math.floor(elapsed/1000)).padStart(2,'0')} / 12 s`;
      if(time.textContent!==clock)time.textContent=clock;
      play.setAttribute('aria-pressed',String(running));
      const text=running?'Pause intro Ⅱ':elapsed>=duration?'Spill igjen ↺':elapsed>0?'Fortsett intro ▷':'Spill intro ▷';
      if(play.textContent!==text)play.textContent=text;
      canvas.dataset.playing=String(running);
      canvas.dataset.phase=String(phase);
    }
    function draw(){
      if(disposed||!width)return;
      const t=elapsed/1000,cx=width*.5,cy=height*.46,unit=Math.min(width/385,height/350);
      const pulse=running ? .6+.4*Math.sin(t*2.8) : .65;
      const neural=ease(7.1,8.2,t),intelligence=ease(3.1,4.2,t);
      ctx.clearRect(0,0,width,height);
      ctx.save();
      stars.forEach((p,i)=>dot(p.x*width,p.y*height,p.r,rgb(i%5===0?violet:cyan,.10+(i%4)*.04)));
      const halo=ctx.createRadialGradient(cx,cy,0,cx,cy,150*unit);
      halo.addColorStop(0,rgb(cyan,.1+pulse*.04));halo.addColorStop(.5,rgb(neural>.5?violet:cyan,.06));halo.addColorStop(1,rgb(violet,0));
      ctx.fillStyle=halo;ctx.fillRect(0,0,width,height);
      ctx.translate(cx,cy);ctx.scale(unit,unit);
      const ports=[[-139,-88],[139,-88],[-157,12],[157,12],[-126,106],[126,106]];
      ports.forEach((end,i)=>{
        const side=end[0]<0?-1:1,offset=(i%3-1)*14;
        const route=[[side*67,offset],[side*87,offset],[side*111,end[1]],[end[0],end[1]]];
        for(let lane=-1;lane<=1;lane++){
          const points=route.map((p,k)=>[p[0],p[1]+lane*5+(k===0?lane*3:0)]);
          line(points,rgb(lane===0?cyan:violet,lane===0?.7:.36),lane===0?1.2:.7);
          if(running&&lane===0){const phase=(t*.22+i*.135)%1;const pos=sample(points,phase);ctx.shadowBlur=12;ctx.shadowColor=i%2?cyan:violet;dot(pos[0],pos[1],2.4,i%2?cyan:violet);ctx.shadowBlur=0;}
        }
        ctx.save();ctx.translate(end[0],end[1]);ctx.shadowColor=i%2?violet:cyan;ctx.shadowBlur=6+pulse*4;
        const n=11+neural*3;
        if(neural>.4){line([[-n,-n*.5],[0,-n],[n,-n*.5],[n,n*.5],[0,n],[-n,n*.5],[-n,-n*.5],[0,0],[n,-n*.5]],rgb(i%2?violet:cyan,.9),1);line([[0,0],[0,n]],rgb(cyan,.8));line([[0,-n],[-n,-n*.5]],rgb(cyan,.8));}
        else{ctx.strokeStyle=rgb(cyan,.7);ctx.lineWidth=1;ctx.beginPath();ctx.roundRect(-n,-n,n*2,n*2,3);ctx.stroke();dot(0,0,2.2,i%2?violet:cyan);}
        ctx.restore();
      });
      const radius=86+intelligence*13;
      for(let ring=0;ring<3;ring++){
        ctx.save();ctx.rotate((ring%2?-1:1)*t*.14);ctx.strokeStyle=rgb(ring===1?violet:cyan,.3+ring*.12);ctx.lineWidth=ring===0?1.8:1;
        ctx.beginPath();ctx.arc(0,0,radius+ring*9,ring*.7,ring*.7+Math.PI*(ring===1?1.65:1.9));ctx.stroke();ctx.restore();
      }
      if(intelligence<1){ctx.globalAlpha=1-intelligence;ctx.strokeStyle=rgb(cyan,.75);ctx.lineWidth=1.3;ctx.shadowBlur=12;ctx.shadowColor=cyan;ctx.beginPath();ctx.roundRect(-43,-43,86,86,12);ctx.stroke();ctx.shadowBlur=0;for(let k=-2;k<=2;k++){line([[-54,k*12],[-44,k*12]],rgb(cyan,.7));line([[44,k*12],[54,k*12]],rgb(cyan,.7));line([[k*12,-54],[k*12,-44]],rgb(cyan,.7));line([[k*12,44],[k*12,54]],rgb(cyan,.7));}ctx.globalAlpha=1;}
      if(neural>0){
        const angle=Math.sin(t*.45)*.23,ca=Math.cos(angle),sa=Math.sin(angle);
        const projected=mesh.map(p=>{const x=p.x*ca+p.z*sa,z=-p.x*sa+p.z*ca;const perspective=320/(320-z);return{x:x*perspective,y:p.y*perspective,z};});
        ctx.globalAlpha=neural;
        meshEdges.forEach(([a,b],i)=>{const p=projected[a],q=projected[b],depth=clamp((p.z+q.z+100)/180,.15,.9);line([[p.x,p.y],[q.x,q.y]],rgb(i%4===0?violet:cyan,depth*.68),.65);});
        projected.forEach((p,i)=>{const alpha=clamp((p.z+70)/120,.15,1);dot(p.x,p.y,i%9===0?1.8:.9,rgb(i%5===0?violet:cyan,alpha));});
        if(running){const edge=meshEdges[Math.floor(t*7)%meshEdges.length],p=projected[edge[0]],q=projected[edge[1]],k=(t*7)%1;ctx.shadowColor=cyan;ctx.shadowBlur=13;dot(p.x+(q.x-p.x)*k,p.y+(q.y-p.y)*k,2.5,'#e0faff');ctx.shadowBlur=0;}
        ctx.globalAlpha=1;
      }
      ctx.restore();
      cpu.style.opacity=String(1-intelligence);brain.style.opacity=String(intelligence*(1-neural));monogram.style.opacity=String(neural);
      brain.style.transform=`scale(${1+(running?Math.sin(t*2)*.025:0)})`;
      updateControls();
    }
    function resize(){if(disposed)return;const rect=stage.getBoundingClientRect();if(rect.width<1)return;width=rect.width;height=rect.height;const scale=Math.min(devicePixelRatio||1,2);canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);ctx.setTransform(scale,0,0,scale,0,0);cyan=state.designs.cinematic.accent;draw();}
    function stop(){if(disposed)return;if(running){elapsed=Math.min(duration,performance.now()-start);running=false;cancelAnimationFrame(raf);}state.motionTime=elapsed;draw();}
    function tick(now){if(!running||disposed)return;elapsed=Math.min(duration,now-start);if(elapsed>=duration){running=false;state.motionTime=duration;draw();return;}draw();raf=requestAnimationFrame(tick);}
    function toggle(){if(running){stop();return;}if(reduced.matches||!state.designs.cinematic.motion){elapsed=elapsed>=8000?0:elapsed<4000?4800:9000;state.motionTime=elapsed;draw();label.textContent=phases[Math.min(2,Math.floor(elapsed/4000))]+' Stillbilde.';return;}if(elapsed>=duration)elapsed=0;running=true;start=performance.now()-elapsed;draw();raf=requestAnimationFrame(tick);}
    function seek(phase){stop();elapsed=[0,4800,9000][phase]??0;state.motionTime=elapsed;draw();}
    function visibility(){if(document.hidden)stop();}
    const observer=new ResizeObserver(resize);observer.observe(stage);
    const intersection=new IntersectionObserver(entries=>{if(!entries[0].isIntersecting)stop();},{threshold:0});intersection.observe(stage);
    document.addEventListener('visibilitychange',visibility);reduced.addEventListener('change',stop);
    resize();
    return {toggle,stop,seek,redraw:resize,destroy(){stop();disposed=true;cancelAnimationFrame(raf);observer.disconnect();intersection.disconnect();document.removeEventListener('visibilitychange',visibility);reduced.removeEventListener('change',stop);}};
  }
  function enter(el){el.classList.remove('da-transition');void el.offsetWidth;el.classList.add('da-transition');}
  function renderChapter(animate=false){motionController?.destroy();motionController=null;const content=[cinematicIntro,()=>privateFinances,companies,()=>international,()=>future][state.chapter]();$('#da-cbody').innerHTML=content;$$('[data-chapter]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.chapter===state.chapter)));if(state.chapter===2){$('#da-company-content').innerHTML=companyContent(state.company);$$('[data-company]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.company===state.company)));}if(state.chapter===0){motionController=createNeonController();if(globalThis.lucide)lucide.createIcons({attrs:{width:16,height:16}});}if(animate)enter($('#da-cbody'));}
  function renderSlide(animate=false){$('#da-slide').innerHTML=[editorialIntro,()=>privateFinances,editorialCompanies,()=>international,()=>future][state.slide]();$$('[data-slide]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.slide===state.slide)));$('#da-slidecount').textContent=`0${state.slide+1} / 05`;$('#da-slide-prev').disabled=state.slide===0;$('#da-slide-next').textContent=state.slide===4?'Til starten ↺':'Neste →';$('#da-slide-progress').style.width=`${(state.slide+1)*20}%`;if(animate)enter($('#da-slide'));}
  function renderNode(){const n=nodes[state.node];$('#da-node-detail').innerHTML=`<p class="da-eyebrow">${n.kicker}</p><h2 class="da-smalltitle">${n.title}</h2><p class="da-copy">${n.copy}</p><p class="da-detailstat">${n.stat}</p><p class="da-source">${n.label}</p><p class="da-source">${n.source}</p>`;$$('[data-node]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.node===state.node)));}
  function renderMethod(){ $('#da-method-detail').innerHTML=methodMarkup(state.method);$$('[data-method]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.method===state.method)));}
  function renderAtlas(){ $('#da-atlas-network').hidden=state.atlas!=='network';$('#da-atlas-methods').hidden=state.atlas!=='methods';$$('[data-atlas-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.atlasView===state.atlas)));}
  function renderStyles(){for(const [id,settings] of Object.entries(state.designs)){const el=$(`#da-${id}`);el.style.setProperty('--da-accent',settings.accent);el.classList.toggle('da-static',!settings.motion);}if(!state.designs.cinematic.motion)stopIntro();motionController?.redraw();}
  function apply(saved){const s=saved?.privateContent?.dyar;if(!s)return;for(const key of ['chapter','slide'])if(Number.isInteger(s[key])&&s[key]>=0&&s[key]<=4)state[key]=s[key];if(s.node in nodes)state.node=s.node;if(['network','methods'].includes(s.atlas))state.atlas=s.atlas;if(Number.isInteger(s.method)&&s.method>=0&&s.method<=2)state.method=s.method;if(['pear','holding','stenoly'].includes(s.company))state.company=s.company;if(s.motionEdition==='reference-neon'&&Number.isFinite(s.motionTime))state.motionTime=Math.max(0,Math.min(12000,s.motionTime));for(const id of Object.keys(state.designs)){if(/^#[\da-fA-F]{6}$/.test(s.designs?.[id]?.accent))state.designs[id].accent=s.designs[id].accent;if(typeof s.designs?.[id]?.motion==='boolean')state.designs[id].motion=s.designs[id].motion;}if(s.motionEdition!=='reference-neon'&&state.designs.cinematic.accent==='#8af8d1')state.designs.cinematic.accent='#79dcff';}
  apply(window.openai?.widgetState);
  if(window.openai?.widgetState?.privateContent?.dyar?.motionEdition!==state.motionEdition)state.chapter=0;
  renderChapter();renderSlide();renderNode();renderMethod();renderAtlas();renderStyles();
  root.addEventListener('click',event=>{const b=event.target.closest('button');if(!b||!root.contains(b))return;
    if(b.dataset.chapter!==undefined){state.chapter=+b.dataset.chapter;renderChapter(true);}
    else if(b.hasAttribute('data-begin')){state.chapter=1;renderChapter(true);}
    else if(b.id==='da-play-intro'){motionController?.toggle();return;}
    else if(b.dataset.scenePhase!==undefined){motionController?.seek(+b.dataset.scenePhase);}
    else if(b.dataset.company){state.company=b.dataset.company;$('#da-company-content').innerHTML=companyContent(state.company);$$('[data-company]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.company===state.company)));enter($('#da-company-content'));}
    else if(b.dataset.node){state.node=b.dataset.node;renderNode();const network=$('.da-network');network.classList.remove('da-atlas-pulse');void network.offsetWidth;network.classList.add('da-atlas-pulse');}
    else if(b.dataset.method!==undefined){state.method=+b.dataset.method;renderMethod();enter($('#da-method-detail'));}
    else if(b.dataset.atlasView){state.atlas=b.dataset.atlasView;renderAtlas();}
    else if(b.dataset.slide!==undefined){state.slide=+b.dataset.slide;renderSlide(true);}
    else if(b.id==='da-slide-prev'){state.slide=Math.max(0,state.slide-1);renderSlide(true);}
    else if(b.id==='da-slide-next'){state.slide=(state.slide+1)%5;renderSlide(true);}
    else if(b.dataset.sources){const panel=$(`#da-${b.dataset.sources}-sources`);panel.hidden=!panel.hidden;b.setAttribute('aria-expanded',String(!panel.hidden));}
    else return;save();
  });
  window.addEventListener('openai:set_globals',event=>{const incoming=event.detail?.globals?.widgetState;if(incoming&&JSON.stringify(incoming.privateContent?.dyar)!==lastSavedState){apply(incoming);renderChapter();renderSlide();renderNode();renderMethod();renderAtlas();renderStyles();}});
  new MutationObserver(()=>{if(root.querySelector('[data-variant="Cyberfortelling"]').hidden)stopIntro();}).observe(root.querySelector('[data-variant="Cyberfortelling"]'),{attributes:true,attributeFilter:['hidden']});
  if(globalThis.Tweak){for(const id of Object.keys(state.designs)){const tweak=new Tweak({container:$(`#da-${id}`),onChange:()=>{renderStyles();save();}});tweak.addColorPicker(state.designs[id],'accent',{label:'Aksentfarge',reference:'--da-accent'});tweak.addToggle(state.designs[id],'motion',{label:'Bevegelse ved handling'});}}
})();
