/* Fast state checkpoints for the match layer. core.js stays byte-identical: its
   hash is part of the rules fingerprint that saves and open rooms depend on. */
'use strict';
// State checkpoints. Same result as clone(), but printed card data and finished
// log entries are frozen on first copy and then shared between checkpoints.
// Only copies made here are frozen; the caller's own objects never are.
const frozen = new WeakSet();
function dup(v, freeze) {
  if (v===null || typeof v!=='object') {
    if (typeof v==='number') return Number.isFinite(v) ? v+0 : null; // JSON: NaN -> null, -0 -> 0
    return typeof v==='function' || typeof v==='symbol' ? undefined : v;
  }
  let out;
  if (Array.isArray(v)) { out=[]; for (let i=0;i<v.length;i++) { const x=dup(v[i],freeze); out.push(x===undefined?null:x); } }
  else { out={}; for (const key of Object.keys(v)) { const x=dup(v[key],freeze); if (x!==undefined) out[key]=x; } }
  if (freeze) { Object.freeze(out); frozen.add(out); }
  return out;
}
const share = v => v!==null && typeof v==='object' && frozen.has(v) ? v : dup(v,true);
const cloneLog = log => { if(!Array.isArray(log))return dup(log);const out=[];for(let i=0;i<log.length;i++){const x=share(log[i]);out.push(x===undefined?null:x);}return out; };
function cloneFields(source, special) {
  const out={};
  for (const key of Object.keys(source)) { const v=source[key],x=Object.hasOwn(special,key)&&v!==null&&typeof v==='object'?special[key](v):dup(v);if(x!==undefined)out[key]=x; }
  return out;
}
const CARD={printed:share}, cloneCard=c=>c!==null&&typeof c==='object'?cloneFields(c,CARD):dup(c);
const cloneCards=cards=>{const out={};for(const id of Object.keys(cards)){const c=cloneCard(cards[id]);if(c!==undefined)out[id]=c;}return out;};
const stateFields=baseline=>{const continuation={baseline},match={history:cloneLog,notices:cloneLog,continuation:c=>cloneFields(c,continuation)};
  return {cards:cloneCards,events:cloneLog,publicLog:cloneLog,decisions:cloneLog,match:m=>cloneFields(m,match)};};
// The step baseline inside a continuation is never edited by the match layer, so
// internal checkpoints share it. Pass deep=true before editing a baseline.
const SHARED_BASELINE=stateFields(b=>b), DEEP_BASELINE=stateFields(b=>cloneFields(b,DEEP_BASELINE));
const cloneState = (state,deep=false) => cloneFields(state,deep?DEEP_BASELINE:SHARED_BASELINE);
module.exports={cloneState,cloneLog};
