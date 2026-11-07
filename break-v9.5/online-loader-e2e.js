'use strict';
const T=require('./browser-test-helpers.cjs');
(async()=>{const b=await T.browser();try{for(const kind of ['sdk-once','module-once','persistent-then-retry']){
 const p=await b.newPage({viewport:{width:390,height:844}}),errors=[];let blocked=kind==='persistent-then-retry',attempts=0,external=0;
 p.on('pageerror',e=>errors.push(e.message));await p.route('https://www.gstatic.com/firebasejs/**',r=>{external++;return r.abort();});
 const pattern=kind==='sdk-once'?'**/vendor/firebase/13.1.0/firebase-sdk.js*':'**/firebase-room-client.js*';
 await p.route(pattern,r=>{attempts++;return blocked||attempts===1?r.abort():r.continue();});
 await p.goto(process.env.E2E_BASE_URL||'http://127.0.0.1:8123/',{waitUntil:'domcontentloaded'});await p.click('#modeOnline');
 if(blocked){await p.waitForFunction(()=>document.body.innerText.includes('連線檔案載入失敗（多人連線）'));T.assert.equal(await p.evaluate(()=>!!BREAK_ONLINE.client),false);blocked=false;await p.click('#modeOnline');}
 await p.waitForFunction(()=>!!BREAK_ONLINE.client);T.assert(attempts>=2);T.assert.equal(external,0);T.assert.equal(await p.evaluate(()=>BREAK_ONLINE.client.user),null);
 await p.click('#openReplays');await p.locator('[data-public-replay]').first().waitFor();await p.waitForFunction(()=>/^對局編號：\d{8,}/.test(document.querySelector('[data-number-id]')?.textContent||''));T.assert.deepEqual(errors,[]);await p.close();console.log('Online startup',kind,'same-origin SDK, automatic retry/manual recovery and public replay read passed with Google SDK CDN blocked');
}}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1});
