'use strict';
const A=require('node:assert/strict'),{Match}=require('./rules/match'),H=require('./host-choice'),AI=require('./match-ai');
function fixture({opponentCards=4,strong=false,actor=0}={}){
 const cards=['P01-033','P02-056','P01-012','P01-011',...Array(36).fill('P01-001')],m=new Match({id:'disruption-'+actor,seed:7,decks:[cards,cards]}),k=m._kernel;
 for(const c of Object.values(k.state.cards))k._atomic(()=>k._move(c.id,c.owner,'deck',k._context(c.id,c.owner)));
 const put=(no,z,p=actor)=>{const id=k.zone(p,'deck').find(id=>k.card(id).cardNo==='HV-'+no);A(id);k._atomic(()=>k._move(id,p,z,k._context(id,p)));return id;};
 for(const p of [0,1]){put('P01-001','sets',p);put('P01-001','sets',p);}const source=put('P01-033','hand');put('P02-056','hand');put(strong?'P01-011':'P01-012','hand');put('P01-001','hand');put('P01-001','hand');put('P01-001','receive');put('P01-001','attack');for(let i=0;i<opponentCards;i++)put('P01-001','hand',1-actor);
 Object.assign(m._m,{pending:null,continuation:null,phase:'rally',actor,turnNo:1,rally:1,server:1-actor,pc:'toss',notices:[],roleTotals:[{},{}]});k.state.stage='rally';k.state.turn={id:1,player:actor,phase:'toss',step:'free'};k.state.ball={kind:'serve',offense:2,owner:1-actor};m._pump();m.command({kind:'answer',answer:H.makeAnswer(m.request(actor),source)});return {m,source,options:{id:'disruption-'+actor,seed:7,decks:[cards,cards]}};
}
module.exports={fixture};
if(require.main===module){
for(const actor of [0,1]){
 const {m}=fixture({actor}),r=m.request(actor),before=JSON.stringify(m.snapshot()),epoch=m.epoch;A.equal(r.kind,'activate_payment');const a=AI.answer(m,r,{level:'hard'});A.equal(a.value,true,'boost breaks defense and paid discard is evaluated through opponent response');A.equal(JSON.stringify(m.snapshot()),before);A.equal(m.epoch,epoch);m.command({kind:'answer',answer:a});let metOpponent=false,parameter=false;for(let n=0;n<20;n++){const q=m.request(0)||m.request(1);if(!q||m._kernel.state.turn.player!==actor)break;if(q.kind==='parameter'){parameter=true;A.equal(AI.answer(m,q,{level:'hard'}).value,'toss','choose the actual current parameter instead of first option');}if(q.actor!==actor){metOpponent=true;A.equal(q.kind,'move_cards');}m.command({kind:'answer',answer:AI.answer(m,q,{level:'hard'})});}A(parameter&&metOpponent);A.equal(m._kernel.zone(1-actor,'hand').length,3);
 const {m:hold}=fixture({actor,opponentCards:3,strong:true});A.equal(AI.answer(hold,hold.request(actor),{level:'hard'}).value,false,'no discard and an already threatening attack preserve resources');
}
{
 const {m}=fixture(),k=m._kernel,base={rally:m._m.rally},before=AI.planningValue(m,0,base),copy=AI.clone(m);for(let s=copy._kernel.state;s;s=s.match?.continuation?.baseline){const id=s.zones['1.hand'].pop();s.zones['1.deck'].push(id);s.cards[id].zone='1.deck';}A(AI.planningValue(copy,0,base)>before,'public opponent hand reduction has strategic value');
}
{
 const {m}=fixture(),other=AI.clone(m);for(let state=other._kernel.state;state;state=state.match?.continuation?.baseline){const hand=state.zones['1.hand'],deck=state.zones['1.deck'],a=hand[0],b=deck[0];hand[0]=b;deck[0]=a;state.cards[a].zone='1.deck';state.cards[b].zone='1.hand';}
 for(const level of ['easy','normal','hard'])A.deepEqual(AI.answer(other,other.request(0),{level}),AI.answer(m,m.request(0),{level}),'disruption decisions do not peek at real opponent hand: '+level);
}
console.log('Evidence AI: both seats, paid disruption continues through opponent discard, useful toss selection, hold when pointless, public hand value and non-mutation passed');

}
