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
 for(let i=0;i<3;i++)put(0,'D01-009','hand');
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
function afterRequiredChoices(match){
 for(let i=0;i<10;i++){
  const r=match.request(0)||match.request(1);assert(r,'expected a choice after the negative effect');
  if(r.canLoss)return r;
  if(r.kind==='trigger_order'){assert.equal(r.actor,1);match.dispatch(H.makeAnswer(r,r.options[0].value));continue;}
  assert.equal(r.source?.cardNo,'HV-P01-087','only the opponent effect blocks Loss here: '+r.kind+' actor '+r.actor);
  assert.equal(r.kind,'move_cards');assert.equal(r.context.destination,'owner.drop');
  assert.equal(r.actor,0);assert.equal(r.canManual,false);
  match.dispatch(H.makeAnswer(r,[r.options[0].value]));
 }
 throw Error('The opponent effect did not finish');
}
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
{
 const {match,retrieval}=scenario(),r=advanceToDiscard(match,retrieval,'move_count'),before=match.snapshot();
 assert(r.canLoss,'the player may still Loss during their own retrieval');
 match.command(lossCommand(r));checkCleared(match,before,r);
}
{
 const {match,retrieval}=scenario(),r=advanceToDiscard(match,retrieval,'move_cards'),before=match.snapshot();
 assert.equal(r.canLoss,false,'the opponent discard must be resolved first');
 assert.equal(r.source.cardNo,'HV-P01-087');
 assert.throws(()=>match.command(lossCommand(r)),/INVALID_OR_STALE/);
 assert.deepEqual(match.snapshot(),before,'a rejected Loss cannot change the hand or effect');
 const next=afterRequiredChoices(match),ready=match.snapshot();assert(next.canLoss);
 match.command(lossCommand(next));checkCleared(match,ready,next);
}
{
 const {match,retrieval}=scenario(),first=advanceToDiscard(match,retrieval,'move_cards');
 match.dispatch(H.makeAnswer(first,[first.options[0].value]));
 let second=match.request(0)||match.request(1);
 if(second.kind==='trigger_order'){match.dispatch(H.makeAnswer(second,second.options[0].value));second=match.request(0)||match.request(1);}
 assert.equal(second.kind,'move_cards');assert.equal(second.canLoss,false);
 const old=match.snapshot();old.match.pending.canLoss=true;
 const previous=old.match.continuation.answers.find(a=>{const s=JSON.parse(a.signature);return s.kind==='move_cards'&&s.source?.cardNo==='HV-P01-087';});
 assert(previous,'the pending skill has an earlier resolved discard');
 const legacy=JSON.parse(previous.signature);legacy.canLoss=true;previous.signature=JSON.stringify(legacy);
 match.restore(old);second=match.request(0);
 assert.equal(second.canLoss,false,'a restored old prompt also hides Loss');
 assert.throws(()=>match.command(lossCommand(second)),/INVALID_OR_STALE/);
 match.dispatch(H.makeAnswer(second,[second.options[0].value]));
 assert((match.request(0)||match.request(1)),'earlier answer signatures replay after the gate changes');
}
{
 const {match,options,retrieval}=scenario(),session=new TableSession(options);
 session.match=session.local.match=match;session.saveBase=match.snapshot();
 const blocked=advanceToDiscard(match,retrieval,'move_cards');assert.equal(blocked.canLoss,false);
 const r=afterRequiredChoices(match),before=match.snapshot();
 session.local.command(lossCommand(r));checkCleared(match,before,r);
 const restored=TableSession.fromCheckpoint(session.checkpoint());
 assert.deepEqual(restored.match.snapshot().zones,match.snapshot().zones,'solo restore cannot revive the discard');
 assert.deepEqual(restored.match.snapshot().effects,[]);
}
{
 const {match,options,retrieval}=scenario(),room=new RoomAuthority({...options,players:['affected','source']});
 room.match=match;
 const blocked=advanceToDiscard(match,retrieval,'move_cards'),before=match.snapshot();
 const rejected=room.apply('affected','loss-blocked',lossCommand(blocked));
 assert.equal(rejected.ok,false);assert.deepEqual(match.snapshot(),before);
 const r=afterRequiredChoices(match),ready=match.snapshot();
 const receipt=room.apply('affected','loss-1',lossCommand(r));
 assert.equal(receipt.ok,true,receipt.error);checkCleared(match,ready,r);
 const resumed=new RoomAuthority({players:['affected','source'],checkpoint:room.checkpoint()});
 assert.deepEqual(resumed.match.snapshot().effects,[],'room reconnect cannot revive the discard');
 assert.equal(resumed.match.snapshot().zones['0.hand'].length,7);
}
console.log('P01-087 opponent discard blocks Loss until resolved; solo restore and room reconnect: passed');
