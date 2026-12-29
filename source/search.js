'use strict';
// Global search. It only reads records; choosing a result opens its page and moves to it.
const SEARCH_LIMIT=12;
const search={results:[],active:-1};
function closeSearch(){
 search.active=-1;$('searchPanel').hidden=true;
 $('search').setAttribute('aria-expanded','false');$('search').removeAttribute('aria-activedescendant');
}
function markResult(i){
 search.active=i;
 [...$('searchList').children].forEach((el,n)=>{el.setAttribute('aria-selected',String(n===i));if(n===i)el.scrollIntoView({block:'nearest'})});
 if(i<0)$('search').removeAttribute('aria-activedescendant');else $('search').setAttribute('aria-activedescendant','result-'+i);
}
function runSearch(){
 const query=$('search').value.trim();
 if(!query){closeSearch();$('searchStatus').textContent='';return}
 const found=locked()?[]:searchRecords(data(),query,r=>originalValue(r,'cat')||originalValue(r,'type'));
 search.results=found.slice(0,SEARCH_LIMIT);
 $('searchList').innerHTML=search.results.map((r,i)=>'<li role="option" id="result-'+i+'" data-result="'+i+'" aria-selected="false"><span class="tag">'+r.kind+'</span><span class="what"><b>'+esc(r.name)+'</b><small>'+esc(r.detail)+' · '+dateLabel(r.date)+'</small></span>'+(r.amount===null?'':'<span class="money">'+fmt(r.amount,r.currency)+'</span>')+'</li>').join('');
 const more=found.length-search.results.length;
 const note=locked()?'Search is unavailable until your saved data is fixed. See Backup & restore on the Overview.':!found.length?'No records match “'+query+'”. Try a name, type, account or date such as 2026-12.':more?'Showing the first '+SEARCH_LIMIT+' of '+found.length+'. Type more to narrow it down.':'';
 $('searchList').hidden=!found.length;$('searchEmpty').textContent=note;$('searchEmpty').hidden=!note;
 $('searchPanel').hidden=false;$('search').setAttribute('aria-expanded','true');
 $('searchStatus').textContent=note||found.length+(found.length===1?' result':' results');
 markResult(found.length?0:-1);
}
function openResult(i){
 const r=search.results[i];if(!r)return;
 $('search').value='';$('searchStatus').textContent='';closeSearch();goRecord(r.key,r.id);
}
function initSearch(){
 const box=$('search');
 box.addEventListener('input',runSearch);
 box.addEventListener('focus',()=>{if(box.value.trim())runSearch()});
 box.addEventListener('blur',closeSearch);
 box.addEventListener('keydown',e=>{
  const n=search.results.length, open=$('searchPanel').hidden===false;
  if((e.key==='ArrowDown'||e.key==='ArrowUp')&&box.value.trim()){
   e.preventDefault();
   if(!open)runSearch();else if(n)markResult((search.active+(e.key==='ArrowDown'?1:n-1))%n);
  }else if(e.key==='Enter'&&open){e.preventDefault();openResult(search.active)}
  else if(e.key==='Escape'){e.preventDefault();if(open)closeSearch();else box.value=''}
 });
 // Keeps focus in the box, so the list is still open when the click arrives.
 $('searchPanel').addEventListener('mousedown',e=>e.preventDefault());
 $('searchList').addEventListener('click',e=>{const li=e.target.closest('[data-result]');if(li)openResult(Number(li.dataset.result))});
 document.addEventListener('keydown',e=>{
  if(e.key!=='/'||e.ctrlKey||e.metaKey||e.altKey||$('editor').open||/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName||''))return;
  e.preventDefault();box.focus();
 });
}
