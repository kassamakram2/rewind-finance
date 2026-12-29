'use strict';
const DAY=86400000;
const SCHEMA_VERSION=4, CURRENCIES=['PKR','USD','GBP','EUR','AED','CAD'], INVEST_TYPES=['Stock','Fund','Bond','Property','Crypto','Other'], LEDGER_TYPES=['Income','Expense','Transfer'], DIRECTIONS=['lent','borrowed'];
const ACCOUNT_TYPES=['cash','bank','savings','investment','credit'];
const COLLECTIONS=['accounts','invest','ledger','loans'], NAME_MAX=70, DESC_MAX=200, MAX_CENTS=999999999999; // MAX_CENTS matches the largest amount cents() accepts
const fresh=()=>({version:SCHEMA_VERSION,settings:{currency:'PKR'},accounts:[],invest:[],ledger:[],loans:[]});
function day(s){if(!/^\d{4}-\d{2}-\d{2}$/.test(s))throw Error('Enter a valid date.');const n=Date.parse(s+'T00:00:00Z');if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==s)throw Error('Enter a valid date.');return n/DAY}
function shift(s,n){return new Date((day(s)+n)*DAY).toISOString().slice(0,10)}
function localDay(d=new Date()){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
function cents(s,min=1){const val=String(s).trim();if(!/^\d{1,10}(\.\d{1,2})?$/.test(val))throw Error('Enter an amount with no more than two decimal places.');const [a,b='']=val.split('.');const n=Number(a)*100+Number((b+'00').slice(0,2));if(n<min)throw Error('Enter an amount greater than zero.');return n}
const paid=l=>l.payments.reduce((v,p)=>v+p.amount,0);
const remaining=l=>l.amount-paid(l);
function nextReminder(l){if(l.direction!=='lent'||remaining(l)<=0)return null;return shift(l.date,(l.checked+1)*15)}
function acknowledge(l,today){const next=nextReminder(l);if(!next||day(today)<day(next))throw Error('This reminder isn’t due yet.');l.checked=Math.floor((day(today)-day(l.date))/15)}
function repay(l,amount,date,today){if(!(Number.isSafeInteger(amount)&&amount>0)||amount>remaining(l))throw Error('The repayment must be greater than zero and no more than the outstanding balance.');if(day(date)<day(l.date)||day(date)>day(today))throw Error('Use a date between the loan date and today.');l.payments.push({amount,date})}
function summary(d,today){
 const total=(a,key)=>a.reduce((v,x)=>v+x[key],0);
 const invested=total(d.invest,'cost'),value=total(d.invest,'value');
 const cur=currencyOf(d), month=d.ledger.filter(r=>r.date.startsWith(today.slice(0,7))&&r.date<=today&&cur(r)===d.settings.currency);
 const incoming=total(month.filter(r=>r.type==='Income'),'amount'),outgoing=total(month.filter(r=>r.type==='Expense'),'amount');
 const outstanding=(direction)=>d.loans.filter(l=>l.direction===direction).reduce((v,l)=>v+remaining(l),0);
 return {invested,value,profit:value-invested,incoming,outgoing,owing:outstanding('borrowed'),owed:outstanding('lent')};
}
// Transactions this month in a currency other than the workspace currency (left out of the monthly totals).
function otherCurrencyCount(d,today){const cur=currencyOf(d);return d.ledger.filter(r=>r.date.startsWith(today.slice(0,7))&&r.date<=today&&cur(r)!==d.settings.currency).length}
function flags(d,today){
 const group=new Map(), total=d.invest.reduce((v,i)=>v+i.value,0);
 for(const i of d.invest){const key=i.name.toLowerCase();const prev=group.get(key)||{name:i.name,value:0};prev.value+=i.value;group.set(key,prev)}
 const f=[];
 for(const i of group.values())if(total>0&&i.value*2>=total)f.push({title:'Concentration',body:i.name+' accounts for '+(100*i.value/total).toFixed(1)+'% of the portfolio value you entered. This check flags positions at 50% or more.'});
 const stale=d.invest.filter(i=>day(today)-day(i.date)>30);
 if(stale.length)f.push({title:'Values may be out of date',body:stale.length+' holding'+(stale.length===1?' has':'s have')+' a value more than 30 days old. Update the entered values to keep the dashboard current.'});
 return f;
}
// ---- Schema validation -------------------------------------------------------
// Every check reports what is wrong and where; nothing is dropped or repaired silently.
const isObj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const isDate=v=>{if(typeof v!=='string')return false;try{day(v);return true}catch{return false}};
const money=min=>[v=>Number.isSafeInteger(v)&&v>=min&&v<=MAX_CENTS,'must be a whole number of cents from '+min+' to '+MAX_CENTS];
const oneOf=list=>[v=>list.includes(v),'must be one of: '+list.join(', ')];
const ID=[v=>typeof v==='string'&&v.length>0&&v.length<=100,'must be a text ID of 1–100 characters'];
const NAME=[v=>typeof v==='string'&&v.trim().length>0&&v.length<=NAME_MAX,'must be text of 1–'+NAME_MAX+' characters'];
const DATE=[isDate,'must be a real date written as YYYY-MM-DD'];
const RULES={
 settings:{currency:oneOf(CURRENCIES)},
 invest:{id:ID,name:NAME,type:oneOf(INVEST_TYPES),date:DATE,cost:money(0),value:money(0)},
 ledger:{id:ID,name:NAME,type:oneOf(LEDGER_TYPES),date:DATE,amount:money(1),account:ID,from:ID,to:ID,category:[v=>typeof v==='string'&&v.length>0&&v===v.trim()&&v.length<=NAME_MAX,'must be text of 1–'+NAME_MAX+' characters with no spaces around it']},
 accounts:{id:ID,name:NAME,type:oneOf(ACCOUNT_TYPES),currency:oneOf(CURRENCIES),opening:[v=>Number.isSafeInteger(v)&&Math.abs(v)<=MAX_CENTS,'must be a whole number of cents between −'+MAX_CENTS+' and '+MAX_CENTS],openingDate:DATE,created:DATE,
  description:[v=>typeof v==='string'&&v.trim().length>0&&v.length<=DESC_MAX,'must be text of 1–'+DESC_MAX+' characters'],archived:[v=>typeof v==='boolean','must be true or false']},
 loans:{id:ID,name:NAME,direction:oneOf(DIRECTIONS),date:DATE,amount:money(1),checked:[v=>Number.isSafeInteger(v)&&v>=0,'must be a whole number of 0 or more'],payments:[Array.isArray,'must be a list']},
 payment:{amount:money(1),date:DATE}
};
const OPTIONAL={accounts:['description'],ledger:['account','from','to','category']};
const LABELS={accounts:'Account',invest:'Investment',ledger:'Transaction',loans:'Loan'};
function shapeErrors(rec,rules,where,optional=[]){
 if(!isObj(rec))return [where+': must be an object.'];
 const e=[];
 for(const k of Object.keys(rules))if(!has(rec,k)){if(!optional.includes(k))e.push(where+': “'+k+'” is missing.')}else if(!rules[k][0](rec[k]))e.push(where+': “'+k+'” '+rules[k][1]+'.');
 for(const k of Object.keys(rec))if(!has(rules,k))e.push(where+': “'+k+'” is not a recognised field.');
 return e;
}
function recordErrors(kind,rec,where=LABELS[kind]){
 const e=shapeErrors(rec,RULES[kind],where,OPTIONAL[kind]);
 if(!isObj(rec))return e;
 if(kind==='accounts'){
  if(Number.isSafeInteger(rec.opening)&&rec.type==='credit'&&rec.opening>0)e.push(where+': a credit account’s opening balance is the amount owed and must be stored as 0 or less.');
  if(Number.isSafeInteger(rec.opening)&&ACCOUNT_TYPES.includes(rec.type)&&rec.type!=='credit'&&rec.opening<0)e.push(where+': the opening balance can’t be negative for this account type.');
  if(isDate(rec.openingDate)&&isDate(rec.created)&&rec.openingDate>rec.created)e.push(where+': the opening balance date can’t be after the date the account was added.');
  return e;
 }
 if(kind==='ledger'){
  const refs=['account','from','to'].filter(k=>has(rec,k));
  if(has(rec,'category')&&LEDGER_TYPES.includes(rec.type)&&rec.type!=='Expense')e.push(where+': only expenses can have a category.');
  if(rec.type==='Transfer'){
   if(has(rec,'account'))e.push(where+': a transfer uses “from” and “to”, not “account”.');
   if(has(rec,'from')!==has(rec,'to'))e.push(where+': a transfer needs both a “from” and a “to” account, or neither.');
   else if(has(rec,'from')&&rec.from===rec.to)e.push(where+': can’t transfer to the same account.');
  }else if(LEDGER_TYPES.includes(rec.type)&&refs.some(k=>k!=='account'))e.push(where+': only transfers can have “from” or “to” accounts.');
  return e;
 }
 if(kind!=='loans'||!Array.isArray(rec.payments))return e;
 rec.payments.forEach((p,i)=>{
  const at=where+', repayment '+(i+1), pe=shapeErrors(p,RULES.payment,at);
  if(!pe.length&&isDate(rec.date)&&p.date<rec.date)pe.push(at+': is dated before the loan.');
  e.push(...pe);
 });
 if(!e.length&&paid(rec)>rec.amount)e.push(where+': repayments add up to more than the loan amount.');
 return e;
}
// Checks a transaction's account references against the accounts that passed their own checks.
function refErrors(r,accounts,where){
 const e=[];
 for(const role of ['account','from','to'])if(has(r,role)){
  const a=accounts.get(r[role]);
  if(!a)e.push(where+': its “'+role+'” account “'+r[role]+'” doesn’t exist.');
  else if(r.date<a.openingDate)e.push(where+': is dated before the opening balance date of account “'+a.name+'”.');
 }
 if(r.type==='Transfer'&&has(r,'from')){
  const a=accounts.get(r.from),b=accounts.get(r.to);
  if(a&&b&&a.currency!==b.currency)e.push(where+': a transfer can’t move money between '+a.currency+' and '+b.currency+' accounts. No currency conversion is done.');
 }
 return e;
}
function validateData(d){
 if(!isObj(d))return ['The data must be an object.'];
 const e=[], top=['version','settings',...COLLECTIONS], accounts=new Map();
 for(const k of Object.keys(d))if(!top.includes(k))e.push('“'+k+'” is not a recognised top-level field.');
 if(d.version!==SCHEMA_VERSION)e.push('Data version must be '+SCHEMA_VERSION+'.');
 e.push(...shapeErrors(d.settings,RULES.settings,'Settings'));
 for(const key of COLLECTIONS){
  if(!Array.isArray(d[key])){e.push('“'+key+'” must be a list.');continue}
  const seen=new Set();
  d[key].forEach((r,i)=>{
   const where=LABELS[key]+' '+(i+1), re=recordErrors(key,r,where);
   e.push(...re);
   if(isObj(r)&&typeof r.id==='string'){if(seen.has(r.id))e.push(where+': ID “'+r.id+'” is used more than once.');seen.add(r.id)}
   if(re.length)return;
   if(key==='accounts'&&!accounts.has(r.id))accounts.set(r.id,r);
   if(key==='ledger')e.push(...refErrors(r,accounts,where));
  });
 }
 if(!e.length){
  const all=accountBalances(d), perCurrency=new Map();
  d.accounts.forEach((a,i)=>{
   const b=all.get(a.id), where='Account '+(i+1)+' (“'+a.name+'”)';
   perCurrency.set(a.currency,(perCurrency.get(a.currency)||0)+Math.abs(b));
   if(!Number.isSafeInteger(b))e.push(where+': its balance is too large to calculate exactly.');
   else if(a.archived&&b!==0)e.push(where+': is archived, but its balance isn’t zero.');
  });
  for(const [c,t] of perCurrency)if(!Number.isSafeInteger(t))e.push('The '+c+' account totals are too large to calculate exactly.');
  const sums=[['invest','cost'],['invest','value'],['ledger','amount'],['loans','amount']];
  for(const [key,field] of sums)if(!Number.isSafeInteger(d[key].reduce((v,r)=>v+r[field],0)))e.push('The '+LABELS[key].toLowerCase()+' '+field+' total is too large to calculate exactly.');
 }
 return e;
}

// ---- Versioned migrations ----------------------------------------------------
// MIGRATIONS[n] turns version n data into version n+1. Each returns a new top-level object and
// keeps unknown fields, so validation still reports them instead of them vanishing.
const MIGRATIONS={
 1:d=>{
  if(has(d,'settings'))throw Error('Version 1 data has an unexpected “settings” field.');
  const {currency,...rest}=d;
  return {...rest,version:2,settings:{currency}};
 },
 // Accounts are new; existing transactions stay as they are, with no account.
 2:d=>{
  if(has(d,'accounts'))throw Error('Version 2 data has an unexpected “accounts” field.');
  return {...d,version:3,accounts:[]};
 },
 // Expenses can now have a category. Existing ones stay as they are, with none.
 3:d=>{
  if(Array.isArray(d.ledger)&&d.ledger.some(r=>isObj(r)&&has(r,'category')))throw Error('Version 3 data has an unexpected “category” field.');
  return {...d,version:4};
 }
};
function migrate(input){
 if(!isObj(input))throw Error('The data must be an object.');
 const from=input.version;
 if(!Number.isSafeInteger(from)||from<1)throw Error('The data has no recognisable version number.');
 if(from>SCHEMA_VERSION)throw Error('This data was saved by a newer version of the app (data version '+from+'). Use that version to open it.');
 let d=input;
 while(d.version<SCHEMA_VERSION){
  const step=MIGRATIONS[d.version];
  if(!step)throw Error('No upgrade is available from data version '+d.version+'.');
  d=step(d);
 }
 return {data:d,from};
}
function checkPayload(raw){
 let m;
 try{m=migrate(raw)}catch(err){return {errors:[err.message]}}
 const errors=validateData(m.data);
 return errors.length?{errors,migrated:m.data,from:m.from}:{data:m.data,from:m.from,errors:[]};
}
const parseJSON=text=>{try{return {value:JSON.parse(text)}}catch{return null}};
// Saved browser data: JSON → migrate → validate.
function parseData(text){
 const j=typeof text==='string'?parseJSON(text):null;
 return j?checkPayload(j.value):{errors:['The data isn’t valid JSON. It may be damaged or incomplete.']};
}

// ---- Backup files --------------------------------------------------------------
const BACKUP_FORMAT='financial-regret-simulator-backup', BACKUP_VERSION=1;
function exportBackup(d,now=new Date()){
 const errors=validateData(d);
 if(errors.length)throw Error('The data failed its check and was not exported: '+errors[0]);
 return JSON.stringify({format:BACKUP_FORMAT,formatVersion:BACKUP_VERSION,exportedAt:now.toISOString(),data:d},null,2);
}
// Accepts a backup file, or a bare copy of saved data (any supported version).
function parseBackup(text){
 const j=typeof text==='string'?parseJSON(text):null;
 if(!j)return {errors:['The file isn’t valid JSON. It may be damaged or not a backup.']};
 const raw=j.value;
 if(!isObj(raw)||!has(raw,'format'))return checkPayload(raw);
 if(raw.format!==BACKUP_FORMAT)return {errors:['This file isn’t a Financial Regret Simulator backup.']};
 if(raw.formatVersion!==BACKUP_VERSION)return {errors:['This backup uses a format this version of the app can’t read (format version '+String(raw.formatVersion)+').']};
 const extra=Object.keys(raw).filter(k=>!['format','formatVersion','exportedAt','data'].includes(k));
 if(extra.length)return {errors:['The backup has unrecognised fields: '+extra.join(', ')+'.']};
 if(typeof raw.exportedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T/.test(raw.exportedAt)||!isDate(raw.exportedAt.slice(0,10))||!Number.isFinite(Date.parse(raw.exportedAt)))return {errors:['The backup’s export date is missing or invalid.']};
 return {...checkPayload(raw.data),exportedAt:raw.exportedAt};
}

// Splits damaged data into records that pass every check and records set aside with reasons.
// Returns null when the overall structure is too damaged to separate safely.
function salvage(d){
 if(!isObj(d)||d.version!==SCHEMA_VERSION||shapeErrors(d.settings,RULES.settings,'').length||!COLLECTIONS.every(k=>Array.isArray(d[k])))return null;
 if(Object.keys(d).some(k=>!['version','settings',...COLLECTIONS].includes(k)))return null;
 const data=fresh(), rejected=[];
 data.settings.currency=d.settings.currency;
 const accounts=new Map();
 for(const key of COLLECTIONS){
  const seen=new Set();
  d[key].forEach((r,i)=>{
   const where=LABELS[key]+' '+(i+1), errors=recordErrors(key,r,where);
   if(!errors.length&&seen.has(r.id))errors.push(where+': ID “'+r.id+'” is used more than once.');
   if(!errors.length&&key==='ledger')errors.push(...refErrors(r,accounts,where));
   if(errors.length)rejected.push({key,index:i,record:r,errors});
   else{seen.add(r.id);data[key].push(r);if(key==='accounts')accounts.set(r.id,r)}
  });
 }
 return validateData(data).length?null:{data,rejected};
}

// ---- Accounts and balances ------------------------------------------------------
const refsTo=(d,id)=>d.ledger.filter(r=>r.account===id||r.from===id||r.to===id);
// Every balance in one pass. Each transaction changes only the accounts it names, once per side.
// asOf limits it to transactions dated on or before that day; without it, all transactions count.
function accountBalances(d,asOf){
 const b=new Map(d.accounts.map(a=>[a.id,a.opening]));
 const add=(id,n)=>{if(b.has(id))b.set(id,b.get(id)+n)};
 for(const r of d.ledger){
  if(asOf&&r.date>asOf)continue;
  if(r.type==='Income'&&has(r,'account'))add(r.account,r.amount);
  else if(r.type==='Expense'&&has(r,'account'))add(r.account,-r.amount);
  else if(r.type==='Transfer'&&has(r,'from')){add(r.from,-r.amount);add(r.to,r.amount)}
 }
 return b;
}
// Returns r => the currency a transaction is recorded in. Never converts anything.
function currencyOf(d){
 const c=new Map((d.accounts||[]).map(a=>[a.id,a.currency]));
 return r=>c.get(r.account??r.from)??d.settings.currency;
}
// True for a record whose amounts are implicitly in the workspace currency (it stores no currency of its own).
const usesWorkspaceCurrency=(key,r)=>key==='invest'||key==='loans'||(key==='ledger'&&!has(r,'account')&&!has(r,'from'));
// The workspace currency can change only while no record is implicitly recorded in it.
const currencyLocked=d=>d.invest.length>0||d.loans.length>0||d.ledger.some(r=>usesWorkspaceCurrency('ledger',r));
// Dashboard totals for active accounts, one group per currency (workspace currency first).
function accountTotals(d,today){
 const bal=accountBalances(d,today), groups=new Map();
 for(const a of d.accounts){
  if(a.archived)continue;
  if(!groups.has(a.currency))groups.set(a.currency,{currency:a.currency,cash:0,bank:0,savings:0,investment:0,credit:0});
  groups.get(a.currency)[a.type]+=bal.get(a.id);
 }
 return [...groups.values()].map(g=>({...g,available:g.cash+g.bank+g.savings,creditOwed:0-g.credit}))
  .sort((a,b)=>(b.currency===d.settings.currency)-(a.currency===d.settings.currency)||a.currency.localeCompare(b.currency));
}
function recentAccountTransactions(d,limit=10){
 return d.ledger.map((r,i)=>[r,i]).filter(([r])=>has(r,'account')||has(r,'from'))
  .sort((a,b)=>b[0].date.localeCompare(a[0].date)||b[1]-a[1]).slice(0,limit).map(([r])=>r);
}
// Adds or replaces one record atomically: the whole dataset is checked with the change applied,
// and the data is modified only if that check passes. A transfer is one record, so both of its
// account balances change together or not at all.
function saveRecord(d,key,entry,previousId){
 const list=d[key], index=previousId===undefined?-1:list.findIndex(r=>r.id===previousId);
 if(previousId!==undefined&&index<0)throw Error('That entry no longer exists.');
 const old=index<0?null:list[index];
 if(key==='ledger'&&isObj(entry)){
  const accounts=new Map(d.accounts.map(a=>[a.id,a]));
  for(const role of ['account','from','to']){
   const a=has(entry,role)?accounts.get(entry[role]):null;
   if(a&&a.archived&&!(old&&old[role]===entry[role]))throw Error('“'+a.name+'” is archived and can’t receive new transactions. Reactivate it first.');
  }
  if(entry.type==='Transfer'&&!has(entry,'from')&&!(old&&old.type==='Transfer'&&!has(old,'from')))throw Error('Choose the account the money moves from and the account it moves to.');
  if(old){const cur=currencyOf(d);if(cur(old)!==cur(entry))throw Error('This change would record the transaction in '+cur(entry)+' instead of '+cur(old)+'. Amounts are never converted; delete it and add a new one instead.')}
 }
 if(key==='accounts'&&old&&isObj(entry)){
  if(entry.currency!==old.currency)throw Error('An account’s currency can’t be changed. Add a new account instead.');
  if((entry.type==='credit')!==(old.type==='credit'))throw Error('An account can’t switch between credit and non-credit. Add a new account instead.');
 }
 const next=index<0?[...list,entry]:list.map((r,i)=>i===index?entry:r);
 const errors=validateData({...d,[key]:next});
 if(errors.length)throw Error(errors[0]);
 d[key]=next;
}
function setArchived(d,id,archived){
 const a=d.accounts.find(x=>x.id===id);
 if(!a)throw Error('That account no longer exists.');
 if(archived&&accountBalances(d).get(id)!==0)throw Error('Only an account with a balance of exactly zero can be archived.');
 saveRecord(d,'accounts',{...a,archived},id);
}

// ---- Delete and undo -----------------------------------------------------------
// The archived accounts a transaction references.
const archivedRefs=(d,r)=>['account','from','to'].filter(k=>has(r,k)).map(k=>d.accounts.find(a=>a.id===r[k])).filter(a=>a&&a.archived);
// Why a record can't be deleted, or null if it can. The whole dataset is checked with the record removed.
function removalProblem(d,key,id){
 const index=d[key].findIndex(r=>r.id===id);
 if(index<0)return 'That entry no longer exists.';
 if(key==='accounts'&&refsTo(d,id).length)return 'This account has transactions, so it can’t be deleted. Archive it instead to keep its history.';
 const a=key==='ledger'?archivedRefs(d,d.ledger[index])[0]:null;
 if(a)return 'This transaction belongs to the archived account “'+a.name+'”. Deleting it would change that account’s balance. Reactivate the account first.';
 const errors=validateData({...d,[key]:d[key].filter((_,i)=>i!==index)});
 return errors.length?errors[0]:null;
}
// Deletes only if the data stays valid. The returned undo entry records the workspace currency of a
// record that has no currency of its own, so it can never be restored under a different currency.
function removeRecord(d,key,id){
 const problem=removalProblem(d,key,id);
 if(problem)throw Error(problem);
 const index=d[key].findIndex(r=>r.id===id), record=d[key][index], entry={key,index,record};
 if(usesWorkspaceCurrency(key,record))entry.currency=d.settings.currency;
 d[key]=d[key].filter((_,i)=>i!==index);
 return entry;
}
// Restores only if the whole dataset is still valid with the record back (for example, its accounts still exist).
function restoreRecord(d,{key,index,record,currency}){
 if(currency!==undefined&&currency!==d.settings.currency)throw Error('This entry was recorded in '+currency+', but the workspace currency is now '+d.settings.currency+'. Amounts are never converted, so it can’t be restored.');
 if(d[key].some(r=>r.id===record.id))throw Error('That entry is already in your records.');
 const a=key==='ledger'?archivedRefs(d,record)[0]:null;
 if(a)throw Error('This transaction belongs to the archived account “'+a.name+'”. Reactivate the account, then undo again.');
 const next=[...d[key]];next.splice(Math.min(index,next.length),0,record);
 const errors=validateData({...d,[key]:next});
 if(errors.length)throw Error(errors[0]);
 d[key]=next;
}
const recordCount=d=>COLLECTIONS.reduce((v,k)=>v+d[k].length,0);
// ---- Import from the Version 1 app -----------------------------------------------
// The older standalone app ("Version 1") keeps {mode,theme,sample,mine} under its own browser key and stores
// amounts as decimal numbers. This is unrelated to MIGRATIONS above, which upgrades this app's own data.
// Everything here is pure: it reads V1 text and returns a plan. It never writes, rounds, converts or guesses.
const LEGACY_KEY='frs-v1', LEGACY_ID='frsv1-';
// Decimal places stored for each workspace currency. The app stores hundredths for every currency it supports;
// a currency missing here can't be imported.
const MINOR_DIGITS={PKR:2,USD:2,GBP:2,EUR:2,AED:2,CAD:2};
const LEGACY_KINDS={
 tx:{key:'ledger',label:'Transaction',fields:['id','name','type','cat','amount','date']},
 inv:{key:'invest',label:'Investment',fields:['id','name','type','cost','value','date']},
 loans:{key:'loans',label:'Loan',fields:['id','name','dir','amount','date','reps','fu']}
};
// V1 investment types with no equivalent here. "Other" is the only accurate choice, and the preview says so.
const LEGACY_TYPES={Gold:'Other','Savings scheme':'Other'};
// Names V1 gives its built-in sample entries, used to spot a person's own entries typed in while in sample mode.
const LEGACY_SAMPLE=['Monthly salary','To savings account','Rent share','Groceries','Electricity & gas','Fuel & rides','Eating out','Freelance logo project','Freelance website copy','Phone repair','Equity index fund','Money market fund','Gold savings','Hamza (friend)','Sana · bike repair'];
// Converts a V1 decimal number to integer minor units by moving the decimal point in its shortest exact text
// form, so no floating-point arithmetic touches the amount. Returns {n}, or {kind,why} if it can't be exact.
function legacyAmount(v,digits,min=1){
 if(!Number.isSafeInteger(digits)||digits<0)return {kind:'review',why:'is in a currency this app can’t store'};
 if(typeof v!=='number'||!Number.isFinite(v))return {kind:'invalid',why:'is not a valid number'};
 if(v<0)return {kind:'invalid',why:'is negative ('+v+')'};
 const parts=/^(\d+)(?:\.(\d+))?$/.exec(String(v));
 if(!parts&&v>=1)return {kind:'invalid',why:'is too large ('+v+')'};
 if(!parts||(parts[2]||'').length>digits)return {kind:'review',why:'('+v+') has more than '+digits+' decimal places, so it can’t be stored exactly. It was not rounded'};
 const n=Number(parts[1]+(parts[2]||'').padEnd(digits,'0'));
 if(!Number.isSafeInteger(n)||n>MAX_CENTS)return {kind:'invalid',why:'is too large ('+v+')'};
 if(n<min)return {kind:'invalid',why:'is zero'};
 return {n};
}
// Turns one V1 record into a V2 record. Any issue withholds the whole record, so a loan is never imported
// with part of its repayment history missing.
function legacyRecord(kind,rec,digits,today){
 const {key,fields}=LEGACY_KINDS[kind], issues=[], notes=[], add=(k,text)=>issues.push({kind:k,text});
 if(!isObj(rec)){add('invalid','it is not a record.');return {key,issues,notes}}
 const extra=(o,allowed,where)=>{for(const k of Object.keys(o))if(!allowed.includes(k))add('review',where+'“'+k+'” is not a Version 1 field, so its meaning is unknown.')};
 const amount=(o,k,what,min)=>{const r=legacyAmount(o[k],digits,min);if(r.why)add(r.kind,what+' '+r.why+'.');return r.n};
 const date=(v,what)=>{
  if(!isDate(v))add('invalid',what+' is missing or not a real date.');
  else if(v>today)add('review',what+' ('+v+') is in the future. This app accepts dates up to today; import it once the date arrives.');
  return v;
 };
 extra(rec,fields,'');
 if(typeof rec.id!=='string'||!rec.id)add('invalid','its ID is missing, so a repeat import couldn’t be detected.');
 if(typeof rec.name!=='string'||!rec.name.trim())add('invalid','its name is missing.');
 else if(rec.name.length>NAME_MAX)add('review','its name is longer than '+NAME_MAX+' characters. Shorten it in Version 1 first.');
 const entry={id:LEGACY_ID+kind+'-'+rec.id,name:rec.name,date:date(rec.date,'its date')};
 if(kind==='tx'){
  if(!LEDGER_TYPES.includes(rec.type))add('invalid','its type is not Income, Expense or Transfer.');
  entry.type=rec.type;entry.amount=amount(rec,'amount','its amount');
 }else if(kind==='inv'){
  entry.type=has(LEGACY_TYPES,rec.type)?LEGACY_TYPES[rec.type]:rec.type;
  if(!INVEST_TYPES.includes(entry.type))add('review','its type is not one this app supports.');
  else if(entry.type!==rec.type)notes.push('“'+rec.name+'” has the type “'+rec.type+'”, which this app doesn’t have. It is listed as “'+entry.type+'”, with the original type shown beside it.');
  entry.cost=amount(rec,'cost','its cost',0);entry.value=amount(rec,'value','its value',0);
 }else{
  if(!DIRECTIONS.includes(rec.dir))add('invalid','it doesn’t say whether the money was lent or borrowed.');
  entry.direction=rec.dir;entry.amount=amount(rec,'amount','its amount');entry.checked=0;entry.payments=[];
  if(!Array.isArray(rec.reps))add('invalid','its repayment history is missing.');
  else rec.reps.forEach((p,i)=>{
   const what='repayment '+(i+1);
   if(!isObj(p)){add('invalid',what+' is not a record.');return}
   extra(p,['id','amount','date'],what+': ');
   entry.payments.push({amount:amount(p,'amount',what+': the amount'),date:date(p.date,what+': the date')});
  });
  // V1 stores the last follow-up date. V2 stores how many 15-day cycles it covered: the same next reminder.
  if(rec.fu!==null&&rec.fu!==undefined){
   const before=issues.length;date(rec.fu,'its last follow-up date');
   if(issues.length===before&&isDate(rec.date))entry.checked=Math.max(0,Math.floor((day(rec.fu)-day(rec.date))/15));
  }
 }
 if(!issues.length)for(const e of recordErrors(key,entry,'V2 check'))add('review',e.replace(/^V2 check[:,] /,''));
 return {key,entry,issues,notes};
}
// The details that make two entries look like the same one, whatever their IDs.
const looksLike=(key,r)=>JSON.stringify([r.name.trim().toLowerCase(),r.type??r.direction,...(key==='invest'?[r.cost]:[r.date,r.amount])]);
// The import record: which V1 entries were ever imported here, and each one's original V1 data. It is kept apart
// from the main data, so the schema is unchanged. {version:1,entries:{<V2 id>: original V1 record, or null if unknown}}
const noImports=()=>({version:1,entries:{}});
// Returns the record, an empty one if none is stored, or null if it is damaged or from a newer version.
function parseImportRecord(text){
 if(text===null)return noImports();
 const j=typeof text==='string'?parseJSON(text):null, r=j&&j.value;
 return isObj(r)&&r.version===1&&isObj(r.entries)&&Object.values(r.entries).every(x=>x===null||isObj(x))?r:null;
}
// IDs of the records in d that came from V1.
const importedIds=d=>Object.keys(LEGACY_KINDS).flatMap(kind=>d[LEGACY_KINDS[kind].key].filter(r=>r.id.startsWith(LEGACY_ID+kind+'-')).map(r=>r.id));
// Adds IDs and originals to a record without replacing an original it already has. Returns null if nothing is new.
function addImports(record,ids,originals=new Map()){
 const entries={...record.entries};let changed=false;
 for(const id of ids){
  const known=has(entries,id), original=originals.get(id)??null;
  if(!known||(entries[id]===null&&original!==null)){entries[id]=original;changed=true}
 }
 return changed?{version:1,entries}:null;
}
// Builds the full import plan from V1's saved text and the current V2 data. Neither is modified.
// past holds the IDs imported before. One that is no longer in the data was removed on purpose, so it is
// listed in removed instead of being offered again, unless includeRemoved is set.
// ready/already/removed/held list every V1 record exactly once; next is the complete dataset to save.
function planLegacyImport(text,d,today,currencyFixed=currencyLocked(d),past=new Set(),includeRemoved=false){
 const plan={errors:[],total:0,currency:null,change:false,blocked:'',ready:[],already:[],removed:[],held:[],notes:[],next:null};
 const j=typeof text==='string'?parseJSON(text):null;
 if(!j){plan.errors.push('The Version 1 data isn’t valid JSON. It may be damaged or incomplete.');return plan}
 const mine=isObj(j.value)?j.value.mine:null;
 if(!isObj(mine)){plan.errors.push('The Version 1 data has no “My data” workspace.');return plan}
 for(const kind of Object.keys(LEGACY_KINDS))if(!Array.isArray(mine[kind]))plan.errors.push('The Version 1 list “'+kind+'” is missing or damaged.');
 for(const k of Object.keys(mine))if(k!=='cur'&&!has(LEGACY_KINDS,k))plan.errors.push('“'+k+'” is not a Version 1 field, so its meaning is unknown.');
 if(typeof mine.cur!=='string'||!mine.cur)plan.errors.push('The Version 1 workspace currency is missing. It can’t be guessed.');
 if(plan.errors.length)return plan;
 plan.currency=mine.cur;
 for(const kind of Object.keys(LEGACY_KINDS))plan.total+=mine[kind].length;
 const supported=CURRENCIES.includes(mine.cur)&&has(MINOR_DIGITS,mine.cur);
 plan.change=supported&&mine.cur!==d.settings.currency;
 let categories=0, transfers=0;
 if(supported)for(const [kind,{key,label}] of Object.entries(LEGACY_KINDS)){
  const count=new Map(), cur=key==='ledger'?currencyOf(d):()=>d.settings.currency;
  for(const r of mine[kind])if(isObj(r))count.set(r.id,(count.get(r.id)||0)+1);
  const sourceIds=new Set([...count.keys()].map(x=>LEGACY_ID+kind+'-'+x));
  const existing=new Map(d[key].map(r=>[r.id,r]));
  const others=new Set(d[key].filter(r=>!sourceIds.has(r.id)&&cur(r)===mine.cur).map(r=>looksLike(key,r)));
  mine[kind].forEach((rec,i)=>{
   const r=legacyRecord(kind,rec,MINOR_DIGITS[mine.cur],today);
   const name=isObj(rec)&&typeof rec.name==='string'?rec.name:'', where=label+' '+(i+1)+(name?' (“'+name+'”)':'');
   if(isObj(rec)&&count.get(rec.id)>1)r.issues.push({kind:'review',text:'its ID is used by more than one Version 1 entry.'});
   else if(r.entry&&existing.has(r.entry.id)){
    const now=existing.get(r.entry.id), same=!r.issues.length&&Object.keys(r.entry).every(k=>JSON.stringify(now[k])===JSON.stringify(r.entry[k]));
    plan.already.push({key,where,changed:!same,id:r.entry.id,source:rec});return;
   }
   if(!r.issues.length&&others.has(looksLike(key,r.entry)))r.issues.push({kind:'review',text:'an entry with the same details is already in your data. If it is a separate entry, add it by hand.'});
   if(r.issues.length){plan.held.push({key,where,kind:r.issues.some(x=>x.kind==='invalid')?'invalid':'review',reasons:r.issues.map(x=>x.text)});return}
   const again=past.has(r.entry.id);
   if(again&&!includeRemoved){plan.removed.push({key,where});return}
   plan.ready.push({key,where,entry:r.entry,source:rec,again});plan.notes.push(...r.notes);
   if(kind==='tx'&&rec.cat!==undefined&&rec.cat!==null&&rec.cat!=='')categories++;
   if(r.entry.type==='Transfer')transfers++;
  });
 }
 if(transfers)plan.notes.push('Transfers ('+transfers+') name no accounts because Version 1 had none. They stay transfers and never count as income, expenses or account balances.');
 if(categories)plan.notes.push('Categories ('+categories+' transaction'+(categories===1?'':'s')+') are kept in this browser, shown beside each entry and used by the Regret Simulator, but backups don’t include them. Editing and saving an imported expense adds its category to your data and backups.');
 // Sample data is never imported, but V1 opens in sample mode, so real entries can end up there.
 const sample=isObj(j.value.sample)?j.value.sample:{};
 let samples=0;
 for(const [kind,{key,label}] of Object.entries(LEGACY_KINDS))if(Array.isArray(sample[kind]))sample[kind].forEach((r,i)=>{
  samples++;
  if(isObj(r)&&typeof r.name==='string'&&!LEGACY_SAMPLE.includes(r.name))plan.held.push({key,where:'Sample-mode '+label.toLowerCase()+' '+(i+1)+' (“'+r.name+'”)',kind:'review',reasons:['it was added while Version 1 was showing sample data. If it is real, add it to “My data” in Version 1 or enter it here.']});
 });
 if(samples)plan.notes.push('Version 1’s sample data ('+samples+' entr'+(samples===1?'y':'ies')+') is not imported.');
 if(!supported&&plan.total)plan.blocked='Version 1 is in '+mine.cur+', which this app doesn’t support. Nothing can be imported, because amounts are never converted or relabelled.';
 else if(plan.change&&plan.ready.length&&currencyFixed)plan.blocked='Version 1 is in '+mine.cur+', but your data here is in '+d.settings.currency+' and has entries that depend on it. Amounts are never converted or relabelled, so nothing can be imported into this workspace.';
 if(plan.blocked||!plan.ready.length)return plan;
 const next={...d,settings:{...d.settings,currency:mine.cur}};
 for(const key of COLLECTIONS)next[key]=[...d[key],...plan.ready.filter(r=>r.key===key).map(r=>r.entry)];
 const errors=validateData(next);
 if(errors.length)plan.blocked='The combined data failed its check, so nothing can be imported: '+errors[0];
 else plan.next=next;
 return plan;
}

if(typeof module!=='undefined')module.exports={SCHEMA_VERSION,CURRENCIES,ACCOUNT_TYPES,MAX_CENTS,BACKUP_FORMAT,MIGRATIONS,fresh,day,shift,localDay,cents,remaining,nextReminder,acknowledge,repay,summary,flags,recordErrors,validateData,migrate,parseData,exportBackup,parseBackup,salvage,removalProblem,removeRecord,restoreRecord,usesWorkspaceCurrency,recordCount,accountBalances,currencyOf,currencyLocked,accountTotals,recentAccountTransactions,saveRecord,setArchived,otherCurrencyCount,LEGACY_KEY,MINOR_DIGITS,legacyAmount,parseImportRecord,importedIds,addImports,planLegacyImport};
