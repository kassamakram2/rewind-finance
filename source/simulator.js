'use strict';
// The Regret Simulator page and its Overview card. Every figure comes from simulate() in whatif.js.
// Settings are preferences, so they are kept apart from the financial data, like the theme. Sample mode has its own.
const simKey=()=>KEY+'-simulator', NO_CATEGORY=' none'; // categories are trimmed, so no real one starts with a space
const CATEGORY_IDEAS=['Groceries','Housing','Utilities','Transport','Health','Education'];
let simSaved=null, simDemo=null;
function simSettings(){
 if(demo)return simDemo??=simDefaults();
 if(!simSaved){let o=null;try{o=parseJSON(localStorage.getItem(simKey()))?.value}catch{}simSaved=cleanSimSettings(o)}
 return simSaved;
}
function storeSim(){
 if(demo)return;
 try{localStorage.setItem(simKey(),JSON.stringify(simSaved))}catch{toast('Changed for now. This browser didn’t save the simulator settings.')}
}
// A transaction's category: its own, or the one it had in Version 1.
const categoryOf=r=>r.category||originalValue(r,'cat').trim();
const simulation=()=>simulate(data(),today(),simSettings(),categoryOf);
// Every category worth offering, each spelled one way.
function knownCategories(){
 const seen=new Map();
 for(const c of [...simSettings().wants,...WANTS,...CATEGORY_IDEAS,...ledgerCategories(data(),r=>r.type==='Expense'?categoryOf(r):'')])if(!seen.has(categoryKey(c)))seen.set(categoryKey(c),c);
 return [...seen.values()];
}
const sameCategory=text=>knownCategories().find(c=>categoryKey(c)===categoryKey(text))||text;
function categoryField(row){
 const now=row&&row.type==='Expense'?categoryOf(row).slice(0,NAME_MAX):'';
 return label('Category (optional)',inp('category',now,'maxlength="'+NAME_MAX+'" list="categoryList" autocomplete="off"','')+'<datalist id="categoryList">'+knownCategories().map(c=>'<option value="'+esc(c)+'"></option>').join('')+'</datalist>');
}
const rate=n=>n/100+'%';
const wantsName=s=>s.category?'“'+esc(s.category)+'”':'your wants';
const DISCLAIMER='Hypothetical, not guaranteed. Actual returns vary, and inflation, fees and taxes may reduce them. For education only, not investment advice.';
const simSentence=r=>'Spending '+rate(r.settings.reduction*100)+' less on '+wantsName(r.settings)+' would save about <b>'+fmt(r.monthly,r.currency)+' a month</b>. Invested monthly for '+plural(r.settings.years,'year')+' at an assumed '+rate(r.settings.annual)+' annual return, it could be worth about <b>'+fmt(r.result.value,r.currency)+'</b>.';
// Why there is no projection, and what to do about it.
function simProblem(r){
 const add=controls('new','Add transaction',attr('view','ledger')), missing=r.none.count?controls('simMissing','Add categories'):'';
 if(r.status==='too-large')return ['The result is too large','These amounts are too large to project exactly. Try fewer years or a lower return.',''];
 if(r.status==='no-months'){
  if(!r.began)return ['No spending to work with yet','Record your expenses and give each one a category, such as “Eating out”. A projection needs at least one complete calendar month.',add];
  return ['One complete month needed','Your '+r.currency+' entries start in '+monthName(r.began,'long')+'. This month is left out because it isn’t finished, so a projection can start on '+dateLabel(monthKey(monthIndex(today())+1)+'-01')+'.',add];
 }
 const many=r.none.count>1, months=r.months.length>1?'the last '+r.months.length+' complete months':'the last complete month';
 return ['No '+(r.settings.category?'“'+esc(r.settings.category)+'”':'wants')+' spending found',r.settings.wants.length?'There are no '+r.currency+' expenses in '+(r.settings.category?'this category':'your wants categories')+' for '+months+'.'+(missing?' '+plural(r.none.count,'expense')+' in that time '+(many?'have':'has')+' no category, so '+(many?'they aren’t':'it isn’t')+' counted.':''):'Choose at least one category that counts as a want.',missing||add];
}
const simEmpty=(r,more='')=>{const [title,text,buttons]=simProblem(r);return emptyState('coins',title,text,buttons+more)};
function whatIfCard(){
 if(locked())return '';
 const r=simulation(), open=cls=>controls('go','Open Regret Simulator',attr('view','sim'),cls);
 if(r.status!=='ok')return panel('What if?',simEmpty(r,open('secondary')));
 if(!r.monthly)return panel('What if?','<p class="lead">You spend about <b>'+fmt(r.average,r.currency)+' a month</b> on '+wantsName(r.settings)+'. At a '+rate(r.settings.reduction*100)+' reduction there is nothing to invest. Raise it to see what it could become.</p>',open('primary'));
 return panel('What if?','<p class="lead">'+simSentence(r)+'</p><dl class="facts">'+[['Invested monthly',fmt(r.monthly,r.currency)],['Projected value',fmt(r.result.value,r.currency)],['Assumed annual return',rate(r.settings.annual)],['Duration',plural(r.settings.years,'year')]].map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('')+'</dl><p class="muted small">'+DISCLAIMER+'</p>',open('primary'));
}
const SIM_SLIDERS={simReduction:['reduction','Spend less by',n=>n+'%'],simAnnual:['annual','Assumed annual return',rate],simYears:['years','Invest for',n=>plural(n,'year')]};
function simSlider(name){
 const [field,title,show]=SIM_SLIDERS[name], l=SIM_LIMITS[field], n=simSettings()[field];
 return '<label>'+title+' <output id="'+name+'Out">'+show(n)+'</output><input type="range" id="'+name+'" min="'+l.min+'" max="'+l.max+'" step="'+l.step+'" value="'+n+'" aria-valuetext="'+show(n)+'"></label>';
}
// At most ten years are drawn, counting back from the last. The table lists every year.
function projectionChart(r){
 const every=Math.ceil(r.years.length/10), shown=r.years.filter(y=>(r.years.length-y.year)%every===0), c=r.currency, top=axisTop(Math.max(...shown.flatMap(y=>[y.contributed,y.value])));
 const items=shown.map(y=>{
  const a=fmt(y.contributed,c), g=fmt(y.growth,c), v=fmt(y.value,c), name='Year '+y.year;
  return {id:'year-'+y.year,name,short:String(y.year),label:name+': total contributions '+a+', estimated growth '+g+', projected value '+v,bars:[['s2',y.contributed],['s1',y.value]],rows:[['s2','Contributions',a],['s1','Projected value',v],['','Estimated growth',g]]};
 });
 return legendKey([['s2','Total contributions'],['s1','Projected value']])+columnChart(items,top,'Projection by year in '+c,true)+'<div class="muted small">End of each year'+(every>1?', every '+every+' years':'')+'. The difference between the bars is estimated growth.</div>';
}
function simTable(r){
 const c=r.currency;
 return '<div class="scroll" tabindex="0" role="region" aria-label="Projection by year table"><table><thead><tr><th scope="col">Year</th><th scope="col">Total contributions</th><th scope="col">Estimated growth</th><th scope="col">Projected value</th></tr></thead><tbody>'+
  r.years.map(y=>'<tr><th scope="row">'+y.year+'</th><td>'+fmt(y.contributed,c)+'</td><td>'+fmt(y.growth,c)+'</td><td>'+fmt(y.value,c)+'</td></tr>').join('')+'</tbody></table></div>';
}
function simResults(){
 const r=simulation(), s=r.settings, c=r.currency;
 if(r.status!=='ok')return panel('Projection',simEmpty(r));
 const end=r.result, sign=end.growth<0?'negative':end.growth>0?'positive':'';
 return '<div class="tiles four">'+tile('Invested monthly',r.monthly,rate(s.reduction*100)+' of '+fmt(r.average,c)+' average','',c,'wallet')+tile('Total contributions',end.contributed,plural(s.years*12,'monthly contribution'),'',c,'coins')+
  tile('Estimated growth',end.growth,'At an assumed '+rate(s.annual)+' a year',sign,c,'invest')+tile('Projected value',end.value,'Contributions plus growth','',c,'invest')+'</div>'+
  (r.monthly?panel('Projection by year','<p>'+simSentence(r)+'</p>'+projectionChart(r)+simTable(r)):panel('Projection by year',emptyState('coins','Nothing to invest yet',s.reduction?'The saving is less than the smallest amount in '+c+'.':'Raise “Spend less by” above 0% to see a projection.')));
}
function simBasis(){
 const r=simulation(), n=r.months.length, c=r.currency;
 const short=n&&n<SIM_MONTHS?'<div class="warn">Only '+plural(n,'complete month')+' of '+c+' entries so far, so this average is less reliable than one from six months. If your first month was partial, it may also be too low.</div>':'';
 return panel('How your average is worked out','<div class="muted">The average of up to six complete calendar months of '+c+' expenses in the categories you chose. This month is left out because it isn’t finished. A month with no matching spending counts as zero.</div>'+short+
  (n?'<dl class="sums">'+r.months.map(m=>'<div><dt>'+monthName(m.key,'long')+'</dt><dd>'+fmt(m.amount,c)+'</dd></div>').join('')+'<div><dt>Monthly average</dt><dd class="big">'+fmt(r.average,c)+'</dd></div></dl>':'')+
  (r.none.count?'<div class="muted">Not counted: '+plural(r.none.count,'expense')+' with no category, '+fmt(r.none.amount,c)+' in total.</div>':'')+(r.currencies.length>1?'<div class="muted">Each currency is simulated on its own. Nothing is converted.</div>':''),r.none.count?controls('simMissing','Add categories'):'');
}
function wantsPanel(){
 const on=new Set(simSettings().wants.map(categoryKey));
 return panel('What counts as a want','<div class="muted">Select the categories you could cut back on. Nothing else is counted.</div><div class="wants" role="group" aria-label="Wants categories">'+
  knownCategories().map(c=>{const yes=on.has(categoryKey(c));return controls('simWant',(yes?icon('ok'):'')+esc(c),attr('name',c)+' aria-pressed="'+yes+'"')}).join('')+
  '</div><div class="addwant"><label>Add your own<input id="simNew" maxlength="'+NAME_MAX+'" autocomplete="off"></label>'+controls('simAdd','Add')+'</div>');
}
function simPage(){
 if(locked())return panel('Regret Simulator',emptyState('warning','Unavailable for now','Your saved data needs attention first. See Backup & restore on the Overview.'));
 const s=simSettings(), r=simulation(), option=(v,name,now)=>'<option value="'+esc(v)+'"'+(v===now?' selected':'')+'>'+esc(name)+'</option>';
 return panel('Your scenario','<div class="simset"><label>Spending<select id="simCategory">'+option('','All wants',s.category)+s.wants.map(w=>option(w,w,s.category)).join('')+'</select></label>'+
  (r.currencies.length>1?'<label>Currency<select id="simCurrency">'+r.currencies.map(c=>option(c,c,r.currency)).join('')+'</select></label>':'')+Object.keys(SIM_SLIDERS).map(simSlider).join('')+'</div>',controls('simReset','Reset scenario'))+
  '<div id="simResults">'+simResults()+'</div><div class="cols">'+wantsPanel()+simBasis()+'</div>'+
  panel('Before you rely on this','<ul class="problems"><li>Returns are hypothetical and not guaranteed. Actual investment performance varies, and you could lose money.</li><li>Inflation, fees and taxes are not included. They may reduce your returns and what the money can buy.</li><li>The return is spread evenly over 12 months a year, with each contribution made at the end of the month. Real returns are uneven.</li><li>This projection is educational, not investment advice.</li></ul>');
}
// Moving a slider updates only the figures, so the slider keeps its focus.
function onSimInput(target){
 const slider=SIM_SLIDERS[target.id];if(!slider)return false;
 const [field,,show]=slider, s=simSettings();
 Object.assign(s,cleanSimSettings({...s,[field]:Number(target.value)}));
 $(target.id+'Out').textContent=show(s[field]);target.setAttribute('aria-valuetext',show(s[field]));
 $('content').className='';$('simResults').innerHTML=simResults();return true;
}
function onSimChange(target){
 if(SIM_SLIDERS[target.id]){storeSim();return true}
 const field={simCategory:'category',simCurrency:'currency'}[target.id];if(!field)return false;
 simSettings()[field]=target.value;storeSim();render();return true;
}
function setWants(wants,message){
 const s=simSettings();s.wants=wants;if(!wants.includes(s.category))s.category='';
 toast(message);storeSim();render();
}
function addWant(){
 const text=$('simNew').value.trim(), wants=simSettings().wants;
 if(!text){toast('Enter a category name.');return}
 const name=sameCategory(text);
 if(wants.some(w=>categoryKey(w)===categoryKey(name))){toast('“'+name+'” already counts as a want.');return}
 if(wants.length>=WANTS_MAX){toast('You can choose up to '+WANTS_MAX+' categories.');return}
 setWants([...wants,name],'“'+name+'” now counts as a want.');$('simNew').focus();
}
function onSimAction(action,button){
 if(action==='simWant'){
  const {wants}=simSettings(), k=categoryKey(button.name), on=wants.some(w=>categoryKey(w)===k);
  if(!on&&wants.length>=WANTS_MAX)toast('You can choose up to '+WANTS_MAX+' categories.');
  else setWants(on?wants.filter(w=>categoryKey(w)!==k):[...wants,button.name],'“'+button.name+'” '+(on?'no longer counts':'now counts')+' as a want.');
 }else if(action==='simAdd')addWant();
 else if(action==='simReset'){Object.assign(simSettings(),simDefaults(),{wants:simSettings().wants});storeSim();render();toast('Scenario reset. Your wants categories are unchanged.')}
 // Lists the expenses the average had to leave out, ready to be edited.
 else if(action==='simMissing'){
  const {months}=simulation();resetFilter();
  Object.assign(ledgerFilter,{type:'Expense',category:NO_CATEGORY,from:months[0].key+'-01',to:shift(monthKey(monthIndex(today()))+'-01',-1)});nav('ledger');
 }else return false;
 return true;
}
