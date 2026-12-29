'use strict';
// Checks that need a real browser: colours, layout, focus, motion and storage. Drives an installed Chrome or Edge
// (or the one in BROWSER) with a throwaway profile and no network. Skipped if there is none. Run: node --test test-browser.js
// Set SHOTS to a folder to also save screenshots.
const {test,before,after}=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {spawn}=require('node:child_process'), {pathToFileURL}=require('node:url');
const APP=pathToFileURL(path.join(__dirname,'..','index.html')).href, KEY='finregret-tracker-v2';
const browser=[process.env.BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
 '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(p=>p&&fs.existsSync(p));
const check=(name,f)=>test(name,{skip:browser?false:'no Chrome or Edge found',timeout:60000},f);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let child, profile, ws, n=0;const waiting=new Map(), requests=[], problems=[];
const send=(method,params={})=>new Promise((ok,bad)=>{waiting.set(++n,{ok,bad});ws.send(JSON.stringify({id:n,method,params}))});
async function run(code){
 const r=await send('Runtime.evaluate',{expression:code,returnByValue:true,awaitPromise:true,userGesture:true});
 if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
 return r.result.value;
}
async function until(code,what=code){for(let i=0;i<100;i++){if(await run(code))return;await sleep(30)}throw Error('Timed out waiting for: '+what)}
async function key(name,times=1){
 const codes={Enter:13,Escape:27,Tab:9,ArrowDown:40,ArrowUp:38}, k={key:name,code:name==='/'?'Slash':name,windowsVirtualKeyCode:codes[name]||0,...(name==='Enter'?{text:'\r'}:name==='/'?{text:'/'}:{})};
 for(let i=0;i<times;i++){await send('Input.dispatchKeyEvent',{type:'keyDown',...k});await send('Input.dispatchKeyEvent',{type:'keyUp',...k})}
}
const type=text=>send('Input.insertText',{text});
const media=(scheme,motion='no-preference')=>send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:scheme},{name:'prefers-reduced-motion',value:motion}]});
const size=(width,height=900)=>send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
async function load(){await run('window.__old=1');await send('Page.navigate',{url:APP});await until("window.__old===undefined&&document.readyState==='complete'&&!!document.getElementById('content')?.innerHTML",'the app to load')}
// Opens the app with only the given saved data.
async function open(data,extra={}){
 const items={...(data?{[KEY]:JSON.stringify(data)}:{}),...extra};
 await run('localStorage.clear();for(const [k,v] of Object.entries('+JSON.stringify(items)+'))localStorage.setItem(k,v)');await load();
}
const go=view=>run(`document.querySelector('nav [data-view=${view}]').click()`);
const settle=()=>run('Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{}))).then(()=>true)');
async function shot(name){
 if(!process.env.SHOTS)return;
 await settle();fs.writeFileSync(path.join(process.env.SHOTS,name+'.png'),Buffer.from((await send('Page.captureScreenshot',{captureBeyondViewport:false})).data,'base64'));
}
before(async()=>{
 if(!browser)return;
 profile=fs.mkdtempSync(path.join(os.tmpdir(),'finregret-test-'));
 child=spawn(browser,['--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND','about:blank'],{stdio:'ignore'});
 const file=path.join(profile,'DevToolsActivePort');for(let i=0;i<150&&!(fs.existsSync(file)&&fs.readFileSync(file,'utf8').includes('\n'));i++)await sleep(100);
 const port=fs.readFileSync(file,'utf8').split('\n')[0], pages=await (await fetch('http://127.0.0.1:'+port+'/json')).json();
 ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
 ws.onmessage=e=>{
  const m=JSON.parse(e.data);
  if(m.id){const w=waiting.get(m.id);waiting.delete(m.id);m.error?w.bad(Error(m.error.message)):w.ok(m.result);return}
  if(m.method==='Network.requestWillBeSent')requests.push(m.params.request.url);
  if(m.method==='Runtime.exceptionThrown')problems.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
  if(m.method==='Log.entryAdded'&&m.params.entry.level==='error')problems.push(m.params.entry.text);
  if(m.method==='Page.javascriptDialogOpening')send('Page.handleJavaScriptDialog',{accept:true});
 };
 for(const d of ['Page','Runtime','Network','Log'])await send(d+'.enable');
 // Without this a headless window counts as unfocused, and :focus styles never apply.
 await send('Emulation.setFocusEmulationEnabled',{enabled:true});
 // Records the theme at the moment <body> first exists, which is before anything can be painted.
 await send('Page.addScriptToEvaluateOnNewDocument',{source:"new MutationObserver((_,o)=>{if(document.body){window.__firstTheme=document.documentElement.dataset.theme;o.disconnect()}}).observe(document,{childList:true,subtree:true})"});
 await media('light');await size(1440,1000);await send('Page.navigate',{url:APP});await until("document.readyState==='complete'&&location.protocol==='file:'",'the first page');
});
after(async()=>{
 if(!child)return;
 const gone=new Promise(r=>child.once('exit',r));try{await send('Browser.close')}catch{child.kill()}
 await Promise.race([gone,sleep(5000)]);
 try{fs.rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200})}catch{}
});

