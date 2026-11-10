'use strict';
const T=require('../browser-test-helpers.cjs'),{fixture}=require('./one-touch-choice.test');
(async()=>{const b=await T.browser();try{for(const size of T.sizes)for(const side of [false,true])for(const accept of [false,true]){
 const f=fixture({side});f.m.command({kind:'answer',answer:T.H.makeAnswer(f.m.request(0),f.block)});
 const p=await T.load(b,size,{fixture:{options:f.options,snapshot:f.m.snapshot()},url:process.env.E2E_BASE_URL||'http://127.0.0.1:8123/',pauseAI:true});
 const r=await T.ready(p);T.assert.equal(r.kind,'optional');T.assert.match(r.prompt,/One Touch（2）/);T.assert.equal(await p.evaluate(()=>tableTest.match._kernel.state.ball.offense),8);
 if(size[0]===390&&side&&!accept)await p.screenshot({path:'/tmp/one-touch-choice-390.png'});
 await T.answer(p,accept);await T.ready(p);
 T.assert.equal(await p.evaluate(()=>tableTest.match._kernel.state.ball.offense),accept?6:8);T.assert.equal(await p.evaluate(()=>tableTest.waiting.kind),accept?'ack':'event');
 T.assert.equal(await p.evaluate(()=>tableTest.match._kernel.state.turn.phase),accept?'draw':'block');
 if(side)T.assert.equal(await p.evaluate(id=>tableTest.match._kernel.card(id).zone,f.source),accept?'0.drop':'0.side:0');
 await T.undo(p);T.assert.equal(await p.evaluate(()=>tableTest.waiting.kind),'optional');T.assert.equal(await p.evaluate(()=>tableTest.match._kernel.state.ball.offense),8);await T.check(p);await p.close();console.log('One Touch UI',size[0],side?'side':'center',accept?'accept':'decline','and Undo passed');
 }}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
