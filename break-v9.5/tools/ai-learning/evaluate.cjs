'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawn}=require('node:child_process'),Source=require('./source.cjs');
const root=path.resolve(__dirname,'../..'),policy=require('./promotion.json'),[directory,flag]=process.argv.slice(2);if(!directory||flag&&!['--aggregate-only','--fresh'].includes(flag))throw Error('Usage: evaluate.cjs experiment-directory [--aggregate-only | --fresh]');
const dir=path.resolve(directory),evaluation=path.join(dir,'evaluation'),read=p=>JSON.parse(fs.readFileSync(path.join(dir,p))),sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');fs.mkdirSync(evaluation,{recursive:true});
async function run(){
 if(flag!=='--aggregate-only'){
  const manifest=read('training/manifest.json'),source=manifest.sourceKind==='directory'?path.join(dir,'data/games'):path.join(dir,'data/all-replays.json');if(manifest.sourceSha256!==Source.hash(source))throw Error('Replay source changed since export');
  const ids=new Set(manifest.recordsDetail.filter(r=>r.split==='test'&&r.samples>0).map(r=>r.id));
  const freshIds=flag==='--fresh'?new Set(read('data/fresh-test-replays.json').map(r=>r.id)):null;
  if(freshIds&&[...freshIds].some(id=>!ids.has(id)))throw Error('Fresh benchmark includes a record outside the held-out set');
  let heldout;
  if(manifest.sourceKind==='directory'){
   const byGroup=new Map();for(const row of manifest.recordsDetail)if(ids.has(row.id)&&(!freshIds||freshIds.has(row.id))&&!byGroup.has(row.group))byGroup.set(row.group,row);
   const groups=[...byGroup.values()].sort((a,b)=>a.group.localeCompare(b.group));
   if(groups.length<policy.deckPairs)throw Error('Need at least '+policy.deckPairs+' independent held-out deck pairs; got '+groups.length);
   heldout=Array.from({length:policy.deckPairs},(_,i)=>groups[Math.floor(i*groups.length/policy.deckPairs)]).map(row=>JSON.parse(fs.readFileSync(path.join(source,row.file),'utf8')));
  }else heldout=read('data/all-replays.json').filter(r=>ids.has(r.id)&&(!freshIds||freshIds.has(r.id)));
  fs.writeFileSync(path.join(evaluation,'held-out-replays.json'),JSON.stringify(heldout));
  fs.writeFileSync(path.join(evaluation,'candidate.cjs'),'const AI=require('+JSON.stringify(root+'/match-ai')+'),model=require("../model/model.json");module.exports={VERSION:model.version,answer:(m,r,o)=>AI.withValueModel(model,()=>AI.answer(m,r,o))};');
  const promises=[0,1].map(worker=>new Promise((resolve,reject)=>{const start=worker*policy.deckPairs/2,end=(worker+1)*policy.deckPairs/2,child=spawn(process.execPath,[root+'/tools/ai-evidence/paired-bench.cjs',evaluation+'/held-out-replays.json',dir+'/data/baseline-ai.js',evaluation+'/part-'+worker+'.json',String(policy.deckPairs),String(start),String(end)],{env:{...process.env,AI_CANDIDATE:evaluation+'/candidate.cjs',AI_BENCH_UNORDERED:'1',AI_BENCH_SEED:String(policy.evaluationSeedBase)},stdio:'inherit'});child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error('Benchmark worker failed '+code)));}));await Promise.all(promises);
 }
 const parts=[0,1].map(i=>read('evaluation/part-'+i+'.json')),merged=structuredClone(parts[0]);merged.games=[];merged.errors=[];merged.wins=0;merged.losses=0;merged.roleExhaustions={old:0,next:0};merged.timings={};
 for(const p of parts){if(p.version!==merged.version||p.uniqueDeckPairs!==merged.uniqueDeckPairs||p.pairs!==merged.pairs)throw Error('Benchmark shards differ');merged.games.push(...p.games);merged.errors.push(...p.errors);merged.wins+=p.wins;merged.losses+=p.losses;for(const k of ['old','next'])merged.roleExhaustions[k]+=p.roleExhaustions[k];}
 for(const k of ['old','next']){const values=parts.map(p=>p.timings[k]),n=values.reduce((a,b)=>a+b.n,0),ms=values.reduce((a,b)=>a+b.ms,0);merged.timings[k]={n,ms,max:Math.max(...values.map(v=>v.max)),mean:ms/Math.max(1,n)};}
 merged.games.sort((a,b)=>a.pair-b.pair||a.newSeat-b.newSeat);merged.frozenInputs={model:sha(dir+'/model/model.json'),baseline:sha(dir+'/data/baseline-ai.js'),heldout:sha(evaluation+'/held-out-replays.json'),policy:sha(__dirname+'/promotion.json')};
 fs.writeFileSync(evaluation+'/benchmark.json',JSON.stringify(merged,null,2));console.log(JSON.stringify({...merged,games:undefined},null,2));
}
run().catch(e=>{console.error(e);process.exitCode=1;});
