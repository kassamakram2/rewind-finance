'use strict';
// Runs in <head>, before anything is drawn, so the wrong theme never flashes.
// The choice (light, dark or system) is a display setting under its own key; it is never part of the financial data or backups.
const Theme=(()=>{
 const STORE='finregret-tracker-v2-theme', CHOICES=['light','dark','system'], root=document.documentElement;
 const os=window.matchMedia('(prefers-color-scheme: dark)');
 const read=()=>{try{const v=localStorage.getItem(STORE);return CHOICES.includes(v)?v:'system'}catch{return 'system'}};
 let choice=read(), painted=()=>{};
 function apply(){root.dataset.theme=choice==='system'?(os.matches?'dark':'light'):choice;painted(choice)}
 // Returns false if the browser refused to remember the choice. It still applies until the app is closed.
 function set(next){
  if(!CHOICES.includes(next))return false;
  choice=next;apply();
  try{localStorage.setItem(STORE,next);return true}catch{return false}
 }
 os.addEventListener('change',()=>{if(choice==='system')apply()});
 // Another open tab changed the setting.
 window.addEventListener('storage',e=>{if(e.key===STORE||e.key===null){choice=read();apply()}});
 apply();
 return {set,onPaint(f){painted=f;apply()},get choice(){return choice}};
})();
