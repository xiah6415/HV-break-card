import fs from 'node:fs';import A from 'node:assert/strict';import {createHash} from 'node:crypto';
import {initializeTestEnvironment,assertFails as no,assertSucceeds as ok} from '@firebase/rules-unit-testing';
import {ref,get,set,update,query,orderByChild,limitToLast,serverTimestamp} from 'firebase/database';
const env=await initializeTestEnvironment({projectId:'demo-break-multi',database:{host:'127.0.0.1',port:9000,rules:fs.readFileSync(new URL('../database.rules.json',import.meta.url),'utf8')}});
const uid='retention-owner',own=env.authenticatedContext(uid,{firebase:{sign_in_provider:'google.com'}}).database(),other=env.authenticatedContext('retention-other',{firebase:{sign_in_provider:'google.com'}}).database(),anon=env.authenticatedContext('retention-anon',{firebase:{sign_in_provider:'anonymous'}}).database(),guest=env.unauthenticatedContext().database(),stamp=serverTimestamp(),ids=[];
const key=i=>'r'+createHash('sha256').update('solo:retain-'+i).digest('hex'),id=i=>i.toString(16).padStart(32,'0'),recordId=i=>'solo:retain-'+i,history=i=>'researchHistory/'+uid+'/'+key(i),row=i=>({id:id(i),recordId:recordId(i),sourceSlot:'s'+String(i%30).padStart(2,'0'),createdAt:stamp});
const consent={version:1,usage:true,research:true,researchEnabled:true,acceptedAt:stamp,updatedAt:stamp};
try{
 await ok(set(ref(own,'playerAgreements/'+uid),consent));
 await env.withSecurityRulesDisabled(c=>set(ref(c.database(),'personalMatchIndex/'+uid+'/s01'),{recordId:recordId(1)}));
 await no(set(ref(own,history(1)),row(1))); // old consent cannot grant indefinite retention
 await ok(set(ref(own,'playerAgreements/'+uid),{...consent,version:2}));await no(set(ref(own,'playerAgreements/'+uid),consent));
 for(const db of [other,anon,guest]){await no(get(ref(db,'researchHistory/'+uid)));await no(set(ref(db,history(1)),row(1)));}
 await no(set(ref(own,history(1)),{...row(1),recordId:'solo:forged'}));await no(set(ref(own,history(1)),{...row(1),sourceSlot:'s30'}));await no(set(ref(own,history(1)),{...row(1),extra:true}));
 for(let i=1;i<=35;i++){
  const r=row(i);await env.withSecurityRulesDisabled(c=>set(ref(c.database(),'personalMatchIndex/'+uid+'/'+r.sourceSlot),{recordId:r.recordId}));
  await ok(set(ref(own,history(i)),r));ids.push(id(i));
  await ok(set(ref(own,'researchWriters/'+id(i)),{uid,slot:key(i),recordId:r.recordId}));
  await ok(set(ref(own,'publicReplays/'+id(i)),JSON.stringify({format:'break.public-replay',padding:'x'.repeat(120)})));
  await ok(set(ref(own,'publicReplayIndex/'+id(i)),{version:1,createdAt:stamp,rallies:3,winner:0,steps:10,mode:'strict',bytes:200,origin:'solo-ai-research',aiLevel:'hard',aiVersion:'retention-test'}));
 }
 A.equal(Object.keys((await ok(get(ref(own,'researchHistory/'+uid)))).val()).length,35);
 A.equal(Object.keys((await ok(get(query(ref(guest,'publicReplayIndex'),orderByChild('createdAt'),limitToLast(20))))).val()).length,20);
 await no(get(ref(guest,'publicReplayIndex')));await no(get(query(ref(guest,'publicReplayIndex'),orderByChild('createdAt'),limitToLast(21))));
 await ok(get(ref(guest,'publicReplays/'+id(1))));await no(update(ref(own,history(1)),{id:id(36)}));
 await no(set(ref(other,'researchWriters/'+id(36)),{uid,slot:key(1),recordId:recordId(1)}));
 await ok(update(ref(own,'playerAgreements/'+uid),{researchEnabled:false,updatedAt:stamp}));await no(set(ref(own,history(36)),row(36)));
 for(const i of [1,35]){await no(set(ref(other,'publicReplays/'+id(i)),null));await ok(update(ref(own),{['publicReplays/'+id(i)]:null,['publicReplayIndex/'+id(i)]:null}));await ok(set(ref(own,'researchWriters/'+id(i)),null));await ok(set(ref(own,history(i)),null));}
 console.log('Research retention permissions: 35 histories survive slot rotation; v2 consent only, no downgrade/forgery/cross-owner reads, immutable mappings, public list capped at 20, old detail retained and withdrawal after opt-out passed');
}finally{await env.withSecurityRulesDisabled(async c=>{const db=c.database();for(const path of ['playerAgreements/'+uid,'personalMatchIndex/'+uid,'researchHistory/'+uid,...ids.flatMap(id=>['researchWriters/'+id,'publicReplays/'+id,'publicReplayIndex/'+id])])await set(ref(db,path),null)});await env.cleanup();}
