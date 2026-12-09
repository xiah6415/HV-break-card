'use strict';
const assert=require('node:assert/strict');
const {Match}=require('./match');
const {TableSession}=require('./table-session');
const {RoomAuthority}=require('./room-authority');
const H=require('../host-choice');
const runtime=require('./runtime-data.json');

// P01-087 taxes each non-draw addition on the opponent's next turn. PR-029
// retrieves two cards, so the generated discard remains a real choice.
function scenario(){
 const decks=[['PR-029','P01-002','P01-006',...Array(37).fill('D01-009')],['P01-087','P01-033',...Array(38).fill('D01-009')]];
 const options={id:'loss-during-p01-087',seed:7,decks,wantsAck:[true,false]};
 const match=new Match(options),k=match._kernel;
 function put(player,code,zone){
  const id=Object.values(k.state.cards).find(c=>c.owner===player&&c.cardNo==='HV-'+code&&c.zone.endsWith('.deck'))?.id;
  assert(id,code+' available');k._atomic(()=>k._move(id,player,zone,k._context(id,player)));return id;
 }
 for(const player of [0,1])for(let i=0;i<2;i++)put(player,'D01-009','sets');
 const event=put(1,'P01-087','event'),retrieval=put(0,'PR-029','hand');
 put(1,'P01-033','serve');put(0,'P01-002','drop');put(0,'P01-006','drop');
 Object.assign(match._m,{phase:'rally',actor:1,turnNo:1,rally:1,server:1,pc:'turnEnd',pending:null,continuation:null,roleTotals:[{},{}]});
 Object.assign(k.state,{stage:'rally',ball:{kind:'serve',offense:1,owner:1}});
 k.state.turn={id:1,player:1,phase:'serve',step:'free'};
 const watch=runtime.catalog.cards.find(c=>c.card_no==='HV-P01-087').profiles[0].program.steps[0].then.steps[2];
 k._atomic(()=>k._registerWatch(watch,k._context(event,1)));
 k.endTurn();k.beginTurn(0,'draw');
 Object.assign(match._m,{actor:0,turnNo:2,pc:'drawEvent'});match._pump();
 return {match,k,options,retrieval};
}
function advanceToDiscard(match,retrieval,stop){
 for(let i=0;i<15;i++){
  const r=match.request(0)||match.request(1);assert(r,'expected decision');
  if(r.kind===stop){if(stop!=='move_cards'||r.context.destination==='owner.drop')return r;}
  let value;
  if(r.kind==='event')value=retrieval;
  else if(r.input.type==='number')value=Math.max(...r.options.map(o=>o.value));
  else if(r.input.type==='cards')value=r.options.slice(0,r.input.min).map(o=>o.value);
  else value=r.options[0].value;
  match.dispatch(H.makeAnswer(r,value));
 }
 throw Error('P01-087 discard was not reached');
}
function lossCommand(r){return {kind:'loss',matchId:r.matchId,requestId:r.requestId,epoch:r.epoch,actor:r.actor};}
function checkCleared(match,before,request){
 const after=match.snapshot();
 assert.equal(after.match.rally,before.match.rally+1);
 assert.equal(after.match.server,1-request.actor);
 assert.equal(after.zones[request.actor+'.sets'].length,before.zones[request.actor+'.sets'].length-1);
 assert.equal(after.zones[request.actor+'.hand'].length,7,'refill to six, then add the Set card');
 assert.deepEqual(after.effects,[],'all next-turn watchers end on Loss');
 assert.deepEqual(after.queue,[],'the generated discard cannot spill into the next rally');
 assert.equal(after.match.continuation?.answers.length,0,'only the new serve request may be suspended');
 assert.notEqual((match.request(0)||match.request(1))?.kind,'move_cards');
}
for(const stop of ['move_count','move_cards']){
 const {match,retrieval}=scenario(),r=advanceToDiscard(match,retrieval,stop),before=match.snapshot();
 assert(r.canLoss);assert(before.effects.some(e=>e.event==='hand_added'));
 match.command(lossCommand(r));checkCleared(match,before,r);
 assert.throws(()=>match.dispatch(H.makeAnswer(r,r.options[0].value)),/STALE/);
}
{
 const {match,options,retrieval}=scenario(),session=new TableSession(options);
 session.match=session.local.match=match;session.saveBase=match.snapshot();
 const r=advanceToDiscard(match,retrieval,'move_cards'),before=match.snapshot();
 session.local.command(lossCommand(r));checkCleared(match,before,r);
 const restored=TableSession.fromCheckpoint(session.checkpoint());
 assert.deepEqual(restored.match.snapshot().zones,match.snapshot().zones,'solo restore cannot revive the discard');
 assert.deepEqual(restored.match.snapshot().effects,[]);
}
{
 const {match,options,retrieval}=scenario(),room=new RoomAuthority({...options,players:['affected','source']});
 room.match=match;
 const r=advanceToDiscard(match,retrieval,'move_cards'),before=match.snapshot();
 const receipt=room.apply('affected','loss-1',lossCommand(r));
 assert.equal(receipt.ok,true,receipt.error);checkCleared(match,before,r);
 const resumed=new RoomAuthority({players:['affected','source'],checkpoint:room.checkpoint()});
 assert.deepEqual(resumed.match.snapshot().effects,[],'room reconnect cannot revive the discard');
 assert.equal(resumed.match.snapshot().zones['0.hand'].length,7);
}
console.log('P01-087 Loss during retrieval, solo restore and room reconnect: passed');
