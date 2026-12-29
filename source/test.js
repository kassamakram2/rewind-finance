'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');
const m=require('./model');
const loan=()=>({amount:2000000,date:'2026-12-01',direction:'lent',checked:0,payments:[]});
test('only exact cents are accepted, including zero valuations',()=>{
 assert.equal(m.cents('20000.10'),2000010);assert.equal(m.cents('0',0),0);
 for(const bad of ['0','1.002','-20','1e3','', '10000000000'])assert.throws(()=>m.cents(bad));
});
test('15-day cycles survive month and year boundaries',()=>{
 const l=loan();assert.equal(m.nextReminder(l),'2026-12-16');
 assert.throws(()=>m.acknowledge(l,'2026-12-15'));
 m.acknowledge(l,'2026-12-16');assert.equal(m.nextReminder(l),'2026-12-31');
 m.acknowledge(l,'2027-01-05');assert.equal(m.nextReminder(l),'2027-01-15');
});
test('late acknowledgement skips missed reminders without shifting the original schedule',()=>{
 const l=loan();m.acknowledge(l,'2027-02-08');assert.equal(m.nextReminder(l),'2027-02-14');
});
test('partial repayment reduces balance and full repayment stops reminders',()=>{
 const l=loan();m.repay(l,500000,'2026-12-10','2026-12-16');
 assert.equal(m.remaining(l),1500000);assert.equal(m.nextReminder(l),'2026-12-16');
 assert.throws(()=>m.repay(l,1500001,'2026-12-10','2026-12-16'));
 assert.throws(()=>m.repay(l,1500000,'2026-11-30','2026-12-16'));
 m.repay(l,1500000,'2026-12-16','2026-12-16');assert.equal(m.remaining(l),0);assert.equal(m.nextReminder(l),null);
});
test('borrowed debts have no lending reminders',()=>{const l=loan();l.direction='borrowed';assert.equal(m.nextReminder(l),null)});
test('rollups ignore transfers, other months and future dates',()=>{
 const d=m.fresh();d.invest=[{cost:105,value:99}];d.loans=[loan(),{...loan(),direction:'borrowed',amount:20}];
 d.ledger=[{type:'Income',amount:68,date:'2026-12-02'},{type:'Expense',amount:21,date:'2026-12-02'},{type:'Transfer',amount:100,date:'2026-12-02'},{type:'Expense',amount:8,date:'2026-11-30'},{type:'Expense',amount:6,date:'2026-12-30'}];
 assert.deepEqual(m.summary(d,'2026-12-14'),{invested:105,value:99,profit:-6,incoming:68,outgoing:21,owing:20,owed:2000000});
});
test('concentration groups duplicate names; old values have their own check',()=>{
 const d=m.fresh();d.invest=[{name:'Fund A',value:40,date:'2026-11-01'},{name:'fund a',value:30,date:'2026-12-10'},{name:'Other',value:30,date:'2026-12-10'}];
 const f=m.flags(d,'2026-12-14');assert.match(f[0].body,/70\.0%/);assert.equal(f[1].title,'Values may be out of date');
});
// App tests run against the built file with a fixed clock, so they don't depend on the real date.
const BUILT=path.join(__dirname,'..','index.html'), NOW='2026-12-17T12:00:00';
// opts.storage replaces the localStorage mock (to simulate a blocked or full browser store); opts.now sets the clock (local time).
function boot(saved=new Map(),opts={}){
 const html=fs.readFileSync(BUILT,'utf8');
 const js=html.match(/<script>([\s\S]+)<\/script>/)[1];
 const els=new Map(), nav={addEventListener(){}}, downloads=[], state={answer:true,confirms:[]};let calendar;
 function get(k){if(!els.has(k)){const events={};els.set(k,{events,attrs:{},children:[],dataset:{},addEventListener:(n,f)=>events[n]=f,setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]},querySelectorAll:()=>[],contains:()=>false,focus(){doc.activeElement=this;this.focused=(this.focused||0)+1},showModal(){this.open=true},close(){this.open=false},click(){this.clicked=(this.clicked||0)+1}})}return els.get(k)}
 class MockFormData{constructor(values){this.values=values}entries(){return Object.entries(this.values)}}
 const storage=opts.storage||{getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)};
 // opts.dark sets the operating system's colour scheme; h.os.set() changes it while the app is open.
 const os={matches:!!opts.dark,listeners:[],addEventListener(n,f){this.listeners.push(f)},set(dark){this.matches=dark;this.listeners.forEach(f=>f({matches:dark}))}};
 const doc={documentElement:{dataset:{}},activeElement:null,events:{},addEventListener(n,f){(this.events[n]??=[]).push(f)}}, win={events:{},addEventListener(n,f){(this.events[n]??=[]).push(f)},matchMedia:()=>os};
 const ctx=vm.createContext({Intl,localStorage:storage,document:Object.assign(doc,{getElementById:get,querySelector:()=>nav,querySelectorAll:()=>[],createElement:()=>({click(){downloads.push({name:this.download,text:calendar})}})}),window:win,FormData:MockFormData,setInterval(){},setTimeout:f=>f(),confirm:msg=>{state.confirms.push(msg);return state.answer},Blob:class{constructor(parts){calendar=parts[0]}},URL:{createObjectURL:()=>'blob:mock',revokeObjectURL(){}}});
 vm.runInContext('(()=>{const Real=Date, fixed=new Real('+JSON.stringify(opts.now||NOW)+').getTime();class Fixed extends Real{constructor(...a){a.length?super(...a):super(fixed)}static now(){return fixed}}globalThis.Date=Fixed})()',ctx);
 vm.runInContext(html.match(/<script data-part="theme">([\s\S]*?)<\/script>/)[1],ctx);
 vm.runInContext(js,ctx);
 const run=expr=>vm.runInContext(expr,ctx);
 const click=(action,extra)=>get('content').events.click({target:{closest:()=>({dataset:{action,...extra}})}});
 const submit=params=>get('recordForm').events.submit({preventDefault(){},target:params});
 const html_=()=>get('content').innerHTML;
 return {get,run,click,submit,getCalendar:()=>calendar,saved,downloads,state,html:html_,doc,win,os};
}
test('generated HTML opens empty, and sample stays isolated',()=>{
 const h=boot();assert.match(h.get('title').textContent,/Your money/);assert.match(h.get('content').innerHTML,/No active lending reminders/);
 h.get('demo').onclick();assert.match(h.get('content').innerHTML,/Sample friend/);assert.match(h.get('content').innerHTML,/15,000/);
 h.get('demo').onclick();assert.doesNotMatch(h.get('content').innerHTML,/Sample friend/);assert.equal(h.saved.size,0);
});
test('generated app saves manual investment and escapes entered HTML',()=>{
 const h=boot();const date=h.run('today()');h.click('go',{view:'invest'});h.click('add');
 h.submit({name:'<img onerror=alert(1)>',cost:'1000',value:'900',type:'Stock',date});
 assert.equal(h.get('error').textContent,'');assert.match(h.get('content').innerHTML,/&lt;img/);
 const reopened=boot(h.saved);assert.match(reopened.get('content').innerHTML,/900/);assert.match(reopened.get('content').innerHTML,/-PKR\s+100/);
});
test('generated app tracks the 20,000 loan walkthrough through repayment and follow-up',()=>{
 const h=boot(),t=h.run('today()'),start=h.run('shift(today(),-16)');
 h.click('go',{view:'loans'});h.click('add');h.submit({name:'Friend',direction:'lent',amount:'20000',date:start});
 const id=h.run('data().loans[0].id');assert.match(h.get('content').innerHTML,/Follow-up due/);
 h.click('payment',{id});h.submit({amount:'5000',date:t});assert.match(h.get('content').innerHTML,/15,000/);
 h.click('ack',{id});assert.match(h.get('content').innerHTML,/Next follow-up/);
 h.click('calendar',{id});assert.match(h.getCalendar(),/BEGIN:VALARM/);assert.doesNotMatch(h.getCalendar(),/Friend/);
 h.click('payment',{id});h.submit({amount:'15000',date:t});assert.match(h.get('content').innerHTML,/Paid in full/);assert.match(h.get('content').innerHTML,/No active lending reminders/);
 h.click('undo',{id,index:'1'});assert.match(h.get('content').innerHTML,/15,000/);
});

// ---- Schema validation -----------------------------------------------------------
const KEY='finregret-tracker-v2';
const valid=()=>({version:4,settings:{currency:'USD'},accounts:[],
 invest:[{id:'i1',name:'Fund A',type:'Fund',date:'2026-12-01',cost:2000010,value:0}],
 ledger:[{id:'t1',name:'Salary',type:'Income',date:'2026-12-02',amount:9000000},{id:'t2',name:'Rent',type:'Expense',date:'2026-12-03',amount:1}],
 loans:[{id:'l1',name:'Friend',direction:'lent',date:'2026-12-01',amount:2000000,checked:1,payments:[{amount:500000,date:'2026-12-05'}]}]});
const v2=()=>{const {accounts,...d}=valid();return {...d,version:2}};
const v1=()=>{const {settings,...d}=v2();return {...d,version:1,currency:settings.currency}};
test('valid data passes, including zero valuations and the largest accepted amount',()=>{
 assert.deepEqual(m.validateData(valid()),[]);assert.deepEqual(m.validateData(m.fresh()),[]);
 const d=valid();d.invest[0].value=m.MAX_CENTS;assert.deepEqual(m.validateData(d),[]);
});
test('every invalid record is reported with its position and field, none skipped',()=>{
 const d=valid();
 d.invest.push({id:'i2',name:'Bad',type:'Fund',date:'2026-12-01',cost:'100',value:10.5});
 d.ledger.push({id:'t3',name:'X',type:'Gift',date:'2026-02-30',amount:0,extra:true});
 d.loans.push({id:'l2',name:'',direction:'lent',date:'2026-12-01',amount:100,checked:-1,payments:[{amount:50,date:'2026-11-01'},{amount:50,date:'2026-12-02',note:'x'}]});
 const e=m.validateData(d).join('\n');
 for(const re of [/Investment 2: “cost”/,/Investment 2: “value”/,/Transaction 3: “type”/,/Transaction 3: “date”/,/Transaction 3: “amount”/,/Transaction 3: “extra” is not a recognised field/,
  /Loan 2: “name”/,/Loan 2: “checked”/,/Loan 2, repayment 1: is dated before the loan/,/Loan 2, repayment 2: “note” is not a recognised field/])assert.match(e,re);
});
test('schema rejects missing fields, non-objects, duplicate IDs, overpayment and bad settings',()=>{
 const d=valid();delete d.invest[0].cost;d.ledger.push('oops');d.ledger.push({...d.ledger[0]});
 d.loans[0].payments.push({amount:1500001,date:'2026-12-06'});d.settings={currency:'JPY',theme:'dark'};d.extra=1;
 const e=m.validateData(d).join('\n');
 for(const re of [/“cost” is missing/,/Transaction 3: must be an object/,/ID “t1” is used more than once/,/Settings: “currency”/,/Settings: “theme”/,/“extra” is not a recognised top-level/])assert.match(e,re);
 const o=valid();o.loans[0].payments.push({amount:1500001,date:'2026-12-06'});assert.match(m.validateData(o).join(),/more than the loan amount/);
 for(const bad of [null,[],'x',{...valid(),invest:{}}])assert.ok(m.validateData(bad).length);
});
test('money must be integer cents within range, and totals must stay exact',()=>{
 for(const amount of [1.5,'100',-1,m.MAX_CENTS+1,NaN,null,true])assert.match(m.recordErrors('ledger',{...valid().ledger[0],amount}).join(),/“amount”/);
 const d=valid();d.ledger=Array.from({length:9100},(_,i)=>({id:'t'+i,name:'Big',type:'Income',date:'2026-12-01',amount:m.MAX_CENTS}));
 assert.match(m.validateData(d).join(),/too large to calculate exactly/);
});

// ---- Migrations ------------------------------------------------------------------
test('version 1 data migrates to the current version without changing records or the input',()=>{
 const old=v1(), snapshot=JSON.stringify(old), r=m.migrate(old);
 assert.equal(r.from,1);assert.deepEqual(r.data,valid());assert.equal(JSON.stringify(old),snapshot);
 assert.equal(m.migrate(v2()).from,2);assert.deepEqual(m.migrate(v2()).data,valid());assert.equal(m.migrate({...valid(),version:3}).from,3);assert.equal(m.migrate(valid()).from,4);
});
test('migration refuses newer, unversioned or conflicting data and keeps unknown fields visible',()=>{
 assert.throws(()=>m.migrate({...valid(),version:m.SCHEMA_VERSION+1}),/newer version/);
 for(const v of [undefined,0,'1',1.5])assert.throws(()=>m.migrate({...v1(),version:v}),/version number/);
 assert.throws(()=>m.migrate({...v1(),settings:{}}),/unexpected “settings”/);
 const r=m.parseData(JSON.stringify({...v1(),notes:'keep me'}));assert.match(r.errors.join(),/“notes” is not a recognised/);
});
test('parseData reports damaged JSON and wrong shapes instead of throwing',()=>{
 assert.match(m.parseData('{"version":2,').errors[0],/valid JSON/);
 assert.match(m.parseData('[]').errors[0],/must be an object/);
 assert.match(m.parseData('null').errors[0],/must be an object/);
 assert.equal(m.parseData(JSON.stringify(v1())).from,1);
});

// ---- Backup format ---------------------------------------------------------------
test('backup export and import round-trip exactly, keeping integer cents',()=>{
 const text=m.exportBackup(valid(),new Date('2026-12-17T10:00:00Z')), file=JSON.parse(text);
 assert.equal(file.format,m.BACKUP_FORMAT);assert.equal(file.exportedAt,'2026-12-17T10:00:00.000Z');
 const r=m.parseBackup(text);assert.deepEqual(r.errors,[]);assert.deepEqual(r.data,valid());
 assert.equal(r.data.invest[0].cost,2000010);assert.ok(Number.isInteger(r.data.loans[0].payments[0].amount));
 assert.deepEqual(m.parseBackup(m.exportBackup(r.data)).data,valid());
});
test('backup import accepts a bare saved-data copy, including version 1',()=>{
 assert.deepEqual(m.parseBackup(JSON.stringify(v1())).data,valid());
 assert.deepEqual(m.parseBackup(JSON.stringify(valid())).data,valid());
});
test('backup import rejects foreign, newer, padded or invalid files',()=>{
 const good=JSON.parse(m.exportBackup(valid()));
 const cases=[['not json',/valid JSON/],[JSON.stringify({...good,format:'other'}),/isn’t a Financial Regret/],[JSON.stringify({...good,formatVersion:2}),/format version 2/],
  [JSON.stringify({...good,extra:1}),/unrecognised fields: extra/],[JSON.stringify({...good,exportedAt:'soon'}),/export date/],[JSON.stringify({...good,exportedAt:'December 17, 2026'}),/export date/],[JSON.stringify({...good,exportedAt:'2026-02-30T00:00:00Z'}),/export date/],
  [JSON.stringify({...good,data:{...good.data,version:9}}),/newer version/]];
 for(const [text,re] of cases){const r=m.parseBackup(text);assert.match(r.errors.join(),re);assert.equal(r.data,undefined)}
 const bad=structuredClone(good);bad.data.invest[0].cost=-5;bad.data.ledger[0].date='2026-13-01';
 const r=m.parseBackup(JSON.stringify(bad));assert.equal(r.errors.length,2);assert.equal(r.data,undefined);
});
test('export refuses data that fails the check',()=>{const d=valid();d.invest[0].cost=1.5;assert.throws(()=>m.exportBackup(d),/not exported/)});
test('salvage separates valid records from rejected ones with reasons, or refuses',()=>{
 const d=valid();d.invest.push({id:'i2',name:'Bad',type:'Fund',date:'x',cost:1,value:1});d.ledger.push({...d.ledger[0]});
 const s=m.salvage(d);
 assert.deepEqual(s.data,valid());assert.equal(s.rejected.length,2);
 assert.match(s.rejected[0].errors.join(),/Investment 2: “date”/);assert.match(s.rejected[1].errors.join(),/used more than once/);
 assert.equal(m.salvage({...valid(),settings:{currency:'JPY'}}),null);assert.equal(m.salvage({...valid(),loans:{}}),null);assert.equal(m.salvage({...valid(),stray:1}),null);
});

