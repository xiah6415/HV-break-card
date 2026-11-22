import fs from 'node:fs';
import assert from 'node:assert/strict';
import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {ref,get,update} from 'firebase/database';

const room='SYNCTEST';
const path='rooms/'+room+'/bundle';
const env=await initializeTestEnvironment({projectId:'demo-break-bundle-sync',database:{host:'127.0.0.1',port:9000,rules:fs.readFileSync(new URL('../database.rules.json',import.meta.url),'utf8')}});
const host=env.authenticatedContext('host').database(),guest=env.authenticatedContext('guest').database();
let count=0;
const yes=async p=>{await assertSucceeds(p);count++;},no=async p=>{await assertFails(p);count++;};
const bundle=(revision,extra={})=>({term:1,revision,writer:'c1',matchId:'room-'+room,checkpointJSON:'{"step":'+revision+'}',logJSON:'{"step":'+revision+'}',views:{host:'{"hand":["host-'+revision+'"]}',guest:'{"hand":["guest-'+revision+'"]}'},spectator:'{"spectator":true,"handVisibility":"hidden","step":'+revision+'}',updatedAt:1000+revision,...extra});

try{
 await env.clearDatabase();
 await env.withSecurityRulesDisabled(ctx=>update(ref(ctx.database()),{
  ['rooms/'+room+'/meta']:{p0:'host',p1:'guest',status:'running',mode:'strict',title:'sync',createdAt:1},
  ['rooms/'+room+'/authority']:{uid:'host',connection:'c1',term:1},
  ['rooms/'+room+'/presence/host/c1']:true,
  ['rooms/'+room+'/presence/guest/c2']:true,
 }));

 await no(update(ref(host,path),bundle(1)));
 await yes(update(ref(host,path),bundle(0)));
 await yes(update(ref(host,path),bundle(1)));
 await no(update(ref(host,path),bundle(1)));
 await no(update(ref(host,path),bundle(0)));
 await no(update(ref(host,path),bundle(3)));
 await no(update(ref(guest,path),bundle(2)));
 await no(update(ref(host,path),bundle(2,{term:2})));
 await no(update(ref(host,path),bundle(2,{writer:'stale-connection'})));
 await no(update(ref(host,path),bundle(2,{leak:'forbidden extra field'})));

 const stored=(await get(ref(host,path))).val();
 assert.equal(stored.revision,1);assert.equal(stored.checkpointJSON,'{"step":1}');assert.equal(stored.views.guest,'{"hand":["guest-1"]}');count+=3;

 await yes(update(ref(host,path),bundle(2,{views:{host:'{"hand":["host-2"]}',guest:'{"hand":["guest-2"]}'}})));
 await yes(get(ref(guest,path+'/views/guest')));
 await no(get(ref(guest,path+'/views/host')));
 await no(get(ref(guest,path)));
 await no(get(ref(guest,path+'/checkpointJSON')));
 assert.equal((await get(ref(guest,path+'/views/guest'))).val(),'{"hand":["guest-2"]}');count++;
 console.log('bundle sync rules passed',count);
}finally{await env.cleanup();}
