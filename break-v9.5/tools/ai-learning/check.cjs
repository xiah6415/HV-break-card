'use strict';
// Uses the frozen trained model; never trains or selects weights from results.
const fs=require('node:fs'),path=require('node:path'),A=require('node:assert/strict'),Module=require('node:module');
const root=path.resolve(__dirname,'../..'),AI=require(root+'/match-ai'),N=require(root+'/ai-learning/network'),F=N.Features,H=require(root+'/host-choice'),{Match}=require(root+'/rules/match'),{fixture}=require(root+'/match-ai-resources.test');
const [modelDir,baselineFile,output]=process.argv.slice(2);if(!output)throw Error('Usage: check.cjs model-directory baseline-ai.js safety.json');
const model=JSON.parse(fs.readFileSync(path.join(modelDir,'model.json'))),parity=JSON.parse(fs.readFileSync(path.join(modelDir,'parity.json')));
const report={modelSha256:require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(modelDir,'model.json'))).digest('hex'),parityCases:0,maximumParityError:0,informationChecks:0,informationLeaks:0,mutations:0,illegal:0,budgetViolations:0,maximumCommands:0,defaultComparisons:0,neuralComparisons:0,errors:[],regressions:[]};
function check(name,fn){try{fn();}catch(e){report.errors.push({name,message:e.message});}}
check('PyTorch to JavaScript parity',()=>{for(const row of parity){const value=N.predictFeatures(model,row.features);A(Number.isFinite(value));report.maximumParityError=Math.max(report.maximumParityError,Math.abs(value-row.probability));report.parityCases++;}A.equal(report.parityCases,36);A(report.maximumParityError<=1e-5);});
check('invalid models rejected',()=>{for(const alter of [m=>m.schema='bad',m=>m.layers[0].weights[0]=null,m=>m.scale[0]=0,m=>m.layers[1].input++,m=>m.layers.at(-1).output=2]){const bad=structuredClone(model);alter(bad);A.throws(()=>N.validate(bad));}A.throws(()=>N.predictFeatures(model,[]));const {m}=fixture();A.throws(()=>N.predict({...model,rulesFingerprint:'wrong'},m,0));});
const mod=new Module(root+'/frozen-ai.cjs',module);mod.filename=root+'/frozen-ai.cjs';mod.paths=Module._nodeModulePaths(root);mod._compile(fs.readFileSync(baselineFile,'utf8'),mod.filename);const old=mod.exports;
for(const actor of [0,1])for(const recover of [false,true])check('privacy, legality and unchanged state '+actor+'/'+recover,()=>{
 const {m}=fixture({actor,recover}),before=JSON.stringify(m.snapshot()),epoch=m.epoch,r=m.request(actor),features=F.extract(m,actor),prediction=N.predict(model,m,actor);
 const hidden=AI.clone(m),state=hidden._kernel.state;
 const swap=(a,b)=>{const x=state.zones[a],y=state.zones[b];if(x.length&&y.length){[x[0],y[0]]=[y[0],x[0]];state.cards[x[0]].zone=a;state.cards[y[0]].zone=b;}};
 swap((1-actor)+'.hand',(1-actor)+'.deck');swap((1-actor)+'.sets',(1-actor)+'.deck');swap(actor+'.sets',actor+'.deck');state.zones[actor+'.deck'].reverse();state.zones[(1-actor)+'.deck'].reverse();state.rng.word^=1234567;hidden._m.seed^=7654321;
 report.informationChecks++;if(JSON.stringify(F.extract(hidden,actor))!==JSON.stringify(features)||N.predict(model,hidden,actor)!==prediction)report.informationLeaks++;
 A.deepEqual(F.extract(hidden,actor),features);A.equal(N.predict(model,hidden,actor),prediction);
 for(const level of ['easy','normal','hard']){A.deepEqual(AI.answer(m,r,{level}),old.answer(m,r,{level}));report.defaultComparisons++;}
 const command=Match.prototype.command;let commands=0;Match.prototype.command=function(...args){commands++;return command.apply(this,args);};let a;
 try{a=AI.withValueModel(model,()=>AI.answer(m,r,{level:'hard'}));}finally{Match.prototype.command=command;}
 report.maximumCommands=Math.max(report.maximumCommands,commands);if(commands>AI.PLAN_COMMAND_LIMIT)report.budgetViolations++;
 if(!H.validate(r,a).ok)report.illegal++;
 if(JSON.stringify(m.snapshot())!==before||m.epoch!==epoch)report.mutations++;
 A(H.validate(r,a).ok);A.equal(JSON.stringify(m.snapshot()),before);A.equal(m.epoch,epoch);A(commands<=AI.PLAN_COMMAND_LIMIT);report.neuralComparisons++;
 const base={rally:m._m.rally,turn:m._m.turnNo},plain=AI.planningValue(m,actor,base),learned=AI.withValueModel(model,()=>AI.planningValue(m,actor,base));
 A(Math.abs((learned-plain)-25*(2*prediction-1))<1e-8,'trained network contributes to actual planner score');
 A.throws(()=>AI.withValueModel(model,()=>{throw Error('restore');}),/restore/);A.equal(AI.planningValue(m,actor,base),plain);
});
// Run existing information-isolation and planning assertions with neural scoring.
const originalAnswer=AI.answer;
AI.answer=function(m,r,options){const before=JSON.stringify(m.snapshot()),epoch=m.epoch,command=Match.prototype.command;let commands=0;Match.prototype.command=function(...args){commands++;return command.apply(this,args);};let answer;try{answer=originalAnswer(m,r,options);}finally{Match.prototype.command=command;}report.maximumCommands=Math.max(report.maximumCommands,commands);if(options?.level==='hard'&&commands>AI.PLAN_COMMAND_LIMIT)report.budgetViolations++;if(!H.validate(r,answer).ok)report.illegal++;if(JSON.stringify(m.snapshot())!==before||m.epoch!==epoch)report.mutations++;report.neuralComparisons++;return answer;};
try{for(const name of ['match-ai-replay.test.js','match-ai-planning.test.js'])check(name,()=>{AI.withValueModel(model,()=>require(root+'/'+name));report.regressions.push(name);});}finally{AI.answer=originalAnswer;}
const started=performance.now();for(let i=0;i<1000;i++)N.predictFeatures(model,parity[i%parity.length].features);report.meanInferenceMs=(performance.now()-started)/1000;
report.passed=report.errors.length===0&&report.informationLeaks===0&&report.mutations===0&&report.illegal===0&&report.budgetViolations===0;
fs.writeFileSync(output,JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));if(!report.passed)process.exitCode=1;
