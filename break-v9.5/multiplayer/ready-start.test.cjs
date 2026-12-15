'use strict';
const A=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../firebase-room-client.js'),'utf8');
const code=source.slice(source.indexOf('export class FirebaseRooms')).replace('export class FirebaseRooms','class FirebaseRooms')+'\nglobalThis.FirebaseRooms=FirebaseRooms;';
let created=0;
const box={crypto:{getRandomValues:a=>(a[0]=7,a)},BreakMatchPilot:{RoomAuthority:class{constructor(){created++;this.match={_m:{phase:'rally'}};this.log={};this.undoPending=null;}expireUndo(){return false;}aiCommand(){return null;}}},setTimeout,clearTimeout,queueMicrotask,console};
vm.runInNewContext(code,box);const Client=box.FirebaseRooms;
const c=Object.create(Client.prototype),writes=[];
Object.assign(c,{room:'READY001',user:{uid:'host'},online:true,spectating:false,active:{gen:1},meta:{p0:'host',p1:'guest',status:'waiting',mode:'strict',startReady:{}},settings:{host:{deckJSON:'[]',ready:true},guest:{deckJSON:'[]',ready:true}},roomOnline:{host:{c1:{}},guest:{c2:{}}},commands:{},D:{set:async(path,value)=>writes.push([path,value]),get:async path=>({val:()=>path.endsWith('/meta')?c.meta:c.roomOnline})},ref:x=>x,_current:()=>true,_save:async()=>{},_publishLobby:async()=>{}});
(async()=>{
 await c._drain();A.equal(created,0,'two occupied seats alone cannot start');
 c.meta.startReady.host=true;await c._drain();A.equal(created,0,'one confirmation cannot start');
 c.roomOnline.guest={};await A.rejects(()=>c.confirmStart(),/不在房間/);
 c.roomOnline.guest={c2:{}};await c.confirmStart();A.deepEqual(writes.at(-1),['rooms/READY001/meta/startReady/host',true]);
 c.meta.startReady.guest=true;await c._drain();A.equal(created,1,'both confirmations start once');A(writes.some(([path,value])=>path==='rooms/READY001/meta/status'&&value==='running'));
 await c._drain();A.equal(created,1,'repeated updates cannot restart the match');
 console.log('Ready start: two seated confirmations, presence gate, exact one match and status transition passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
