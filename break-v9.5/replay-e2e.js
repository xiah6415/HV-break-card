'use strict';
const T=require('./browser-test-helpers.cjs'),Replay=require('./rules/replay'),{RoomAuthority}=require('./rules/room-authority'),AI=require('./match-ai'),{DECKS}=require('./engine');
const expand=d=>Object.entries(d.cards).flatMap(([c,n])=>Array(n).fill(c)),room=new RoomAuthority({id:'replay-table-fixture',players:['test-a','test-b'],decks:[expand(DECKS.quick),expand(DECKS.k1014)],seed:4});
for(let i=0;i<1200;i++){const r=room.match.request(0)||room.match.request(1);if(!r)break;T.assert(room.apply(room.players[r.actor],'step-'+i,{kind:'answer',answer:AI.answer(room.match,r)}).ok);}
const record=room.publicReplay(),file='/tmp/break-table-replay.json';T.assert(record.frames.length>3);T.fs.writeFileSync(file,JSON.stringify(record));
const base=process.env.E2E_BASE_URL||'http://127.0.0.1:8123/?emulator=1';
let interesting=0,score=-1;
for(let i=0;i<record.frames.length;i++){const s=Replay.at(record,i).state,n=s.players.reduce((n,p)=>n+p.court.length*10+p.hand.length+p.court.reduce((n,c)=>n+c.guts.length,0),0);if(n>score){score=n;interesting=i;}}
(async()=>{const browser=await T.browser();try{for(const size of T.sizes){
 const p=await browser.newPage({viewport:{width:size[0],height:size[1]}}),errors=[];p.on('pageerror',e=>errors.push(e.message));
 if(new URL(base).hostname!=='127.0.0.1'&&new URL(base).hostname!=='localhost')await p.route('https://**/*',r=>new URL(r.request().url()).origin===new URL(base).origin?r.continue():r.abort());
 await p.goto(base,{waitUntil:'domcontentloaded'});await p.locator('#openReplays').click();await p.locator('#replayImport').setInputFiles(file);await p.locator('[data-r-position]').waitFor();
 T.assert.equal(await p.locator('[data-r-perspective]').inputValue(),'both');T.assert.equal(await p.locator('[data-r-role]').count(),14);T.assert.equal(await p.locator('.replay-near').getAttribute('data-r-seat'),'0');
 const start=await p.locator('[data-r-position]').textContent();await p.locator('[data-r-next]').click();T.assert.notEqual(await p.locator('[data-r-position]').textContent(),start);await p.locator('[data-r-prev]').click();T.assert.equal(await p.locator('[data-r-position]').textContent(),start);
 const seek=async step=>{await p.locator('[data-r-range]').fill(String(step));await p.locator('[data-r-range]').dispatchEvent('input');};
 await seek(interesting);const state=Replay.at(record,interesting).state;
 // The progress slider and playback buttons stay together while the sheet scrolls.
 await p.locator('#sheetBox').evaluate(el=>{el.scrollTop=el.scrollHeight;});await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 T.assert(await p.locator('#sheetBox').evaluate(el=>el.scrollTop>100));
 for(const selector of ['[data-r-range]','[data-r-play]','[data-r-next]','[data-r-position]'])T.assert(await p.locator(selector).evaluate(el=>{const r=el.getBoundingClientRect(),b=document.querySelector('#sheetBox').getBoundingClientRect();return r.top>=b.top&&r.bottom<=b.bottom&&r.bottom<=innerHeight;}),'visible after scrolling: '+selector);
 T.assert(await p.locator('[data-r-range]').evaluate(el=>{const r=el.getBoundingClientRect();return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===el;}),'timeline remains clickable above the board');
 await p.locator('[data-r-range]').press('Home');T.assert.equal(await p.locator('[data-r-range]').inputValue(),'0');await seek(interesting);
 for(const [i,player]of state.players.entries()){
  T.assert.equal(await p.locator('[data-r-hand="'+i+'"] [data-r-card]').count(),player.hand.length);
  T.assert.deepEqual(await p.locator('[data-r-drop="'+i+'"] [data-r-card]').evaluateAll(nodes=>nodes.map(n=>n.dataset.rCard)),player.drop.map(id=>record.cards[id]));
  for(const role of ['serve','receive','toss','attack','center_blocker','side_blocker']){
   const expected=player.court.filter(c=>c.role===role).map(c=>record.cards[c.id]);
   const actual=await p.locator('[data-r-seat="'+i+'"] [data-r-role="'+role+'"] [data-r-card]').evaluateAll(nodes=>nodes.map(n=>n.dataset.rCard));T.assert.deepEqual(actual,expected);
  }
 }
 await p.selectOption('[data-r-perspective]','none');T.assert.equal(await p.locator('[data-r-hand] [data-r-card]').count(),0);T.assert.equal(await p.locator('[data-r-hand] .replay-hidden').count(),2);
 await p.selectOption('[data-r-perspective]','1');T.assert.equal(await p.locator('.replay-near').getAttribute('data-r-seat'),'1');T.assert.equal(await p.locator('[data-r-hand="0"] [data-r-card]').count(),0);
 await p.selectOption('[data-r-perspective]','both');
 await p.locator('[data-r-pile="0:drop"]').click();T.assert.equal(await p.locator('[data-r-inspect] [data-r-card]').count(),state.players[0].drop.length);await p.locator('[data-r-close-pile]').click();
 const c=state.players[0].court[0];if(c){await p.locator('[data-r-pile="0:'+c.id+'"]').click();T.assert.equal(await p.locator('[data-r-inspect] [data-r-card]').count(),c.guts.length);await p.locator('[data-r-close-pile]').click();}
 const position=await p.locator('[data-r-range]').inputValue();await p.locator('#replayDecks').click();T.assert.equal(await p.locator('.replay-hand').count(),2);await p.locator('#replayReturn').click();T.assert.equal(await p.locator('[data-r-range]').inputValue(),position);
 const one=p.locator('[data-r-board] [data-r-card]').first();if(await one.count()){await one.click();await p.locator('.replay-card-detail').waitFor();await p.locator('.replay-card-detail button').click();}
 const download=p.waitForEvent('download');await p.locator('#replayExport').click();T.assert.match((await download).suggestedFilename(),/break-replay/);
 await seek(record.frames.length-1);T.assert.match(await p.locator('[data-r-net]').textContent(),/獲勝/);T.assert(await p.locator('[data-r-next]').isDisabled());
 await p.selectOption('[data-r-speed]','250');await p.locator('[data-r-play]').click();await p.waitForFunction(()=>+document.querySelector('[data-r-range]').value>0);await p.locator('[data-r-play]').click();const paused=await p.locator('[data-r-range]').inputValue();await p.waitForTimeout(350);T.assert.equal(await p.locator('[data-r-range]').inputValue(),paused);
 await seek(interesting);await p.waitForFunction(()=>[...document.querySelectorAll('[data-r-board] img')].some(i=>i.complete&&i.naturalWidth>0));T.assert(await p.evaluate(()=>[...document.querySelectorAll('[data-r-board] img')].every(i=>!i.complete||i.naturalWidth>0)));T.assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));T.assert(await p.locator('#sheetBox').evaluate(el=>el.scrollWidth<=el.clientWidth+1));T.assert(await p.evaluate(()=>!BREAK_ONLINE.client?.room));
 await p.screenshot({path:'/tmp/replay-table-'+size[0]+'.png'});
 await p.locator('[data-r-play]').click();await p.locator('#sheet [data-close]').click();await p.waitForTimeout(350);T.assert.equal(await p.locator('[data-r-board]:visible').count(),0);T.assert.deepEqual(errors,[]);
 await p.close();console.log('replay table',size[0],'exact court/hands, hidden/rotated perspective, Guts/drop, preserved return position, seek, play/pause, download and cleanup passed');
}}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
