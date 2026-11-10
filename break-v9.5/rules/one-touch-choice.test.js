'use strict';
const A=require('node:assert/strict'),F=require('./frequent-node-tests'),catalog=require('./data/cards.json'),{Match}=require('./match'),{LocalSession}=require('./local-session'),H=require('../host-choice');
const cards=['P01-060','P02-049','P03-006','P03-036','P04-041'];
function fixture({actor=0,side=false,code='P01-060',offense=8}={}){
 const deck=[code,'P04-035','P04-093',...Array(37).fill('D01-009')],options={id:'touch-choice-'+actor+'-'+side,seed:7,decks:[deck,deck],mode:'strict',wantsAck:[true,true]},m=new Match(options),k=m._kernel;
 const move=(id,p,z)=>k._atomic(()=>k._move(id,p,z,k._context(id,p)));
 for(const c of Object.values(k.state.cards))move(c.id,c.owner,'deck');
 const put=(no,z,p=actor)=>{const id=k.zone(p,'deck').find(id=>k.card(id).cardNo==='HV-'+no);A(id,no);move(id,p,z);return id;};
 for(const p of [0,1]){put('D01-009','sets',p);put('D01-009','sets',p);put('D01-009','hand',p);}
 const source=put(code,'hand'),center=side?put('P04-035','hand'):source;put('P04-093','hand');
 Object.assign(m._m,{pending:null,continuation:null,phase:'rally',actor,turnNo:3,rally:1,server:1-actor,pc:'block',notices:[],roleTotals:[{},{}]});k.state.stage='rally';k.state.turn={id:3,player:actor,phase:'block',step:'free'};k.state.ball={kind:'attack',offense,owner:1-actor};m._pump();
 return {m,options,source,center,actor,side,block:{cards:side?[center,source]:[source],center}};
}
module.exports={fixture,cards};
if(require.main===module){
 let cases=0;
 for(const code of cards)for(const actor of [0,1])for(const side of [false,true])for(const offense of [3,4,8])for(const accept of [false,true]){
  const k=F.game(catalog);k.state.turn={id:1,player:actor,phase:'block',step:'free'};k.state.ball={kind:'attack',offense,owner:1-actor};if(side)k.addCard('HV-P04-035',actor,'block');const id=k.addCard('HV-'+code,actor,'hand');let asked=0;
  k.choose=r=>{if(r.kind==='optional'){asked++;A.equal(r.player,actor);A.match(r.effectDescription,/One Touch（2）/);return accept;}return F.choose(r);};
  const before=k.snapshot();k.enter(id,'block',{side});const after=k.snapshot();A.equal(asked,offense>=4?1:0);A.equal(k.state.ball.offense,offense-(accept&&offense>=4?2:0));A.equal(k.state.turn.phase,accept&&offense>=4?'draw':'block');
  k.restore(before);k.enter(id,'block',{side});A.deepEqual(k.snapshot(),after,'choice is deterministic after restoring the entry boundary');cases++;
 }
 for(const code of cards){const k=F.game(catalog);k.state.turn.phase='block';k.state.ball={kind:'attack',offense:8,owner:1};const id=k.addCard('HV-'+code,0,'hand');k.resolveProgram({kind:'invalidate_skill',actor:'self',selector:{keyword_families:['one_touch']},duration:'this_turn'},0,id);let asks=0;k.choose=r=>{asks++;return F.choose(r);};k.enter(id,'block');A.equal(asks,0,'disabled One Touch never asks');A.equal(k.state.ball.offense,8);A.equal(k.state.turn.phase,'block');}
 for(const actor of [0,1])for(const side of [false,true])for(const accept of [false,true]){
  const f=fixture({actor,side}),{m,source}=f,s=new LocalSession(f.options,actor);s.match.restore(m.snapshot());
  s.command({kind:'answer',answer:H.makeAnswer(s.match.request(actor),f.block)});const r=s.match.request(actor);A.equal(r.kind,'optional');A.match(r.context.effectDescription,/One Touch（2）/);A.equal(s.match._kernel.state.ball.offense,8,'no reduction before consent');
  const old=H.makeAnswer(r,accept),saved=s.match.snapshot();s.command({kind:'answer',answer:old});A.equal(s.match._kernel.state.ball.offense,accept?6:8);A.equal(s.match.request(actor).kind,accept?'ack':'event');A.equal(s.match._kernel.state.turn.phase,accept?'draw':'block');
  if(side)A.equal(s.match._kernel.card(source).zone,actor+'.'+(accept?'drop':'side:0'),'declining preserves side blockers for the normal block');
  A(s.undo());A.equal(s.match.request(actor).kind,'optional');A.equal(s.match._kernel.state.ball.offense,8);A.throws(()=>s.command({kind:'answer',answer:old}),/STALE|Stale|stale|epoch/i);s.match.restore(saved);A.equal(s.match.request(actor).kind,'optional');
 }
 {const k=F.game(catalog);k.state.turn.phase='block';k.state.ball={kind:'attack',offense:8,owner:1};const a=k.addCard('HV-P01-060',0,'hand'),b=k.addCard('HV-P03-036',0,'hand');let asks=0;k.choose=r=>r.kind==='optional'?++asks===2:F.choose(r);k.enterBlock([a,b],a);A.equal(asks,2,'can decline the first character and accept another');A.equal(k.state.ball.offense,6);A.equal(k.state.turn.phase,'draw');}
 console.log('One Touch choice: '+cases+' card/seat/position/threshold/accept-decline cases, 5 invalidations, 8 real Match/Undo/stale-answer cases and multiple blockers passed');
}
