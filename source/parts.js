'use strict';
// Small building blocks shared by the pages.
const ICONS={
 in:'M12 19V5M5 12l7-7 7 7',out:'M12 5v14M5 12l7 7 7-7',wallet:'M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 7l12-4v4M17 13h.01',
 invest:'M3 17l6-6 4 4 8-8M15 7h6v6',coins:'M12 7a8 3 0 1 0 0 .01M4 7v5c0 1.7 3.6 3 8 3s8-1.3 8-3V7M4 12v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5',
 loan:'M3 8h18v10H3zM3 12h18M7 16h3M16 5l-4-2-4 2',ledger:'M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3',
 ok:'M20 6 9 17l-5-5',action:'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',warning:'M12 9v4M12 17h.01M10.3 3.9 2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0',info:'M12 11v5M12 8h.01M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z'
};
const icon=name=>'<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="'+ICONS[name]+'"/></svg>';
// An empty state with an icon, a short explanation and optional buttons.
const emptyState=(name,title,text,buttons='')=>'<div class="empty"><span class="chip">'+icon(name)+'</span><h3>'+title+'</h3><p>'+text+'</p>'+(buttons?'<div class="actions">'+buttons+'</div>':'')+'</div>';
const rowList=items=>'<ul class="rows">'+items.join('')+'</ul>';
// Opens a list row. The key lets search and notifications jump to it.
const rowStart=(key,rowId)=>'<li class="row" tabindex="-1" data-rec="'+esc(key+':'+rowId)+'">';
// Gain or loss in words, sign, arrow and colour, so it never depends on colour alone.
function gainText(gain,cost,currency){
 const rate=cost?' ('+(100*Math.abs(gain)/cost).toFixed(1)+'%)':'';
 return gain===0?'<span class="muted">No gain or loss</span>':'<span class="'+(gain<0?'negative':'positive')+'">'+(gain<0?'▼ Loss ':'▲ Gain ')+fmt(Math.abs(gain),currency)+rate+'</span>';
}
