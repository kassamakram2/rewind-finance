'use strict';
// Regret Simulator calculations: what investing part of your non-essential spending could add up to.
// Read-only and pure. The Overview card and the full simulator both use simulate(), so they can't disagree.
// Money goes in and comes out as whole minor units. Division and growth use BigInt, never decimal fractions.
const WANTS=['Eating out','Shopping','Subscriptions','Entertainment','Personal','Travel','Gifts'], SIM_MONTHS=6, WANTS_MAX=50;
// annual is in hundredths of a percent, so 12% is 1200 and 12.5% is 1250.
const SIM_LIMITS={reduction:{min:0,max:100,step:1},annual:{min:-2000,max:3000,step:50},years:{min:1,max:40,step:1}};
const simDefaults=()=>({category:'',currency:'',reduction:50,annual:1200,years:5,wants:[...WANTS]});
const categoryKey=s=>plain(s).trim(); // “eating out” and “Eating Out” are the same category
// Settings from storage. A missing or invalid value falls back to its default; the others are kept.
function cleanSimSettings(input){
 const out=simDefaults(), o=isObj(input)?input:{};
 for(const [k,l] of Object.entries(SIM_LIMITS))if(Number.isSafeInteger(o[k])&&o[k]>=l.min&&o[k]<=l.max&&(o[k]-l.min)%l.step===0)out[k]=o[k];
 if(Array.isArray(o.wants)){
  const seen=new Set();
  out.wants=o.wants.filter(w=>{const ok=RULES.ledger.category[0](w)&&!seen.has(categoryKey(w));if(ok)seen.add(categoryKey(w));return ok}).slice(0,WANTS_MAX);
 }
 if(CURRENCIES.includes(o.currency))out.currency=o.currency;
 if(out.wants.includes(o.category))out.category=o.category;
 return out;
}
// n ÷ d to the nearest whole number, halves away from zero.
function divide(n,d){
 const a=BigInt(n), b=BigInt(d), half=b/2n;
 return Number((a<0n?a-half:a+half)/b);
}
// Spending on the chosen wants in one currency, over the last six complete calendar months. This month is never used.
// Months before the first entry in that currency are left out; later months with nothing to count are real zeros.
function wantsSpending(d,today,currency,wanted,categoryOf){
 const cur=currencyOf(d), end=monthIndex(today)-1, own=d.ledger.filter(r=>cur(r)===currency&&r.date<=today);
 const began=own.length?Math.min(...own.map(r=>monthIndex(r.date))):null, start=Math.max(end-SIM_MONTHS+1,began??Infinity), months=[], byKey=new Map();
 for(let k=start;k<=end;k++){const m={key:monthKey(k),amount:0};months.push(m);byKey.set(m.key,m)}
 const none={count:0,amount:0};let total=0;
 for(const r of own){
  const m=byKey.get(r.date.slice(0,7));
  if(!m||r.type!=='Expense')continue;
  const c=categoryOf(r);
  if(!c){none.count++;none.amount+=r.amount}
  else if(wanted.has(categoryKey(c))){m.amount+=r.amount;total+=r.amount}
 }
 return {months,total,none,began:began===null?'':monthKey(began),average:months.length?divide(total,months.length):0};
}
// The value at the end of each year, with growth added monthly (a twelfth of the annual rate) and each month's
// contribution made at the end of the month. The running value keeps twelve decimal places beyond the minor unit, so
// rounding happens only in the figures returned. Returns null if a figure is too large to be exact.
function project(monthly,annual,years){
 const SCALE=10n**12n, add=BigInt(monthly)*SCALE, out=[];let v=0n;
 for(let year=1;year<=years;year++){
  for(let i=0;i<12;i++)v+=v*BigInt(annual)/120000n+add;
  const value=divide(v,SCALE), contributed=monthly*12*year;
  if(!Number.isSafeInteger(value)||!Number.isSafeInteger(contributed))return null;
  out.push({year,contributed,growth:value-contributed,value});
 }
 return out;
}
// Currencies with expenses, workspace currency first. They are simulated one at a time, never added.
function simCurrencies(d){
 const cur=currencyOf(d), used=new Set(d.ledger.filter(r=>r.type==='Expense').map(cur)), all=[d.settings.currency,...CURRENCIES.filter(c=>c!==d.settings.currency)].filter(c=>used.has(c));
 return all.length?all:[d.settings.currency];
}
// Everything both views show. status: ok, no-months (no complete month yet), no-spending, or too-large.
function simulate(d,today,settings,categoryOf=r=>r.category||''){
 const s=cleanSimSettings(settings), currencies=simCurrencies(d), wanted=new Set((s.category?[s.category]:s.wants).map(categoryKey));
 const spending=c=>wantsSpending(d,today,c,wanted,categoryOf);
 // Until a currency is chosen, use the first that has something to project.
 const currency=currencies.includes(s.currency)?s.currency:currencies.find(c=>spending(c).total>0)||currencies[0];
 const spent=spending(currency), monthly=divide(BigInt(spent.average)*BigInt(s.reduction),100);
 const status=!spent.months.length?'no-months':!spent.total?'no-spending':'ok', years=status==='ok'?project(monthly,s.annual,s.years):[];
 return {...spent,settings:s,currencies,currency,monthly,years:years||[],result:years?.at(-1)||null,status:years?status:'too-large'};
}