// ---- Delete and undo (model) ---------------------------------------------------
test('removed records restore to their original position with all their data',()=>{
 const d=valid();d.ledger.push({id:'t9',name:'Later',type:'Transfer',date:'2026-12-04',amount:5});
 const before=structuredClone(d), entry=m.removeRecord(d,'ledger','t2');
 assert.equal(entry.index,1);assert.deepEqual(d.ledger.map(r=>r.id),['t1','t9']);
 m.restoreRecord(d,entry);assert.deepEqual(d,before);
 const loan=m.removeRecord(d,'loans','l1');m.restoreRecord(d,loan);assert.equal(d.loans[0].payments.length,1);
 assert.throws(()=>m.removeRecord(d,'invest','missing'),/no longer exists/);
 assert.throws(()=>m.restoreRecord(d,{key:'invest',index:0,record:d.invest[0]}),/already in your records/);
 assert.throws(()=>m.restoreRecord(d,{key:'invest',index:0,record:{id:'z'}}),/missing/);
});

// ---- App: undo -------------------------------------------------------------------
const stored=h=>JSON.parse(h.saved.get(KEY));
// The texts of every safety copy saved under KEY-prefix-<timestamp>.
const copies=(saved,prefix)=>[...saved.entries()].filter(([k])=>k.startsWith(KEY+'-'+prefix+'-')).map(([,v])=>v);
function seeded(extra){const saved=new Map([[KEY,JSON.stringify(valid())]]);return boot(saved,extra)}
test('deleting an investment, transaction or loan can be undone and the restore is saved',()=>{
 const h=seeded();
 for(const [view,rowId] of [['invest','i1'],['ledger','t1'],['loans','l1']]){
  h.click('go',{view});const before=structuredClone(stored(h)[view]);
  h.click('remove',{id:rowId});assert.equal(stored(h)[view].some(r=>r.id===rowId),false);
  assert.equal(h.get('undo').hidden,false);assert.equal(h.get('undo').textContent,'Undo delete');
  h.get('undo').onclick();assert.deepEqual(stored(h)[view],before);assert.match(h.get('toast').textContent,/restored/);
 }
 assert.equal(h.get('undo').hidden,true);
});
test('several deletions undo in reverse order; declining the confirm deletes nothing',()=>{
 const h=seeded();h.click('go',{view:'ledger'});
 h.state.answer=false;h.click('remove',{id:'t1'});assert.equal(stored(h).ledger.length,2);assert.equal(h.get('undo').hidden,true);
 h.state.answer=true;h.click('remove',{id:'t1'});h.click('remove',{id:'t2'});assert.equal(stored(h).ledger.length,0);
 h.get('undo').onclick();assert.deepEqual(stored(h).ledger.map(r=>r.id),['t2']);
 h.get('undo').onclick();assert.deepEqual(stored(h).ledger.map(r=>r.id),['t1','t2']);
});
test('undo in sample mode never touches saved data, and stacks stay separate',()=>{
 const h=seeded(), snapshot=h.saved.get(KEY);
 h.click('go',{view:'invest'});h.click('remove',{id:'i1'});const afterDelete=h.saved.get(KEY);
 h.get('demo').onclick();assert.equal(h.get('undo').hidden,true);
 h.click('go',{view:'invest'});h.click('remove',{id:'s1'});assert.equal(h.run('data().invest.length'),1);
 h.get('undo').onclick();assert.equal(h.run('data().invest.length'),2);assert.equal(h.saved.get(KEY),afterDelete);
 h.get('demo').onclick();assert.equal(h.get('undo').hidden,false);h.get('undo').onclick();assert.equal(h.saved.get(KEY),snapshot);
});

// ---- App: export / import --------------------------------------------------------
test('export downloads every record and the currency; import round-trips into another copy',()=>{
 const a=seeded();a.click('export');
 const file=a.downloads.at(-1);assert.match(file.name,/^Financial-Regret-backup-\d{4}-\d{2}-\d{2}\.json$/);
 assert.deepEqual(JSON.parse(file.text).data,valid());
 const b=boot();b.run('importText')(file.text);
 assert.deepEqual(stored(b),valid());assert.match(b.html(),/Imported 4 records/);assert.match(b.html(),/USD/);
 b.click('export');assert.deepEqual(JSON.parse(b.downloads.at(-1).text).data,valid());
});
test('import replaces only after confirmation, keeps a safety copy and can be undone',()=>{
 const h=boot();h.click('go',{view:'ledger'});h.click('add');h.submit({name:'Mine',type:'Expense',amount:'12.34',date:h.run('today()')});
 const mine=h.saved.get(KEY), backup=m.exportBackup(valid());
 h.state.answer=false;assert.equal(h.run('importText')(backup),false);assert.equal(h.saved.get(KEY),mine);
 h.state.answer=true;assert.equal(h.run('importText')(backup),true);
 assert.match(h.state.confirms.at(-1),/Replace 1 current record with 4 records/);
 assert.deepEqual(stored(h),valid());assert.deepEqual(copies(h.saved,'before-import'),[mine]);
 assert.equal(h.get('undo').textContent,'Undo import');h.get('undo').onclick();
 assert.equal(h.saved.get(KEY),mine);assert.equal(stored(h).ledger[0].amount,1234);
});
test('an invalid import changes nothing and lists every problem safely escaped',()=>{
 const h=seeded(), before=new Map(h.saved), bad=JSON.parse(m.exportBackup(valid()));
 bad.data.invest[0].cost='<img src=x onerror=alert(1)>';bad.data.ledger[0].amount=1.25;bad.data.loans[0].payments[0].date='2026-11-01';
 assert.equal(h.run('importText')(JSON.stringify(bad)),false);
 assert.deepEqual(h.saved,before);assert.equal(h.state.confirms.length,0);
 assert.match(h.html(),/Import stopped. Nothing was changed because the file has 3 problems/);
 assert.match(h.html(),/Investment 1: “cost”/);assert.doesNotMatch(h.html(),/<img/);
 for(const text of ['', 'garbage', '{"format":"financial-regret-simulator-backup","formatVersion":7}']){assert.equal(h.run('importText')(text),false);assert.deepEqual(h.saved,before)}
});
test('import and export are unavailable in sample mode, and sample data is never saved',()=>{
 const h=boot();h.get('demo').onclick();
 assert.doesNotMatch(h.html(),/data-action="export"|data-action="import"/);assert.match(h.html(),/Switch back to your data/);
 assert.equal(h.run('importText')(m.exportBackup(valid())),false);assert.equal(h.saved.size,0);
});
test('the import file picker reads the chosen file and rejects oversize files',async()=>{
 const h=boot();h.click('import');assert.equal(h.get('importFile').clicked,1);
 const pick=file=>h.get('importFile').events.change({target:{files:[file],value:'x'}});
 pick({size:6000000,text:()=>Promise.reject()});assert.match(h.html(),/too large/);assert.equal(h.saved.size,0);
 const text=m.exportBackup(valid());pick({size:text.length,text:async()=>text});
 await new Promise(r=>setImmediate(r));assert.deepEqual(stored(h),valid());
});

// ---- App: corrupted and old saved data -------------------------------------------
test('unparseable saved data locks editing, is never overwritten and can be downloaded',()=>{
 const raw='{"version":2,"settings":', saved=new Map([[KEY,raw]]), h=boot(saved);
 assert.equal(h.get('storage').hidden,false);assert.match(h.get('storage').textContent,/won’t change it/);
 assert.match(h.html(),/Saved data needs attention/);assert.match(h.html(),/valid JSON/);assert.doesNotMatch(h.html(),/data-action="salvage"/);
 h.click('go',{view:'invest'});h.click('add');assert.notEqual(h.get('editor').open,true);assert.match(h.get('toast').textContent,/needs attention/);
 h.run("edit={kind:'record',row:null,view:'invest'}");h.submit({name:'X',type:'Stock',cost:'1',value:'1',date:h.run('today()')});
 h.get('content').events.change({target:{id:'currency',value:'USD'}});
 assert.equal(saved.get(KEY),raw);assert.equal(saved.size,1);
 h.click('go',{view:'home'});h.click('rawExport');assert.equal(h.downloads.at(-1).text,raw);
});
test('one bad record does not break the app; keeping valid records is explicit and preserves the rest',()=>{
 const d=valid();d.invest.push({id:'i2',name:'<b>Bad</b>',type:'Fund',date:'2026-12-01',cost:'oops',value:1});
 const raw=JSON.stringify(d), saved=new Map([[KEY,raw]]), h=boot(saved);
 for(const view of ['home','invest','ledger','loans'])h.click('go',{view});
 h.click('go',{view:'home'});assert.match(h.html(),/Investment 2: “cost”/);assert.match(h.html(),/Keep 4 valid records/);
 h.state.answer=false;h.click('salvage');assert.equal(saved.get(KEY),raw);
 h.state.answer=true;h.click('salvage');
 assert.equal(h.downloads.at(-1).text,raw);assert.ok([...saved.keys()].some(k=>k.startsWith(KEY+'-unreadable-')&&saved.get(k)===raw));
 assert.deepEqual(stored(h),valid());assert.equal(h.get('storage').hidden,true);assert.match(h.html(),/Set aside 1/);
});
test('importing a backup over damaged saved data keeps a copy of the damaged data first',()=>{
 const saved=new Map([[KEY,'corrupt']]), h=boot(saved);
 assert.equal(h.run('importText')(m.exportBackup(valid())),true);
 assert.match(h.state.confirms[0],/saved data that failed its check/);
 assert.deepEqual(stored(h),valid());assert.ok([...saved.entries()].some(([k,v])=>k.startsWith(KEY+'-unreadable-')&&v==='corrupt'));
 assert.equal(h.get('undo').hidden,true);
});
test('data from a newer app version is left untouched',()=>{
 const raw=JSON.stringify({...valid(),version:m.SCHEMA_VERSION+1}), saved=new Map([[KEY,raw]]), h=boot(saved);
 assert.match(h.html(),/newer version/);h.click('go',{view:'invest'});h.click('add');assert.equal(saved.get(KEY),raw);assert.equal(saved.size,1);
});
test('version 1 saved data loads, keeps an original copy, and is saved as the current version on the next change',()=>{
 const raw=JSON.stringify(v1()), saved=new Map([[KEY,raw]]), h=boot(saved);
 assert.equal(saved.get(KEY+'-original-v1'),raw);assert.equal(h.get('storage').hidden,true);assert.match(h.html(),/USD/);
 h.click('go',{view:'ledger'});h.click('remove',{id:'t2'});
 assert.equal(stored(h).version,m.SCHEMA_VERSION);assert.deepEqual(stored(h).accounts,[]);assert.equal(stored(h).settings.currency,'USD');
 boot(saved);assert.equal(saved.get(KEY+'-original-v1'),raw);
});
test('a browser that blocks reading locks the app; one that blocks saving says so',()=>{
 const writes=[], h=boot(new Map(),{storage:{getItem(){throw Error('denied')},setItem:(k,v)=>writes.push(k)}});
 assert.match(h.get('storage').textContent,/couldn’t be read/);assert.match(h.html(),/didn’t allow the app to read/);assert.doesNotMatch(h.html(),/rawExport/);
 h.click('go',{view:'invest'});h.click('add');assert.deepEqual(writes,[]);
 const full=boot(new Map(),{storage:{getItem:()=>null,setItem(){throw Error('quota')}}});
 full.click('go',{view:'ledger'});full.click('add');full.submit({name:'X',type:'Income',amount:'1',date:full.run('today()')});
 assert.match(full.get('storage').textContent,/blocked local saving/);assert.match(full.get('toast').textContent,/Not saved/);
 assert.equal(full.run('importText')(m.exportBackup(valid())),false);assert.match(full.html(),/didn’t save|wouldn’t store/);
});
test('entry forms enforce the same schema as stored data',()=>{
 const h=boot();h.click('go',{view:'invest'});h.click('add');
 h.submit({name:'x'.repeat(71),type:'Stock',cost:'1',value:'1',date:h.run('today()')});
 assert.match(h.get('error').textContent,/“name” must be text of 1–70/);assert.equal(h.saved.size,0);
 h.submit({name:'Ok',type:'Rocket',cost:'1',value:'1',date:h.run('today()')});assert.match(h.get('error').textContent,/“type”/);assert.equal(h.saved.size,0);
});

// ==== Phase 2: accounts ============================================================
const acct=(id,name,type,currency,opening,extra={})=>({id,name,type,currency,opening,openingDate:'2026-11-01',created:'2026-11-01',archived:false,...extra});
const accts=()=>({version:4,settings:{currency:'PKR'},
 accounts:[acct('a1','Wallet','cash','PKR',500000),acct('a2','Main bank','bank','PKR',10000000,{created:'2026-11-02',description:'Salary account'}),acct('a3','Rainy day','savings','PKR',0),
  acct('a4','Card','credit','PKR',-200000),acct('a5','Broker cash','investment','PKR',300000),acct('a6','US bank','bank','USD',100000),acct('a7','Old wallet','cash','PKR',0,{archived:true})],
 invest:[{id:'i1',name:'Fund A',type:'Fund',date:'2026-12-01',cost:1000000,value:1200000}],
 ledger:[{id:'t1',name:'Salary',type:'Income',date:'2026-12-01',amount:5000000,account:'a2'},{id:'t2',name:'Groceries',type:'Expense',date:'2026-12-02',amount:150000,account:'a4'},
  {id:'t3',name:'Pay card',type:'Transfer',date:'2026-12-03',amount:200000,from:'a2',to:'a4'},{id:'t4',name:'Save',type:'Transfer',date:'2026-12-04',amount:1000000,from:'a2',to:'a3'},
  {id:'t5',name:'Freelance',type:'Income',date:'2026-12-05',amount:50000,account:'a6'},{id:'t6',name:'Cash spend',type:'Expense',date:'2026-12-05',amount:10000},
  {id:'t7',name:'Old transfer',type:'Transfer',date:'2026-10-01',amount:777},
  {id:'t8',name:'Old wallet in',type:'Income',date:'2026-11-05',amount:2000,account:'a7'},{id:'t9',name:'Old wallet out',type:'Expense',date:'2026-11-06',amount:2000,account:'a7'}],
 loans:[]});
const balances=(d,asOf)=>Object.fromEntries(m.accountBalances(d,asOf));
const EXPECTED={a1:500000,a2:13800000,a3:1000000,a4:-150000,a5:300000,a6:150000,a7:0};