// Two account currencies, a loss, a stale value, a long name, a due loan, and seven months of entries.
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const ago=k=>new Date(Date.parse(today()+'T00:00:00Z')-k*864e5).toISOString().slice(0,10);
function rich(){
 const a=(id,name,kind,currency,opening)=>({id,name,type:kind,currency,opening,openingDate:ago(400),created:ago(400),archived:false}), ledger=[];
 for(let i=0;i<60;i++)ledger.push({id:'t'+i,name:i%5?'Groceries '+i:'Salary '+i,type:i%5?'Expense':'Income',date:ago(i*3),amount:i%5?123456+i:9000010,account:i%7?'pk':'us',...(i%5?{category:['Eating out','Shopping','Groceries','Weekend trips and other long category names'][i%4]}:{})});
 ledger.push({id:'move',name:'To savings',type:'Transfer',date:ago(1),amount:500000,from:'pk',to:'sv'});
 return {version:4,settings:{currency:'PKR'},accounts:[a('pk','Main bank','bank','PKR',50000000),a('sv','Rainy day','savings','PKR',1000000),a('us','Dollar account','bank','USD',90000000),a('cc','Card','credit','PKR',-150000)],
  invest:[{id:'i1',name:'Equity fund with a very long descriptive name for testing layouts',type:'Fund',date:ago(0),cost:10000000,value:11800050},{id:'i2',name:'Losing stock',type:'Stock',date:ago(45),cost:5000000,value:3999999},{id:'i3',name:'Flat bond',type:'Bond',date:ago(2),cost:200000,value:200000}],
  ledger,loans:[{id:'l1',name:'Hamza',direction:'lent',date:ago(20),amount:2000000,checked:0,payments:[{amount:500000,date:ago(4)}]},{id:'l2',name:'Car loan',direction:'borrowed',date:ago(90),amount:30000000,checked:0,payments:[]}]};
}
const VIEWS=['home','accounts','invest','ledger','loans','sim'];
// Lists visible text whose contrast with the colour behind it is below WCAG AA.
const LOW_CONTRAST=`(()=>{
 const cx=Object.assign(document.createElement('canvas'),{width:1,height:1}).getContext('2d',{willReadFrequently:true});
 const rgba=c=>{cx.clearRect(0,0,1,1);cx.fillStyle=c;cx.fillRect(0,0,1,1);const d=cx.getImageData(0,0,1,1).data;return [d[0],d[1],d[2],d[3]/255]};
 const lum=c=>{const [r,g,b]=c.map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4});return .2126*r+.7152*g+.0722*b};
 const behind=el=>{for(let e=el;e;e=e.parentElement){const c=rgba(getComputedStyle(e).backgroundColor);if(c[3]>.99)return c}return [255,255,255,1]};
 const out=[];
 for(const el of document.querySelectorAll('body *')){
  const text=[...el.childNodes].some(x=>x.nodeType===3&&x.textContent.trim())||/^(INPUT|SELECT)$/.test(el.tagName);
  if(!text||!el.checkVisibility({visibilityProperty:true})||el.closest('.sr,.skip,script,style,option'))continue;
  const s=getComputedStyle(el), a=lum(rgba(s.color).slice(0,3)), b=lum(behind(el).slice(0,3)), ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
  const px=parseFloat(s.fontSize), need=px>=24||(px>=18.66&&+s.fontWeight>=700)?3:4.5;
  if(ratio<need)out.push(el.tagName+'.'+el.className+' “'+(el.textContent||el.value).trim().slice(0,30)+'” '+ratio.toFixed(2));
 }
 return out;
})()`;

