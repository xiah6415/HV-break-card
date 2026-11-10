'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function decide(policy,training,safety,bench){
 const reasons=[],requireGate=(ok,reason)=>{if(!ok)reasons.push(reason);},finite=v=>typeof v==='number'&&Number.isFinite(v);
 requireGate(policy.declaredBeforeTraining===true,'Promotion policy must be declared before training');
 for(const split of ['validation','test'])requireGate(finite(training.metrics?.[split]?.bce)&&finite(training.constantBaseline?.[split]?.bce)&&training.metrics[split].bce<training.constantBaseline[split].bce,split+' BCE did not beat constant baseline');
 requireGate(safety.passed===true&&safety.errors?.length===0,'Safety checks failed or missing');
 for(const [key,max]of [['illegal',policy.maximumIllegal],['mutations',policy.maximumMutation],['informationLeaks',policy.maximumInformationLeak],['budgetViolations',0]])requireGate(finite(safety[key])&&safety[key]<=max,'Safety limit: '+key);
 requireGate(safety.parityCases>=36&&finite(safety.maximumParityError)&&safety.maximumParityError<=policy.maximumParityError,'Python/JS parity failed');requireGate(safety.informationChecks>=4&&safety.neuralComparisons>=4,'Insufficient inference safety checks');
 const games=bench.games||[],pairs=new Map();let wins=0;
 for(const game of games){if(!pairs.has(game.pair))pairs.set(game.pair,[]);pairs.get(game.pair).push(game);if(game.newWin===true)wins++;}
 requireGate(games.length===policy.games&&pairs.size===policy.deckPairs,'Incomplete held-out paired benchmark');requireGate(bench.errors?.length===0,'Gameplay error or missing error report');
 for(const [pair,rows]of pairs)requireGate(rows.length===2&&rows.some(r=>r.newSeat===0)&&rows.some(r=>r.newSeat===1)&&rows.every(r=>r.seed===((policy.evaluationSeedBase+104729*pair)>>>0)&&r.newWin===(r.winner===r.newSeat)),'Invalid paired seats, seed or winner: '+pair);
 requireGate(wins>=policy.minimumWins,'Gameplay wins '+wins+'/'+games.length+' below '+policy.minimumWins+'/'+policy.games);
 requireGate(finite(bench.roleExhaustions?.next)&&finite(bench.roleExhaustions?.old)&&bench.roleExhaustions.next<=bench.roleExhaustions.old,'Role-exhaustion losses increased or missing');
 return {schema:policy.schema,promote:reasons.length===0,wins,losses:games.length-wins,roleExhaustions:bench.roleExhaustions,reasons};
}
module.exports={decide};
if(require.main===module){
 const [directory,flag]=process.argv.slice(2);if(!directory)throw Error('Usage: promote.cjs experiment-directory [--apply]');const read=p=>JSON.parse(fs.readFileSync(path.join(directory,p))),policy=require('./promotion.json'),model=read('model/model.json'),training=read('model/training-report.json'),safety=read('evaluation/safety.json'),bench=read('evaluation/benchmark.json');
 const sha=crypto.createHash('sha256').update(fs.readFileSync(path.join(directory,'model/model.json'))).digest('hex'),policySha=crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'promotion.json'))).digest('hex');if(sha!==training.modelSha256||sha!==safety.modelSha256||sha!==bench.frozenInputs?.model)throw Error('Training, safety and gameplay must use the same frozen model');if(bench.version!==model.version||bench.frozenInputs?.policy!==policySha)throw Error('Benchmark used a different model version or promotion policy');if(model.rulesFingerprint!==require('../../rules/runtime-data.json').fingerprint)throw Error('Model trained on a different rules version');
 const decision=decide(policy,training,safety,bench);decision.modelSha256=sha;decision.version=model.version;decision.applied=false;
 if(flag==='--apply'&&decision.promote){const target=path.resolve(__dirname,'../../ai-learning/active-model.json');fs.writeFileSync(target+'.tmp',JSON.stringify({...model,enabled:true}));fs.renameSync(target+'.tmp',target);decision.applied=true;}
 fs.writeFileSync(path.join(directory,'evaluation/promotion-decision.json'),JSON.stringify(decision,null,2));console.log(JSON.stringify(decision,null,2));
}