test('accounts: the full fixture is valid, description is optional and every field is checked',()=>{
 assert.deepEqual(m.validateData(accts()),[]);
 const bad=[[{type:'loan'},/“type” must be one of/],[{currency:'JPY'},/“currency”/],[{opening:1.5},/“opening”/],[{opening:'5'},/“opening”/],[{opening:m.MAX_CENTS+1},/“opening”/],
  [{openingDate:'2026-02-30'},/“openingDate”/],[{created:undefined},/“created”/],[{archived:'no'},/“archived” must be true or false/],[{description:''},/“description” must be text of 1–200/],
  [{description:'x'.repeat(201)},/“description”/],[{balance:5},/“balance” is not a recognised field/],[{openingDate:'2026-11-05',created:'2026-11-01'},/opening balance date can’t be after/],
  [{name:' '},/“name”/],[{id:''},/“id”/]];
 for(const [change,re] of bad){const a={...acct('x','X','bank','PKR',0),...change};if(change.created===undefined&&'created' in change)delete a.created;assert.match(m.recordErrors('accounts',a).join(),re)}
});
test('accounts: credit opening balances are stored as 0 or less, other types as 0 or more',()=>{
 assert.match(m.recordErrors('accounts',acct('c','Card','credit','PKR',100)).join(),/credit account’s opening balance/);
 assert.deepEqual(m.recordErrors('accounts',acct('c','Card','credit','PKR',-100)),[]);
 for(const type of ['cash','bank','savings','investment'])assert.match(m.recordErrors('accounts',acct('b','B',type,'PKR',-1)).join(),/can’t be negative/);
});
test('transactions: account references are checked and invalid ones reported, never dropped',()=>{
 const d=accts();
 d.ledger.push({id:'x1',name:'Ghost',type:'Income',date:'2026-12-06',amount:1,account:'nope'},
  {id:'x2',name:'Loop',type:'Transfer',date:'2026-12-06',amount:1,from:'a2',to:'a2'},
  {id:'x3',name:'Half',type:'Transfer',date:'2026-12-06',amount:1,from:'a2'},
  {id:'x4',name:'Mixed',type:'Transfer',date:'2026-12-06',amount:1,account:'a2'},
  {id:'x5',name:'Odd',type:'Expense',date:'2026-12-06',amount:1,from:'a2'},
  {id:'x6',name:'FX',type:'Transfer',date:'2026-12-06',amount:1,from:'a2',to:'a6'},
  {id:'x7',name:'Early',type:'Income',date:'2026-10-31',amount:1,account:'a1'},
  {id:'x8',name:'Bad ref',type:'Income',date:'2026-12-06',amount:1,account:42});
 const e=m.validateData(d).join('\n');
 for(const re of [/Transaction 10: its “account” account “nope” doesn’t exist/,/Transaction 11: can’t transfer to the same account/,/Transaction 12: a transfer needs both/,
  /Transaction 13: a transfer uses “from” and “to”, not “account”/,/Transaction 14: only transfers can have/,/Transaction 15: a transfer can’t move money between PKR and USD/,
  /Transaction 16: is dated before the opening balance date of account “Wallet”/,/Transaction 17: “account” must be a text ID/])assert.match(e,re);
});
test('balances: opening + income − expenses ± transfers, each transaction counted exactly once',()=>{
 const d=accts();assert.deepEqual(balances(d,'2026-12-10'),EXPECTED);
 // Transfers only move money: the total across PKR accounts changes only by PKR account income and expenses.
 const pkr=d.accounts.filter(a=>a.currency==='PKR'), open=pkr.reduce((v,a)=>v+a.opening,0), b=balances(d,'2026-12-10');
 assert.equal(pkr.reduce((v,a)=>v+b[a.id],0),open+5000000-150000+2000-2000);
 // Unassigned transactions and old transfers without accounts change no account.
 const without=accts();without.ledger=without.ledger.filter(r=>r.account||r.from);assert.deepEqual(balances(without,'2026-12-10'),EXPECTED);
 for(const v of Object.values(b))assert.ok(Number.isSafeInteger(v));
});
test('balances: dates after the as-of day are left out; with no as-of day every transaction counts',()=>{
 const d=accts();
 assert.deepEqual(balances(d,'2026-12-01'),{...EXPECTED,a2:15000000,a3:0,a4:-200000,a6:100000});
 d.ledger.push({id:'f',name:'Later',type:'Income',date:'2026-12-31',amount:1,account:'a1'});
 assert.equal(balances(d,'2026-12-10').a1,500000);assert.equal(balances(d).a1,500001);
});
test('credit accounts: purchases increase what is owed, payments by transfer reduce it',()=>{
 const d=accts();assert.equal(balances(d,'2026-12-02').a4,-350000);assert.equal(balances(d,'2026-12-03').a4,-150000);
});
test('dashboard totals are grouped by currency, separate investment cash and credit, and skip archived accounts',()=>{
 const t=m.accountTotals(accts(),'2026-12-10');
 assert.deepEqual(t,[{currency:'PKR',cash:500000,bank:13800000,savings:1000000,investment:300000,credit:-150000,available:15300000,creditOwed:150000},
  {currency:'USD',cash:0,bank:150000,savings:0,investment:0,credit:0,available:150000,creditOwed:0}]);
 const d=accts();d.settings.currency='USD';assert.equal(m.accountTotals(d,'2026-12-10')[0].currency,'USD');
 // Investment holdings never feed account totals.
 const more=accts();more.invest[0].value=999999999;assert.deepEqual(m.accountTotals(more,'2026-12-10'),t);
});
test('monthly income and expenses stay in the workspace currency and exclude transfers',()=>{
 const d=accts(), s=m.summary(d,'2026-12-10');
 assert.equal(s.incoming,5000000);assert.equal(s.outgoing,160000);assert.equal(m.otherCurrencyCount(d,'2026-12-10'),1);
 assert.equal(m.otherCurrencyCount(valid(),'2026-12-10'),0);
});
test('transaction currency comes from its account, never from a conversion',()=>{
 const d=accts(), cur=m.currencyOf(d), by=id=>cur(d.ledger.find(r=>r.id===id));
 assert.equal(by('t1'),'PKR');assert.equal(by('t5'),'USD');assert.equal(by('t6'),'PKR');assert.equal(by('t7'),'PKR');
 d.settings.currency='GBP';assert.equal(m.currencyOf(d)(d.ledger[4]),'USD');assert.equal(d.ledger[4].amount,50000);
});
test('the workspace currency locks only while records depend on it',()=>{
 const d=m.fresh();assert.equal(m.currencyLocked(d),false);
 d.accounts=[acct('a','A','bank','USD',5)];d.ledger=[{id:'t',name:'In',type:'Income',date:'2026-12-01',amount:1,account:'a'}];assert.equal(m.currencyLocked(d),false);
 d.ledger.push({id:'u',name:'No account',type:'Income',date:'2026-12-01',amount:1});assert.equal(m.currencyLocked(d),true);
 assert.equal(m.currencyLocked({...m.fresh(),invest:valid().invest}),true);assert.equal(m.currencyLocked({...m.fresh(),loans:valid().loans}),true);
});
test('saveRecord is atomic: a rejected transfer changes neither account, a valid one changes both',()=>{
 const d=accts(), before=JSON.stringify(d), list=d.ledger;
 const tries=[{from:'a2',to:'a2'},{from:'a2',to:'a6'},{from:'a2',to:'zz'},{from:'a2'},{}];
 for(const refs of tries){assert.throws(()=>m.saveRecord(d,'ledger',{id:'n',name:'T',type:'Transfer',date:'2026-12-06',amount:100,...refs}));assert.equal(JSON.stringify(d),before);assert.equal(d.ledger,list)}
 assert.throws(()=>m.saveRecord(d,'ledger',{id:'n',name:'T',type:'Transfer',date:'2026-12-06',amount:100}),/Choose the account/);
 m.saveRecord(d,'ledger',{id:'n',name:'T',type:'Transfer',date:'2026-12-06',amount:100,from:'a1',to:'a3'});
 const b=balances(d,'2026-12-10');assert.equal(b.a1,EXPECTED.a1-100);assert.equal(b.a3,EXPECTED.a3+100);
});
test('saveRecord keeps history rules: archived accounts, old transfers, currencies and account types',()=>{
 const d=accts(), t9=d.ledger.find(r=>r.id==='t9');
 assert.throws(()=>m.saveRecord(d,'ledger',{id:'n',name:'X',type:'Income',date:'2026-12-06',amount:1,account:'a7'}),/archived and can’t receive new transactions/);
 assert.throws(()=>m.saveRecord(d,'ledger',{...d.ledger[0],account:'a7'},'t1'),/archived/);
 m.saveRecord(d,'ledger',{...t9,name:'Renamed'},'t9');assert.equal(d.ledger.find(r=>r.id==='t9').name,'Renamed');
 assert.throws(()=>m.saveRecord(d,'ledger',{...t9,amount:1},'t9'),/archived, but its balance isn’t zero/);
 m.saveRecord(d,'ledger',{id:'t7',name:'Old transfer, renamed',type:'Transfer',date:'2026-10-01',amount:777},'t7');
 assert.throws(()=>m.saveRecord(d,'ledger',{...d.ledger.find(r=>r.id==='t5'),account:'a1'},'t5'),/instead of USD/);
 assert.throws(()=>m.saveRecord(d,'ledger',{id:'t5',name:'Freelance',type:'Income',date:'2026-12-05',amount:50000},'t5'),/Amounts are never converted/);
 const a2=d.accounts.find(a=>a.id==='a2');
 assert.throws(()=>m.saveRecord(d,'accounts',{...a2,currency:'USD'},'a2'),/currency can’t be changed/);
 assert.throws(()=>m.saveRecord(d,'accounts',{...a2,type:'credit',opening:0},'a2'),/credit and non-credit/);
 m.saveRecord(d,'accounts',{...a2,type:'savings'},'a2');assert.equal(d.accounts.find(a=>a.id==='a2').type,'savings');
 assert.throws(()=>m.saveRecord(d,'accounts',{...a2,openingDate:'2026-12-02',created:'2026-12-02'},'a2'),/dated before the opening balance date/);
 assert.throws(()=>m.saveRecord(d,'ledger',{id:'x',name:'X',type:'Income',date:'2026-12-06',amount:1},'missing'),/no longer exists/);
});
test('archiving needs a zero balance; archived accounts keep history and can be reactivated',()=>{
 const d=accts();
 assert.throws(()=>m.setArchived(d,'a1',true),/exactly zero/);assert.equal(d.accounts[0].archived,false);
 m.setArchived(d,'a3',false);m.saveRecord(d,'ledger',{id:'back',name:'Back',type:'Transfer',date:'2026-12-07',amount:1000000,from:'a3',to:'a2'});
 m.setArchived(d,'a3',true);assert.equal(d.accounts[2].archived,true);
 assert.ok(d.ledger.some(r=>r.to==='a3'));assert.deepEqual(m.validateData(d),[]);
 m.setArchived(d,'a7',false);assert.equal(d.accounts[6].archived,false);
 const bad=accts();bad.accounts[0].archived=true;assert.match(m.validateData(bad).join(),/Account 1 \(“Wallet”\): is archived, but its balance isn’t zero/);
 assert.throws(()=>m.setArchived(d,'nope',true),/no longer exists/);
});
test('accounts with transactions cannot be deleted; others can be deleted and restored',()=>{
 const d=accts();
 for(const id of ['a2','a4','a7'])assert.throws(()=>m.removeRecord(d,'accounts',id),/Archive it instead/);
 assert.equal(d.accounts.length,7);
 const gone=m.removeRecord(d,'accounts','a5');assert.equal(d.accounts.length,6);m.restoreRecord(d,gone);assert.deepEqual(d,accts());
 // A deleted transaction can't come back pointing at an account that no longer exists.
 const tx=m.removeRecord(d,'ledger','t5');m.removeRecord(d,'accounts','a6');
 assert.throws(()=>m.restoreRecord(d,tx),/“account” account “a6” doesn’t exist/);assert.equal(d.ledger.some(r=>r.id==='t5'),false);
});
test('migration 2 → 3 adds an empty account list and keeps every transaction as it was',()=>{
 const old=v2(), snapshot=JSON.stringify(old), r=m.migrate(old);
 assert.equal(r.from,2);assert.deepEqual(r.data.accounts,[]);assert.deepEqual(r.data.ledger,old.ledger);assert.equal(JSON.stringify(old),snapshot);
 assert.deepEqual(m.validateData(r.data),[]);
 assert.throws(()=>m.migrate({...v2(),accounts:[]}),/unexpected “accounts”/);
 assert.deepEqual(m.migrate(v1()).data,valid());
 const legacy=v2();legacy.ledger.push({id:'old',name:'Old transfer',type:'Transfer',date:'2026-12-01',amount:5});
 assert.deepEqual(m.validateData(m.migrate(legacy).data),[]);
});
test('backups preserve accounts, references, currencies, archived state and history exactly',()=>{
 const text=m.exportBackup(accts()), r=m.parseBackup(text);
 assert.deepEqual(r.errors,[]);assert.deepEqual(r.data,accts());
 assert.deepEqual(balances(r.data,'2026-12-10'),EXPECTED);assert.deepEqual(m.parseBackup(m.exportBackup(r.data)).data,accts());
 const broken=JSON.parse(text);broken.data.ledger[0].account='missing';broken.data.accounts[5].currency='XXX';
 const bad=m.parseBackup(JSON.stringify(broken));assert.equal(bad.data,undefined);
 assert.match(bad.errors.join(),/“account” account “missing” doesn’t exist/);assert.match(bad.errors.join(),/Account 6: “currency”/);
});
test('salvage keeps accounts and sets aside transactions whose accounts were rejected',()=>{
 const d=accts();d.accounts[5].currency='XXX';
 const s=m.salvage(d);
 assert.deepEqual(s.data.accounts.map(a=>a.id),['a1','a2','a3','a4','a5','a7']);
 assert.deepEqual(s.rejected.map(x=>x.record.id),['a6','t5']);assert.match(s.rejected[1].errors.join(),/doesn’t exist/);
 const archived=accts();archived.ledger[8].amount=-1;assert.equal(m.salvage(archived),null);
});
test('recent account transactions are newest first, limited, and skip unassigned ones',()=>{
 const d=accts();
 assert.deepEqual(m.recentAccountTransactions(d).map(r=>r.id),['t5','t4','t3','t2','t1','t9','t8']);
 assert.deepEqual(m.recentAccountTransactions(d,2).map(r=>r.id),['t5','t4']);
});

// ---- App: accounts -----------------------------------------------------------
const seededAccounts=extra=>boot(new Map([[KEY,JSON.stringify(accts())]]),extra);
test('the sample includes linked accounts that pass the data check and are never saved',()=>{
 const h=boot();h.get('demo').onclick();
 assert.equal(h.run('validateData(sample()).length'),0);
 h.click('go',{view:'accounts'});assert.match(h.html(),/Sample bank account/);assert.match(h.html(),/Sample credit card/);assert.match(h.html(),/owed/);
 assert.equal(h.saved.size,0);
});
test('accounts page shows per-currency totals, credit owed, balances and recent transactions',()=>{
 const h=seededAccounts();h.click('go',{view:'accounts'});const html=h.html();
 assert.match(h.get('title').textContent,/Accounts/);
 for(const re of [/PKR ACCOUNTS/,/USD ACCOUNTS/,/Available cash<\/span><strong class="">PKR\s+153,000/,/Credit owed<\/span><strong class="negative">PKR\s+1,500/,/USD\s+1,500/,
  /Investment accounts<\/span><strong class="">PKR\s+3,000/,/Main bank/,/Salary account/,/PKR\s+138,000/,/PKR\s+1,500 owed/,/Recent account transactions/,/Archived accounts/,/Old wallet/])assert.match(html,re);
 assert.doesNotMatch(html,/12,000/);// investment holding value is not on the accounts page
});
test('adding accounts: own currency, credit entered as amount owed and stored negative',()=>{
 const h=boot(), t=h.run('today()');h.click('go',{view:'accounts'});
 h.click('add');assert.match(h.get('fields').innerHTML,/<option value="PKR" selected>/);
 h.submit({name:'US bank',type:'bank',currency:'USD',opening:'1000.50',date:t,description:''});assert.equal(h.get('error').textContent,'');
 h.click('add');h.get('fields').events.change({target:{name:'type',value:'credit'}});assert.equal(h.get('openingLabel').textContent,'Amount owed at opening');
 h.submit({name:'Card',type:'credit',currency:'PKR',opening:'500',date:t,description:'  Visa  '});
 const [bank,card]=stored(h).accounts;
 assert.equal(bank.currency,'USD');assert.equal(bank.opening,100050);assert.equal('description' in bank,false);assert.equal(bank.created,t);assert.equal(bank.archived,false);
 assert.equal(card.opening,-50000);assert.equal(card.description,'Visa');
 assert.match(h.html(),/USD\s+1,000\.5/);assert.match(h.html(),/PKR\s+500 owed/);
 h.click('add');h.submit({name:'Future',type:'cash',currency:'PKR',opening:'1',date:h.run('shift(today(),1)'),description:''});
 assert.match(h.get('error').textContent,/today or an earlier date/);assert.equal(stored(h).accounts.length,2);
 h.click('edit',{id:card.id});assert.doesNotMatch(h.get('fields').innerHTML,/value="bank"/);assert.match(h.get('fields').innerHTML,/can’t be changed/);
});
test('transactions link to accounts; a same-account or cross-currency transfer changes nothing',()=>{
 const h=seededAccounts(), t=h.run('today()');h.click('go',{view:'ledger'});
 h.click('add');assert.match(h.get('fields').innerHTML,/name="account"/);assert.doesNotMatch(h.get('fields').innerHTML,/Old wallet/);
 h.get('fields').events.change({target:{name:'type',value:'Transfer'}});assert.match(h.get('acctFields').innerHTML,/name="from"/);assert.match(h.get('acctFields').innerHTML,/name="to"/);
 const before=h.saved.get(KEY);
 h.submit({name:'Loop',type:'Transfer',from:'a1',to:'a1',amount:'10',date:t});assert.match(h.get('error').textContent,/same account/);
 h.submit({name:'FX',type:'Transfer',from:'a2',to:'a6',amount:'10',date:t});assert.match(h.get('error').textContent,/No currency conversion/);
 h.submit({name:'Nowhere',type:'Transfer',from:'',to:'',amount:'10',date:t});assert.match(h.get('error').textContent,/Choose the account/);
 assert.equal(h.saved.get(KEY),before);
 h.submit({name:'Top up wallet',type:'Transfer',from:'a2',to:'a1',amount:'100',date:t});assert.equal(h.get('error').textContent,'');
 const b=Object.fromEntries(h.run('accountBalances(data(),today())'));assert.equal(b.a1,EXPECTED.a1+10000);assert.equal(b.a2,EXPECTED.a2-10000);
 assert.match(h.html(),/Main bank → Wallet/);assert.match(h.html(),/no accounts \(recorded before accounts\)/);assert.match(h.html(),/USD\s+500/);
 assert.match(h.html(),/1 in other currencies not included/);
});
test('without any accounts, transfers explain that accounts are needed',()=>{
 const h=boot(), t=h.run('today()');h.click('go',{view:'ledger'});h.click('add');
 h.get('fields').events.change({target:{name:'type',value:'Transfer'}});assert.match(h.get('acctFields').innerHTML,/Add accounts on the Accounts page first/);
 h.submit({name:'Move',type:'Transfer',amount:'5',date:t});assert.match(h.get('error').textContent,/Choose the account/);assert.equal(h.saved.size,0);
 h.submit({name:'Pay',type:'Income',amount:'5',date:t});assert.equal(stored(h).ledger.length,1);
});
test('archive needs a zero balance, hides the account from new transactions, and can be undone by reactivating',()=>{
 const h=seededAccounts(), t=h.run('today()');h.click('go',{view:'accounts'});
 h.click('archive',{id:'a1'});assert.match(h.get('toast').textContent,/exactly zero/);assert.equal(stored(h).accounts[0].archived,false);
 h.click('archive',{id:'a3'});assert.match(h.get('toast').textContent,/exactly zero/);
 h.click('go',{view:'ledger'});h.click('add');h.submit({name:'Empty savings',type:'Transfer',from:'a3',to:'a2',amount:'10000',date:t});
 h.click('go',{view:'accounts'});h.click('archive',{id:'a3'});assert.match(h.get('toast').textContent,/archived/);assert.equal(stored(h).accounts[2].archived,true);
 h.click('go',{view:'ledger'});h.click('add');assert.doesNotMatch(h.get('fields').innerHTML,/Rainy day/);
 h.submit({name:'Sneak',type:'Income',account:'a3',amount:'1',date:t});assert.match(h.get('error').textContent,/archived/);
 assert.match(h.html(),/Rainy day \(archived\)/);
 h.click('go',{view:'accounts'});h.click('reactivate',{id:'a3'});assert.equal(stored(h).accounts[2].archived,false);
});
test('deleting an account with history is refused; an unused one can be deleted and undone',()=>{
 const h=seededAccounts();h.click('go',{view:'accounts'});
 h.click('remove',{id:'a2'});assert.match(h.get('toast').textContent,/Archive it instead/);assert.equal(stored(h).accounts.length,7);assert.equal(h.state.confirms.length,0);
 h.click('remove',{id:'a5'});assert.equal(stored(h).accounts.length,6);assert.equal(h.get('undo').hidden,false);
 h.get('undo').onclick();assert.deepEqual(stored(h),accts());
});
test('changing the workspace currency never relabels existing records',()=>{
 const h=boot(), t=h.run('today()');h.click('go',{view:'accounts'});h.click('add');
 h.submit({name:'Euro account',type:'bank',currency:'EUR',opening:'10',date:t,description:''});
 h.click('go',{view:'ledger'});h.click('add');h.submit({name:'Interest',type:'Income',account:stored(h).accounts[0].id,amount:'1',date:t});
 h.click('go',{view:'home'});assert.match(h.html(),/id="currency"/);
 h.get('content').events.change({target:{id:'currency',value:'USD'}});
 assert.equal(stored(h).settings.currency,'USD');assert.equal(stored(h).accounts[0].currency,'EUR');assert.equal(stored(h).ledger[0].amount,100);
 h.click('go',{view:'ledger'});h.click('add');h.submit({name:'Cash gift',type:'Income',account:'',amount:'1',date:t});
 h.click('go',{view:'home'});assert.doesNotMatch(h.html(),/id="currency"/);
 h.get('content').events.change({target:{id:'currency',value:'GBP'}});assert.equal(stored(h).settings.currency,'USD');
});
test('a version 2 saved workspace upgrades on load, keeps its original and still round-trips through backup',()=>{
 const raw=JSON.stringify(v2()), saved=new Map([[KEY,raw]]), h=boot(saved);
 assert.equal(saved.get(KEY+'-original-v2'),raw);assert.equal(h.get('storage').hidden,true);
 h.click('export');assert.deepEqual(JSON.parse(h.downloads.at(-1).text).data,valid());
 const other=boot();assert.equal(other.run('importText')(raw),true);assert.deepEqual(stored(other),valid());
});
test('account data survives an export and import through the app unchanged',()=>{
 const a=seededAccounts();a.click('export');
 const b=boot();assert.equal(b.run('importText')(a.downloads.at(-1).text),true);
 assert.deepEqual(stored(b),accts());assert.match(b.state.confirms[0],/with 17 records/);
 b.click('go',{view:'accounts'});assert.match(b.html(),/Old wallet/);assert.match(b.html(),/USD ACCOUNTS/);
});

