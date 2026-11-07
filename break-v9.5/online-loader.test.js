'use strict';
const A=require('node:assert/strict'),fs=require('node:fs'),{createLoader}=require('./online-loader');
(async()=>{
 let urls=[],fail=1;const value={ready:true},loader=createLoader({resolve:p=>'https://example.test/'+p,pause:async()=>{},nonce:()=> 'fresh',importModule:async url=>{urls.push(url);if(fail-->0)throw Error('download failed');return value;}});
 const [a,b]=await Promise.all([loader.load('module.js?v=1'),loader.load('module.js?v=1')]);A.equal(a,value);A.equal(b,value);A.equal(urls.length,2);A.equal(urls[1],'https://example.test/module.js?v=1&loadRetry=fresh');await loader.load('module.js?v=1');A.equal(urls.length,2);
 let blocked=true;urls=[];const again=createLoader({resolve:p=>p,pause:async()=>{},nonce:()=> 'new',importModule:async url=>{urls.push(url);if(blocked)throw Error('network');return value;}});
 await A.rejects(again.load('module.js','多人連線'),e=>e.code==='ONLINE_MODULE_LOAD_FAILED'&&e.message.includes('多人連線')&&e.cause.message==='network');blocked=false;A.equal(await again.load('module.js'),value);A.equal(urls.length,3);
 const sdk=fs.readFileSync('vendor/firebase/13.1.0/firebase-sdk.js','utf8');A(!/(?:from|import)\s*['"]https:\/\/www\.gstatic\.com\/firebasejs\//.test(sdk));const ns=await import('./vendor/firebase/13.1.0/firebase-sdk.js');A.equal(ns.App.SDK_VERSION,'13.1.0');for(const [obj,key]of [[ns.A,'getAuth'],[ns.A,'GoogleAuthProvider'],[ns.D,'getDatabase'],[ns.D,'runTransaction']])A.equal(typeof obj[key],'function');
 console.log('Online loader: fresh-URL retry, concurrent import sharing, successful cache, failed-cache recovery, named errors and bundled SDK exports/no external imports passed');
})().catch(e=>{console.error(e);process.exitCode=1});
