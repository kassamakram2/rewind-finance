'use strict';
// The notifications popover. notices() in insights.js decides what to say; this file shows it and remembers what was read.
// Read marks are a display setting under their own key, and are never part of the financial data or backups.
const READ_KEY='finregret-tracker-v2-read-notices', LEVELS={action:'Action needed',warning:'Check',info:'For information'};
let readNotices=new Set(), demoRead=new Set(), currentNotices=[];
const readSet=()=>demo?demoRead:readNotices;
function loadRead(){try{const v=JSON.parse(localStorage.getItem(READ_KEY));if(Array.isArray(v))readNotices=new Set(v.filter(x=>typeof x==='string'))}catch{}}
function markRead(ids){
 // Marks for situations that no longer exist are dropped, so the list can't grow forever.
 const now=new Set(currentNotices.map(n=>n.id)), next=new Set([...readSet()].filter(x=>now.has(x)).concat(ids));
 if(demo){demoRead=next;return}
 readNotices=next;try{localStorage.setItem(READ_KEY,JSON.stringify([...next]))}catch{}
}
function renderNotices(){
 currentNotices=locked()?[]:notices(data(),today(),fmt,dateLabel);
 const read=readSet(), unread=currentNotices.filter(n=>!read.has(n.id)).length;
 $('bellCount').hidden=!unread;$('bellCount').textContent=unread>9?'9+':String(unread);
 $('bell').setAttribute('aria-label',unread?'Notifications, '+unread+' unread':'Notifications');
 const list=currentNotices.map((n,i)=>'<li><button type="button" data-notice="'+i+'"'+(read.has(n.id)?'':' class="unread"')+'><span class="chip '+n.level+'">'+icon(n.level)+'</span><span class="what"><small>'+LEVELS[n.level]+(read.has(n.id)?'':' · Unread')+'</small><b>'+esc(n.title)+'</b><span>'+esc(n.body)+'</span></span></button></li>').join('');
 $('noticePanel').innerHTML='<div class="bar"><h2>Notifications</h2>'+(unread?'<button type="button" class="secondary" data-notice="all">Mark all read</button>':'')+'</div>'+
  (list?'<ul>'+list+'</ul>':locked()?emptyState('info','Notifications are paused','Your saved data needs attention first. See Backup &amp; restore on the Overview.'):emptyState('ok','You’re all caught up','Loan follow-ups, outstanding loans and portfolio checks appear here.'));
}
function toggleNotices(open,refocus=true){
 $('noticePanel').hidden=!open;$('bell').setAttribute('aria-expanded',String(open));
 if(open)$('noticePanel').focus();else if(refocus)$('bell').focus();
}
function openNotice(which){
 if(which==='all'){markRead(currentNotices.map(n=>n.id));renderNotices();$('noticePanel').focus();return}
 const n=currentNotices[Number(which)];if(!n)return;
 markRead([n.id]);toggleNotices(false,false);goRecord(n.view,n.rec);
}
function initNotices(){
 loadRead();
 const isOpen=()=>$('noticePanel').hidden===false;
 $('bell').addEventListener('click',()=>toggleNotices(!isOpen()));
 $('noticePanel').addEventListener('click',e=>{const b=e.target.closest('[data-notice]');if(b)openNotice(b.dataset.notice)});
 $('noticeMenu').addEventListener('keydown',e=>{
  if(!isOpen())return;
  if(e.key==='Escape'){e.preventDefault();toggleNotices(false);return}
  if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
  const items=[...$('noticePanel').querySelectorAll('button')], at=items.indexOf(document.activeElement);
  if(items.length){e.preventDefault();items[e.key==='ArrowDown'?(at+1)%items.length:(at<=0?items.length:at)-1].focus()}
 });
 // Closes when focus or a click goes elsewhere. A re-render removes the focused button, which isn't leaving.
 $('noticeMenu').addEventListener('focusout',e=>{if(isOpen()&&e.relatedTarget&&!$('noticeMenu').contains(e.relatedTarget))toggleNotices(false,false)});
 document.addEventListener('pointerdown',e=>{if(isOpen()&&!$('noticeMenu').contains(e.target))toggleNotices(false,false)});
}
