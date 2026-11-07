'use strict';
const A=require('node:assert/strict'),fs=require('node:fs'),{TableSession}=require('./rules/table-session'),Replay=require('./rules/replay'),Records=require('./match-records');
global.BreakMatchPilot={TableSession,Replay};
(async()=>{
 const load=p=>import('data:text/javascript;base64,'+fs.readFileSync(p).toString('base64'));
 const {PlayerAgreement,accepted,VERSION}=await load('player-agreement.js'),{ResearchMatches}=await load('research-matches.js');A.equal(VERSION,2);A(!accepted({version:1,usage:true,research:true,acceptedAt:123}));
 const user={uid:'private-owner',isAnonymous:false,providerData:[{providerId:'google.com'}]},values=new Map(),writes=[],snap=v=>({val:()=>v??null,exists:()=>v!=null&&(typeof v!=='object'||Object.keys(v).length>0)});let failIndex=false;
 const D={ref:(_,p='')=>p,serverTimestamp:()=>123,
  get:async p=>snap(values.get(p)??Object.fromEntries([...values].filter(([k])=>k.startsWith(p+'/')).map(([k,v])=>[k.slice(p.length+1),v]))),
  set:async(p,v)=>{if(failIndex&&p.startsWith('publicReplayIndex/')){failIndex=false;throw Error('simulated disconnect');}if(values.has(p)&&/^(publicReplays|publicReplayIndex|researchWriters)\//.test(p))throw Error('immutable');values.set(p,v);writes.push(p);},
  remove:async p=>values.delete(p),update:async(p,obj)=>{if(p){values.set(p,{...values.get(p),...obj});return;}for(const[k,v]of Object.entries(obj))v===null?values.delete(k):values.set(k,v);},
  runTransaction:async(p,fn)=>{const next=fn(values.get(p)??null);if(next===undefined)return{committed:false,snapshot:snap(values.get(p))};next===null?values.delete(p):values.set(p,next);return{committed:true,snapshot:snap(next)};},onValue:()=>()=>{}};
 const services={D,db:{},auth:{currentUser:user}},agreement=new PlayerAgreement(services),records={uid:user.uid};await agreement.accept(user,true,true);agreement.uid=user.uid;agreement.value=await agreement.read(user);
 const s=new TableSession({id:'private-original',seed:7,decks:[Array(40).fill('D01-009'),Array(40).fill('D01-009')],aiLevel:'hard'});s.checkpoint();s.local.command({kind:'surrender',actor:0,matchId:s.match._m.id,epoch:s.match.epoch});
 const local=new Records({getItem:()=>null,setItem(){}}),base=local.save({id:'solo:private-original',kind:'solo',view:s.match.view(0),checkpoint:s.checkpoint(),names:['private-name','opponent'],logs:[]});
 const make=i=>({...base,id:'solo:retention-'+i}),count=prefix=>[...values.keys()].filter(k=>k.startsWith(prefix+'/')).length,r=new ResearchMatches(services,agreement,records);
 for(let i=0;i<35;i++){const record=make(i),slot='s'+String(i%30).padStart(2,'0');values.set('personalMatchIndex/'+user.uid+'/'+slot,{recordId:record.id});await r.submit(record);}
 A.equal(count('personalMatchIndex/'+user.uid),30);A.equal(count('researchHistory/'+user.uid),35);A.equal(count('publicReplays'),35);A.equal(count('publicReplayIndex'),35);
 // New instances and simultaneous tabs reuse the same anonymous ID, even after private rotation.
 const another=new ResearchMatches(services,agreement,records);await Promise.all([another.submit(make(0)),r.submit(make(0))]);A.equal(count('publicReplays'),35);
 const partial=make('partial');values.set('personalMatchIndex/'+user.uid+'/s00',{recordId:partial.id});failIndex=true;await A.rejects(r.submit(partial),/disconnect/);A.equal(count('publicReplays'),36);
 await r.submit(partial);A.equal(count('publicReplays'),36);A.equal(count('publicReplayIndex'),36);
 const concurrent=make('concurrent');values.set('personalMatchIndex/'+user.uid+'/s01',{recordId:concurrent.id});await Promise.all([r.submit(concurrent),another.submit(concurrent)]);A.equal(count('publicReplays'),37);
 // Preserve old 30-slot publications while collecting new data, and remove both on withdrawal.
 const legacy='a'.repeat(32);values.set('researchPublications/'+user.uid+'/s29',{id:legacy,recordId:'solo:legacy'});values.set('researchWriters/'+legacy,{uid:user.uid,slot:'s29',recordId:'solo:legacy'});values.set('publicReplays/'+legacy,'legacy');values.set('publicReplayIndex/'+legacy,{});
 await another.submit(make(3));A(values.has('publicReplays/'+legacy));
 agreement.value={...agreement.value,version:1};await A.rejects(r.submit(make('no-consent')),/研究/);agreement.value={...agreement.value,version:2};
 services.auth.currentUser={uid:'other'};await A.rejects(r.submit(make('switched')),/帳號/);services.auth.currentUser=user;
 await r.withdraw();A.equal(count('publicReplays'),0);A.equal(count('publicReplayIndex'),0);A.equal(count('researchHistory/'+user.uid),0);A.equal(count('researchPublications/'+user.uid),0);A.equal(count('researchWriters'),0);A.equal(count('personalMatchIndex/'+user.uid),30);
 A.equal(writes.filter(p=>p.startsWith('publicReplays/')).length,37,'No duplicate or overwritten replay payloads');
 console.log('Research retention: 35 records survive 30-slot rotation; dedup across tabs/reload, partial retry, legacy preservation, v2 consent, account fencing and complete withdrawal/private preservation passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
