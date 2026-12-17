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
// opts.storage replaces the localStorage mock (to simulate a blocked or full browser store).
function boot(saved=new Map(),opts={}){
 const html=fs.readFileSync(path.join(__dirname,'..','Financial-Regret-Simulator-v2-Open-Me.html'),'utf8');
 const js=html.match(/<script>([\s\S]+)<\/script>/)[1];
 const els=new Map(), nav={addEventListener(){}}, downloads=[], state={answer:true,confirms:[]};let calendar;
 function get(k){if(!els.has(k)){const events={};els.set(k,{events,addEventListener:(n,f)=>events[n]=f,showModal(){this.open=true},close(){this.open=false},click(){this.clicked=(this.clicked||0)+1}})}return els.get(k)}
 class MockFormData{constructor(values){this.values=values}entries(){return Object.entries(this.values)}}
 const storage=opts.storage||{getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)};
 const ctx=vm.createContext({Intl,localStorage:storage,document:{getElementById:get,querySelector:()=>nav,querySelectorAll:()=>[],createElement:()=>({click(){downloads.push({name:this.download,text:calendar})}})},window:{addEventListener(){}},FormData:MockFormData,setInterval(){},setTimeout:f=>f(),confirm:msg=>{state.confirms.push(msg);return state.answer},Blob:class{constructor(parts){calendar=parts[0]}},URL:{createObjectURL:()=>'blob:mock',revokeObjectURL(){}}});
 vm.runInContext(js,ctx);
 const run=expr=>vm.runInContext(expr,ctx);
 const click=(action,extra)=>get('content').events.click({target:{closest:()=>({dataset:{action,...extra}})}});
 const submit=params=>get('recordForm').events.submit({preventDefault(){},target:params});
 const html_=()=>get('content').innerHTML;
 return {get,run,click,submit,getCalendar:()=>calendar,saved,downloads,state,html:html_};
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
const valid=()=>({version:3,settings:{currency:'USD'},accounts:[],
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
 assert.equal(m.migrate(v2()).from,2);assert.deepEqual(m.migrate(v2()).data,valid());assert.equal(m.migrate(valid()).from,3);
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
 assert.deepEqual(stored(h),valid());assert.equal(h.saved.get(KEY+'-before-import'),mine);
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
const accts=()=>({version:3,settings:{currency:'PKR'},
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
