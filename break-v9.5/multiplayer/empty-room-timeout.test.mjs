import fs from 'node:fs';
import assert from 'node:assert/strict';
import {initializeTestEnvironment, assertFails} from '@firebase/rules-unit-testing';
import {ref, get, set, update, remove, runTransaction} from 'firebase/database';
import cleanup from './functions/empty-rooms.js';

const env = await initializeTestEnvironment({
 projectId: 'demo-break-multi',
 database: {host:'127.0.0.1',port:9000,rules:fs.readFileSync(new URL('../database.rules.json',import.meta.url),'utf8')},
});
const host = env.authenticatedContext('host').database();
const outsider = env.authenticatedContext('outsider').database();
const id = 'TIMED001';
const root = 'rooms/' + id;
const player = {name:'host',at:1};
const meta = {id,title:'Room',p0:'host',p1:'guest',status:'finished',mode:'strict',createdAt:1,rematch:{host:'current'}};

try {
 await env.withSecurityRulesDisabled(async context => {
  const db = context.database();
  const adapter = {ref:path => ({
   get:() => get(ref(db,path)),
   transaction:fn => runTransaction(ref(db,path),fn,{applyLocally:false}),
  })};
  const read = async path => (await get(ref(db,path))).val();
  const sweep = time => cleanup.sweepEmptyRooms(adapter,time);
  await set(ref(db,root),{meta,authority:{uid:'host',connection:'h1',term:1},bundle:{matchId:'current'}});
  await set(ref(db,'lobby/'+id),{room:id,title:'Room',owner:'host',status:'finished',mode:'strict',createdAt:1});
  await sweep(1000);
  assert.equal(await read(root+'/emptySince'),1000);
  await sweep(300999);
  assert.equal(await read(root+'/meta/status'),'finished');
  await assertFails(remove(ref(outsider,root+'/emptySince')));
  await assertFails(set(ref(host,root+'/emptySince'),1));
  await update(ref(host,root),{'presence/host/h1':player,emptySince:null});
  await set(ref(host,root+'/presence/host/h2'),player);
  await remove(ref(host,root+'/presence/host/h1'));
  await sweep(301000);
  assert.equal(await read(root+'/emptySince'),null);
  await remove(ref(host,root+'/presence/host/h2'));
  await sweep(400000);
  assert.equal(await read(root+'/emptySince'),400000);
  await sweep(699999);
  assert.equal(await read(root+'/meta/status'),'finished');
  await sweep(700000);
  assert.equal(await read(root+'/meta/status'),'closed');
  assert.equal(await read(root+'/bundle/matchId'),'current');
  assert.equal(await read('lobby/'+id),null);
  await assertFails(update(ref(host,root),{'presence/host/h1':player,emptySince:null}));
 });
 console.log('Timed room cleanup, reconnect, multiple tabs, rematch and authorization passed');
} finally {
 await env.clearDatabase();
 await env.cleanup();
}
