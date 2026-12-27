/* Ersetzt den Claude-Speicher: Stand liegt auf dem Gerät und wird per Bluetooth abgeglichen.
   Jeder Eintrag trägt eine Versionsnummer; beim Verbinden gewinnt je Eintrag die neuere. */
{
window.NATIVE=true; window.BT='sucht';
const post=(cmd,value)=>{try{webkit.messageHandlers.dart.postMessage({cmd,value});}catch{}};
let S={},me='',subs=[],peerFn=null,mine={},other=null,up=false;
try{S=JSON.parse(localStorage.getItem('dart.store'))||{};me=localStorage.getItem('dart.me')||'';}catch{}
if(!me){me=Math.random().toString(36).slice(2,10);try{localStorage.setItem('dart.me',me);}catch{}}
let clock=Object.values(S).reduce((m,e)=>Math.max(m,e.r|0),0);
const keep=()=>{try{localStorage.setItem('dart.store',JSON.stringify(S));}catch{}};
const revs=()=>Object.fromEntries(Object.entries(S).map(([k,e])=>[k,[e.r,e.b]]));
const send=o=>{if(up)post('send',JSON.stringify(o));};
const fire=()=>{for(const f of[...subs])f();};
const firePeers=()=>{if(peerFn)peerFn({peers:other?[{peer:'andere',sameTab:false,presence:other}]:[]});};
const prune=()=>{const g=S['dart/setup'];if(!g)return;const p=`games/${g.d.id}/`;for(const k of Object.keys(S))if(k.startsWith('games/')&&!k.startsWith(p))delete S[k];};
const newer=(a,b)=>!b||a.r>b.r||a.r===b.r&&a.b>b.b;
function merge(list){
  let hit=false;
  for(const k of Object.keys(list)){const e=list[k];if(!e||typeof e.r!=='number'||!e.d||typeof e.d!=='object')continue;clock=Math.max(clock,e.r);if(newer(e,S[k])){S[k]={r:e.r,b:String(e.b),d:e.d};hit=true;}}
  if(hit){prune();keep();fire();}
}
const snap=k=>({id:k.split('/').pop(),exists:!!S[k],data:()=>S[k]&&S[k].d,metadata:{fromCache:false,hasPendingWrites:false}});
const listen=(make,next)=>{const f=()=>next(make());subs.push(f);queueMicrotask(()=>subs.includes(f)&&f());return()=>{subs=subs.filter(x=>x!==f);};};
const all=c=>({docs:Object.keys(S).filter(k=>k.startsWith(c+'/')).sort().map(snap)});
const db={
  doc:k=>({set:async d=>{const e={r:++clock,b:me,d:JSON.parse(JSON.stringify(d))};S[k]=e;if(k==='dart/setup')prune();keep();send({t:'set',s:{[k]:e}});fire();},
    delete:async()=>{},onSnapshot:next=>listen(()=>snap(k),next)}),
  collection:c=>({get:async()=>all(c),onSnapshot:next=>listen(()=>all(c),next)})
};
const room={presence:async v=>{const r=mine.role;mine={...mine,...v};if(mine.role!==r)post('role',mine.role||'');send({t:'pres',v:mine});},onPeers:f=>{peerFn=f;firePeers();}};
window.claude={use:async n=>n==='db'?db:n==='room'?room:null};
window.__native=(kind,text)=>{
  if(kind==='status'){
    window.BT=text;const was=up;up=text==='verbunden';
    if(up){send({t:'hi',v:mine,r:revs()});}
    else if(was)other=null;
    firePeers();return;
  }
  let m;try{m=JSON.parse(text);}catch{return;}
  if(m.t==='set')merge(m.s||{});
  else if(m.t==='pres'){other=m.v||{};firePeers();}
  else if(m.t==='hi'||m.t==='ask'){other=m.v||{};const r=m.r||{},s={};for(const k of Object.keys(S)){const o=r[k];if(newer(S[k],o&&{r:o[0],b:o[1]}))s[k]=S[k];}
    if(Object.keys(s).length)send({t:'set',s});
    if(m.t==='hi')send({t:'ask',v:mine,r:revs()});   // auch wenn das eigene „hi“ zu früh kam und verloren ging
    firePeers();}
};
}
