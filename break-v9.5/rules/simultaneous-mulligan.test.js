'use strict';
const assert=require('node:assert/strict');
const {RoomAuthority}=require('./room-authority');
const {OnlineSession}=require('./online-session');
const H=require('../host-choice');
const Replay=require('./replay');
const deck=Array(40).fill('D01-009');
let serial=0;
const send=(room,actor,value)=>{const request=JSON.parse(room.views(1,serial)[room.players[actor]]).view.request;assert(request);const receipt=room.apply(room.players[actor],'answer-'+(++serial),{kind:'answer',answer:H.makeAnswer(request,value)});assert(receipt.ok,receipt.error);return request;};
function start(){
 const room=new RoomAuthority({id:'parallel-opening',players:['p0','p1'],decks:[deck,deck],seed:9,openingCoin:true});
 while((room.match.request(0)||room.match.request(1))?.kind!=='mulligan'){
  const r=room.match.request(0)||room.match.request(1);send(room,r.actor,H.aiValue(r));
 }
 return room;
}
for(const receiverFirst of [true,false]){
 let room=start();const server=room.match._m.server,receiver=1-server;
 const initial=room.views(1,serial),serverView=JSON.parse(initial[room.players[server]]),receiverView=JSON.parse(initial[room.players[receiver]]);
 assert.equal(serverView.view.request.kind,'mulligan');assert.equal(receiverView.view.request.kind,'mulligan');
 for(const actor of [server,receiver]){const session=new OnlineSession({pending:null});session.start();session.handle(JSON.parse(initial[room.players[actor]]));assert.equal(session.request()?.kind,'mulligan','both online seats receive the choice');session.stop();}
 assert.equal(serverView.view.players[server].hand.length,6);assert.equal(receiverView.view.players[receiver].hand.length,6);
 assert.equal(serverView.view.players[receiver].hand.count,6);assert.equal(receiverView.view.players[server].hand.count,6);
 const first=receiverFirst?receiver:server,second=1-first;
 const firstRequest=JSON.parse(initial[room.players[first]]).view.request,firstValue=[firstRequest.options[0].value];
 send(room,first,firstValue);
 assert.equal(room.match._m.phase,'setup');assert.equal(room.match._m.rally,0,'no serve before both submit');
 assert.equal(JSON.parse(room.views(1,serial)[room.players[first]]).view.request,null,'submitted player waits');
 if(receiverFirst){
  const oldRequest=JSON.parse(initial[room.players[receiver]]).view.request;
  room=new RoomAuthority({players:room.players,checkpoint:room.checkpoint(),log:room.log});
  assert.deepEqual(room.openingPrecommit,{actor:receiver,value:firstValue});
  assert.equal(room.apply(room.players[receiver],'stale-'+(++serial),{kind:'answer',answer:H.makeAnswer(oldRequest,[])}).ok,false);
 }
 const secondRequest=JSON.parse(room.views(1,serial)[room.players[second]]).view.request;
 send(room,second,[secondRequest.options[0].value]);
 assert.equal(room.match._m.phase,'rally');assert.equal(room.match._m.rally,1);
 for(let p=0;p<2;p++){assert.equal(room.match._kernel.zone(p,'hand').length,6);assert.equal(room.match._kernel.zone(p,'sets').length,2);}
 const mulligans=room.match._m.history.filter(e=>e.kind==='mulligan');assert.deepEqual(mulligans.map(e=>e.actor),[server,receiver],'replay order follows rules');
 assert.equal(room.openingPrecommit,null);
 const request=room.match.request(server);assert.equal(request.kind,'serve');
 room.apply(room.players[server],'surrender-'+(++serial),{kind:'surrender',actor:server,matchId:request.matchId,epoch:request.epoch});
 const replay=room.publicReplay();assert.equal(Replay.parse(JSON.stringify(replay)).options.simultaneousMulligan,true);
}
{
 const room=start(),server=room.match._m.server,receiver=1-server;
 const early=JSON.parse(room.views(1,serial)[room.players[receiver]]).view.request;
 send(room,server,[]);
 const receipt=room.apply(room.players[receiver],'late-opening-'+(++serial),{kind:'answer',answer:H.makeAnswer(early,[early.options[0].value])});
 assert(receipt.ok,receipt.error);assert.equal(room.match._m.phase,'rally','simultaneous network answers remain valid in either arrival order');
}
{
 const room=start(),server=room.match._m.server,receiver=1-server;
 send(room,receiver,[]);send(room,server,[]);
 const undo={kind:'undoRequest',actor:receiver,matchId:room.match._m.id,epoch:room.match.epoch,decisionIndex:room.match._m.decisionIndex};
 assert(room.apply(room.players[receiver],'opening-undo-'+(++serial),undo).ok);
 const undoId=room.undoPending.id;
 assert(room.apply(room.players[server],'opening-approve-'+(++serial),{kind:'undoReply',actor:server,matchId:room.match._m.id,epoch:room.match.epoch,undoId,approve:true}).ok);
 assert.equal(room.match.request(receiver).kind,'mulligan');assert.equal(room.openingPrecommit,null);
}
console.log('Simultaneous multiplayer mulligan: either submit order, hidden hands, reconnect, stale answer, replay passed');
