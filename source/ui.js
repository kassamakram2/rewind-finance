'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KEY='finregret-tracker-v2';
let personal=fresh(), demo=null, view='home', edit=null, seq=0, saveProblem='', importReport=null;
// locked: saved data exists but failed to load. Personal data is then read-only and never overwritten
// until the user explicitly imports a backup or keeps the valid records (each keeps a copy first).
let load={locked:false,raw:null,errors:[],salvage:null};
const undo={personal:[],demo:[]};
const undoStack=()=>demo?undo.demo:undo.personal;
// Writes a safety copy under a new key (KEY-prefix-timestamp), never over an existing copy.
// Returns the new key, or false if the browser refused.
function keepCopy(prefix,text){
 try{
  const base=KEY+'-'+prefix+'-'+Date.now();let k=base,n=1;
  while(localStorage.getItem(k)!==null)k=base+'-'+(++n);
  localStorage.setItem(k,text);return k;
 }catch{return false}
}
// Older saved data is upgraded in memory only. Nothing is saved until its original text is safely
// copied to KEY-original-v<N> (or, if a different copy is already there, a timestamped key).
let original=null;
function keepOriginal(){
 if(!original)return true;
 try{
  const k=KEY+'-original-v'+original.from, have=localStorage.getItem(k);
  if(have===null)localStorage.setItem(k,original.raw);
  else if(have!==original.raw&&!keepCopy('original-v'+original.from,original.raw))return false;
  original=null;return true;
 }catch{return false}
}
const originalProblem=()=>'This browser wouldn’t store a copy of your version '+original.from+' data before upgrading it, so changes won’t be saved and your saved data stays as it was. Export a backup to keep any changes.';
try{
 const raw=localStorage.getItem(KEY);
 if(raw!==null){
  const r=parseData(raw);
  if(r.errors.length)load={locked:true,raw,errors:r.errors,salvage:r.migrated?salvage(r.migrated):null};
  else{personal=r.data;if(r.from<SCHEMA_VERSION){original={from:r.from,raw};if(!keepOriginal())saveProblem=originalProblem()}}
 }
}catch{load={locked:true,raw:null,errors:['This browser didn’t allow the app to read its saved data.'],salvage:null}}
const data=()=>demo||personal;
const locked=()=>!demo&&load.locked;
// A deleted entry that Undo could restore, and that is implicitly in the workspace currency, holds the currency.
const undoHoldsCurrency=()=>undoStack().some(e=>e.type==='delete'&&e.currency!==undefined);
const currencyFixed=()=>locked()||currencyLocked(data())||undoHoldsCurrency();
const today=()=>localDay();
const id=()=>Date.now().toString(36)+'-'+(++seq).toString(36)+'-'+Math.random().toString(36).slice(2,8);
const fmt=(n,currency=data().settings.currency)=>new Intl.NumberFormat('en-PK',{style:'currency',currency,currencyDisplay:'code',minimumFractionDigits:0,maximumFractionDigits:2}).format(n/100);
const dateLabel=s=>new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(day(s)*DAY));
// Every call re-checks from scratch, so saving resumes as soon as the problem is resolved.
function persist(){
 if(demo)return true;
 if(load.locked)return false;
 if(!keepOriginal()){saveProblem=originalProblem();return false}
 const errors=validateData(personal);
 if(errors.length){saveProblem='A change failed the data check and was not saved: '+errors[0]+' Undo or correct it to save again; reloading returns to your last saved data.';return false}
 try{localStorage.setItem(KEY,JSON.stringify(personal));saveProblem='';return true}
 catch{saveProblem='This browser blocked local saving. Changes will be lost when you close or reload. Export a backup to keep them.';return false}
}
function storageMessage(){
 if(load.locked)return load.raw===null?'Saved data couldn’t be read, so this session won’t change it.':'Saved data failed its check, so this session won’t change it. See Backup & restore on the Overview to recover.';
 return saveProblem;
}
function toast(s){$('toast').textContent=s}
function lockedNotice(){toast('Your saved data needs attention first. Use Backup & restore on the Overview.')}
function download(name,text,type){
 const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function nav(target){view=target;entering=true;legacy.report=null;toast('');render();window.scrollTo?.(0,0)}
// Opens a record's page and moves to it, clearing filters that could hide it.
function goRecord(target,recordId){
 if(target==='ledger'){
  resetFilter();
  const at=filterLedger(data(),ledgerFilter).findIndex(r=>r.id===recordId);
  ledgerLimit=Math.max(LEDGER_PAGE,at+1);
 }
 nav(target);
 const row=[...$('content').querySelectorAll('[data-rec]')].find(el=>el.dataset.rec===target+':'+recordId);
 if(!row){$('title').focus();return}
 row.className+=' found';row.focus();row.scrollIntoView({block:'center'});
}
const titles={
 home:['Your money, in one place','See what you’ve invested, what’s changed, and who owes you.'],
 invest:['Investments','Track what you put in and what your holdings are worth now.'],
 accounts:['Accounts','Track balances in your cash, bank, savings, investment and credit accounts.'],
 ledger:['Transactions','Keep a manual record of income, expenses, and transfers.'],
 loans:['Loans & debts','Track money you lent or borrowed, and log each repayment.'],
 sim:['Regret Simulator','What if you invested part of what you spend on things you don’t need?']
};
const controls=(action,label,extra='',cls='secondary')=>'<button type="button" class="'+cls+'" data-action="'+action+'" '+extra+'>'+label+'</button>';
// Tells repeated buttons apart for screen readers, for example “Edit, Rent”.
const named=(text,r)=>' aria-label="'+esc(text+', '+r.name)+'"';
const attr=(k,v)=>'data-'+k+'="'+esc(v)+'"';
// --n is the amount's length, so the stylesheet can size it to stay on one line and never split a number.
const tile=(name,n,note,cls='',currency,symbol='')=>'<article class="tile" style="--n:'+fmt(n,currency).length+'">'+(symbol?'<i class="chip">'+icon(symbol)+'</i>':'')+'<span>'+name+'</span><strong class="'+cls+'">'+fmt(n,currency)+'</strong><small>'+note+'</small></article>';
const blank=s=>'<p class="blank">'+s+'</p>';
function reminderRows(){
 const t=today();
 const loans=data().loans.map(l=>[l,nextReminder(l)]).filter(([,date])=>date).sort((a,b)=>a[1].localeCompare(b[1]));
 return loans.length?rowList(loans.map(([l,d])=>'<li class="row"><div><h3>'+esc(l.name)+'</h3><div><span class="money">'+fmt(remaining(l))+'</span> outstanding</div><div class="'+(d<=t?'warn':'muted')+'">'+(d<=t?'Follow-up due · ':'Next follow-up · ')+dateLabel(d)+'</div></div><div class="actions">'+(d<=t?controls('ack','Mark followed up',attr('id',l.id)+named('Mark followed up',l)):controls('calendar','Calendar file',attr('id',l.id)+named('Calendar file',l)))+'</div></li>')):blank('No active lending reminders. Add money you lent to start a 15-day schedule.');
}
function alertRows(){
 const f=flags(data(),today());
 return f.length?rowList(f.map(a=>'<li class="row"><div><h3 class="warn">'+icon('warning')+' '+esc(a.title)+'</h3><div class="muted">'+esc(a.body)+'</div></div></li>')):blank(data().invest.length?'No concentration or older-value flags in the entries you’ve added. This doesn’t assess overall investment risk.':'Add an investment to see portfolio checks.');
}
function panel(title,body,action=''){return '<section class="panel"><div class="bar"><h2>'+title+'</h2>'+action+'</div>'+body+'</section>'}
// Account totals, one block per currency. Currencies are never added together. Lines that are zero are left out.
function accountSummary(){
 const groups=accountTotals(data(),today()), line=(name,n,c,cls='')=>n||cls==='big'?'<div><dt>'+name+'</dt><dd class="'+cls+'">'+fmt(n,c)+'</dd></div>':'';
 return panel('Accounts',groups.length?groups.map(g=>'<h3 class="eyebrow">'+esc(g.currency)+'</h3><dl class="sums">'+line('Available cash',g.available,g.currency,'big')+line('Bank',g.bank,g.currency)+line('Savings',g.savings,g.currency)+line('Cash',g.cash,g.currency)+line('Investment accounts (cash held)',g.investment,g.currency)+line('Credit owed',g.creditOwed,g.currency,g.creditOwed>0?'negative':'')+'</dl>').join('')+(groups.length>1?'<div class="muted">Each currency is shown on its own. Nothing is converted.</div>':''):
  emptyState('wallet','No accounts yet','Add your bank, savings, cash or credit accounts to see balances here.',controls('new','Add account',attr('view','accounts'),'primary')),groups.length?controls('go','View accounts',attr('view','accounts')):'');
}
function recentPanel(){
 const d=data(), cur=currencyOf(d), rows=newestFirst(d.ledger).slice(0,6);
 return panel('Recent transactions',rows.length?rowList(rows.map(r=>txRow(r,cur,''))):emptyState('ledger','No transactions yet','Your latest income, expenses and transfers will appear here.'),rows.length?controls('go','View all',attr('view','ledger')):'');
}
function currencyPanel(){
 const curr=data().settings.currency;
 return panel('Workspace currency',currencyFixed()?'<div class="muted">'+esc(curr)+' · Used for investments, loans and transactions without an account. Accounts keep their own currency. No currency conversion.'+(undoHoldsCurrency()&&!currencyLocked(data())?' Undo can still restore a deleted entry recorded in '+esc(curr)+', so the currency can’t change until you close the app.':'')+'</div>':'<label class="inline">Workspace currency (default for new accounts) <select id="currency">'+CURRENCIES.map(c=>'<option'+(c===curr?' selected':'')+'>'+c+'</option>').join('')+'</select></label>');
}
function overview(){
 const d=data(), s=summary(d,today()), net=s.incoming-s.outgoing, sign=n=>n<0?'negative':n>0?'positive':'';
 const rate=s.invested?' · '+(100*s.profit/s.invested).toFixed(1)+'%':'', note='This month'+otherNote(otherCurrencyCount(d,today()));
 const start=!locked()&&!recordCount(d)?'<section class="panel start"><div><h2>Start with your own numbers</h2><p class="muted">Add an account, a transaction, an investment or a loan. To look around first, choose “Try sample data”.</p></div><div class="actions">'+controls('new','Add account',attr('view','accounts'),'primary')+controls('new','Add transaction',attr('view','ledger'))+controls('new','Add investment',attr('view','invest'))+controls('new','Add loan or debt',attr('view','loans'))+'</div></section>':'';
 // Damaged saved data comes first, because nothing else on the page is meaningful until it is resolved.
 return (locked()?backupPanel():'')+start+'<div class="tiles four">'+
  tile('Monthly income',s.incoming,note,'',undefined,'in')+tile('Monthly expenses',s.outgoing,note,'',undefined,'out')+tile('Net cash flow',net,'Income less expenses · transfers excluded',sign(net),undefined,'wallet')+tile('Portfolio value',s.value,'Latest values you entered','',undefined,'invest')+
  tile('Investment gain / loss',s.profit,'Unrealized · excludes income'+rate,sign(s.profit),undefined,'invest')+tile('Total invested',s.invested,'Cost of current holdings','',undefined,'coins')+tile('People owe you',s.owed,'Outstanding personal loans','',undefined,'loan')+tile('You owe',s.owing,'Outstanding debts','',undefined,'loan')+'</div>'+
  '<div class="cols wide"><div class="stack">'+flowChart(d,today())+whatIfCard()+holdingsChart(d,CHART_HOLDINGS)+recentPanel()+'</div><div class="stack">'+accountSummary()+
  panel('Loan reminders','<div class="muted">Every 15 days while money is outstanding. Due reminders appear when you open the app.</div>'+reminderRows(),controls('go','View loans',attr('view','loans')))+
  panel('Portfolio checks','<div class="muted">Based only on the values you enter. No buy or sell recommendations.</div>'+alertRows())+'</div></div>'+
  currencyPanel()+(locked()?'':backupPanel())+legacyPanel();
}
const problemList=(lines,limit=8)=>'<ul class="problems">'+lines.slice(0,limit).map(s=>'<li>'+esc(s)+'</li>').join('')+(lines.length>limit?'<li>…and '+(lines.length-limit)+' more.</li>':'')+'</ul>';
function backupPanel(){
 if(demo)return panel('Backup & restore','<div class="muted">Backups use your own data, not the sample. Switch back to your data to export or import.</div>');
 const report=importReport?'<div class="'+(importReport.ok?'muted':'warn')+'" role="status"><strong>'+esc(importReport.title)+'</strong>'+(importReport.lines.length?problemList(importReport.lines):'')+'</div>':'';
 if(load.locked){
  const s=load.salvage, n=s?recordCount(s.data):0;
  return panel('Saved data needs attention','<div class="warn">'+(load.raw===null?'This browser didn’t allow the app to read its saved data. Nothing has been changed.':'Your saved data failed its check, so nothing has been shown or changed. Problems found:')+'</div>'+(load.raw===null?'':problemList(load.errors))+
  '<div class="muted">Download the saved data to keep a copy. You can then import a backup, or keep only the records that passed the check. Either option keeps a copy of the current saved data in this browser first.</div>'+report,
  '<div class="actions">'+(load.raw===null?'':controls('rawExport','Download saved data'))+(s?controls('salvage','Keep '+n+' valid record'+(n===1?'':'s')):'')+controls('import','Import backup','','primary')+'</div>');
 }
 return panel('Backup & restore','<div class="muted">A backup is a JSON file with all your records and the workspace currency. Importing checks the whole file first and changes nothing if any record has a problem. A successful import replaces your current data, and you can undo it until you close the app.</div>'+report,
  '<div class="actions">'+controls('export','Export backup')+controls('import','Import backup','','primary')+'</div>');
}
function investPage(){
 const d=data(), s=summary(d,today());
 const rows=d.invest.map(i=>rowStart('invest',i.id)+'<div><h3>'+esc(i.name)+'</h3><div class="muted">'+esc(i.type)+originalNote(i,'type','type')+' · Value entered '+dateLabel(i.date)+'</div><div>Cost '+fmt(i.cost)+' · Value '+fmt(i.value)+' · <span class="'+(i.value<i.cost?'negative':'positive')+'">'+fmt(i.value-i.cost)+' gain / loss</span></div></div><div class="actions">'+controls('edit','Edit / update value',attr('id',i.id)+named('Edit / update value',i))+controls('remove','Delete',attr('id',i.id)+named('Delete',i),'secondary danger')+'</div></li>');
 return '<div class="tiles">'+tile('Total invested',s.invested,'Cost of current holdings')+tile('Portfolio value',s.value,'Latest values you entered')+tile('Investment gain / loss',s.profit,'Unrealized · excludes income',s.profit<0?'negative':s.profit>0?'positive':'')+'</div>'+
  '<div class="cols wide"><div class="stack">'+panel('Holdings',rows.length?rowList(rows):emptyState('invest','No holdings yet','Add what you paid and today’s estimated value.'),controls('add','Add investment','','primary'))+(rows.length?holdingsChart(d):'')+'</div>'+panel('Portfolio checks',alertRows())+'</div>';
}
const otherNote=n=>n?' · '+n+' in other currencies not included':'';
const TYPE_LABEL={cash:'Cash',bank:'Bank',savings:'Savings',investment:'Investment',credit:'Credit'};
function accountName(accountId){const a=data().accounts.find(x=>x.id===accountId);return a?esc(a.name)+(a.archived?' (archived)':''):'Unknown account'}
function txAccounts(r){
 if(r.account)return (r.type==='Income'?' · into ':' · from ')+accountName(r.account);
 if(r.from)return ' · '+accountName(r.from)+' → '+accountName(r.to);
 return r.type==='Transfer'&&data().accounts.length?' · no accounts (recorded before accounts)':'';
}
// An expense's category. The Version 1 category is shown too, unless it is the same.
const categoryNote=r=>(r.category?' · '+esc(r.category):'')+(r.category&&originalValue(r,'cat').trim()===r.category?'':originalNote(r,'cat','category'));
const txRow=(r,cur,actions)=>rowStart('ledger',r.id)+'<div><h3>'+esc(r.name)+'</h3><div class="muted"><span class="tag '+r.type.toLowerCase()+'">'+esc(r.type)+'</span> · '+dateLabel(r.date)+txAccounts(r)+categoryNote(r)+'</div></div><div class="actions"><span class="money">'+fmt(r.amount,cur(r))+'</span>'+actions+'</div></li>';
function ledgerPage(){
 const categories=ledgerCategories(data(),categoryOf);
 if(ledgerFilter.category!==NO_CATEGORY&&!categories.includes(ledgerFilter.category))ledgerFilter.category='';
 const s=summary(data(),today()), note='Manual entries'+otherNote(otherCurrencyCount(data(),today()));
 return '<div class="tiles">'+tile('Income this month',s.incoming,note)+tile('Expenses this month',s.outgoing,note)+tile('Net this month',s.incoming-s.outgoing,'Transfers excluded')+'</div>'+
 panel('Transaction history',(data().ledger.length?filterBar(categories):'')+'<div id="ledgerRows">'+ledgerRows()+'</div>',controls('add','Add transaction','','primary'));
}
function accountsPage(){
 const d=data(), t=today(), bal=accountBalances(d,t), cur=currencyOf(d), groups=accountTotals(d,t);
 const totals=groups.map(g=>(groups.length>1?'<div class="eyebrow">'+esc(g.currency)+' ACCOUNTS</div>':'')+'<div class="tiles">'+
  tile('Available cash',g.available,'Cash, bank and savings accounts','',g.currency)+tile('Cash',g.cash,'Cash accounts','',g.currency)+tile('Bank balances',g.bank,'Bank accounts','',g.currency)+
  tile('Savings',g.savings,'Savings accounts','',g.currency)+tile('Investment accounts',g.investment,'Cash held · holdings not included','',g.currency)+tile('Credit owed',g.creditOwed,'Credit accounts',g.creditOwed>0?'negative':'',g.currency)+'</div>').join('');
 const owed=(n,c)=>n<=0?fmt(0-n,c)+' owed':fmt(n,c)+' in credit';
 const row=a=>{
  const b=bal.get(a.id);
  return rowStart('accounts',a.id)+'<div><h3>'+esc(a.name)+'</h3><div class="muted">'+TYPE_LABEL[a.type]+' · '+esc(a.currency)+' · Opening '+(a.type==='credit'?owed(a.opening,a.currency):fmt(a.opening,a.currency))+' on '+dateLabel(a.openingDate)+'</div>'+
  (a.description?'<div class="muted">'+esc(a.description)+'</div>':'')+'<div><strong>'+(a.type==='credit'?owed(b,a.currency):fmt(b,a.currency))+'</strong></div></div><div class="actions">'+
  (a.archived?controls('reactivate','Reactivate',attr('id',a.id)+named('Reactivate',a)):controls('edit','Edit',attr('id',a.id)+named('Edit',a))+controls('archive','Archive',attr('id',a.id)+named('Archive',a)))+controls('remove','Delete',attr('id',a.id)+named('Delete',a),'secondary danger')+'</div></li>';
 };
 const active=d.accounts.filter(a=>!a.archived), archived=d.accounts.filter(a=>a.archived), recent=recentAccountTransactions(d);
 return totals+'<div class="cols">'+panel('Your accounts',active.length?rowList(active.map(row)):emptyState('wallet','No active accounts','Add the cash, bank, savings, investment or credit accounts you want to track.'),controls('add','Add account','','primary'))+
 panel('Recent account transactions','<div class="muted">Investment holdings stay on the Investments page and aren’t added to account totals.</div>'+(recent.length?rowList(recent.map(r=>txRow(r,cur,''))):blank('Transactions linked to an account will appear here.')))+'</div>'+
 (archived.length?panel('Archived accounts','<div class="muted">Archived accounts keep their transaction history and can’t receive new transactions.</div>'+rowList(archived.map(row))):'');
}
function loansPage(){
 const all=data().loans, s=summary(data(),today()), t=today(), due=all.filter(l=>{const n=nextReminder(l);return n&&n<=t}).length;
 const rows=all.map(l=>{
 const left=remaining(l);
 const history=l.payments.length?'<details><summary>'+l.payments.length+' repayment'+(l.payments.length===1?'':'s')+'</summary><ul>'+l.payments.map((p,i)=>'<li>'+dateLabel(p.date)+' · '+fmt(p.amount)+' '+controls('undo','Remove',attr('id',l.id)+' '+attr('index',i)+' aria-label="Remove repayment of '+esc(fmt(p.amount))+' on '+dateLabel(p.date)+'"','secondary danger')+'</li>').join('')+'</ul></details>':'';
 return rowStart('loans',l.id)+'<div><h3>'+esc(l.name)+'</h3><div class="muted">'+(l.direction==='lent'?'You lent':'You borrowed')+' '+fmt(l.amount)+' on '+dateLabel(l.date)+'</div><div><strong>'+(left?fmt(left)+' outstanding':'Paid in full')+'</strong>'+(l.payments.length?' · '+fmt(paid(l))+' repaid':'')+'</div><div class="track" aria-hidden="true"><i style="width:'+share(paid(l),l.amount)+'%"></i></div>'+history+'</div><div class="actions">'+(left?controls('payment','Record repayment',attr('id',l.id)+named('Record repayment',l),'primary'):'')+controls('edit','Edit',attr('id',l.id)+named('Edit',l))+controls('remove','Delete',attr('id',l.id)+named('Delete',l),'secondary danger')+'</div></li>';
 });
 return '<div class="tiles">'+tile('People owe you',s.owed,'Outstanding personal loans')+tile('You owe',s.owing,'Outstanding debts')+'<article class="tile"><span>Follow-ups due</span><strong class="'+(due?'warn':'')+'">'+due+'</strong><small>'+(due?'Ready to check in':'Nothing due')+'</small></article></div><div class="cols wide">'+panel('Your loans and debts',rows.length?rowList(rows):emptyState('loan','No loans or debts','Keep track of what friends owe you and what you owe others.'),controls('add','Add loan or debt','','primary'))+
 panel('15-day follow-ups','<div class="muted">The schedule starts on the lending date. Partial repayments reduce the next reminder amount; full repayment stops reminders. Calendar files add only the next reminder, and must be removed from your calendar separately if repaid.</div>'+reminderRows())+'</div>';
}
// Redrawing replaces the page, so remember which button or box had focus and which sections were open, then put them back.
let entering=true, shownView='';
function pageState(){
 const box=$('content'), a=document.activeElement, inside=!!a&&a!==box&&box.contains(a);
 return {open:shownView===view?[...box.querySelectorAll('details[open]>summary')].map(x=>x.textContent):[],inside,id:inside?a.id:'',key:inside?JSON.stringify(a.dataset):''};
}
function restorePage(was){
 const box=$('content');
 for(const x of box.querySelectorAll('details>summary'))if(was.open.includes(x.textContent))x.parentElement.open=true;
 if(!was.inside)return;
 const same=was.id?$(was.id):was.key==='{}'?null:[...box.querySelectorAll('button,[data-rec],[data-month]')].find(x=>JSON.stringify(x.dataset)===was.key);
 (same||$('title')).focus({preventScroll:true});
}
function render(){
 const was=pageState();
 const [title,sub]=titles[view];
 $('section').textContent=view==='home'?'Overview':title;
 $('title').textContent=title;$('subtitle').textContent=sub;
 $('demo').textContent=demo?'Back to my data':'Try sample data';
 $('mode').hidden=!demo;
 const problem=storageMessage();
 $('storage').hidden=!problem;$('storage').textContent=problem;
 const last=undoStack().at(-1);
 $('undo').hidden=!last;$('undo').textContent=last?(last.type==='import'?'Undo import':'Undo delete'):'Undo';
 document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-current',b.dataset.view===view?'true':'false'));
 $('content').innerHTML={home:overview,accounts:accountsPage,invest:investPage,ledger:ledgerPage,loans:loansPage,sim:simPage}[view]();
 // Entrance animations play when a page opens, not on every update.
 $('content').className=entering?'enter':'';entering=false;shownView=view;
 renderNotices();restorePage(was);
}
function sample(){
 const t=today(),d=fresh(),base=shift(t,-21);
 d.invest=[{id:'s1',name:'Sample Equity Fund',type:'Fund',date:t,cost:10000000,value:11800000},{id:'s2',name:'Sample Savings Fund',type:'Fund',date:t,cost:5500000,value:5900000}];
 const opened=shift(t,-200);
 d.accounts=[{id:'s8',name:'Sample bank account',type:'bank',currency:d.settings.currency,opening:15000000,openingDate:opened,created:opened,archived:false},
  {id:'s9',name:'Sample savings account',type:'savings',currency:d.settings.currency,opening:20000000,openingDate:opened,created:opened,archived:false},
  {id:'s10',name:'Sample credit card',type:'credit',currency:d.settings.currency,opening:-2500000,openingDate:opened,created:opened,archived:false}];
 d.ledger=[{id:'s3',name:'Sample paycheck',date:t,type:'Income',amount:9000000,account:'s8'},{id:'s4',name:'Sample household expense',date:t,type:'Expense',amount:1200000,account:'s10',category:'Housing'},{id:'s5',name:'Sample savings transfer',date:t,type:'Transfer',amount:1000000,from:'s8',to:'s9'}];
 // Five earlier months, so the income chart has a history to show.
 const [y,mo]=t.split('-').map(Number);
 [7850000,6420000,8100000,7075000,6890000].forEach((spent,i)=>{
  const k=y*12+mo-2-i, date=Math.floor(k/12)+'-'+String(k%12+1).padStart(2,'0')+'-05';
  d.ledger.push({id:'sp'+i,name:'Sample paycheck',date,type:'Income',amount:9000000,account:'s8'},{id:'sh'+i,name:'Sample rent and bills',date,type:'Expense',amount:spent-1500000,account:'s8',category:'Housing'},
   {id:'se'+i,name:'Sample dinner out',date,type:'Expense',amount:900000+i*40000,account:'s8',category:'Eating out'},{id:'so'+i,name:'Sample online order',date,type:'Expense',amount:600000-i*40000,account:'s8',category:'Shopping'});
 });
 d.loans=[{id:'s6',name:'Sample friend',date:base,direction:'lent',amount:2000000,checked:0,payments:[{date:shift(t,-4),amount:500000}]},{id:'s7',name:'Sample personal debt',date:shift(t,-11),direction:'borrowed',amount:3800000,checked:0,payments:[]}];
 return d;
}
const label=(title,html)=>'<label>'+title+html+'</label>';
const val=n=>n===undefined?'':String(n/100);
function inp(name,value,extra='',required=' required'){return '<input name="'+name+'" value="'+esc(value??'')+'" '+extra+required+'>'}
const openingLabel=type=>type==='credit'?'Amount owed at opening':'Opening balance';
// Archived accounts are offered only when already selected on the record being edited.
function accountOptions(selected){
 return [['','No account'],...data().accounts.filter(a=>!a.archived||a.id===selected).map(a=>[a.id,a.name+' · '+a.currency+(a.archived?' · archived':'')])];
}
function ledgerAccountFields(type,row){
 if(!data().accounts.length)return type==='Transfer'&&!row?'<p class="muted">Transfers move money between your accounts. Add accounts on the Accounts page first.</p>':'';
 if(type==='Transfer')return label('From account',select('from',accountOptions(row?.from),row?.from??''))+label('To account',select('to',accountOptions(row?.to),row?.to??''));
 return label(type==='Income'?'Into account':'Paid from account',select('account',accountOptions(row?.account),row?.account??''));
}
// The fields that depend on a transaction's type.
const ledgerFields=(type,row)=>ledgerAccountFields(type,row)+(type==='Expense'?categoryField(row):'');
const moneyInput=(name,value)=>inp(name,val(value),'type="text" inputmode="decimal" maxlength="13" placeholder="0.00"');
function select(name,options,v){return '<select name="'+name+'">'+options.map(([k,label])=>'<option value="'+esc(k)+'"'+(k===v?' selected':'')+'>'+esc(label)+'</option>').join('')+'</select>'}
function openEditor(kind,row){
 edit={kind,row,view};
 const t=today();
 $('edTitle').textContent=kind==='payment'?'Record repayment':(row?'Edit ':'Add ')+({accounts:'account',invest:'investment',ledger:'transaction',loans:'loan or debt'}[view]);
 $('error').textContent='';
 let fields='';
 if(kind==='payment'){
  fields='<p>'+esc(row.name)+' · '+fmt(remaining(row))+' outstanding</p>'+label('Repayment amount ('+data().settings.currency+')',moneyInput('amount'))+label('Repayment date',inp('date',t,'type="date" max="'+t+'"'));
 }else if(view==='accounts'){
  const type=row?.type??'bank';
  fields=label('Account name',inp('name',row?.name,'maxlength="70"'))+
  label('Type',select('type',ACCOUNT_TYPES.filter(x=>!row||(x==='credit')===(row.type==='credit')).map(x=>[x,TYPE_LABEL[x]]),type))+
  (row?'<p class="muted">Currency: '+esc(row.currency)+' · An account’s currency can’t be changed.</p>':label('Currency',select('currency',CURRENCIES.map(c=>[c,c]),data().settings.currency)))+
  label('<span id="openingLabel">'+openingLabel(type)+'</span>',moneyInput('opening',row?Math.abs(row.opening):undefined))+
  label('Opening balance date',inp('date',row?.openingDate??t,'type="date" max="'+(row?.created??t)+'"'))+
  label('Description (optional)',inp('description',row?.description,'maxlength="200"',''));
 }else{
  fields+=label(view==='loans'?'Person or lender':view==='ledger'?'Description':'Investment name',inp('name',row?.name,'maxlength="70"'));
  if(view==='invest'){
   fields+=label('Type',select('type',['Stock','Fund','Bond','Property','Crypto','Other'].map(x=>[x,x]),row?.type));
   fields+=label('Total cost ('+data().settings.currency+')',moneyInput('cost',row?.cost));
   fields+=label('Current value ('+data().settings.currency+')',moneyInput('value',row?.value));
  }else{
   fields+=view==='ledger'?label('Type',select('type',['Income','Expense','Transfer'].map(x=>[x,x]),row?.type))+'<div id="acctFields">'+ledgerFields(row?.type??'Income',row)+'</div>':label('Direction',select('direction',[['lent','I lent money'],['borrowed','I borrowed money']],row?.direction));
   fields+=label(view==='ledger'&&data().accounts.length?'Amount (in the account’s currency, or '+data().settings.currency+' with no account)':'Amount ('+data().settings.currency+')',moneyInput('amount',row?.amount));
  }
  fields+=label(view==='invest'?'Date of entered value':view==='loans'?'Loan date':'Transaction date',inp('date',row?.date??t,'type="date" max="'+t+'"'));
 }
 $('fields').innerHTML=fields;
 $('editor').showModal();
 $('fields').querySelector?.('input,select')?.focus();
}
function calendar(loan){
 const next=nextReminder(loan);
 if(!next)return;
 const stamp=new Date().toISOString().replace(/[-:]/g,'').split('.')[0]+'Z';
 const event=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Personal Finance Tracker//Loan reminder//EN','CALSCALE:GREGORIAN','BEGIN:VEVENT',
  'UID:finregret-'+loan.id+'-'+next+'@local.invalid','DTSTAMP:'+stamp,'DTSTART:'+next.replace(/-/g,'')+'T090000','DTEND:'+next.replace(/-/g,'')+'T091500',
  'SUMMARY:Check loan repayment in your tracker','CLASS:PRIVATE','BEGIN:VALARM','TRIGGER:PT0M','ACTION:DISPLAY','DESCRIPTION:Check your personal finance tracker','END:VALARM','END:VEVENT','END:VCALENDAR',''].join('\r\n');
 download('Loan-follow-up-'+next+'.ics',event,'text/calendar;charset=utf-8');
 toast('Calendar file downloaded. Open it in your calendar to add the reminder.');
}
$('recordForm').addEventListener('submit',e=>{
 e.preventDefault();
 if(!edit)return;
 if(locked()){$('editor').close();lockedNotice();return}
 $('error').textContent='';
 const {kind,row,view:key}=edit;
 const v=Object.fromEntries(new FormData(e.target).entries()), t=today();
 try{
  if(day(v.date)>day(t))throw Error('Use today or an earlier date.');
  if(kind==='payment'){repay(row,cents(v.amount),v.date,t)}
  else{
   const name=v.name.trim();
   if(!name)throw Error('Enter a name or description.');
   const base={id:row?.id??id(),name,date:v.date};
   let entry;
   if(key==='invest')entry={...base,type:v.type,cost:cents(v.cost,0),value:cents(v.value,0)};
   else if(key==='ledger'){
    entry={...base,type:v.type,amount:cents(v.amount)};
    if(v.type==='Transfer'){if(v.from)entry.from=v.from;if(v.to)entry.to=v.to}else if(v.account)entry.account=v.account;
    const category=(v.category||'').trim();if(category&&v.type==='Expense')entry.category=sameCategory(category);
   }else if(key==='accounts'){
    const opening=cents(v.opening,0), description=(v.description||'').trim();
    entry={id:base.id,name,type:v.type,currency:row?row.currency:v.currency,opening:v.type==='credit'&&opening?-opening:opening,openingDate:v.date,created:row?.created??t,archived:row?.archived??false};
    if(description)entry.description=description;
   }
   else{
    const amount=cents(v.amount),payments=row?.payments??[];
    if(row&&amount<paid(row))throw Error('The original amount can’t be below repayments already recorded.');
    if(payments.some(p=>day(p.date)<day(v.date)))throw Error('The loan date can’t be later than a recorded repayment.');
    if(payments.length&&row.direction!==v.direction)throw Error('Remove the recorded repayments before changing the loan direction.');
    entry={...base,direction:v.direction,amount,checked:row?.date===v.date&&row?.direction===v.direction?row.checked:0,payments};
   }
   const problems=recordErrors(key,entry);
   if(problems.length)throw Error(problems[0]);
   saveRecord(data(),key,entry,row?.id);
  }
  const saved=persist();$('editor').close();render();toast(!saved?'Not saved. See the notice above.':kind==='payment'?'Repayment recorded.':'Entry saved.');
 }catch(e){$('error').textContent=e.message}
});
$('close').onclick=()=>$('editor').close();
$('demo').onclick=()=>{demo=demo?null:sample();undo.demo=[];demoRead=new Set();simDemo=null;resetFilter();flowCurrency='';importReport=null;nav('home')};
document.querySelector('nav').addEventListener('click',e=>{const b=e.target.closest('button[data-view]');if(b)nav(b.dataset.view)});
$('fields').addEventListener('change',e=>{
 if(!edit||e.target.name!=='type')return;
 if(edit.view==='ledger'&&edit.kind==='record')$('acctFields').innerHTML=ledgerFields(e.target.value,edit.row);
 if(edit.view==='accounts')$('openingLabel').textContent=openingLabel(e.target.value);
});
$('content').addEventListener('input',e=>{if(!onFilterInput(e.target))onSimInput(e.target)});
$('content').addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.id==='simNew'){e.preventDefault();addWant()}});
$('content').addEventListener('change',e=>{
 if(onSimChange(e.target))return;
 if(e.target.id==='flowCurrency'){flowCurrency=e.target.value;render();return}
 if(e.target.id==='currency'&&!currencyFixed()){data().settings.currency=e.target.value;persist();render();toast('Currency updated.')}
});
const unlocked=()=>({locked:false,raw:null,errors:[],salvage:null});
const plural=(n,word)=>n+' '+word+(n===1?'':'s');
// Import/restore outcomes are shown in the Overview's Backup & restore panel.
function report(r){importReport=r;view='home';render()}
function pushUndo(entry){const s=undoStack();s.push(entry);if(s.length>20)s.shift()}
function exportFile(){
 try{download('Financial-Regret-backup-'+today()+'.json',exportBackup(personal),'application/json');importReport=null;render();toast('Backup downloaded. Keep it somewhere safe.')}
 catch(err){toast(err.message)}
}
// Imports replace personal data only after the whole file passes validation and the user confirms.
function importText(text){
 if(demo){report({ok:false,title:'Switch back to your own data before importing.',lines:[]});return false}
 const r=parseBackup(text);
 if(r.errors.length){
  importReport={ok:false,title:'Import stopped. Nothing was changed because the file has '+plural(r.errors.length,'problem')+':',lines:r.errors};
  view='home';render();toast('Import stopped. Your data wasn’t changed.');return false;
 }
 const n=recordCount(r.data), mine=recordCount(personal);
 const current=load.locked?'your saved data that failed its check':plural(mine,'current record');
 const when=r.exportedAt?' (exported '+dateLabel(r.exportedAt.slice(0,10))+')':'';
 if(!confirm('Replace '+current+' with '+plural(n,'record')+' from this backup'+when+'? A copy of your current data stays in this browser'+(load.locked?'':', and you can undo the import until you close the app')+'.')){toast('Import cancelled. Nothing was changed.');return false}
 const before=load.locked?load.raw:JSON.stringify(personal);
 if(before!==null&&!keepCopy(load.locked?'unreadable':'before-import',before)){
  report({ok:false,title:'Import cancelled. The browser wouldn’t store a safety copy of your current data, so nothing was changed.',lines:[]});return false;
 }
 const previous=load.locked?null:personal;
 personal=r.data;load=unlocked();
 undo.personal=previous?[{type:'import',previous}]:[];
 const saved=persist();if(saved)noteImported();
 importReport={ok:saved,title:saved?'Imported '+plural(n,'record')+'.':'Imported for this session, but the browser didn’t save it. See the notice above.',lines:[]};
 nav('home');toast(saved?'Backup imported.':'Backup imported but not saved.');
 return saved;
}
function keepValid(){
 const s=load.salvage;if(demo||!s)return;
 const n=recordCount(s.data),k=s.rejected.length;
 if(!confirm('Keep '+plural(n,'valid record')+' and set aside '+k+' that failed the check? A full copy of the saved data, including the set-aside records, will download now and also stay in this browser.'))return;
 if(!keepCopy('unreadable',load.raw)){toast('The browser wouldn’t store a safety copy, so nothing was changed.');return}
 download('Financial-Regret-saved-data-'+today()+'.json',load.raw,'application/json');
 personal=s.data;load=unlocked();undo.personal=[];
 const saved=persist();
 importReport={ok:saved,title:'Kept '+plural(n,'record')+'. Set aside '+k+' (included in the downloaded file):',lines:s.rejected.flatMap(x=>x.errors)};
 view='home';render();toast(saved?'Valid records kept.':'Not saved. See the notice above.');
}
// ---- Import from the Version 1 app -----------------------------------------------
// V1's saved data is only ever read. The preview is rebuilt on every render, and importing is refused if
// either app's data has changed since the preview on screen.
const legacy={open:false,again:false,shown:'',report:null,safety:null,originals:{}};
const IMPORTED=KEY+'-v1-imported';
// The record of past imports (see model.js), or null if it can't be read.
function importRecord(){try{return parseImportRecord(localStorage.getItem(IMPORTED))}catch{return null}}
// Records every V1 entry now in the data as imported. Runs on load and after each import, so the record repairs itself,
// for example after a backup is restored. A damaged record is copied aside first. Returns false if it couldn't be stored.
function noteImported(originals){
 if(load.locked)return false;
 try{
  let r=importRecord();
  if(!r){if(!keepCopy('v1-imported-unreadable',localStorage.getItem(IMPORTED)))return false;r=parseImportRecord(null)}
  const next=addImports(r,importedIds(personal),originals);
  if(next)localStorage.setItem(IMPORTED,JSON.stringify(next));
  legacy.originals=(next||r).entries;return true;
 }catch{return false}
}
// Undoing an import makes its entries available to import again.
function forgetImported(ids){
 const r=importRecord();if(!r)return;
 for(const x of ids)delete r.entries[x];
 try{localStorage.setItem(IMPORTED,JSON.stringify(r));legacy.originals=r.entries}catch{}
}
// On load: originals for entries imported before this record existed, taken from V1 only where both apps still agree.
function missingOriginals(){
 const r=importRecord(), known=r?r.entries:{}, found=new Map();
 if(!load.locked&&importedIds(personal).some(x=>!known[x])){const plan=legacyPlan();if(plan)for(const a of plan.already)if(!a.changed)found.set(a.id,a.source)}
 return found;
}
// A Version 1 detail this app has no field for, or '' if there is none.
function originalValue(r,field){
 const o=demo||!Object.prototype.hasOwnProperty.call(legacy.originals,r.id)?null:legacy.originals[r.id], v=o&&o[field];
 return (typeof v==='string'||typeof v==='number')&&v!==''&&v!==r[field]?String(v):'';
}
function originalNote(r,field,label){const v=originalValue(r,field);return v?' · '+label+' in Version 1: '+esc(v):''}
function legacyPlan(){
 let raw;try{raw=localStorage.getItem(LEGACY_KEY)}catch{return null}
 return raw===null?null:planLegacyImport(raw,personal,today(),currencyFixed(),new Set(Object.keys(importRecord()?.entries||{})),legacy.again);
}
const entries=n=>n+(n===1?' entry':' entries');
const heldLines=(plan,kind)=>plan.held.filter(h=>h.kind===kind).map(h=>h.where+': '+h.reasons.join(' '));
function legacyPanel(){
 if(demo)return '';
 const plan=legacyPlan(), r=legacy.report, title='Import from Version 1';
 const report=r?'<div class="'+(r.ok?'muted':'warn')+'" role="status"><strong>'+esc(r.title)+'</strong>'+(r.lines.length?problemList(r.lines,r.lines.length):'')+'</div>':'';
 const text=s=>'<div class="muted">'+esc(s)+'</div>', warn=s=>'<div class="warn">'+esc(s)+'</div>';
 legacy.shown=plan?JSON.stringify(plan):'';
 if(!plan)return panel(title,text('No Version 1 data was found in this browser.')+report);
 if(load.locked)return panel(title,text('Version 1 data was found. Resolve the problem with your saved data above before importing it.')+report);
 if(plan.errors.length)return panel(title,warn('Version 1 data was found, but it can’t be read safely. Nothing was changed.')+problemList(plan.errors)+report);
 if(!legacy.open)return panel(title,text('Version 1 data was found in this browser: '+entries(plan.total)+' in '+plan.currency+'. Preview it to see what can be imported. Nothing changes until you confirm.')+report,controls('legacyPreview','Preview import','','primary'));
 const list=(heading,lines)=>lines.length?'<details><summary>'+esc(heading+': '+lines.length)+'</summary>'+problemList(lines,lines.length)+'</details>':text(heading+': 0');
 const amounts=e=>(e.type||e.direction)+' · '+(e.cost===undefined?fmt(e.amount,plan.currency)+(e.payments&&e.payments.length?', '+fmt(paid(e),plan.currency)+' repaid':''):'cost '+fmt(e.cost,plan.currency)+', value '+fmt(e.value,plan.currency));
 const changed=plan.already.filter(a=>a.changed).length, here=data().settings.currency;
 const currency=plan.blocked?warn(plan.blocked):plan.change&&plan.ready.length?warn('Currency: Version 1 is in '+plan.currency+' and this workspace is in '+here+'. No entry depends on '+here+', so importing will change the workspace currency to '+plan.currency+'. No amounts are converted.'):text('Currency: '+plan.currency+(plan.change?'':', the same as this workspace')+'.');
 return panel(title,list('Ready to import',plan.ready.map(x=>x.where+': '+amounts(x.entry)+' · '+dateLabel(x.entry.date)))+
  text('Already imported: '+plan.already.length+(changed?' ('+changed+' now different in one of the apps; the version here is kept)':''))+
  (plan.removed.length?list('Imported before and since removed here, not imported again',plan.removed.map(x=>x.where)):'')+
  list('Needs review, not imported',heldLines(plan,'review'))+list('Invalid, not imported',heldLines(plan,'invalid'))+currency+
  (plan.notes.length?problemList(plan.notes,plan.notes.length):'')+report,
  '<div class="actions">'+controls('legacyCancel',plan.next?'Cancel':'Close')+(plan.removed.length?controls('legacyAgain','Include removed entries'):'')+(plan.next?controls('legacyImport',(plan.change?'Change to '+esc(plan.currency)+' and import ':'Import ')+entries(plan.ready.length),'','primary'):'')+'</div>');
}
// True if what's in memory is exactly what's saved, so an import can't overwrite changes from another tab.
function savedIsCurrent(){
 try{
  const raw=localStorage.getItem(KEY);if(raw===null)return recordCount(personal)===0;
  const r=parseData(raw);return !r.errors.length&&JSON.stringify(r.data)===JSON.stringify(personal);
 }catch{return false}
}
// Stores a safety copy of the current data and reads it back. A retry with unchanged data reuses the copy.
function legacySafetyCopy(text){
 try{
  if(!(legacy.safety&&localStorage.getItem(legacy.safety)===text))legacy.safety=keepCopy('before-v1-import',text)||null;
  return legacy.safety!==null&&localStorage.getItem(legacy.safety)===text;
 }catch{return false}
}
function importLegacy(){
 const done=(ok,title,lines,message)=>{legacy.report={ok,title,lines};view='home';render();toast(message);return ok};
 const stop=title=>done(false,title,[],'Import stopped. Your data wasn’t changed.');
 const unsaved='Import stopped. Your data here doesn’t match what is saved in this browser. It may have changed in another tab, or not been saved. Reload the app and try again.';
 if(demo||load.locked){lockedNotice();return false}
 const plan=legacyPlan(), unchanged=()=>{const now=legacyPlan();return !!now&&JSON.stringify(now)===legacy.shown};
 if(!legacy.open||!plan||!unchanged())return stop('Your data changed since the preview. Check the preview again before importing.');
 if(!plan.next)return stop('There is nothing that can be imported.');
 if(!savedIsCurrent())return stop(unsaved);
 const previous=personal, before=JSON.stringify(previous), problem=saveProblem, n=plan.ready.length, again=plan.ready.filter(x=>x.again).length;
 if(!legacySafetyCopy(before))return stop('Import stopped. The browser wouldn’t store a safety copy of your current data.');
 if(!confirm('Add '+entries(n)+' from Version 1 to your '+plural(recordCount(previous),'current record')+'?'+(plan.change?' The workspace currency will change from '+previous.settings.currency+' to '+plan.currency+'; no amounts are converted.':'')+(again?' This includes '+entries(again)+' you imported before and later removed.':'')+(plan.held.length?' '+entries(plan.held.length)+' will not be imported; see the preview.':'')+' A safety copy of your current data is stored in this browser, your Version 1 data stays as it is, and you can undo the import until you close the app.')){toast('Import cancelled. Nothing was changed.');return false}
 if(!unchanged())return stop('Your data changed since the preview. Check the preview again before importing.');
 if(!savedIsCurrent())return stop(unsaved);
 // The whole combined dataset is saved in one write, so the saved data is either the old or the new version.
 let wrote=false, verified=false;
 try{
  personal=plan.next;wrote=persist();
  if(wrote){const r=parseData(localStorage.getItem(KEY));verified=!r.errors.length&&JSON.stringify(r.data)===JSON.stringify(plan.next)}
 }catch{}
 if(!verified){
  personal=previous;saveProblem=problem;
  if(!wrote)return stop('Import stopped. The browser didn’t save the data, so nothing was imported.');
  let restored=false;try{localStorage.setItem(KEY,before);restored=localStorage.getItem(KEY)===before}catch{}
  if(restored)return stop('Import stopped. The saved data didn’t match what was imported, so your previous data was put back.');
  return done(false,'The import failed its final check and the browser wouldn’t put your previous data back. Export a backup now. A safety copy is stored in this browser as '+legacy.safety+'.',[],'Import failed. See the report.');
 }
 // Undo gets its own copy: the imported data shares record objects with previous, and repayments change loans in place.
 pushUndo({type:'import',previous:JSON.parse(before),after:JSON.stringify(personal),imported:plan.ready.filter(x=>!x.again).map(x=>x.entry.id)});
 const noted=noteImported(new Map(plan.ready.map(x=>[x.entry.id,x.source])));
 legacy.open=legacy.again=false;importReport=null;
 return done(true,'Imported '+entries(n)+' from Version 1 and checked the saved result.'+(plan.already.length?' '+entries(plan.already.length)+' had already been imported.':'')+(noted?'':' The browser wouldn’t store the import record, so original categories and types won’t be shown, and entries you delete may be offered again.')+(plan.held.length?' Not imported:':''),[...heldLines(plan,'review'),...heldLines(plan,'invalid')],'Version 1 data imported.');
}
$('content').addEventListener('click',e=>{
 const b=e.target.closest('button[data-action]');if(!b)return;
 const {action,id:rowId,view:target,index}=b.dataset;
 if(action==='go'){nav(target);return}
 if(onFilterAction(action,b.dataset)||onSimAction(action,b.dataset))return;
 if(action==='export'){exportFile();return}
 if(action==='import'){$('importFile').click();return}
 if(action==='rawExport'){if(load.raw!==null){download('Financial-Regret-saved-data-'+today()+'.json',load.raw,'application/json');toast('Saved data downloaded.')}return}
 if(action==='salvage'){keepValid();return}
 if(action==='legacyPreview'||action==='legacyCancel'){legacy.open=action==='legacyPreview';legacy.again=false;legacy.report=null;render();toast('');return}
 if(action==='legacyAgain'){legacy.again=true;legacy.report=null;render();toast('');return}
 if(action==='legacyImport'){importLegacy();return}
 if(locked()){lockedNotice();return}
 if(action==='new'){nav(target);openEditor('record');return}
 const key=['ack','calendar','payment','undo'].includes(action)?'loans':view;
 const row=data()[key]?.find(r=>r.id===rowId);
 if(action==='add'){openEditor('record');return}
 if(!row)return;
 if(action==='edit'||action==='payment'){openEditor(action==='payment'?'payment':'record',row);return}
 if(action==='calendar'){calendar(row);return}
 if(action==='ack'){try{acknowledge(row,today())}catch(err){render();toast(err.message);return}persist();render();toast('Follow-up marked. The next date stays on the 15-day schedule.');return}
 if(action==='undo'&&confirm('Remove this repayment and restore its amount to the outstanding balance?')){row.payments.splice(Number(index),1);persist();render();toast('Repayment removed.')}
 if(action==='archive'||action==='reactivate'){
  try{setArchived(data(),row.id,action==='archive')}catch(err){toast(err.message);return}
  const saved=persist();render();toast(!saved?'Not saved. See the notice above.':action==='archive'?'Account archived. Its history is kept.':'Account reactivated.');return;
 }
 if(action!=='remove')return;
 const problem=removalProblem(data(),key,row.id);
 if(problem){toast(problem);return}
 if(confirm('Delete this entry'+(key==='loans'?' and its repayment history':'')+'?')){
  try{pushUndo({type:'delete',...removeRecord(data(),key,row.id)})}catch(err){render();toast(err.message);return}
  const saved=persist();render();toast(saved?'Entry deleted.':'Deleted for this session only. See the notice above.');
 }
});
$('undo').onclick=()=>{
 // The entry leaves the stack only after the restore succeeds, so a failed undo can be retried.
 const stack=undoStack(),last=stack.at(-1);if(!last)return;
 // Undoing a Version 1 import returns to the data before it, so entries changed since then need a warning and a copy.
 if(last.after!==undefined&&JSON.stringify(personal)!==last.after){
  if(!confirm('You’ve changed your data since the Version 1 import. Undoing it goes back to your data before the import, so those later changes will be lost too. A copy of your current data stays in this browser. Undo anyway?'))return;
  if(!keepCopy('before-undo',JSON.stringify(personal))){toast('The browser wouldn’t store a safety copy, so nothing was undone.');return}
 }
 try{if(last.type==='import')personal=last.previous;else restoreRecord(data(),last)}
 catch(err){render();toast('Couldn’t undo: '+err.message+' The deleted entry is kept, so you can try Undo again.');return}
 stack.pop();
 const saved=persist();if(saved&&last.imported)forgetImported(last.imported);
 importReport=null;legacy.report=null;render();
 toast(!saved?'Restored for this session only. See the notice above.':last.type==='import'?'Import undone. Your previous data is back.':'Entry restored.');
};
$('importFile').addEventListener('change',e=>{
 const f=e.target.files&&e.target.files[0];e.target.value='';if(!f)return;
 if(f.size>5000000){report({ok:false,title:'That file is too large to be a backup from this app. Nothing was changed.',lines:[]});return}
 f.text().then(importText,()=>{report({ok:false,title:'The file couldn’t be read. Nothing was changed.',lines:[]})});
});
// The theme buttons. theme.js has already applied the saved choice.
Theme.onPaint(choice=>{for(const c of ['Light','Dark','System'])$('theme'+c).setAttribute('aria-pressed',String(choice===c.toLowerCase()))});
$('themePicker').addEventListener('click',e=>{const b=e.target.closest('[data-theme-choice]');if(b&&!Theme.set(b.dataset.themeChoice))toast('Theme changed for now. This browser didn’t save the choice.')});
initSearch();
initNotices();
noteImported(missingOriginals());
render();
window.addEventListener('focus',()=>{if(!$('editor').open)render()});
let lastDay=today();
setInterval(()=>{const now=today();if(now!==lastDay&&!$('editor').open){lastDay=now;render()}},60000);
