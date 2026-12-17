'use strict';
const DAY=86400000;
const SCHEMA_VERSION=3, CURRENCIES=['PKR','USD','GBP','EUR','AED','CAD'], INVEST_TYPES=['Stock','Fund','Bond','Property','Crypto','Other'], LEDGER_TYPES=['Income','Expense','Transfer'], DIRECTIONS=['lent','borrowed'];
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
 ledger:{id:ID,name:NAME,type:oneOf(LEDGER_TYPES),date:DATE,amount:money(1),account:ID,from:ID,to:ID},
 accounts:{id:ID,name:NAME,type:oneOf(ACCOUNT_TYPES),currency:oneOf(CURRENCIES),opening:[v=>Number.isSafeInteger(v)&&Math.abs(v)<=MAX_CENTS,'must be a whole number of cents between −'+MAX_CENTS+' and '+MAX_CENTS],openingDate:DATE,created:DATE,
  description:[v=>typeof v==='string'&&v.trim().length>0&&v.length<=DESC_MAX,'must be text of 1–'+DESC_MAX+' characters'],archived:[v=>typeof v==='boolean','must be true or false']},
 loans:{id:ID,name:NAME,direction:oneOf(DIRECTIONS),date:DATE,amount:money(1),checked:[v=>Number.isSafeInteger(v)&&v>=0,'must be a whole number of 0 or more'],payments:[Array.isArray,'must be a list']},
 payment:{amount:money(1),date:DATE}
};
const OPTIONAL={accounts:['description'],ledger:['account','from','to']};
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
// The workspace currency can change only while no record is implicitly recorded in it.
const currencyLocked=d=>d.invest.length>0||d.loans.length>0||d.ledger.some(r=>!has(r,'account')&&!has(r,'from'));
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
function removeRecord(d,key,id){
 const index=d[key].findIndex(r=>r.id===id);
 if(index<0)throw Error('That entry no longer exists.');
 if(key==='accounts'&&refsTo(d,id).length)throw Error('This account has transactions, so it can’t be deleted. Archive it instead to keep its history.');
 const [record]=d[key].splice(index,1);
 return {key,index,record};
}
// Restores only if the whole dataset is still valid with the record back (for example, its accounts still exist).
function restoreRecord(d,{key,index,record}){
 if(d[key].some(r=>r.id===record.id))throw Error('That entry is already in your records.');
 const next=[...d[key]];next.splice(Math.min(index,next.length),0,record);
 const errors=validateData({...d,[key]:next});
 if(errors.length)throw Error(errors[0]);
 d[key]=next;
}
const recordCount=d=>COLLECTIONS.reduce((v,k)=>v+d[k].length,0);
if(typeof module!=='undefined')module.exports={SCHEMA_VERSION,CURRENCIES,ACCOUNT_TYPES,MAX_CENTS,BACKUP_FORMAT,MIGRATIONS,fresh,day,shift,localDay,cents,remaining,nextReminder,acknowledge,repay,summary,flags,recordErrors,validateData,migrate,parseData,exportBackup,parseBackup,salvage,removeRecord,restoreRecord,recordCount,accountBalances,currencyOf,currencyLocked,accountTotals,recentAccountTransactions,saveRecord,setArchived,otherCurrencyCount};
