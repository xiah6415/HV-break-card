'use strict';
// Run with FIREBASE_TOOLS_LIB pointing to the Firebase CLI lib directory.
// Only aggregate counts are written. Player IDs remain in memory.
const fs=require('node:fs');
const path=require('node:path');
const Replay=require('../rules/replay');
const library=require('../card-library');
const {schoolUsage}=require('../replay-meta');

const base='https://haikyuu-playmat-default-rtdb.asia-southeast1.firebasedatabase.app';
const week=7*24*60*60*1000;

async function run(){
 const cli=process.env.FIREBASE_TOOLS_LIB;
 if(!cli)throw Error('Set FIREBASE_TOOLS_LIB to the Firebase CLI lib directory');
 const auth=require(path.join(cli,'auth'));
 const account=auth.getGlobalDefaultAccount();
 if(!account?.tokens?.refresh_token)throw Error('Firebase CLI login required');
 const scopes=account.tokens.scopes||String(account.tokens.scope||'').split(/\s+/).filter(Boolean);
 const token=account.tokens.access_token&&account.tokens.expires_at>Date.now()+60000
  ?account.tokens:await auth.getAccessToken(account.tokens.refresh_token,scopes);
 const headers={Authorization:'Bearer '+token.access_token};
 async function get(key,query=''){
  const response=await fetch(base+'/'+key+'.json'+query,{headers,signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Database read failed: HTTP '+response.status);
  return response.json();
 }

 const end=Date.now(),start=end-week;
 const index=await get('publicReplayIndex','?'+new URLSearchParams({orderBy:'"createdAt"',startAt:String(start)}));
 const ids=Object.keys(index||{}).filter(id=>/^[a-f0-9]{32}$/.test(id));
 const rooms=new Map();
 const seatsFor=room=>{
  if(!rooms.has(room))rooms.set(room,Promise.all(['p0','p1'].map(seat=>get('rooms/'+room+'/meta/'+seat))));
  return rooms.get(room);
 };
 const entries=[];
 let matches=0,unmapped=0,next=0;
 async function worker(){
  while(next<ids.length){
   const id=ids[next++];
   const raw=await get('publicReplays/'+id);
   if(raw===null)continue;
   const record=typeof raw==='string'?Replay.parse(raw):Replay.validate(raw);
   if(record.createdAt<start||record.createdAt>end)continue;
   const solo=await get('researchWriters/'+id+'/uid');
   let seats;
   if(solo){
    seats=[solo,'AI'];
   }else{
    const room=await get('archiveWriters/'+id+'/room');
    seats=typeof room==='string'&&/^[A-Z0-9]{8}$/.test(room)?await seatsFor(room):[];
   }
   if(!seats[0]||!seats[1]){unmapped++;continue;}
   matches++;
   const vsAI=seats.includes('AI');
   seats.forEach((player,seat)=>entries.push({player,deck:record.options.decks[seat],vsAI}));
  }
 }
 await Promise.all(Array.from({length:Math.min(ids.length,8)},worker));
 const rows=schoolUsage(entries,library);
 const players=new Set(entries.filter(e=>e.player!=='AI').map(e=>e.player)).size;
 const result={version:2,start,end,matches,unmapped,players,rows};
 const file=path.join(__dirname,'../school-usage.json');
 fs.writeFileSync(file+'.tmp',JSON.stringify(result)+'\n');
 fs.renameSync(file+'.tmp',file);
 console.log(JSON.stringify(result));
}

run().catch(error=>{console.error(error.message);process.exitCode=1;});