// ==== Fixes from the audit: build reliability and data safety =======================
const src=name=>fs.readFileSync(path.join(__dirname,name),'utf8').replace(/\r\n/g,'\n');
const SCRIPTS=['model.js','insights.js','parts.js','charts.js','search.js','filters.js','notices.js','whatif.js','simulator.js','ui.js'];
test('H1: the built index.html contains exactly the current source files',()=>{
 const html=fs.readFileSync(BUILT,'utf8');
 assert.ok(html.startsWith('<!doctype html>'));assert.ok(html.endsWith('</script></body></html>'));
 assert.equal(html.match(/<style>([\s\S]*)<\/style>/)[1],src('style.css'),'style.css changed: run python build.py');
 assert.equal(html.match(/<\/head><body>([\s\S]*?)<script>/)[1],src('body.html'),'body.html changed: run python build.py');
 assert.equal(html.match(/<script>([\s\S]*)<\/script>/)[1],SCRIPTS.map(src).join('\n'),'an app script changed: run python build.py');
 assert.equal(html.match(/<script data-part="theme">([\s\S]*?)<\/script><\/head>/)[1],src('theme.js'),'theme.js changed: run python build.py');
 assert.match(src('build.py'),/'index\.html'/);assert.doesNotMatch(src('build.py')+src('README.md'),/Open-Me/);
});
test('M4: app tests use a fixed clock, so month totals don’t depend on the real date',()=>{
 const dec=seededAccounts();assert.equal(dec.run('today()'),'2026-12-17');
 dec.click('go',{view:'ledger'});assert.match(dec.html(),/1 in other currencies not included/);
 const jan=seededAccounts({now:'2027-01-03T12:00:00'});assert.equal(jan.run('today()'),'2027-01-03');
 jan.click('go',{view:'ledger'});assert.doesNotMatch(jan.html(),/other currencies not included/);
 assert.match(jan.html(),/Income this month<\/span><strong class="">PKR\s+0</);
});
test('H2: deleting a transaction on an archived account is refused and changes nothing',()=>{
 const d=accts(), before=JSON.stringify(d);
 assert.match(m.removalProblem(d,'ledger','t9'),/archived account “Old wallet”.*Reactivate the account first/);
 assert.throws(()=>m.removeRecord(d,'ledger','t9'),/archived account/);assert.equal(JSON.stringify(d),before);
 assert.equal(m.removalProblem(d,'ledger','t1'),null);assert.equal(m.removalProblem(d,'ledger','nope'),'That entry no longer exists.');
 m.setArchived(d,'a7',false);m.removeRecord(d,'ledger','t9');
 assert.equal(d.ledger.some(r=>r.id==='t9'),false);assert.deepEqual(m.validateData(d),[]);
});
test('H2: the app refuses that deletion before asking, and saving carries on normally',()=>{
 const h=seededAccounts(), before=h.saved.get(KEY), t=h.run('today()');h.click('go',{view:'ledger'});
 h.click('remove',{id:'t9'});
 assert.match(h.get('toast').textContent,/Reactivate the account first/);assert.equal(h.state.confirms.length,0);
 assert.equal(h.saved.get(KEY),before);assert.equal(h.get('storage').hidden,true);assert.equal(h.get('undo').hidden,true);
 h.click('add');h.submit({name:'Later',type:'Income',account:'a1',amount:'5',date:t});
 assert.match(h.get('toast').textContent,/Entry saved/);assert.equal(stored(h).ledger.length,10);
});
test('H2: a failed save is not permanent; saving resumes once the problem is resolved',()=>{
 let blocked=true;const saved=new Map();
 const h=boot(saved,{storage:{getItem:k=>saved.get(k)??null,setItem:(k,v)=>{if(blocked)throw Error('quota');saved.set(k,v)}}}), t=h.run('today()');
 h.click('go',{view:'ledger'});h.click('add');h.submit({name:'A',type:'Income',amount:'1',date:t});
 assert.match(h.get('storage').textContent,/blocked local saving/);assert.equal(saved.size,0);
 blocked=false;h.click('add');h.submit({name:'B',type:'Income',amount:'2',date:t});
 assert.equal(h.get('storage').hidden,true);assert.deepEqual(stored(h).ledger.map(r=>r.name),['A','B']);
 // A change that fails the data check is not saved; once it is corrected, saving works again.
 h.run('data().ledger[0].amount=1.5');assert.equal(h.run('persist()'),false);h.run('render()');
 assert.match(h.get('storage').textContent,/failed the data check/);assert.equal(stored(h).ledger[0].amount,100);
 h.run('data().ledger[0].amount=150');assert.equal(h.run('persist()'),true);h.run('render()');
 assert.equal(h.get('storage').hidden,true);assert.equal(stored(h).ledger[0].amount,150);
});
test('H3: an undo entry is never restored under a different workspace currency',()=>{
 const d=valid(), e=m.removeRecord(d,'invest','i1');assert.equal(e.currency,'USD');
 d.settings.currency='PKR';assert.throws(()=>m.restoreRecord(d,e),/recorded in USD.*never converted/);assert.equal(d.invest.length,0);
 d.settings.currency='USD';m.restoreRecord(d,e);assert.deepEqual(d,valid());
 const a=accts();assert.equal(m.removeRecord(a,'ledger','t1').currency,undefined);assert.equal(m.removeRecord(a,'ledger','t6').currency,'PKR');
 assert.equal(m.removeRecord(a,'accounts','a5').currency,undefined);
});
test('H3: the workspace currency stays fixed while Undo can restore an entry recorded in it',()=>{
 const h=boot(new Map([[KEY,JSON.stringify({...m.fresh(),settings:{currency:'USD'},invest:valid().invest})]]));
 h.click('go',{view:'invest'});h.click('remove',{id:'i1'});
 h.click('go',{view:'home'});assert.doesNotMatch(h.html(),/id="currency"/);assert.match(h.html(),/Undo can still restore a deleted entry recorded in USD/);
 h.get('content').events.change({target:{id:'currency',value:'PKR'}});assert.equal(stored(h).settings.currency,'USD');
 h.get('undo').onclick();assert.equal(stored(h).settings.currency,'USD');assert.deepEqual(stored(h).invest,valid().invest);
 // An entry with its own account currency doesn't hold the workspace currency.
 const g=boot(new Map([[KEY,JSON.stringify({...m.fresh(),accounts:[acct('a','A','bank','EUR',0)],ledger:[{id:'t',name:'In',type:'Income',date:'2026-12-01',amount:1,account:'a'}]})]]));
 g.click('go',{view:'ledger'});g.click('remove',{id:'t'});g.click('go',{view:'home'});assert.match(g.html(),/id="currency"/);
 g.get('content').events.change({target:{id:'currency',value:'GBP'}});assert.equal(stored(g).settings.currency,'GBP');
});
test('M1: a failed undo keeps its entry, explains why, and works once the problem is fixed',()=>{
 const start={...m.fresh(),accounts:[acct('a','A','bank','PKR',100000),acct('b','B','bank','PKR',0)],ledger:[{id:'x',name:'Bill',type:'Expense',date:'2026-12-01',amount:10000,account:'a'}]};
 const h=boot(new Map([[KEY,JSON.stringify(start)]])), t=h.run('today()');
 h.click('go',{view:'ledger'});h.click('remove',{id:'x'});
 h.click('add');h.submit({name:'Move',type:'Transfer',from:'a',to:'b',amount:'1000',date:t});
 h.click('go',{view:'accounts'});h.click('archive',{id:'a'});assert.equal(stored(h).accounts[0].archived,true);
 h.get('undo').onclick();
 assert.match(h.get('toast').textContent,/Couldn’t undo: .*archived account “A”.*Reactivate.*try Undo again/);
 assert.equal(h.get('undo').hidden,false);assert.equal(h.run('undo.personal.length'),1);assert.equal(stored(h).ledger.some(r=>r.id==='x'),false);
 h.click('reactivate',{id:'a'});h.get('undo').onclick();
 assert.match(h.get('toast').textContent,/Entry restored/);assert.equal(stored(h).ledger.some(r=>r.id==='x'),true);assert.equal(h.get('undo').hidden,true);
});
test('M2: every import keeps its own safety copy; earlier copies are never overwritten',()=>{
 const h=boot(new Map([[KEY+'-before-import','legacy copy']])), t=h.run('today()');
 h.click('go',{view:'ledger'});h.click('add');h.submit({name:'ORIGINAL',type:'Income',amount:'1',date:t});
 const mine=h.saved.get(KEY);
 assert.equal(h.run('importText')(m.exportBackup({...valid(),ledger:[valid().ledger[0]]})),true);const first=h.saved.get(KEY);
 assert.equal(h.run('importText')(m.exportBackup(valid())),true);
 assert.deepEqual(copies(h.saved,'before-import'),[mine,first]);assert.equal(h.saved.get(KEY+'-before-import'),'legacy copy');
 h.get('undo').onclick();assert.equal(h.saved.get(KEY),first);
});
test('L1: if the original-version copy can’t be stored, nothing is saved until it can',()=>{
 const raw=JSON.stringify(v2()), saved=new Map([[KEY,raw]]);let refuse=true;
 const h=boot(saved,{storage:{getItem:k=>saved.get(k)??null,setItem:(k,v)=>{if(refuse&&k.includes('-original-'))throw Error('quota');saved.set(k,v)}}});
 assert.equal(h.get('storage').hidden,false);assert.match(h.get('storage').textContent,/wouldn’t store a copy of your version 2 data/);
 h.click('go',{view:'ledger'});h.click('remove',{id:'t2'});
 assert.equal(saved.get(KEY),raw);assert.equal(saved.size,1);assert.match(h.get('toast').textContent,/this session only/);
 refuse=false;h.click('remove',{id:'t1'});
 assert.equal(saved.get(KEY+'-original-v2'),raw);assert.equal(stored(h).version,4);assert.deepEqual(stored(h).ledger,[]);assert.equal(h.get('storage').hidden,true);
});
test('L1: a different existing original copy is kept, and the new original is stored beside it',()=>{
 const raw=JSON.stringify(v2()), saved=new Map([[KEY,raw],[KEY+'-original-v2','older']]);boot(saved);
 assert.equal(saved.get(KEY+'-original-v2'),'older');assert.deepEqual(copies(saved,'original-v2'),[raw]);
 const again=new Map([[KEY,raw],[KEY+'-original-v2',raw]]);boot(again);assert.equal(again.size,2);
});
test('backups and bare saved data from versions 1 to 4 all import through the app',()=>{
 for(const [name,data] of [['v1',v1()],['v2',v2()],['v3',{...valid(),version:3}],['v4',valid()]]){
  const file=JSON.stringify({format:m.BACKUP_FORMAT,formatVersion:1,exportedAt:'2026-12-01T00:00:00.000Z',data});
  for(const text of [file,JSON.stringify(data)]){const h=boot();assert.equal(h.run('importText')(text),true,name);assert.deepEqual(stored(h),valid(),name)}
 }
 const a=boot();assert.equal(a.run('importText')(m.exportBackup(accts())),true);assert.deepEqual(stored(a),accts());
});

// ==== Import from the Version 1 app =================================================
const V1KEY='frs-v1', TODAY='2026-12-17';
const tx=(id,x={})=>({id,name:'Tx '+id,type:'Expense',cat:'Food',amount:12.34,date:'2026-12-02',...x});
const inv=(id,x={})=>({id,name:'Inv '+id,type:'Fund',cost:1000.5,value:1200.75,date:'2026-12-01',...x});
const lent=(id,x={})=>({id,name:'Loan '+id,dir:'lent',amount:20000,date:'2026-11-01',reps:[],fu:null,...x});
const rep=(id,amount,date='2026-11-10')=>({id,amount,date});
const old=(mine={},top={})=>JSON.stringify({mode:'mine',theme:'dark',sample:null,mine:{cur:'PKR',tx:[],inv:[],loans:[],...mine},...top});
const full=()=>old({tx:[tx('a',{type:'Income',amount:90000}),tx('b'),tx('c',{type:'Transfer',amount:500})],inv:[inv('d')],loans:[lent('e',{reps:[rep('r1',5000),rep('r2',0.1,'2026-11-20')]})]});
const plan=(text,d=m.fresh(),fixed)=>m.planLegacyImport(text,d,TODAY,fixed);
const only=(mine,d)=>{const p=plan(old(mine),d);assert.equal(p.ready.length,0);assert.equal(p.next,null);assert.equal(p.held.length,1);return p.held[0]};
// Opens the app with V1 data present. V1's key must never be written, so the mock refuses it.
function legacyBoot(text,{data,setItem}={}){
 const saved=new Map(text===undefined?[]:[[V1KEY,text]]);if(data)saved.set(KEY,JSON.stringify(data));
 const h=boot(saved,{storage:{getItem:k=>saved.get(k)??null,setItem:(k,v)=>{assert.notEqual(k,V1KEY,'V1 data must never be written');if(setItem)setItem(k,v,saved);saved.set(k,v)}}});
 return h;
}
const migrateIn=h=>{h.click('legacyPreview');h.click('legacyImport')};

