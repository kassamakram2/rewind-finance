'use strict';
// Charts are plain HTML and CSS drawn from insights.js. Bar lengths are the only place amounts become fractions;
// every number shown is formatted from whole minor units.
const FLOW_MONTHS=6, CHART_HOLDINGS=6;
let flowCurrency=''; // currency chosen for the income chart; '' means the first available
const shortMoney=n=>new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:1}).format(n/100);
const monthName=(key,style)=>new Intl.DateTimeFormat('en-GB',{month:style,...(style==='long'?{year:'numeric'}:{}),timeZone:'UTC'}).format(new Date(day(key+'-01')*DAY));
// The first round number (1, 2, 4, 5 or 10 times a power of ten) at or above n, so the half-way line is round too.
function axisTop(n){
 let step=100;while(step*10<n)step*=10;
 return [1,2,4,5,10].map(x=>x*step).find(x=>x>=n);
}
const share=(n,top)=>top>0?(100*n/top).toFixed(2):'0';
const legendKey=items=>'<div class="legend">'+items.map(([cls,name])=>'<span><i class="'+cls+'"></i>'+name+'</span>').join('')+'</div>';

// Groups of columns that share one scale, each with a tooltip. items: {id,name,short,label,bars:[[class,amount]],rows:[[class,name,text]]}
// wide: the tooltips hold long amounts, so on a phone they are centred over the chart instead of over a column.
function columnChart(items,top,label,wide=false){
 const columns=items.map(m=>'<div class="month" data-month="'+m.id+'" tabindex="0" role="img" aria-label="'+esc(m.label)+'"><div class="bars">'+m.bars.map(([cls,n])=>'<i class="'+cls+'" style="height:'+share(n,top)+'%"></i>').join('')+'</div><span>'+m.short+'</span>'+
  '<div class="tip"><b>'+m.name+'</b>'+m.rows.map(([cls,name,text])=>'<span>'+(cls?'<i class="'+cls+'"></i>':'')+name+'<em>'+text+'</em></span>').join('')+'</div></div>').join('');
 return '<div class="flow'+(wide?' wide-tips':'')+'" role="group" aria-label="'+label+'"><div class="axis" aria-hidden="true"><span>'+shortMoney(top)+'</span><span>'+shortMoney(top/2)+'</span><span>0</span></div><div class="months" style="grid-template-columns:repeat('+items.length+',minmax(0,1fr))">'+columns+'</div></div>';
}
function flowChart(d,today){
 const options=flowCurrencies(d,today), title='Income vs. expenses';
 if(!options.length)return panel(title,emptyState('ledger','No income or expenses in the last six months','Record what comes in and goes out to see each month side by side.',controls('new','Add transaction',attr('view','ledger'),'primary')));
 const currency=options.includes(flowCurrency)?flowCurrency:options[0], months=monthlyFlow(d,today,currency,FLOW_MONTHS);
 const top=axisTop(Math.max(...months.flatMap(m=>[m.income,m.expense])));
 const picker=options.length>1?'<label class="pick">Currency <select id="flowCurrency">'+options.map(c=>'<option'+(c===currency?' selected':'')+'>'+c+'</option>').join('')+'</select></label>':'';
 const items=months.map(m=>{
  const name=monthName(m.key,'long'), a=fmt(m.income,currency), b=fmt(m.expense,currency), net=fmt(m.net,currency);
  return {id:m.key,name,short:monthName(m.key,'short'),label:name+': income '+a+', expenses '+b+', net '+net,bars:[['s1',m.income],['s2',m.expense]],rows:[['s1','Income',a],['s2','Expenses',b],['','Net',net]]};
 });
 const table='<details><summary>Show as table</summary><div class="scroll" tabindex="0" role="region" aria-label="Income and expenses table"><table><thead><tr><th scope="col">Month</th><th scope="col">Income</th><th scope="col">Expenses</th><th scope="col">Net</th></tr></thead><tbody>'+
  months.map(m=>'<tr><th scope="row">'+monthName(m.key,'long')+'</th><td>'+fmt(m.income,currency)+'</td><td>'+fmt(m.expense,currency)+'</td><td>'+fmt(m.net,currency)+'</td></tr>').join('')+'</tbody></table></div></details>';
 return panel(title,'<div class="muted">Last six months in '+currency+', this month to date. Transfers excluded'+(options.length>1?'; other currencies are shown separately':'')+'.</div>'+legendKey([['s1','Income'],['s2','Expenses']])+
  columnChart(items,top,'Income and expenses by month in '+currency)+table,picker);
}
function holdingsChart(d,limit=Infinity){
 const all=holdings(d), title='Investment performance', currency=d.settings.currency;
 if(!all.length)return panel(title,emptyState('invest','No investments yet','Add what you paid and today’s value to compare them.',controls('new','Add investment',attr('view','invest'),'primary')));
 const shown=all.slice(0,limit), top=Math.max(...shown.flatMap(h=>[h.cost,h.value]));
 const bar=(cls,name,n)=>'<div class="hbar"><span>'+name+'</span><div><i class="'+cls+'" style="width:'+share(n,top)+'%"></i></div><b>'+fmt(n,currency)+'</b></div>';
 return panel(title,'<div class="muted">Cost and latest value you entered, in '+currency+'. Gains and losses are unrealized.'+(shown.length<all.length?' Showing the '+shown.length+' largest of '+all.length+' holdings.':'')+'</div>'+
  '<ul class="holdings">'+shown.map(h=>'<li><div class="hhead"><h3>'+esc(h.name)+'</h3>'+gainText(h.gain,h.cost,currency)+'</div>'+bar('s2','Cost',h.cost)+bar('s1','Value',h.value)+'</li>').join('')+'</ul>',
  shown.length<all.length?controls('go','View all',attr('view','invest')):'');
}
