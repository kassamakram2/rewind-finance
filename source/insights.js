'use strict';
// Read-only views of the data for charts, search, filters and notifications. Everything here is built on model.js
// (currencyOf, summary, flags, remaining, nextReminder, accountBalances), adds only whole minor units, and never changes d.

// Months as a running number, so they can be counted across years, and back to YYYY-MM.
const monthIndex=date=>{const [y,m]=date.split('-').map(Number);return y*12+m-1};
const monthKey=k=>Math.floor(k/12)+'-'+String(k%12+1).padStart(2,'0');
// Income and expenses per month in one currency, oldest first, ending with today's month. Same rules as summary():
// transfers and later dates are left out, and each transaction counts only in its own currency.
function monthlyFlow(d,today,currency=d.settings.currency,count=6){
 const end=monthIndex(today), cur=currencyOf(d), months=[], byKey=new Map();
 for(let k=end-count+1;k<=end;k++){
  const key=monthKey(k), month={key,income:0,expense:0,net:0};
  months.push(month);byKey.set(key,month);
 }
 for(const r of d.ledger){
  const month=byKey.get(r.date.slice(0,7));
  if(!month||r.date>today||r.type==='Transfer'||cur(r)!==currency)continue;
  if(r.type==='Income')month.income+=r.amount;else month.expense+=r.amount;
 }
 for(const month of months)month.net=month.income-month.expense;
 return months;
}
// Currencies with income or expenses in that period, workspace currency first. They are charted one at a time, never added.
function flowCurrencies(d,today,count=6){
 const cur=currencyOf(d), used=new Set(d.ledger.map(cur));
 return [d.settings.currency,...CURRENCIES.filter(c=>c!==d.settings.currency)].filter(c=>used.has(c)&&monthlyFlow(d,today,c,count).some(x=>x.income||x.expense));
}
// Holdings with their unrealized gain, largest value first. Holdings are always in the workspace currency.
const holdings=d=>d.invest.map(i=>({id:i.id,name:i.name,cost:i.cost,value:i.value,gain:i.value-i.cost})).sort((a,b)=>b.value-a.value||b.cost-a.cost);
// Newest first. Entries on the same day keep the latest added first.
const newestFirst=list=>list.map((r,i)=>[r,i]).sort((a,b)=>b[0].date.localeCompare(a[0].date)||b[1]-a[1]).map(([r])=>r);

const plain=s=>String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const words=q=>plain(q).split(/\s+/).filter(Boolean);
const hasWords=(terms,texts)=>{const all=plain(texts.join(' \n '));return terms.every(t=>all.includes(t))};
// Transactions matching every filter that is set, newest first. categoryOf returns a transaction's category, or ''.
function filterLedger(d,f,categoryOf=()=>''){
 const terms=words(f.text||'');
 return newestFirst(d.ledger.filter(r=>(!f.type||r.type===f.type)&&(!f.from||r.date>=f.from)&&(!f.to||r.date<=f.to)&&(!f.category||(f.category===NO_CATEGORY?r.type==='Expense'&&!categoryOf(r):categoryOf(r)===f.category))&&hasWords(terms,[r.name])));
}
// Categories that really exist on the transactions.
const ledgerCategories=(d,categoryOf)=>[...new Set(d.ledger.map(categoryOf).filter(Boolean))].sort((a,b)=>a.localeCompare(b));

const RECORD_KIND={accounts:'Account',invest:'Investment',ledger:'Transaction',loans:'Loan'};
// Finds records containing every word typed. Name matches come first, then the newest.
function searchRecords(d,query,noteOf=()=>''){
 const terms=words(query);
 if(!terms.length)return [];
 const names=new Map(d.accounts.map(a=>[a.id,a.name])), cur=currencyOf(d), out=[];
 const add=(key,r,date,amount,currency,texts)=>{
  if(!hasWords(terms,[r.name,RECORD_KIND[key],date,currency,amount===null?'':(amount/100).toFixed(2),noteOf(r),...texts]))return;
  const name=plain(r.name);
  out.push({key,id:r.id,name:r.name,kind:key==='loans'&&r.direction==='borrowed'?'Debt':RECORD_KIND[key],date,amount,currency,detail:texts[0],rank:!hasWords(terms,[name])?2:name.startsWith(terms.join(' '))?0:1});
 };
 for(const a of d.accounts)add('accounts',a,a.openingDate,null,a.currency,[a.type+(a.archived?' · archived':''),a.description||'']);
 for(const i of d.invest)add('invest',i,i.date,i.value,d.settings.currency,[i.type,'holding']);
 for(const r of d.ledger)add('ledger',r,r.date,r.amount,cur(r),[r.type,...[r.account,r.from,r.to].filter(Boolean).map(x=>names.get(x)||''),r.category||'']);
 for(const l of d.loans)add('loans',l,l.date,remaining(l),d.settings.currency,[l.direction==='lent'?'You lent':'You borrowed',remaining(l)?'outstanding':'paid in full','debt']);
 return out.sort((a,b)=>a.rank-b.rank||b.date.localeCompare(a.date)||a.name.localeCompare(b.name));
}

// Everything worth telling the user, taken only from the data. level: action (something is due), warning, or info.
// An ID changes when the situation does, so a notification that was read shows as new only if something changed.
function notices(d,today,money,dateText){
 const out=[], add=(level,id,title,body,view,rec)=>out.push({level,id,title,body,view,rec});
 for(const l of d.loans){
  const left=remaining(l), next=nextReminder(l);
  if(left<=0)continue;
  if(next&&next<=today)add('action','due:'+l.id+':'+next,'Follow-up due: '+l.name,money(left)+' outstanding. The 15-day follow-up was scheduled for '+dateText(next)+'.','loans',l.id);
  else if(next)add('info','lent:'+l.id+':'+left,'Money owed to you: '+l.name,money(left)+' outstanding. Next follow-up '+dateText(next)+'.','loans',l.id);
  else add('info','debt:'+l.id+':'+left,'Money you owe: '+l.name,money(left)+' left to repay.','loans',l.id);
 }
 for(const f of flags(d,today))add('warning','flag:'+f.title+':'+f.body,f.title,f.body,'invest');
 const balances=accountBalances(d,today);
 for(const a of d.accounts){
  const b=balances.get(a.id);
  if(!a.archived&&a.type!=='credit'&&b<0)add('warning','below:'+a.id+':'+b,'Balance below zero: '+a.name,'The recorded balance is '+money(b,a.currency)+'. An income, transfer or opening balance may be missing.','accounts',a.id);
 }
 const order=['action','warning','info'];
 return out.sort((a,b)=>order.indexOf(a.level)-order.indexOf(b.level));
}