test('V1: amounts become exact minor units by text, never by rounding or float arithmetic',()=>{
 const ok=[[19.99,1999],[1.1,110],[0.07,7],[1.15,115],[8.2,820],[4.35,435],[1005.01,100501],[0.29,29],[90000,9000000],[9999999999.99,m.MAX_CENTS]];
 for(const [v,n] of ok)assert.deepEqual(m.legacyAmount(v,2),{n});
 for(let i=1;i<20000;i++)assert.equal(m.legacyAmount(Number((i/100).toFixed(2)),2).n,i);
 for(const v of [0.1+0.2,1.005,49.99999999999999,1e-7,0.001])assert.equal(m.legacyAmount(v,2).kind,'review',String(v));
 for(const v of [NaN,Infinity,-Infinity,null,undefined,'12.34',true,{},[5]])assert.deepEqual(m.legacyAmount(v,2),{kind:'invalid',why:'is not a valid number'});
 for(const v of [1e10,9007199254740993,1e21,Number.MAX_VALUE])assert.match(m.legacyAmount(v,2).why,/too large/);
 assert.match(m.legacyAmount(-5.25,2).why,/negative \(-5.25\)/);
 assert.match(m.legacyAmount(0,2).why,/zero/);assert.deepEqual(m.legacyAmount(0,2,0),{n:0});assert.ok(Object.is(m.legacyAmount(-0,2,0).n,0));
});
test('V1: conversion follows the currency’s own precision, and every supported currency has one',()=>{
 assert.deepEqual(m.legacyAmount(500,0),{n:500});assert.equal(m.legacyAmount(500.5,0).kind,'review');
 assert.deepEqual(m.legacyAmount(1.234,3),{n:1234});assert.deepEqual(m.legacyAmount(1.5,3),{n:1500});assert.equal(m.legacyAmount(1.234,2).kind,'review');
 assert.equal(m.legacyAmount(5,undefined).kind,'review');
 assert.deepEqual(Object.keys(m.MINOR_DIGITS).sort(),[...m.CURRENCIES].sort());
});
test('V1: a valid dataset maps every field, and the source and V2 data are not modified',()=>{
 const d=m.fresh(), before=JSON.stringify(d), p=plan(full(),d);
 assert.deepEqual(p.errors,[]);assert.equal(p.blocked,'');assert.deepEqual(p.held,[]);assert.equal(p.total,5);assert.equal(p.ready.length,5);
 assert.deepEqual(p.next,{version:4,settings:{currency:'PKR'},accounts:[],
  invest:[{id:'frsv1-inv-d',name:'Inv d',type:'Fund',date:'2026-12-01',cost:100050,value:120075}],
  ledger:[{id:'frsv1-tx-a',name:'Tx a',type:'Income',date:'2026-12-02',amount:9000000},{id:'frsv1-tx-b',name:'Tx b',type:'Expense',date:'2026-12-02',amount:1234},{id:'frsv1-tx-c',name:'Tx c',type:'Transfer',date:'2026-12-02',amount:50000}],
  loans:[{id:'frsv1-loans-e',name:'Loan e',direction:'lent',date:'2026-11-01',amount:2000000,checked:0,payments:[{amount:500000,date:'2026-11-10'},{amount:10,date:'2026-11-20'}]}]});
 assert.deepEqual(m.validateData(p.next),[]);assert.equal(JSON.stringify(d),before);
 assert.match(p.notes.join(' '),/Categories /);
});
test('V1: legacy transfers stay account-less transfers and never count as income, expense or balance',()=>{
 const p=plan(full(),accts()), t=p.next.ledger.find(r=>r.id==='frsv1-tx-c');
 assert.equal(t.type,'Transfer');for(const k of ['account','from','to'])assert.equal(k in t,false);
 assert.deepEqual(balances(p.next),EXPECTED);assert.equal(p.next.accounts.length,accts().accounts.length);
 assert.equal(m.summary(p.next,TODAY).outgoing-m.summary(accts(),TODAY).outgoing,1234);
 assert.match(p.notes.join(' '),/Transfers \(1\) name no accounts/);
 // V2's own rule for new transfers is unchanged.
 assert.throws(()=>m.saveRecord(m.fresh(),'ledger',{id:'n',name:'New',type:'Transfer',date:'2026-12-02',amount:1}),/Choose the account/);
});
test('V1: empty, malformed or incomplete source data imports nothing and says why',()=>{
 const e=plan(old());assert.deepEqual([e.errors,e.total,e.next,e.blocked],[[],0,null,'']);
 for(const text of ['','{"mine":','not json'])assert.match(plan(text).errors[0],/isn’t valid JSON/);
 for(const text of ['null','[]','5','{}','{"mine":null}','{"mine":[]}'])assert.match(plan(text).errors[0],/no “My data” workspace/);
 assert.match(plan(old({tx:undefined})).errors.join(),/“tx” is missing/);assert.match(plan(old({loans:{}})).errors.join(),/“loans” is missing/);
 assert.match(plan(old({cur:undefined})).errors.join(),/currency is missing/);assert.match(plan(old({extra:[]})).errors.join(),/“extra” is not a Version 1 field/);
});
test('V1: records with missing, invalid or unknown fields are held with a reason, never repaired',()=>{
 const without=(o,k)=>{const c={...o};delete c[k];return c};
 for(const [r,re] of [[without(tx('a'),'id'),/ID is missing/],[without(tx('a'),'name'),/name is missing/],[tx('a',{name:'  '}),/name is missing/],[without(tx('a'),'amount'),/amount is not a valid number/],
  [without(tx('a'),'date'),/date is missing/],[tx('a',{date:'2026-02-30'}),/not a real date/],[tx('a',{date:'17/12/2026'}),/not a real date/],[tx('a',{type:'Gift'}),/type is not/],[tx('a',{amount:-5}),/negative/],[tx('a',{amount:0}),/zero/],
  [tx('a',{amount:'5'}),/not a valid number/],['oops',/not a record/],[null,/not a record/]]){const h=only({tx:[r]});assert.equal(h.kind,'invalid');assert.match(h.reasons.join(),re)}
 for(const [r,re] of [[tx('a',{amount:1.005}),/1.005.*not rounded/],[tx('a',{date:'2026-12-18'}),/in the future/],[tx('a',{name:'x'.repeat(71)}),/longer than 70/],[tx('a',{note:'hi'}),/“note”/],[tx('x'.repeat(100),{name:'Long id'}),/“id” must be/]]){
  const h=only({tx:[r]});assert.equal(h.kind,'review');assert.match(h.reasons.join(),re)}
 const p=plan(old({tx:[tx('ok'),tx('bad',{amount:0.1+0.2})]}));assert.equal(p.ready.length,1);assert.equal(p.held.length,1);assert.equal(p.total,2);
});
test('V1: investments keep cost, value and valuation date; missing types become Other and are disclosed',()=>{
 const p=plan(old({inv:[inv('g',{name:'Coins',type:'Gold'}),inv('s',{type:'Savings scheme'}),inv('z',{value:0}),inv('q',{type:'Rocket'}),inv('n',{cost:-1})]}));
 assert.deepEqual(p.next.invest.map(i=>[i.type,i.cost,i.value,i.date]),[['Other',100050,120075,'2026-12-01'],['Other',100050,120075,'2026-12-01'],['Fund',100050,0,'2026-12-01']]);
 assert.match(p.notes.join(' '),/“Coins” has the type “Gold”.*listed as “Other”/);
 assert.deepEqual(p.held.map(h=>h.kind),['review','invalid']);
});
test('V1: loans keep direction, balance and full repayment history, including fully repaid ones',()=>{
 const p=plan(old({loans:[lent('p',{reps:[rep('1',5000.25),rep('2',4999.75)]}),lent('f',{dir:'borrowed',amount:0.3,reps:[rep('1',0.1),rep('2',0.2)]})]}));
 const [a,b]=p.next.loans;assert.equal(m.remaining(a),1000000);assert.equal(a.payments.length,2);
 assert.equal(b.direction,'borrowed');assert.equal(m.remaining(b),0);assert.equal(m.nextReminder(b),null);
});
test('V1: a loan with any repayment problem is held whole, never partly imported',()=>{
 for(const [x,re] of [[{reps:[rep('1',20000),rep('2',0.01)]},/more than the loan amount/],[{reps:[rep('1',5),rep('2',0.1+0.2)]},/repayment 2: the amount.*not rounded/],[{reps:[rep('1',5,'2026-10-01')]},/dated before the loan/],
  [{reps:[rep('1',5,'2027-01-01')]},/in the future/],[{reps:[rep('1',5,'bad')]},/not a real date/],[{reps:[rep('1',-5)]},/negative/],[{reps:['x']},/not a record/],[{reps:undefined},/history is missing/],
  [{reps:[{...rep('1',5),note:'cash'}]},/“note”/],[{dir:'gift'},/lent or borrowed/],[{fu:'soon'},/follow-up date/],[{fu:'2027-01-01'},/follow-up date.*future/]])assert.match(only({loans:[lent('a',x)]}).reasons.join(),re);
});
test('V1: the last follow-up date gives the same next 15-day reminder as V1 showed',()=>{
 // V1's own rule: the first 15-day step after the later of the loan date and the last follow-up.
 const v1Next=(start,fu)=>{const after=fu&&fu>start?fu:start;let k=1;while(m.shift(start,15*k)<=after)k++;return m.shift(start,15*k)};
 for(let i=-3;i<=46;i++){const fu=m.shift('2026-11-01',i);const l=plan(old({loans:[lent('a',{fu})]})).next.loans[0];assert.equal(m.nextReminder(l),v1Next('2026-11-01',fu),fu)}
 assert.equal(m.nextReminder(plan(old({loans:[lent('a')]})).next.loans[0]),'2026-11-16');
});
test('V1: currency conflicts block or need an explicit change; amounts are never relabelled',()=>{
 const usd=old({cur:'USD',tx:[tx('a')]});
 const free=plan(usd);assert.equal(free.change,true);assert.equal(free.next.settings.currency,'USD');assert.equal(free.next.ledger[0].amount,1234);
 const used=plan(old({tx:[tx('a')]}),valid());assert.match(used.blocked,/is in PKR, but your data here is in USD/);assert.equal(used.next,null);
 assert.match(plan(usd,m.fresh(),true).blocked,/never converted or relabelled/); // held by Undo
 for(const cur of ['SAR','INR','XYZ','constructor']){const p=plan(old({cur,tx:[tx('a')]}));assert.match(p.blocked,/doesn’t support/);assert.equal(p.ready.length,0);assert.equal(p.next,null)}
 assert.equal(plan(old({cur:'USD'}),accts()).blocked,'');
});
test('V1: stable IDs stop repeat imports, and look-alikes or shared IDs go to review',()=>{
 const first=plan(full()).next, again=plan(full(),first);
 assert.equal(again.ready.length,0);assert.equal(again.already.length,5);assert.ok(again.already.every(a=>!a.changed));assert.equal(again.next,null);
 const more=JSON.parse(full());more.mine.tx.push(tx('new'));more.mine.tx[1].amount=99;
 const p=plan(JSON.stringify(more),first);assert.deepEqual(p.ready.map(r=>r.entry.id),['frsv1-tx-new']);assert.equal(p.already.filter(a=>a.changed).length,1);
 assert.equal(p.next.ledger.find(r=>r.id==='frsv1-tx-b').amount,1234);
 // Typed into V2 by hand earlier: same details, different ID.
 const hand={...m.fresh(),ledger:[{id:'x',name:'tx A',type:'Expense',date:'2026-12-02',amount:1234}]};
 assert.match(plan(old({tx:[tx('a')]}),hand).held[0].reasons.join(),/already in your data/);
 // Two genuinely separate V1 entries with equal details are both kept.
 assert.equal(plan(old({tx:[tx('a',{name:'Tea'}),tx('b',{name:'Tea'})]})).ready.length,2);
 assert.equal(plan(old({tx:[tx('a'),tx('a',{amount:5})]})).held.length,2);
});
test('V1: existing V2 records are kept exactly, with imports added after them',()=>{
 const p=plan(full(),accts());
 for(const k of ['accounts','invest','ledger','loans'])assert.deepEqual(p.next[k].slice(0,accts()[k].length),accts()[k]);
 const big={...m.fresh(),ledger:Array.from({length:9007},(_,i)=>({id:'t'+i,name:'Big',type:'Income',date:'2026-12-01',amount:m.MAX_CENTS}))};
 assert.match(plan(old({tx:[tx('a',{amount:9999999999})]}),big).blocked,/combined data failed its check/);
});
test('V1: sample data is not imported, but own entries added in sample mode are reported',()=>{
 const sample={cur:'PKR',tx:[tx('s',{name:'Groceries'}),tx('o',{name:'My real rent'})],inv:[],loans:[]};
 const p=plan(old({tx:[tx('a')]},{sample}));
 assert.deepEqual(p.next.ledger.map(r=>r.id),['frsv1-tx-a']);assert.equal(p.held.length,1);assert.match(p.held[0].where,/My real rent/);
 assert.match(p.notes.join(' '),/sample data \(2 entries\) is not imported/);
});
test('V1 app flow: preview changes nothing; cancel and decline import nothing; confirm imports and verifies',()=>{
 const text=full(), h=legacyBoot(text,{data:accts()}), before=h.saved.get(KEY);
 assert.match(h.html(),/Version 1 data was found in this browser: 5 entries in PKR/);assert.doesNotMatch(h.html(),/data-action="legacyImport"/);
 h.click('legacyImport');assert.equal(h.saved.size,2);
 h.click('legacyPreview');assert.match(h.html(),/Ready to import: 5/);assert.match(h.html(),/Needs review, not imported: 0/);assert.match(h.html(),/the same as this workspace/);assert.equal(h.saved.size,2);
 h.click('legacyCancel');assert.doesNotMatch(h.html(),/Ready to import/);assert.equal(h.saved.size,2);
 h.state.answer=false;migrateIn(h);assert.equal(h.saved.get(KEY),before);assert.match(h.get('toast').textContent,/cancelled/);
 h.state.answer=true;h.click('legacyImport');
 assert.match(h.state.confirms.at(-1),/Add 5 entries from Version 1 to your 17 current records\?/);
 assert.deepEqual(copies(h.saved,'before-v1-import'),[before]); // the declined attempt's copy is reused
 assert.deepEqual(stored(h),plan(text,accts()).next);assert.equal(h.saved.get(V1KEY),text);
 assert.match(h.html(),/Imported 5 entries from Version 1 and checked the saved result/);
 h.click('legacyPreview');assert.match(h.html(),/Already imported: 5/);assert.doesNotMatch(h.html(),/data-action="legacyImport"/);
 const now=h.saved.get(KEY), n=h.state.confirms.length;h.click('legacyImport');assert.equal(h.saved.get(KEY),now);assert.equal(h.state.confirms.length,n);
 const reopened=boot(h.saved);migrateIn(reopened);assert.equal(h.saved.get(KEY),now);
});
test('V1 app flow: undo restores the previous data, and warns before losing later changes',()=>{
 const h=legacyBoot(full(),{data:accts()}), before=h.saved.get(KEY);
 migrateIn(h);h.get('undo').onclick();assert.equal(h.saved.get(KEY),before);
 migrateIn(h);h.click('go',{view:'ledger'});h.click('add');h.submit({name:'Later',type:'Income',amount:'1',date:TODAY});const later=h.saved.get(KEY);
 h.state.answer=false;h.get('undo').onclick();assert.equal(h.saved.get(KEY),later);assert.match(h.state.confirms.at(-1),/later changes will be lost/);
 h.state.answer=true;h.get('undo').onclick();assert.equal(h.saved.get(KEY),before);assert.deepEqual(copies(h.saved,'before-undo'),[later]);
});
test('V1 app flow: a currency change is explicit, and a conflicting workspace can’t import',()=>{
 const h=legacyBoot(old({cur:'USD',tx:[tx('a')]}));h.click('legacyPreview');
 assert.match(h.html(),/Change to USD and import 1 entry/);h.click('legacyImport');
 assert.match(h.state.confirms[0],/currency will change from PKR to USD; no amounts are converted/);assert.equal(stored(h).settings.currency,'USD');assert.equal(stored(h).ledger[0].amount,1234);
 h.get('undo').onclick();assert.equal(stored(h).settings.currency,'PKR');
 const c=legacyBoot(full(),{data:valid()}), before=c.saved.get(KEY);migrateIn(c);
 assert.match(c.html(),/your data here is in USD/);assert.equal(c.saved.get(KEY),before);assert.equal(c.saved.size,2);assert.equal(c.state.confirms.length,0);
});
test('V1 app flow: if the safety copy or the save fails, nothing is imported',()=>{
 for(const [refused,re,asked] of [[k=>k.includes('before-v1-import'),/wouldn’t store a safety copy/,0],[k=>k===KEY,/didn’t save the data, so nothing was imported/,1]]){
  let on=true;const h=legacyBoot(full(),{data:accts(),setItem:k=>{if(on&&refused(k))throw Error('quota')}}), before=h.saved.get(KEY);
  migrateIn(h);assert.match(h.html(),re);assert.equal(h.state.confirms.length,asked);
  assert.equal(h.saved.get(KEY),before);assert.equal(h.run('JSON.stringify(personal)'),before);assert.equal(h.get('undo').hidden,true);assert.equal(h.get('storage').hidden,true);
  on=false;h.click('legacyImport');assert.equal(stored(h).ledger.length,accts().ledger.length+3); // retry succeeds once
 }
});
test('V1 app flow: a save that doesn’t read back correctly is rolled back',()=>{
 const saved=new Map([[V1KEY,full()],[KEY,JSON.stringify(accts())]]), before=saved.get(KEY);let corrupt=true;
 const h=boot(saved,{storage:{getItem:k=>saved.get(k)??null,setItem:(k,v)=>{if(k===KEY&&corrupt){corrupt=false;v=v.slice(0,100)}saved.set(k,v)}}});
 migrateIn(h);assert.match(h.html(),/previous data was put back/);assert.equal(saved.get(KEY),before);assert.equal(h.run('JSON.stringify(personal)'),before);
 const broken=new Map([[V1KEY,full()],[KEY,before]]);
 const b=boot(broken,{storage:{getItem:k=>broken.get(k)??null,setItem:(k,v)=>broken.set(k,k===KEY?'damaged':v)}});
 migrateIn(b);assert.match(b.html(),/Export a backup now/);assert.deepEqual(copies(broken,'before-v1-import'),[before]);
});
test('V1 app flow: an interruption leaves the complete old data, and importing again works',()=>{
 let on=true;const h=legacyBoot(full(),{data:accts(),setItem:k=>{if(on&&k===KEY)throw Error('tab closed')}}), before=h.saved.get(KEY);
 migrateIn(h);on=false;assert.equal(h.saved.get(KEY),before);
 const r=boot(h.saved);migrateIn(r);assert.equal(stored(r).ledger.length,accts().ledger.length+3);assert.equal(r.saved.get(V1KEY),full());
});
test('V1 app flow: changes made elsewhere since the preview stop the import',()=>{
 const h=legacyBoot(full(),{data:accts()});h.click('legacyPreview');
 const other=accts();other.ledger.pop();h.saved.set(KEY,JSON.stringify(other));h.click('legacyImport');
 assert.match(h.html(),/may have changed in another tab/);assert.deepEqual(stored(h),other);
 const g=legacyBoot(full());g.click('legacyPreview');g.saved.set(V1KEY,old({tx:[tx('z')]}));g.click('legacyImport');
 assert.match(g.html(),/changed since the preview/);assert.equal(g.saved.has(KEY),false);
});
test('V1 app flow: damaged V1 data, damaged V2 data, sample mode and hostile text are all safe',()=>{
 const bad=legacyBoot('{"mine":');assert.match(bad.html(),/can’t be read safely/);migrateIn(bad);assert.equal(bad.saved.size,1);assert.equal(bad.saved.get(V1KEY),'{"mine":');
 const saved=new Map([[V1KEY,full()],[KEY,'corrupt']]), l=boot(saved);migrateIn(l);assert.equal(saved.get(KEY),'corrupt');assert.equal(saved.size,2);
 const s=legacyBoot(full());s.get('demo').onclick();assert.doesNotMatch(s.html(),/Import from Version 1/);migrateIn(s);assert.equal(s.saved.size,1);
 const x=legacyBoot(old({cur:'PKR',tx:[tx('a',{name:'<img src=x>'}),tx('b',{name:'<img src=y>',amount:-1})]},{sample:{tx:[{name:'<img src=z>'}]}}));x.click('legacyPreview');assert.doesNotMatch(x.html(),/<img/);
 const c=legacyBoot(old({cur:'<img src=x>',tx:[tx('a')]}));c.click('legacyPreview');assert.doesNotMatch(c.html(),/<img/);
 assert.match(boot().html(),/No Version 1 data was found/);
});
test('V1 app flow: imported data is saved, exported and re-imported by the existing backup features',()=>{
 const h=legacyBoot(full());migrateIn(h);h.click('export');
 const other=legacyBoot(full());assert.equal(other.run('importText')(h.downloads.at(-1).text),true);assert.deepEqual(stored(other),stored(h));
 other.click('legacyPreview');assert.match(other.html(),/Already imported: 5/); // duplicate protection travels with the backup
});
test('V1 app flow: undo returns existing loans exactly as they were, even after later repayments and follow-ups',()=>{
 const h=legacyBoot(full(),{data:{...m.fresh(),loans:[{id:'mine',name:'Old loan',direction:'lent',date:'2026-11-01',amount:100000,checked:0,payments:[{amount:1000,date:'2026-11-05'}]}]}}), before=h.saved.get(KEY);
 migrateIn(h);h.click('go',{view:'loans'});
 h.click('payment',{id:'mine'});h.submit({amount:'100',date:TODAY});h.click('ack',{id:'mine'});const later=h.saved.get(KEY);
 assert.equal(stored(h).loans[0].payments.length,2);assert.equal(stored(h).loans[0].checked,3);
 h.get('undo').onclick();
 assert.equal(h.saved.get(KEY),before);assert.deepEqual(copies(h.saved,'before-undo'),[later]);
});
test('V1: every category left behind is counted, whatever its form',()=>{
 assert.match(plan(old({tx:[tx('a'),tx('b',{cat:5}),tx('c',{cat:''})]})).notes.join(' '),/\(2 transactions\)/);
});

