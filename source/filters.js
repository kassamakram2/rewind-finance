'use strict';
// Transaction filters. They choose which rows are shown; the ledger itself is never touched.
const LEDGER_PAGE=50;
const noFilter=()=>({type:'',from:'',to:'',text:'',category:''});
let ledgerFilter=noFilter(), ledgerLimit=LEDGER_PAGE;
const filtering=()=>Object.values(ledgerFilter).some(Boolean);
function resetFilter(){ledgerFilter=noFilter();ledgerLimit=LEDGER_PAGE}
function filterBar(categories){
 const f=ledgerFilter, types=[['','All'],['Income','Income'],['Expense','Expenses'],['Transfer','Transfers']];
 return '<div class="filters" role="group" aria-label="Filter transactions"><div class="seg" role="group" aria-label="Type">'+types.map(([k,name])=>controls('filterType',name,attr('type',k)+' aria-pressed="'+(f.type===k)+'"','')).join('')+'</div>'+
  '<label>Description<input type="search" id="filterText" maxlength="70" autocomplete="off" value="'+esc(f.text)+'"></label><label>From<input type="date" id="filterFrom" value="'+esc(f.from)+'"></label><label>To<input type="date" id="filterTo" value="'+esc(f.to)+'"></label>'+
  (categories.length||f.category?'<label>Category<select id="filterCategory"><option value="">All</option>'+categories.map(c=>'<option'+(c===f.category?' selected':'')+'>'+esc(c)+'</option>').join('')+'<option value="'+NO_CATEGORY+'"'+(f.category===NO_CATEGORY?' selected':'')+'>Expenses with no category</option></select></label>':'')+'</div>';
}
function ledgerRows(){
 const d=data(), f=ledgerFilter, rows=filterLedger(d,f,categoryOf), shown=rows.slice(0,ledgerLimit), cur=currencyOf(d);
 if(!d.ledger.length)return emptyState('ledger','No transactions yet','Record your income, bills and transfers to see what you keep each month.');
 const status='<div class="count"><span class="muted" role="status">'+(filtering()?rows.length+' of '+plural(d.ledger.length,'transaction')+' match':plural(d.ledger.length,'transaction'))+'</span>'+(filtering()?controls('filterClear','Clear filters'):'')+'</div>';
 if(!rows.length)return status+emptyState('ledger','No transactions match these filters',f.from&&f.to&&f.from>f.to?'The From date is after the To date.':'Your transactions are unchanged. Try a wider date range or clear the filters.');
 let month='';
 return status+rowList(shown.map(r=>{
  const key=r.date.slice(0,7), head=key===month?'':'<li class="monthhead"><h3>'+monthName(key,'long')+'</h3></li>';month=key;
  return head+txRow(r,cur,controls('edit','Edit',attr('id',r.id)+named('Edit',r))+controls('remove','Delete',attr('id',r.id)+named('Delete',r),'secondary danger'));
 }))+(rows.length>shown.length?'<div class="more">'+controls('filterMore','Show '+Math.min(LEDGER_PAGE,rows.length-shown.length)+' more')+'</div>':'');
}
// Typing updates only the rows, so the box being typed in keeps its focus.
function onFilterInput(target){
 const field={filterText:'text',filterFrom:'from',filterTo:'to',filterCategory:'category'}[target.id];
 if(!field)return false;
 ledgerFilter[field]=target.value;ledgerLimit=LEDGER_PAGE;$('ledgerRows').innerHTML=ledgerRows();return true;
}
function onFilterAction(action,button){
 if(action==='filterType'){ledgerFilter.type=button.type||'';ledgerLimit=LEDGER_PAGE}
 else if(action==='filterClear')resetFilter();
 else if(action==='filterMore')ledgerLimit+=LEDGER_PAGE;
 else return false;
 render();return true;
}
