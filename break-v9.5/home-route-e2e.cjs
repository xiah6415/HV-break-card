'use strict';
// Run against the Hosting emulator or production; no games or remote account writes.
const assert=require('node:assert/strict');
const {chromium,request}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const DT=require('./deck-tools'),{DECKS}=require('./engine');
const base=(process.env.HOME_BASE_URL||'http://127.0.0.1:5003').replace(/\/$/,'');
(async()=>{
 const api=await request.newContext(),browser=await chromium.launch();
 try{
  const home=await api.get(base+'/');assert.equal(home.status(),200);assert.match(await home.text(),/<title>BREAK 對練台<\/title>/);
  for(const path of ['/break-v9.5','/break-v9.5/','/break-v9.5/index.html','/index.html']){
   const query='?online=1&room=ABCD1234&watch=1&deck=a%2Bb';
   const r=await api.get(base+path+query);assert.equal(r.status(),200,path);assert.match(await r.text(),/location\.replace\('\/' \+ location\.search \+ location\.hash\)/);
  }
  for(const path of ['firebase-config.js','firebase-room-client.js','cloud-decks.js','player-agreement.js','player-profiles.js','cloud-match-records.js','research-matches.js']){
   const r=await api.get(base+'/break-v9.5/'+path);assert.equal(r.status(),200,path);assert.doesNotMatch(r.headers()['content-type']||'',/text\/html/);
  }
  const code=DT.encodeShare({...DECKS.quick,name:'根網址分享測試'});
  for(const width of [1440,390,320]){
   const p=await browser.newPage({viewport:{width,height:900}}),errors=[],failed=[];
   p.on('pageerror',e=>errors.push(e.message));
   p.on('response',r=>{if(r.url().startsWith(base)&&r.status()>=400)failed.push(r.url());});
   // Prevent the test from reaching production auth/database services.
   await p.route('https://**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
   await require('./test-decks.cjs').seed(p);
   await p.goto(base+'/',{waitUntil:'domcontentloaded'});
   assert.equal(await p.title(),'BREAK 對練台');
   assert.equal(await p.evaluate(()=>new URL(document.baseURI).pathname),'/break-v9.5/');
   await p.waitForFunction(()=>[...document.querySelectorAll('#myStrip img')].some(i=>i.naturalWidth>0));
   await p.click('#editMyDeck');await p.waitForSelector('#builderCards');assert.ok(await p.locator('#builderCards img').count());await p.locator('#sheet [data-close]').first().click();
   await p.click('#supportBtn');await p.waitForSelector('#libraryQuery');await p.locator('#sheet [data-close]').last().click();
   await p.goto(base+'/break-v9.5/?deck='+encodeURIComponent(code),{waitUntil:'domcontentloaded'});
   await p.waitForSelector('#shareSave');assert.equal(new URL(p.url()).pathname,'/');assert.match(await p.textContent('#sharePreview'),/根網址分享測試/);
   await p.click('#shareSave');assert.match(await p.locator('#myDeck option:checked').textContent(),/根網址分享測試/);
   await p.goto(base+'/',{waitUntil:'domcontentloaded'});assert.match(await p.locator('#myDeck option:checked').textContent(),/根網址分享測試/);
   await p.goto(base+'/break-v9.5/?online=1&room=ABCD1234&watch=1#invite',{waitUntil:'domcontentloaded'});
   await p.waitForFunction(()=>document.body.dataset.mode==='online');assert.equal(await p.inputValue('#olCode'),'ABCD1234');assert.equal(new URL(p.url()).searchParams.get('watch'),'1');assert.equal(new URL(p.url()).hash,'#invite');
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   if(width===1440)for(const path of ['/break-v9.5','/break-v9.5/index.html','/index.html']){
    await p.goto(base+path+'?online=1&room=ABCD1234&watch=1&probe=a%2Bb%2520#invite',{waitUntil:'domcontentloaded'});
    await p.waitForURL(u=>u.pathname==='/');
    assert.equal(new URL(p.url()).searchParams.get('probe'),'a+b%20');assert.equal(new URL(p.url()).hash,'#invite');
   }
   assert.deepEqual(errors,[]);assert.deepEqual(failed,[]);await p.close();
   console.log('home route',width,'root/images/builder/library/share/persistence/invite/hash passed');
  }
 }finally{await browser.close();await api.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});