// ==== Phase 1 final audit ============================================================
const IMPORTED=KEY+'-v1-imported';
const record=h=>JSON.parse(h.saved.get(IMPORTED)).entries;
const gone=h=>{h.click('go',{view:'ledger'});h.click('remove',{id:'frsv1-tx-b'});h.click('go',{view:'home'})};
test('Undo: each successful import registers exactly one entry; failed or declined imports register none',()=>{
 const h=legacyBoot(full(),{data:accts()}), size=()=>h.run('undo.personal.length');
 h.state.answer=false;migrateIn(h);assert.equal(size(),0);
 h.state.answer=true;h.click('legacyImport');assert.equal(size(),1);h.click('legacyImport');assert.equal(size(),1);
 h.get('undo').onclick();assert.equal(size(),0);assert.equal(h.get('undo').hidden,true);assert.deepEqual(stored(h),accts());
 h.get('undo').onclick();assert.deepEqual(stored(h),accts()); // nothing left to undo
 for(const refused of ['before-v1-import',null]){
  const f=legacyBoot(full(),{data:accts(),setItem:k=>{if(refused?k.includes(refused):k===KEY)throw Error('quota')}});
  migrateIn(f);assert.equal(f.run('undo.personal.length'),0);assert.equal(f.saved.has(IMPORTED),false);
 }
});
test('Undo: a failed final check registers no undo entry and no import record',()=>{
 const saved=new Map([[V1KEY,full()],[KEY,JSON.stringify(accts())]]);let corrupt=true;
 const h=boot(saved,{storage:{getItem:k=>saved.get(k)??null,setItem:(k,v)=>{if(k===KEY&&corrupt){corrupt=false;v='{}'}saved.set(k,v)}}});
 migrateIn(h);assert.equal(h.run('undo.personal.length'),0);assert.equal(saved.has(IMPORTED),false);assert.deepEqual(stored(h),accts());
});
test('Import record: a deleted import is not offered again, even after reopening, unless explicitly included',()=>{
 const h=legacyBoot(full());migrateIn(h);assert.equal(Object.keys(record(h)).length,5);gone(h);
 const r=boot(h.saved);r.click('legacyPreview');
 assert.match(r.html(),/Imported before and since removed here, not imported again: 1/);assert.match(r.html(),/Ready to import: 0/);assert.doesNotMatch(r.html(),/data-action="legacyImport"/);
 r.click('legacyImport');assert.equal(stored(r).ledger.length,2);
 r.click('legacyAgain');assert.match(r.html(),/Ready to import: 1/);assert.equal(stored(r).ledger.length,2);
 r.click('legacyImport');assert.match(r.state.confirms.at(-1),/1 entry you imported before and later removed/);assert.equal(stored(r).ledger.length,3);
 r.get('undo').onclick();r.click('legacyPreview');assert.match(r.html(),/not imported again: 1/); // still protected after undo
});
test('Import record: undoing an import, across earlier deletions, makes its entries importable again',()=>{
 const h=legacyBoot(full());migrateIn(h);gone(h);h.get('undo').onclick();h.get('undo').onclick();
 assert.deepEqual(record(h),{});h.click('legacyPreview');assert.match(h.html(),/Ready to import: 5/);
});
test('Import record: rebuilt on load for earlier imports and after a backup is restored elsewhere',()=>{
 const h=legacyBoot(full());migrateIn(h);h.saved.delete(IMPORTED);
 const r=boot(h.saved);assert.equal(Object.keys(record(r)).length,5);assert.equal(record(r)['frsv1-tx-b'].cat,'Food');
 const other=legacyBoot(full());other.run('importText')(m.exportBackup(stored(h)));gone(other);
 other.click('legacyPreview');assert.match(other.html(),/not imported again: 1/);
});
test('Import record: a damaged one is kept aside, and one that can’t be stored is reported without blocking the import',()=>{
 for(const bad of ['nope','{"version":2,"entries":{}}','{"version":1,"entries":{"a":5}}']){
  const h=legacyBoot(full());migrateIn(h);h.saved.set(IMPORTED,bad);const r=boot(h.saved);
  assert.deepEqual(copies(r.saved,'v1-imported-unreadable'),[bad]);assert.equal(Object.keys(record(r)).length,5);
 }
 const f=legacyBoot(full(),{setItem:k=>{if(k===IMPORTED)throw Error('quota')}});migrateIn(f);
 assert.equal(stored(f).ledger.length,3);assert.match(f.html(),/wouldn’t store the import record/);
});
test('Original details: categories, types and full V1 records are kept outside the main data and shown safely',()=>{
 const text=old({tx:[tx('a',{cat:'<img src=x>'}),tx('t',{type:'Transfer',cat:'Savings'})],inv:[inv('g',{type:'Gold'}),inv('s',{type:'Savings scheme'}),inv('f')],loans:[lent('l',{fu:'2026-11-20',reps:[rep('r1',5)]})]});
 const h=legacyBoot(text);migrateIn(h);const mine=JSON.parse(text).mine;
 assert.deepEqual(record(h),{'frsv1-tx-a':mine.tx[0],'frsv1-tx-t':mine.tx[1],'frsv1-inv-g':mine.inv[0],'frsv1-inv-s':mine.inv[1],'frsv1-inv-f':mine.inv[2],'frsv1-loans-l':mine.loans[0]});
 assert.deepEqual(m.validateData(stored(h)),[]);assert.doesNotMatch(h.saved.get(KEY),/Gold|Savings/);
 const r=boot(h.saved);r.click('go',{view:'ledger'});assert.match(r.html(),/category in Version 1: Savings/);assert.match(r.html(),/&lt;img/);assert.doesNotMatch(r.html(),/<img/);
 r.click('go',{view:'invest'});assert.match(r.html(),/Other · type in Version 1: Gold/);assert.match(r.html(),/type in Version 1: Savings scheme/);assert.equal(r.html().match(/in Version 1:/g).length,2);
});

// ==== Phase 2: themes, dashboard, charts, search, filters, notifications ==============
// insights.js is plain functions over model.js, so it is run the same way the built app runs it.
// Its input is frozen, so a function that changed the data in any way would throw.
const views=(()=>{const h=boot();return expr=>(...args)=>{h.run('(()=>{const f=o=>{if(o&&typeof o==="object"){Object.values(o).forEach(f);Object.freeze(o)}return o};globalThis.__a=f('+JSON.stringify(args)+')})()');return JSON.parse(h.run('JSON.stringify('+expr+'(...__a))'))}})();
const THEME=KEY+'-theme', READ=KEY+'-read-notices';
// A dataset with two account currencies, checked against hand-worked figures.
const mixed=()=>({...m.fresh(),accounts:[acct('p','Main','bank','PKR',100000),acct('u','Dollars','bank','USD',50000)],ledger:[
 {id:'1',name:'Pay',type:'Income',date:'2026-12-01',amount:10,account:'p'},{id:'2',name:'Tea',type:'Expense',date:'2026-12-02',amount:20,account:'p'},
 {id:'3',name:'Gift',type:'Income',date:'2026-12-03',amount:700},{id:'4',name:'Dollar pay',type:'Income',date:'2026-12-04',amount:99999,account:'u'},
 {id:'5',name:'Old',type:'Expense',date:'2026-07-31',amount:5},{id:'6',name:'Older',type:'Expense',date:'2026-06-30',amount:4},{id:'7',name:'Move',type:'Transfer',date:'2026-12-05',amount:8888},
 {id:'8',name:'Later',type:'Income',date:'2026-12-30',amount:3}]});