check('theme: the right theme is set before the page is drawn, and an explicit choice survives a reload',async()=>{
 await media('dark');await open(rich());
 assert.equal(await run('__firstTheme'),'dark');assert.equal(await run("document.getElementById('themeSystem').getAttribute('aria-pressed')"),'true');
 const dark=await run('getComputedStyle(document.body).backgroundColor');
 await run("document.getElementById('themeLight').click()");await settle();
 assert.notEqual(await run('getComputedStyle(document.body).backgroundColor'),dark);
 await load();assert.equal(await run('__firstTheme'),'light');assert.equal(await run("document.getElementById('themeLight').getAttribute('aria-pressed')"),'true');
});
check('theme: System follows the operating system live; an explicit choice does not',async()=>{
 await media('light');await open(rich());const theme=()=>run('document.documentElement.dataset.theme');
 assert.equal(await theme(),'light');await media('dark');await until("document.documentElement.dataset.theme==='dark'");
 await run("document.getElementById('themeDark').click()");await media('light');await sleep(100);assert.equal(await theme(),'dark');
 await run("document.getElementById('themeSystem').click()");assert.equal(await theme(),'light');
});
for(const theme of ['light','dark'])check('theme: every page, dialog, popover, tooltip and empty state is readable in '+theme,async()=>{
 await media(theme,'reduce');await size(1440,1000);await open(rich());
 const ok=async where=>assert.deepEqual(await run(LOW_CONTRAST),[],where);
 for(const v of VIEWS){await go(v);await ok(v);await shot(theme+'-'+v)}
 await go('home');await run("document.querySelectorAll('.month')[2].focus();document.querySelectorAll('details').forEach(d=>d.open=true)");assert.equal(await run("getComputedStyle(document.querySelectorAll('.tip')[2]).visibility"),'visible');await ok('chart tooltip');await shot(theme+'-tooltip');
 await run("document.getElementById('bell').click()");await ok('notifications');await shot(theme+'-notifications');await key('Escape');
 await run("document.getElementById('search').focus()");await type('sal');await ok('search');await shot(theme+'-search');await key('Escape');
 for(const v of ['accounts','invest','ledger','loans']){await go(v);await run("document.querySelector('[data-action=add]').click()");assert.equal(await run('document.activeElement.name'),'name');await ok(v+' dialog');if(v==='ledger')await shot(theme+'-dialog');await run("document.getElementById('close').click()")}
 await open();for(const v of VIEWS){await go(v);await ok('empty '+v)}await go('home');await shot(theme+'-empty');
 await open(null,{[KEY]:'{damaged'});await ok('damaged data');
});
check('layout: no page overflows sideways at any size, and the navigation adapts',async()=>{
 await media('light','reduce');await open(rich());
 for(const w of [1920,1440,1200,1024,768,600,390,320]){
  await size(w);
  for(const v of VIEWS){
   await go(v);
   const wide=await run("(()=>{const w=document.documentElement.clientWidth;return [document.documentElement.scrollWidth>w,[...document.querySelectorAll('#content *,.topbar *')].filter(e=>e.checkVisibility({visibilityProperty:true})&&!e.closest('.scroll,.sr,.seg span,.tip')&&e.getBoundingClientRect().right>w+1).map(e=>e.tagName+'.'+e.className).slice(0,5)]})()");
   assert.deepEqual(wide,[false,[]],v+' at '+w);
  }
  if([1920,1024,768,390,320].includes(w)){await go('home');await shot('w'+w+'-home');await go('ledger');await shot('w'+w+'-ledger');await go('sim');await shot('w'+w+'-sim')}
  assert.deepEqual(await run("[...document.querySelectorAll('nav button span')].filter(e=>e.checkVisibility()&&e.getBoundingClientRect().width>e.parentElement.getBoundingClientRect().width+1).map(e=>e.textContent)"),[],'navigation labels at '+w);
  const nav=await run("(()=>{const r=document.querySelector('aside').getBoundingClientRect();return {bottom:r.top>innerHeight/2,width:r.width}})()");
  if(w<=700)assert.ok(nav.bottom,'bottom navigation at '+w);else assert.ok(!nav.bottom&&nav.width===(w<=1080?96:248),'sidebar at '+w);
 }
});
check('layout: the largest amounts stay on one line, inside their cards, at every size',async()=>{
 await media('light','reduce');const d=rich(), max=999999999999;
 d.invest=[{id:'i',name:'Huge',type:'Fund',date:ago(0),cost:max,value:max-1}];d.loans[1].amount=max;d.accounts[0].opening=max;
 d.ledger=[{id:'t',name:'Huge',type:'Expense',date:ago(0),amount:max,account:'pk'}];await open(d);
 for(const w of [1920,1440,1100,768,390,320]){
  await size(w);
  for(const v of VIEWS){
   await go(v);
   assert.deepEqual(await run("[...document.querySelectorAll('.tile strong,.sums dd,.hbar b,.money')].filter(e=>{const r=document.createRange();r.selectNodeContents(e);const t=r.getBoundingClientRect(),p=e.closest('.tile,.panel').getBoundingClientRect();return r.getClientRects().length>1||t.right>p.right||t.left<p.left}).map(e=>e.className+' '+e.textContent)"),[],v+' at '+w);
   assert.equal(await run('document.documentElement.scrollWidth<=document.documentElement.clientWidth'),true,v+' at '+w);
  }
 }
 await go('home');await shot('w320-largest');
});
check('layout: on a phone, controls are comfortable to tap, and dialogs and popovers fit',async()=>{
 await media('light','reduce');await size(360,640);await open(rich());
 for(const v of VIEWS){await go(v);assert.deepEqual(await run("[...document.querySelectorAll('button,select,input:not([type=file])')].filter(e=>e.checkVisibility()&&e.getBoundingClientRect().height<40).map(e=>e.outerHTML.slice(0,80))"),[],v)}
 const fits=id=>run(`(()=>{const r=document.getElementById('${id}').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight})()`);
 await go('accounts');await run("document.querySelector('[data-action=add]').click()");assert.ok(await fits('editor'));await shot('phone-dialog');await run("document.getElementById('close').click()");
 await run("scrollTo(0,0);document.getElementById('bell').click()");assert.ok(await fits('noticePanel'));await shot('phone-notifications');await key('Escape');
 await run("document.getElementById('search').focus()");await type('a');assert.ok(await fits('searchPanel'));await shot('phone-search');await key('Escape');
});
check('keyboard: search opens with /, moves with arrows, and Enter goes to the record',async()=>{
 await size(1440,1000);await open(rich());const before=await run(`localStorage.getItem('${KEY}')`);
 await key('/');assert.equal(await run('document.activeElement.id'),'search');assert.equal(await run("document.getElementById('search').value"),'');
 await type('groceries 5');await key('ArrowDown');
 assert.equal(await run("document.getElementById('search').getAttribute('aria-activedescendant')"),'result-1');
 const picked=await run("document.querySelector('#result-1 b').textContent");await key('Enter');
 assert.equal(await run("document.activeElement.querySelector('h3').textContent"),picked);assert.equal(await run("document.getElementById('title').textContent"),'Transactions');
 assert.ok(await run('(()=>{const r=document.activeElement.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()'));
 // A record beyond the first page of rows is still reached.
 await key('/');await type('groceries 59');await key('Enter');assert.equal(await run("document.activeElement.querySelector('h3').textContent"),'Groceries 59');
 await key('/');await type('zzz');assert.match(await run("document.getElementById('searchEmpty').textContent"),/No records match “zzz”/);await shot('search-none');
 await key('Escape');assert.equal(await run("document.getElementById('searchPanel').hidden"),true);
 assert.equal(await run(`localStorage.getItem('${KEY}')`),before);
});
check('keyboard: notifications open, move, close with Escape and return focus; focus is always visible',async()=>{
 await open(rich());await run("document.getElementById('bell').focus()");await key('Enter');
 assert.equal(await run("document.getElementById('bell').getAttribute('aria-expanded')"),'true');await key('ArrowDown',2);
 assert.match(await run('document.activeElement.textContent'),/Follow-up due: Hamza/);
 await key('Escape');assert.equal(await run('document.activeElement.id'),'bell');assert.equal(await run("document.getElementById('noticePanel').hidden"),true);
 await key('Enter');await key('ArrowDown',2);await key('Enter');assert.equal(await run("document.activeElement.dataset.rec"),'loans:l1');
 await run("document.getElementById('bell').click()");await run("document.getElementById('demo').focus()");assert.equal(await run("document.getElementById('noticePanel').hidden"),true);
 for(let i=0;i<25;i++){await key('Tab');const f=await run("(()=>{const s=getComputedStyle(document.activeElement);return document.activeElement===document.body||s.outlineStyle!=='none'&&parseFloat(s.outlineWidth)>=2})()");assert.ok(f,await run('document.activeElement.outerHTML.slice(0,120)'))}
});
check('keyboard: updating a page keeps focus where it was, and typing in a filter is not interrupted',async()=>{
 await open(rich());await go('ledger');const before=await run(`localStorage.getItem('${KEY}')`);
 await run("document.querySelector('[data-action=filterType][data-type=Expense]').focus()");await key('Enter');
 assert.equal(await run('document.activeElement.dataset.type'),'Expense');assert.equal(await run("document.activeElement.getAttribute('aria-pressed')"),'true');
 await run("document.getElementById('filterText').focus()");await type('gro');await type('ceries 1');
 assert.equal(await run('document.activeElement.value'),'groceries 1');assert.match(await run("document.querySelector('.count').textContent"),/^\d+ of 61 transactions match/);
 assert.equal(await run(`localStorage.getItem('${KEY}')`),before);
});
check('motion: charts animate when a page opens, and nothing moves with reduced motion',async()=>{
 const moving="getComputedStyle(document.querySelector('.bars i')).animationName", dialog="getComputedStyle(document.getElementById('editor')).animationName";
 await media('light');await open(rich());assert.equal(await run(moving),'growy');
 await run('render()');assert.equal(await run(moving),'none'); // an update doesn't replay it
 await media('light','reduce');await load();assert.equal(await run(moving),'none');
 await go('ledger');await run("document.querySelector('[data-action=add]').click()");assert.equal(await run(dialog),'none');assert.equal(await run('document.getAnimations().length'),0);
 await run("document.getElementById('close').click()");
});
check('charts: drawn bar lengths match the amounts, tooltips appear on focus, and new data redraws them',async()=>{
 await media('light','reduce');await size(1440,1000);await open(rich());
 const heights=()=>run("[...document.querySelectorAll('.bars i')].map(e=>e.getBoundingClientRect().height)");
 const flow=await run("(()=>{const f=monthlyFlow(data(),today());return f.flatMap(m=>[m.income,m.expense])})()"), h=await heights(), scale=Math.max(...h)/Math.max(...flow);
 flow.forEach((v,i)=>assert.ok(Math.abs(h[i]-v*scale)<1,i+': '+h[i]+' vs '+v*scale));
 await run("document.querySelectorAll('.month')[5].focus()");assert.equal(await run("getComputedStyle(document.querySelectorAll('.tip')[5]).visibility"),'visible');
 // Returning to the window redraws the page; the month being read keeps its focus.
 await run("window.dispatchEvent(new Event('focus'))");assert.equal(await run('[...document.querySelectorAll(".month")].indexOf(document.activeElement)'),5);
 await go('ledger');await run("document.querySelector('[data-action=add]').click();document.querySelector('[name=name]').value='Bonus';document.querySelector('[name=amount]').value='900000.01';document.querySelector('[name=account]').value='pk';document.getElementById('save').click()");
 assert.equal(await run("document.getElementById('error').textContent"),'');await go('home');
 assert.notDeepEqual(await heights(),h);assert.match(await run("document.querySelectorAll('.month')[5].getAttribute('aria-label')"),/income PKR.990,000\.11,/);
});
check('simulator: sliders update every figure, keep focus, match the drawn bars, and agree with the Overview after a reload',async()=>{
 await media('light','reduce');await size(1440,1000);await open(rich());await go('sim');const before=await run(`localStorage.getItem('${KEY}')`);
 const page=()=>run("document.getElementById('simResults').textContent"), first=await page();
 await run("document.getElementById('simYears').focus()");await key('ArrowUp',8);
 assert.equal(await run('document.activeElement.id'),'simYears');assert.equal(await run("document.getElementById('simYearsOut').textContent"),'13 years');assert.notEqual(await page(),first);
 assert.equal(await run("document.querySelectorAll('#simResults tbody tr').length"),13);assert.equal(await run("document.querySelectorAll('#simResults .month').length"),7);
 const [h,v]=await run("[[...document.querySelectorAll('#simResults .bars i')].map(e=>e.getBoundingClientRect().height),simulation().years.filter(y=>y.year%2).flatMap(y=>[y.contributed,y.value])]"), scale=Math.max(...h)/Math.max(...v);
 v.forEach((n,i)=>assert.ok(Math.abs(h[i]-n*scale)<1,i+': '+h[i]+' vs '+n*scale));
 const value=await run("document.querySelectorAll('#simResults .tile strong')[3].textContent");
 await load();assert.ok((await run("[...document.querySelectorAll('.panel')].find(p=>p.textContent.startsWith('What if?')).textContent")).includes(value));
 assert.equal(await run(`localStorage.getItem('${KEY}')`),before);
 // A category is chosen with the keyboard, and the button keeps its focus.
 await go('sim');await run("document.querySelector('[data-action=simWant][data-name=Groceries]').focus()");await key('Enter');
 assert.equal(await run("document.activeElement.dataset.name+document.activeElement.getAttribute('aria-pressed')"),'Groceriestrue');
 await run("document.getElementById('simNew').focus()");await type('Books');await key('Enter');assert.equal(await run("simSettings().wants.includes('Books')&&document.activeElement.id"),'simNew');
});
check('simulator: long projections with the largest amounts fit every size, tooltips stay on screen, and losses draw',async()=>{
 const d=rich();d.ledger=[{id:'x',name:'Big',type:'Expense',date:ago(40),amount:99999999999,category:'Travel'}];
 await media('light','reduce');await open(d,{[KEY+'-simulator']:JSON.stringify({years:30,annual:1200,reduction:100})});
 for(const w of [1440,1024,768,390,320])for(const v of ['home','sim']){
  await size(w);await go(v);
  assert.equal(await run('document.documentElement.scrollWidth<=document.documentElement.clientWidth'),true,v+' at '+w);
  assert.deepEqual(await run("[...document.querySelectorAll('.tile strong,.sums dd,.facts dd,.lead b')].filter(e=>{const r=document.createRange();r.selectNodeContents(e);const t=r.getBoundingClientRect(),p=e.closest('.tile,.panel').getBoundingClientRect();return t.right>p.right||t.left<p.left}).map(e=>e.textContent)"),[],v+' at '+w);
  if(v!=='sim')continue;
  for(let i=0;i<10;i++)assert.ok(await run(`(()=>{const m=document.querySelectorAll('#simResults .month')[${i}];m.focus();const t=m.querySelector('.tip'),r=t.getBoundingClientRect();return getComputedStyle(t).visibility==='visible'&&r.left>=0&&r.right<=innerWidth})()`),'tooltip '+i+' at '+w);
  await shot('w'+w+'-sim-long');
 }
 await size(1440,1000);await run("simSettings().annual=-1500;storeSim();render()");assert.equal(await run("document.querySelectorAll('#simResults .tile strong')[2].className"),'negative');await shot('sim-loss');
});
check('offline: the app makes no network requests, and no errors or policy violations appear',()=>{
 assert.deepEqual(requests.filter(u=>!/^(file|data|blob|about):/.test(u)),[]);assert.deepEqual(problems,[]);
});
