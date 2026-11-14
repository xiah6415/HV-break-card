import fs from 'node:fs';
import assert from 'node:assert/strict';
import {initializeTestEnvironment, assertFails, assertSucceeds} from '@firebase/rules-unit-testing';
import {ref, set, get, update, remove} from 'firebase/database';

const env=await initializeTestEnvironment({projectId:'demo-break-multi',database:{host:'127.0.0.1',port:9000,rules:fs.readFileSync(new URL('../database.rules.json',import.meta.url),'utf8')}});
const lobby=env.authenticatedContext('observer').database();
const id='CLOS0001', path='rooms/'+id, meta=path+'/meta/', listing='lobby/'+id;
const connection={name:'Guest',at:1};
const close=()=>update(ref(lobby),{
 [meta+'status']:'closed',[meta+'emptyClosed']:true,[meta+'disconnectedClosed']:true,[listing]:null,
});
try {
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.database();
  await set(ref(db,path),{meta:{id,title:'Room',p0:'host',p1:'guest',status:'finished',mode:'strict',createdAt:1,rematch:{host:'current'}},authority:{uid:'host',connection:'h1',term:1},presence:{guest:{g1:connection,g2:connection}},bundle:{matchId:'current'}});
  await set(ref(db,listing),{room:id,title:'Room',owner:'host',p0:'host',p1:'guest',status:'finished',mode:'strict',createdAt:1});
  await assertFails(remove(ref(lobby,listing)));
  await assertFails(close());
  await remove(ref(db,path+'/presence/guest/g1'));
  await assertFails(close());
  await remove(ref(db,path+'/presence/guest/g2'));
  await set(ref(db,'presence/guest/g3'),connection);
  await assertFails(close());
  await remove(ref(db,'presence/guest/g3'));
  await assertSucceeds(close());
  assert.equal((await get(ref(db,meta+'status'))).val(),'closed');
  assert.equal((await get(ref(db,path+'/bundle/matchId'))).val(),'current');
  assert.equal((await get(ref(db,listing))).exists(),false);
 });
 console.log('Disconnected rematch cleanup and active-player protection passed');
} finally {
 await env.clearDatabase();
 await env.cleanup();
}