test('P2 charts: monthly figures are exact, exclude transfers, later dates and other currencies, and match the totals',()=>{
 const flow=views('monthlyFlow'), d=mixed(), before=JSON.stringify(d), f=flow(d,'2026-12-17');
 assert.deepEqual(f.map(x=>x.key),['2026-07','2026-08','2026-09','2026-10','2026-11','2026-12']);
 assert.deepEqual(f[0],{key:'2026-07',income:0,expense:5,net:-5});assert.deepEqual(f[5],{key:'2026-12',income:710,expense:20,net:690});
 assert.deepEqual(flow(d,'2026-12-17','USD')[5],{key:'2026-12',income:99999,expense:0,net:99999});
 for(const data of [d,valid(),accts()]){const s=m.summary(data,'2026-12-17'), last=flow(data,'2026-12-17').at(-1);assert.deepEqual([last.income,last.expense],[s.incoming,s.outgoing])}
 assert.deepEqual(flow(d,'2027-02-10').map(x=>x.key),['2026-09','2026-10','2026-11','2026-12','2027-01','2027-02']); // across a year
 assert.equal(JSON.stringify(d),before);
 assert.deepEqual(views('flowCurrencies')(d,'2026-12-17'),['PKR','USD']);assert.deepEqual(views('flowCurrencies')(m.fresh(),'2026-12-17'),[]);
});
test('P2 charts: holdings keep exact cost, value and gain, and add up to the portfolio totals',()=>{
 const d={...m.fresh(),invest:[{id:'a',name:'Down',type:'Fund',date:'2026-12-01',cost:1001,value:999},{id:'b',name:'Up',type:'Fund',date:'2026-12-01',cost:5,value:2000}]};
 const h=views('holdings')(d), s=m.summary(d,'2026-12-17');
 assert.deepEqual(h.map(x=>[x.name,x.gain]),[['Up',1995],['Down',-2]]);assert.equal(h.reduce((v,x)=>v+x.gain,0),s.profit);assert.equal(h.reduce((v,x)=>v+x.value,0),s.value);
});
test('P2 charts: the scale tops out at a round number that fits every bar',()=>{
 for(const [n,top] of [[1,100],[100,100],[101,200],[250,400],[450,500],[501,1000],[1000,1000],[1001,2000],[9000010,10000000],[m.MAX_CENTS,1e12]])assert.equal(views('axisTop')(n),top);
});
test('P2 dashboard: income, expenses, net, loans and per-currency accounts show, and currencies are never combined',()=>{
 const h=boot(new Map([[KEY,JSON.stringify(mixed())]])), html=h.html();
 for(const re of [/Monthly income<\/span><strong class="">PKR\s+7\.1</,/Monthly expenses<\/span><strong class="">PKR\s+0\.2</,/Net cash flow<\/span><strong class="positive">PKR\s+6\.9</,/1 in other currencies not included/,/Recent transactions/,/Loan reminders/,/People owe you/,/You owe/])assert.match(html,re);
 assert.match(html,/>PKR<\/h3><dl class="sums"><div><dt>Available cash<\/dt><dd class="big">PKR\s+999\.9</);assert.match(html,/>USD<\/h3><dl class="sums"><div><dt>Available cash<\/dt><dd class="big">USD\s+1,499\.99</);
 assert.match(html,/December 2026: income PKR\s+7\.1, expenses PKR\s+0\.2, net PKR\s+6\.9/);assert.doesNotMatch(html,/income USD/);
 h.get('content').events.change({target:{id:'flowCurrency',value:'USD'}});
 assert.match(h.html(),/December 2026: income USD\s+999\.99/);assert.doesNotMatch(h.html(),/income PKR/);assert.equal(h.saved.get(KEY),JSON.stringify(mixed()));
});
test('P2 dashboard: gains and losses are named, not only coloured, and new entries update the charts',()=>{
 const h=boot(new Map([[KEY,JSON.stringify({...m.fresh(),invest:[{id:'a',name:'Up <b>',type:'Fund',date:'2026-12-01',cost:10000,value:11000},{id:'b',name:'Down',type:'Fund',date:'2026-12-01',cost:10000,value:7500},{id:'c',name:'Free',type:'Fund',date:'2026-12-01',cost:0,value:0}]})]]));
 assert.match(h.html(),/▲ Gain PKR\s+10 \(10\.0%\)/);assert.match(h.html(),/▼ Loss PKR\s+25 \(25\.0%\)/);assert.match(h.html(),/No gain or loss/);assert.doesNotMatch(h.html(),/Up <b>/);assert.doesNotMatch(h.html(),/NaN|Infinity/);
 assert.match(h.html(),/No income or expenses in the last six months/);
 h.click('new',{view:'ledger'});h.submit({name:'Pay',type:'Income',amount:'5',date:TODAY});h.click('go',{view:'home'});
 assert.match(h.html(),/December 2026: income PKR\s+5, expenses PKR\s+0/);
});
test('P2 dashboard: a new workspace gets helpful empty states and no invented figures',()=>{
 const h=boot(), html=h.html();for(const re of [/Start with your own numbers/,/No accounts yet/,/No investments yet/,/No transactions yet/])assert.match(html,re);
 h.click('go',{view:'ledger'});assert.match(h.html(),/No transactions yet/);assert.doesNotMatch(h.html(),/filterText/);h.click('go',{view:'loans'});assert.match(h.html(),/No loans or debts/);
 assert.equal(h.saved.size,0);
});
test('P2 theme: system by default, explicit choices persist, and only System follows the operating system',()=>{
 const h=boot(new Map(),{dark:true}), theme=()=>h.doc.documentElement.dataset.theme, pick=(b,c)=>b.get('themePicker').events.click({target:{closest:()=>({dataset:{themeChoice:c}})}});
 assert.equal(theme(),'dark');assert.equal(h.get('themeSystem').attrs['aria-pressed'],'true');assert.equal(h.saved.size,0);
 h.os.set(false);assert.equal(theme(),'light');
 pick(h,'dark');assert.equal(theme(),'dark');assert.equal(h.saved.get(THEME),'dark');assert.equal(h.get('themeDark').attrs['aria-pressed'],'true');assert.equal(h.get('themeSystem').attrs['aria-pressed'],'false');
 h.os.set(true);h.os.set(false);assert.equal(theme(),'dark');
 const again=boot(h.saved);assert.equal(again.doc.documentElement.dataset.theme,'dark');pick(again,'system');assert.equal(again.doc.documentElement.dataset.theme,'light');again.os.set(true);assert.equal(again.doc.documentElement.dataset.theme,'dark');
 // Changed in another tab, or removed.
 h.saved.set(THEME,'light');h.win.events.storage.forEach(f=>f({key:THEME}));assert.equal(theme(),'light');
 assert.equal(boot(new Map([[THEME,'purple']])).doc.documentElement.dataset.theme,'light');
});
test('P2 theme: a browser that blocks storage still switches theme and says the choice wasn’t saved',()=>{
 const h=boot(new Map(),{storage:{getItem(){throw Error('no')},setItem(){throw Error('no')}}});
 h.get('themePicker').events.click({target:{closest:()=>({dataset:{themeChoice:'dark'}})}});
 assert.equal(h.doc.documentElement.dataset.theme,'dark');assert.match(h.get('toast').textContent,/didn’t save the choice/);
});
test('P2 theme: both themes define the same colours, and no colour is written outside them',()=>{
 const css=src('style.css'), light=css.match(/^:root\{([\s\S]*?)^\}/m)[1], dark=css.match(/^:root\[data-theme=dark\]\{([\s\S]*?)^\}/m)[1];
 const colours=s=>[...s.matchAll(/(--[\w-]+):([^;]+)/g)].filter(([,,v])=>/#|rgb/.test(v)).map(([,k])=>k).sort();
 assert.deepEqual(colours(dark),colours(light));assert.ok(colours(light).length>20);
 const rest=css.replace(light,'').replace(dark,'');assert.doesNotMatch(rest.replace(/#[\w-]+(?=[^{}]*\{)/g,''),/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
 for(const [,name] of css.matchAll(/var\((--[\w-]+)/g))if(name!=='--n')assert.ok(light.includes(name+':'),name); // --n is a tile's amount length, set inline
 assert.match(css,/prefers-reduced-motion:reduce/);
 for(const f of ['parts.js','charts.js','search.js','filters.js','notices.js','ui.js'])assert.doesNotMatch(src(f),/#[0-9a-f]{6}\b|rgba?\(/i,f);
});
const find=(q,d=accts())=>views('searchRecords')(d,q);
test('P2 search: finds every record type by name and other text, best names first, without changing data',()=>{
 const d={...accts(),invest:valid().invest,loans:[...valid().loans,{id:'b',name:'Café loan',direction:'borrowed',date:'2026-12-01',amount:500,checked:0,payments:[]}]}, before=JSON.stringify(d);
 assert.equal(find('main bank',d)[0].kind,'Account');assert.ok(find('main bank',d).some(r=>r.kind==='Transaction')); // transactions by account name
 assert.deepEqual(find('FUND a',d).map(r=>[r.kind,r.key]),[['Investment','invest']]);assert.equal(find('friend',d)[0].kind,'Loan');
 assert.deepEqual(find('cafe',d).map(r=>[r.kind,r.name,r.amount]),[['Debt','Café loan',500]]);assert.equal(find('borrowed',d).length,1);
 assert.deepEqual(find('zzzz',d),[]);assert.deepEqual(find('   ',d),[]);assert.equal(JSON.stringify(d),before);
 // An amount that happens to match never outranks a name.
 const t=(id,name,amount)=>({id,name,type:'Expense',date:'2026-12-0'+id,amount});
 assert.deepEqual(find('groceries 59',{...m.fresh(),ledger:[t('2','Groceries 3',123459),t('1','Groceries 59',100)]}).map(r=>r.name),['Groceries 59','Groceries 3']);
});
test('P2 search: results update as you type, show their type, escape text and have a clear empty state',()=>{
 const d={...m.fresh(),ledger:[{id:'x',name:'<img src=x> rent',type:'Expense',date:'2026-12-02',amount:100}]}, h=boot(new Map([[KEY,JSON.stringify(d)]]));
 const typed=q=>{h.get('search').value=q;h.get('search').events.input()};
 typed('re');assert.match(h.get('searchList').innerHTML,/role="option".*Transaction.*&lt;img.*PKR\s+1</);assert.equal(h.get('searchPanel').hidden,false);assert.equal(h.get('searchStatus').textContent,'1 result');
 typed('nothing');assert.match(h.get('searchEmpty').textContent,/No records match “nothing”/);assert.equal(h.get('searchList').innerHTML,'');
 typed('');assert.equal(h.get('searchPanel').hidden,true);
 typed('rent');h.get('search').events.keydown({key:'Enter',preventDefault(){}});assert.match(h.get('title').textContent,/Transactions/);assert.equal(h.get('search').value,'');
 assert.equal(h.saved.size,1);assert.equal(h.saved.get(KEY),JSON.stringify(d));
 const bad=boot(new Map([[KEY,'{']]));bad.get('search').value='a';bad.get('search').events.input();assert.match(bad.get('searchEmpty').textContent,/unavailable until your saved data is fixed/);
});
test('P2 filters: type, inclusive dates and text combine; the ledger is not changed or reordered',()=>{
 const d=mixed(), before=JSON.stringify(d), f=x=>views('filterLedger')(d,x).map(r=>r.id);
 assert.deepEqual(f({}),['8','7','4','3','2','1','5','6']);assert.deepEqual(f({type:'Transfer'}),['7']);assert.deepEqual(f({type:'Expense'}),['2','5','6']);
 assert.deepEqual(f({from:'2026-12-02',to:'2026-12-04'}),['4','3','2']);assert.deepEqual(f({type:'Income',text:'PAY',to:'2026-12-03'}),['1']);assert.deepEqual(f({from:'2026-12-05',to:'2026-12-01'}),[]);
 assert.equal(JSON.stringify(d),before);
});
test('P2 filters: the page filters without saving, explains empty results, and can be cleared',()=>{
 const h=boot(new Map([[KEY,JSON.stringify(mixed())]])), rows=()=>h.get('ledgerRows').innerHTML, input=(id,value)=>h.get('content').events.input({target:{id,value}});
 h.click('go',{view:'ledger'});assert.match(h.html(),/8 transactions/);assert.doesNotMatch(h.html(),/filterCategory/); // no categories exist, so none are offered
 h.click('filterType',{type:'Income'});assert.match(h.html(),/4 of 8 transactions match/);assert.doesNotMatch(h.html(),/<h3>Tea</);
 input('filterText','gift');assert.match(rows(),/1 of 8 transactions match/);input('filterText','none');assert.match(rows(),/No transactions match these filters.*Your transactions are unchanged/);
 input('filterText','');input('filterFrom','2026-12-09');input('filterTo','2026-12-01');assert.match(rows(),/The From date is after the To date/);
 h.click('filterClear');assert.match(h.html(),/>8 transactions</);assert.equal(h.saved.get(KEY),JSON.stringify(mixed()));
});
test('P2 filters: categories come only from entries imported from Version 1',()=>{
 const h=legacyBoot(old({tx:[tx('a',{cat:'Food'}),tx('b',{cat:'Rent & bills'})]}));migrateIn(h);h.click('go',{view:'ledger'});
 assert.match(h.html(),/Category<select.*<option>Food<\/option><option>Rent &amp; bills<\/option>/);
 h.get('content').events.input({target:{id:'filterCategory',value:'Food'}});assert.match(h.get('ledgerRows').innerHTML,/1 of 2 transactions match/);
 h.get('undo').onclick();assert.doesNotMatch(h.html(),/filterCategory/);assert.equal(h.run('ledgerFilter.category'),''); // the category went with the import
});
test('P2 filters: long ledgers show in steps',()=>{
 const h=boot(new Map([[KEY,JSON.stringify({...m.fresh(),ledger:Array.from({length:120},(_,i)=>({id:'n'+i,name:'N'+i,type:'Income',date:'2026-12-01',amount:1}))})]])), n=()=>h.html().match(/data-rec="ledger:/g).length;
 h.click('go',{view:'ledger'});assert.equal(n(),50);h.click('filterMore');assert.equal(n(),100);h.click('filterMore');assert.equal(n(),120);assert.doesNotMatch(h.html(),/filterMore/);
});
const alerts=(d,t=TODAY)=>{const h=boot(new Map([[KEY,JSON.stringify(d)]]),{now:t+'T12:00:00'});return JSON.parse(h.run('JSON.stringify(currentNotices)'))};
test('P2 notifications: each comes from real data with the right urgency; a tidy workspace has none',()=>{
 const l=(id,x)=>({id,name:id,direction:'lent',date:'2026-12-01',amount:1000,checked:0,payments:[],...x});
 const d={...m.fresh(),accounts:[acct('a','Bank','bank','PKR',0),acct('c','Card','credit','PKR',-500)],ledger:[{id:'t',name:'x',type:'Expense',date:'2026-12-02',amount:100,account:'a'}],
  invest:[{id:'i',name:'Fund',type:'Fund',date:'2026-11-01',cost:1,value:1}],loans:[l('due'),l('soon',{date:'2026-12-10'}),l('paid',{payments:[{amount:1000,date:'2026-12-02'}]}),l('debt',{direction:'borrowed'})]};
 const n=alerts(d);assert.deepEqual(n.map(x=>[x.level,x.title]),[['action','Follow-up due: due'],['warning','Concentration'],['warning','Values may be out of date'],['warning','Balance below zero: Bank'],['info','Money owed to you: soon'],['info','Money you owe: debt']]);
 assert.match(n[0].body,/PKR\s+10 outstanding.*16 Dec 2026/);assert.match(n[3].body,/-PKR\s+1\./);
 // Due exactly on the 15th day, and not before.
 assert.equal(alerts({...m.fresh(),loans:[l('x')]},'2026-12-15')[0].level,'info');assert.equal(alerts({...m.fresh(),loans:[l('x')]},'2026-12-16')[0].level,'action');
 const h=boot();assert.equal(h.get('bellCount').hidden,true);assert.match(h.get('noticePanel').innerHTML,/You’re all caught up/);
 assert.match(boot(new Map([[KEY,'{']])).get('noticePanel').innerHTML,/Notifications are paused/);
});
test('P2 notifications: read marks persist apart from the data, and a changed situation is unread again',()=>{
 const d={...m.fresh(),loans:[{id:'l',name:'<i>Ali',direction:'lent',date:'2026-12-01',amount:1000,checked:0,payments:[]}]}, saved=new Map([[KEY,JSON.stringify(d)]]), h=boot(saved);
 assert.equal(h.get('bellCount').textContent,'1');assert.equal(h.get('bell').attrs['aria-label'],'Notifications, 1 unread');assert.match(h.get('noticePanel').innerHTML,/&lt;i&gt;Ali/);
 h.run("openNotice('all')");assert.equal(h.get('bellCount').hidden,true);assert.equal(saved.get(KEY),JSON.stringify(d));assert.deepEqual(JSON.parse(saved.get(READ)),['due:l:2026-12-16']);
 assert.equal(boot(saved).get('bellCount').hidden,true);
 assert.equal(boot(saved,{now:'2027-01-20T12:00:00'}).get('bellCount').hidden,true); // still the same follow-up, still read
 h.click('ack',{id:'l'});assert.equal(h.get('bellCount').textContent,'1'); // now a different notification
 h.run("openNotice('0')");assert.match(h.get('title').textContent,/Loans/);
 // Sample mode keeps its own marks.
 const marks=saved.get(READ);h.get('demo').onclick();h.run("openNotice('all')");assert.equal(saved.get(READ),marks);h.click('go',{view:'home'});h.click('export');
 assert.doesNotMatch(JSON.stringify(h.downloads),/read-notices|theme/);
 for(const bad of ['nope','{}','[1,null]'])assert.equal(boot(new Map([[KEY,JSON.stringify(d)],[READ,bad]])).get('bellCount').textContent,'1');
});
test('P2: display features never write to the financial data, and the app keeps its strict offline policy',()=>{
 const text=JSON.stringify(accts()), h=boot(new Map([[KEY,text]]));
 for(const view of ['accounts','invest','ledger','loans','home'])h.click('go',{view});
 h.get('search').value='a';h.get('search').events.input();h.click('go',{view:'ledger'});h.click('filterType',{type:'Expense'});h.run("openNotice('all')");
 h.get('themePicker').events.click({target:{closest:()=>({dataset:{themeChoice:'dark'}})}});assert.equal(h.saved.get(KEY),text);
 for(const f of ['insights.js','charts.js','search.js','filters.js'])assert.doesNotMatch(src(f),/persist\(|saveRecord|setItem|\.push\(\{id/,f);
 const html=fs.readFileSync(BUILT,'utf8');assert.match(html,/default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; connect-src 'none'/);
 assert.doesNotMatch(html,/https?:\/\/|<link|@import|url\(|fetch\(|XMLHttpRequest|WebSocket/);
});

// ==== Regret Simulator ==============================================================
// Expenses on day 10 of each month. Today is 17 Dec 2026, so the six complete months are June to November.
const spend=(month,amount,category,x={})=>({id:'e'+month+amount+(category||'')+(x.account||''),name:'Buy',type:'Expense',date:month+'-10',amount,...(category?{category}:{}),...x});
const SIX=['2026-06','2026-07','2026-08','2026-09','2026-10','2026-11'];
const book=(ledger,x={})=>({...m.fresh(),ledger,...x});
const sim=(d,settings={},t=TODAY)=>{const r=views('simulate')(d,t,settings);assert.deepEqual(m.validateData(d),[]);return r};
const withSim=(d,settings)=>boot(new Map([[KEY,JSON.stringify(d)],...(settings?[[KEY+'-simulator',JSON.stringify(settings)]]:[])]));
const slide=(h,id,value)=>{const target=h.get(id);target.id=id;target.value=String(value);h.get('content').events.input({target});h.get('content').events.change({target})};
const six=()=>book(SIX.map(k=>spend(k,1000000,'Eating out')));
test('SIM schema: an expense can have a category; nothing else can, and bad ones are rejected',()=>{
 const with_=(x)=>m.recordErrors('ledger',{id:'a',name:'x',type:'Expense',date:'2026-12-01',amount:1,...x});
 assert.deepEqual(with_({category:'Eating out'}),[]);assert.deepEqual(with_({}),[]);
 for(const bad of ['',' ',' Food','Food ',5,null,'x'.repeat(71)])assert.match(with_({category:bad}).join(),/“category” must be text/,String(bad));
 for(const type of ['Income','Transfer'])assert.match(with_({type,category:'Food'}).join(),/only expenses can have a category/);
});
test('SIM schema: migration 3 → 4 changes nothing but the version, keeps the original, and backups carry categories',()=>{
 const old={...accts(),version:3}, r=m.migrate(old);assert.equal(r.from,3);assert.deepEqual(r.data,accts());assert.equal(old.version,3);
 assert.throws(()=>m.migrate({...old,ledger:[{category:'Food'}]}),/unexpected “category”/);
 const raw=JSON.stringify(old), h=boot(new Map([[KEY,raw]]));assert.equal(h.saved.get(KEY+'-original-v3'),raw);assert.equal(h.saved.get(KEY),raw);
 const d=six();assert.deepEqual(m.parseBackup(m.exportBackup(d)).data,d);
});
test('SIM spending: no expenses, or only this month’s, gives a reason instead of a projection',()=>{
 const none=sim(m.fresh());assert.equal(none.status,'no-months');assert.equal(none.began,'');assert.equal(none.result,null);assert.deepEqual(none.years,[]);
 const now=sim(book([spend('2026-12',5000000,'Travel')]));assert.equal(now.status,'no-months');assert.equal(now.began,'2026-12');assert.equal(now.monthly,0);
 const needs=sim(book([spend('2026-11',5000,'Groceries')]));assert.equal(needs.status,'no-spending');assert.equal(needs.total,0);
});
test('SIM spending: one complete month is averaged over one month, two over two',()=>{
 const one=sim(book([spend('2026-11',800001,'Shopping'),spend('2026-12',9999999,'Shopping')]));
 assert.deepEqual(one.months,[{key:'2026-11',amount:800001}]);assert.equal(one.average,800001);assert.equal(one.monthly,400001); // 400000.5 rounds up
 const two=sim(book([spend('2026-10',100,'Gifts'),spend('2026-11',301,'Gifts')]));assert.equal(two.months.length,2);assert.equal(two.average,201); // 200.5
 // The first entry of any kind starts the history, and a later month with nothing is a real zero.
 const gap=sim(book([{id:'i',name:'Pay',type:'Income',date:'2026-09-30',amount:1},spend('2026-11',300,'Gifts')]));assert.deepEqual(gap.months.map(x=>x.amount),[0,0,300]);assert.equal(gap.average,100);
});
test('SIM spending: six complete months are used; older ones, this month and later dates are not',()=>{
 const r=sim(book([...SIX.map((k,i)=>spend(k,(i+1)*100,'Travel')),spend('2026-05',777777,'Travel'),spend('2026-12',888888,'Travel'),{...spend('2026-12',999999,'Travel'),id:'later',date:'2026-12-31'}]));
 assert.deepEqual(r.months.map(x=>x.key),SIX);assert.equal(r.total,2100);assert.equal(r.average,350);
 // Month ends, and a window across a year.
 const edge=sim(book([{...spend('2026-07',1,'Travel'),id:'a',date:'2026-07-31'},{...spend('2026-08',600,'Travel'),id:'b',date:'2026-08-01'},{...spend('2027-01',600,'Travel'),id:'c',date:'2027-01-31'},{...spend('2027-02',9,'Travel'),id:'d',date:'2027-02-01'}]),{},'2027-02-01');
 assert.deepEqual([edge.months[0].key,edge.months.at(-1).key,edge.total],['2026-08','2027-01',1200]);
});
test('SIM spending: only expenses in wants count; income, transfers, other categories and uncategorised do not',()=>{
 const d=book([...SIX.map(k=>spend(k,600,'Eating out')),...SIX.map(k=>spend(k,300,'Travel')),...SIX.map(k=>spend(k,50000,'Groceries')),...SIX.map(k=>spend(k,70)),{id:'i',name:'Pay',type:'Income',date:'2026-10-01',amount:10**9},{id:'t',name:'Move',type:'Transfer',date:'2026-10-01',amount:10**9}]);
 const all=sim(d);assert.equal(all.average,900);assert.deepEqual(all.none,{count:6,amount:420});
 assert.equal(sim(d,{category:'Travel'}).average,300);assert.equal(sim(d,{category:'Gifts'}).status,'no-spending');
 assert.equal(sim(d,{wants:['Groceries','travel']}).average,50300); // custom list, any capitals
 assert.equal(sim(d,{wants:[]}).status,'no-spending');
});
test('SIM currencies: each is simulated on its own, with its own history, and never combined',()=>{
 const d=book([...SIX.map(k=>spend(k,1000,'Travel')),spend('2026-11',7000,'Travel',{account:'u'})],{accounts:[acct('u','Dollars','bank','USD',50000)]});
 const p=sim(d), u=sim(d,{currency:'USD'});assert.deepEqual(p.currencies,['PKR','USD']);
 assert.deepEqual([p.currency,p.average,p.months.length],['PKR',1000,6]);assert.deepEqual([u.currency,u.average,u.months.length],['USD',7000,1]);
 // With nothing chosen, the first currency that has wants is used; a choice with no expenses left is ignored.
 const only=book([spend('2026-11',5,'Groceries'),spend('2026-11',7000,'Travel',{account:'u'})],{accounts:d.accounts});assert.equal(sim(only).currency,'USD');assert.equal(sim(only,{currency:'PKR'}).status,'no-spending');assert.equal(sim(d,{currency:'EUR'}).currency,'PKR');
});
test('SIM projection: matches hand-worked figures and the standard formula',()=>{
 const p=views('project');
 // 100.00 a month at 12%: 100 × (1.01^12 − 1) ÷ 0.01 = 1,268.25
 assert.deepEqual(p(10000,1200,1),[{year:1,contributed:120000,growth:6825,value:126825}]);
 assert.equal(p(10000,1200,5).at(-1).value,816697); // 8,166.97
 for(const monthly of [1,33,10000,123456789])for(const annual of [-2000,-550,50,1200,3000])for(const years of [1,5,23,40]){
  const i=annual/120000, want=monthly*((1+i)**(12*years)-1)/i, got=p(monthly,annual,years);
  if(want>Number.MAX_SAFE_INTEGER){assert.equal(got,null);continue}
  assert.ok(Math.abs(got.at(-1).value-want)<=.5+want*1e-11,[monthly,annual,years,got.at(-1).value,want].join());assert.equal(got.length,years);
 }
});
test('SIM projection: zero, negative and positive returns; growth always equals value less contributions',()=>{
 const r=x=>sim(six(),x);
 const zero=r({annual:0,years:3});assert.deepEqual(zero.result,{year:3,contributed:500000*36,growth:0,value:500000*36});
 const down=r({annual:-1000});assert.ok(down.result.growth<0&&down.result.value>0);const up=r({});assert.ok(up.result.growth>0);
 for(const x of [zero,down,up])x.years.forEach((y,i)=>{assert.equal(y.value,y.contributed+y.growth);assert.equal(y.contributed,x.monthly*12*(i+1));for(const v of Object.values(y))assert.ok(Number.isSafeInteger(v))});
 // A shorter duration is exactly the start of a longer one.
 assert.deepEqual(r({years:1}).years,up.years.slice(0,1));assert.deepEqual(r({years:40}).years.slice(0,5),up.years);assert.equal(r({years:40}).years.length,40);
});
test('SIM projection: 0% invests nothing, 100% invests the whole average, and huge results are refused, not wrong',()=>{
 const none=sim(six(),{reduction:0});assert.equal(none.status,'ok');assert.equal(none.monthly,0);assert.deepEqual(none.result,{year:5,contributed:0,growth:0,value:0});
 const all=sim(six(),{reduction:100});assert.equal(all.monthly,1000000);assert.equal(all.monthly,all.average);assert.equal(sim(six(),{reduction:33}).monthly,330000);
 const huge=sim(book([spend('2026-11',m.MAX_CENTS,'Travel')]),{annual:3000,years:40,reduction:100});assert.equal(huge.status,'too-large');assert.equal(huge.result,null);
 const h=withSim(book([spend('2026-11',m.MAX_CENTS,'Travel')]),{annual:3000,years:40,reduction:100});assert.match(h.html(),/The result is too large/);assert.doesNotMatch(h.html(),/NaN|null|undefined/);
});
test('SIM settings: suggested defaults, and each damaged value falls back on its own',()=>{
 const clean=views('cleanSimSettings'), base=clean({});
 assert.deepEqual(base,{category:'',currency:'',reduction:50,annual:1200,years:5,wants:['Eating out','Shopping','Subscriptions','Entertainment','Personal','Travel','Gifts']});
 for(const bad of [null,5,'x',[],{reduction:101,annual:1.5,years:0,category:'Nope',currency:'XXX',wants:'no'},{reduction:'50',annual:1210,years:41}])assert.deepEqual(clean(bad),base);
 assert.deepEqual(clean({reduction:20,years:99}),{...base,reduction:20});assert.deepEqual(clean({wants:['Tea','tea ','TEA','',7,'Books']}).wants,['Tea','Books']);
});
test('SIM pages: the Overview card and the simulator show the same figures and share every change',()=>{
 const h=withSim(six()), text=h.saved.get(KEY), figures=()=>JSON.parse(h.run('JSON.stringify(simulation())'));
 const agree=()=>{
  const r=figures(), want=[r.monthly,r.result.value].map(n=>h.run('fmt('+n+',"PKR")'));
  h.click('go',{view:'home'});const card=h.html().match(/<h2>What if\?<\/h2>[\s\S]*?<\/section>/)[0];h.click('go',{view:'sim'});const page=h.html();
  for(const w of want){assert.ok(card.includes(w),w);assert.ok(page.includes(w),w)}
  for(const w of [r.settings.annual/100+'%',r.settings.years+' year'])assert.ok(card.includes(w)&&page.includes(w),w);
  // Tiles, chart and table end on the same numbers.
  const {contributed,growth,value}=r.result, f=n=>h.run('fmt('+n+',"PKR")');
  assert.ok(page.includes('Year '+r.settings.years+': total contributions '+f(contributed)+', estimated growth '+f(growth)+', projected value '+f(value)));
  assert.ok(page.includes('<th scope="row">'+r.settings.years+'</th><td>'+f(contributed)+'</td><td>'+f(growth)+'</td><td>'+f(value)+'</td>'));
  return r;
 };
 const first=agree();assert.equal(first.monthly,500000);
 slide(h,'simReduction',80);slide(h,'simAnnual',-250);slide(h,'simYears',12);
 assert.match(h.get('simResults').innerHTML,/80% of PKR/);const next=agree();assert.deepEqual([next.monthly,next.settings.annual,next.years.length],[800000,-250,12]);
 // Settings survive a restart, and the financial data was never written.
 const again=boot(h.saved);assert.deepEqual(JSON.parse(again.run('JSON.stringify(simulation())')),next);assert.equal(h.saved.get(KEY),text);
 assert.doesNotMatch(m.exportBackup(JSON.parse(text)),/reduction|wants/);
 h.click('simReset');assert.equal(figures().monthly,500000);
});
test('SIM pages: categories can be chosen, added and removed, and are escaped',()=>{
 const h=withSim(book([...SIX.map(k=>spend(k,1000,'Eating out')),...SIX.map(k=>spend(k,500,'<b>Tea'))])), avg=()=>h.run('simulation().average');
 h.click('go',{view:'sim'});assert.equal(avg(),1000);assert.match(h.html(),/&lt;b&gt;Tea/);assert.doesNotMatch(h.html(),/<b>Tea/);
 h.click('simWant',{name:'<b>Tea'});assert.equal(avg(),1500);
 h.get('content').events.change({target:{id:'simCategory',value:'<b>Tea'}});assert.equal(avg(),500);
 h.click('simWant',{name:'<b>Tea'});assert.equal(avg(),1000);assert.equal(h.run('simSettings().category'),''); // a removed category can't stay selected
 h.get('simNew').value='  coffee ';h.click('simAdd');assert.ok(JSON.parse(h.saved.get(KEY+'-simulator')).wants.includes('coffee'));
 h.get('simNew').value='COFFEE';h.click('simAdd');assert.match(h.get('toast').textContent,/already counts/);
});
test('SIM pages: with too little data the card explains what is missing, and shows no projection',()=>{
 const card=d=>withSim(d).html().match(/<h2>What if\?<\/h2>[\s\S]*?<\/section>/)[0];
 assert.match(card(m.fresh()),/No spending to work with yet/);
 const now=card(book([spend('2026-12',5000,'Travel')]));assert.match(now,/start in December 2026/);assert.match(now,/1 Jan 2027/);
 const none=card(book([spend('2026-11',5000),spend('2026-10',5000)]));assert.match(none,/2 expenses in that time have no category/);assert.match(none,/data-action="simMissing"/);
 for(const c of [now,none])assert.doesNotMatch(c,/could be worth|NaN|undefined/);
 assert.match(withSim(six(),{reduction:0}).html(),/At a 0% reduction there is nothing to invest/);
 const h=withSim(book([spend('2026-11',5000),spend('2026-10',100,'Travel')]));h.click('go',{view:'sim'});assert.match(h.html(),/Only 2 complete months/);
 h.click('simMissing');assert.match(h.html(),/1 of 2 transactions match/); // straight to the expense that needs one
 assert.doesNotMatch(boot(new Map([[KEY,'{']])).html(),/What if\?/);
});
test('SIM pages: every disclaimer is shown on the simulator, and a short one on the card',()=>{
 const h=withSim(six());assert.match(h.html(),/Hypothetical, not guaranteed.*returns vary.*inflation, fees and taxes.*not investment advice/);
 h.click('go',{view:'sim'});for(const re of [/hypothetical and not guaranteed/,/performance varies/,/Inflation, fees and taxes/,/what the money can buy/,/educational, not investment advice/])assert.match(h.html(),re);
});
test('SIM entries: a category is saved with an expense only, spelled one way, and can be edited and removed',()=>{
 const h=boot();h.click('go',{view:'ledger'});h.click('add');h.submit({name:'Pizza',type:'Expense',amount:'5',date:TODAY,category:' eating OUT '});
 assert.equal(h.get('error').textContent,'');const [r]=stored(h).ledger;assert.equal(r.category,'Eating out');assert.match(h.html(),/ · Eating out/);
 h.click('edit',{id:r.id});assert.match(h.get('fields').innerHTML,/name="category" value="Eating out"/);h.submit({name:'Pizza',type:'Expense',amount:'5',date:TODAY,category:''});assert.equal('category' in stored(h).ledger[0],false);
 h.click('add');h.submit({name:'Pay',type:'Income',amount:'5',date:TODAY,category:'Travel'});assert.equal('category' in stored(h).ledger[1],false);
 h.click('add');h.submit({name:'x',type:'Expense',amount:'5',date:TODAY,category:'y'.repeat(80)});assert.match(h.get('error').textContent,/category/);assert.equal(stored(h).ledger.length,2);
});
test('SIM entries: Version 1 categories count, and saving an imported expense makes its category part of the data',()=>{
 const h=legacyBoot(old({tx:[tx('a',{cat:'Eating out',date:'2026-11-05',amount:20}),tx('b',{cat:'Food',date:'2026-11-06'})]}));migrateIn(h);
 assert.equal(h.run('simulation().average'),2000);h.click('go',{view:'ledger'});
 h.click('edit',{id:'frsv1-tx-a'});assert.match(h.get('fields').innerHTML,/value="Eating out"/);h.submit({name:'Tx a',type:'Expense',amount:'20',date:'2026-11-05',category:'Eating out'});
 assert.equal(stored(h).ledger[0].category,'Eating out');assert.equal(h.run('simulation().average'),2000);assert.doesNotMatch(h.html(),/Eating out · category in Version 1/);
});
test('SIM sample mode: has a working projection and its own settings; blocked storage still works for the session',()=>{
 const h=withSim(six());h.get('demo').onclick();assert.match(h.html(),/could be worth about/);h.click('go',{view:'sim'});slide(h,'simYears',9);assert.equal(h.run('simulation().years.length'),9);
 h.get('demo').onclick();assert.equal(h.run('simulation().years.length'),5);assert.equal(h.saved.has(KEY+'-simulator'),false);assert.deepEqual(m.validateData(JSON.parse(h.run('JSON.stringify(sample())'))),[]);
 const b=boot(new Map(),{storage:{getItem:k=>k===KEY?JSON.stringify(six()):null,setItem(){throw Error('no')}}});b.click('go',{view:'sim'});slide(b,'simYears',2);assert.equal(b.run('simulation().years.length'),2);assert.match(b.get('toast').textContent,/didn’t save the simulator settings/);
});
