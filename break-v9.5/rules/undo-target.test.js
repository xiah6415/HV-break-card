'use strict';
const A=require('node:assert/strict'),H=require('../host-choice');
const {operationStart}=require('./undo-target'),{LocalSession}=require('./local-session');
const h=[{kind:'setter',origin:'game',actor:0},{kind:'activate_payment',origin:'kernel',actor:0},{kind:'guts',origin:'kernel',actor:0},{kind:'target',origin:'kernel',actor:0},{kind:'event',origin:'game',actor:0},{kind:'mode',origin:'kernel',actor:0}];
A.equal(operationStart(h,0,3),0,'all setter skill questions return to the card in hand');
A.equal(operationStart(h,0,5),4,'a later event is a separate operation');
A.equal(operationStart([{kind:'event',origin:'game',actor:1},{kind:'discard',origin:'kernel',actor:0},{kind:'target',origin:'kernel',actor:0}],0,2),1,'opponent effects cannot undo their play');

const deck=['D03-011',...Array(39).fill('D01-009')];
function fixture(){
 const s=new LocalSession({id:'group-undo',seed:7,decks:[deck,deck],mode:'numeric'}),m=s.match,k=m._kernel;
 const id=Object.values(k.state.cards).find(c=>c.owner===0&&c.cardNo==='HV-D03-011').id;
 k._atomic(()=>k._move(id,0,'hand',k._context(id,0)));
 for(const c of Object.values(k.state.cards).filter(c=>c.owner===0&&c.id!==id).slice(0,2))k._atomic(()=>k._move(c.id,0,'receive',k._context(c.id,0)));
 k.state.stage='rally';k.state.turn={id:1,player:0,phase:'receive',step:'free'};k.state.ball={kind:'serve',offense:2,owner:1};
 Object.assign(m._m,{pending:null,continuation:null,phase:'rally',actor:0,turnNo:1,rally:1,pc:'receive'});m._pump();return {s,m,id};
}
const {s,m,id}=fixture(),before=m.snapshot();
function answer(value){const r=m.request(0);s.command({kind:'answer',answer:H.makeAnswer(r,value)});}
answer(id);A.equal(m.request(0).kind,'activate_payment');answer(true);A.equal(m.request(0).kind,'guts');
answer(m.request(0).options.map(o=>o.value));A.equal(m._m.history.length,3);
A.equal(s.status().target,0,'Undo targets the entry decision after payment and Guts');
A(s.undo());A.equal(m.request(0).kind,'receiver');A(m.view(0).players[0].hand.some(c=>c.id===id));
A.deepEqual(m.snapshot().cards,before.cards);A.deepEqual(m.snapshot().rng,before.rng);
console.log('Grouped Undo: role entry and all nested choices, independent event, opponent effect, exact hand and RNG passed');
