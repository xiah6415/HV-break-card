'use strict';
/* 狀態檢查點：凍結資料共用後，結果須與 JSON 深拷貝相同，且對外快照完全獨立。 */
const assert=require('node:assert/strict'),{cloneState,cloneLog}=require('./state-clone'),{Match}=require('./match'),H=require('../host-choice'),AI=require('../match-ai'),CL=require('../card-library');
const json=x=>JSON.stringify(x),all=Object.values(CL.data.cards).filter(c=>c.playable&&c.kind==='C');
const deck=s=>{const cs=all.filter(c=>c.schoolTags.includes(s));return Array.from({length:40},(_,i)=>cs[i%cs.length].code);};
// JSON 語意：undefined、NaN、-0、陣列空值與鍵順序。
const odd={cards:{c1:{z:1,printed:{b:undefined,a:[undefined,NaN,-0]},n:null}},events:[{type:'x',v:undefined},null],match:{history:[{value:[1]}],continuation:null,u:undefined},turn:{x:-0}};
assert.equal(json(cloneState(odd)),json(odd));assert(!Object.isFrozen(odd.cards.c1.printed)&&!Object.isFrozen(odd.events[0]),'source must stay untouched');
const twice=cloneState(cloneState(odd));assert.equal(json(twice),json(odd));assert(Object.isFrozen(twice.cards.c1.printed));assert.equal(json(cloneLog(undefined)),undefined);
const m=new Match({id:'clone',seed:29,decks:[deck('烏野'),deck('音駒')]});let checked=0,withBaseline=0;
for(let i=0;i<160;i++){
 const r=m.request(0)||m.request(1);if(!r)break;
 const k=m._kernel,before=json(k.state);
 assert.equal(json(k.checkpoint()),before);assert.equal(json(cloneState(k.state,true)),before);
 if(i%5===0){
  // 外部任意改動快照（包含接續點與卡面），原對局不可受影響。
  const s=m.snapshot(),wreck=v=>{if(v&&typeof v==='object'){for(const key of Object.keys(v))wreck(v[key]);if(Array.isArray(v))v.push('x');else v.tampered=1;}};
  const good=m.snapshot();wreck(s);assert.equal(json(k.state),before,'snapshot must be independent');
  // 深層檢查點的接續點可改；共用的只有凍結資料。
  const deep=cloneState(k.state,true),b=deep.match.continuation?.baseline;if(b){withBaseline++;b.rng.word=1;b.zones['0.hand'].push('x');b.cards[Object.keys(b.cards)[0]].zone='x';}
  AI.answer(m,r);assert.equal(json(k.state),before,'AI must not mutate the match');
  // 還原後再改動來源快照，也不可影響對局。
  m.restore(good);const restored=json(k.state);wreck(good);assert.equal(json(k.state),restored,'restore must copy');checked++;
 }
 const next=m.request(0)||m.request(1);
 // 不合法回答須整筆回滾。
 const held=json(k.state);assert.throws(()=>m.command({kind:'answer',answer:{...H.aiAnswer(next),epoch:-1}}));assert.equal(json(k.state),held);
 m.command({kind:'answer',answer:H.aiAnswer(next)});
}
assert(checked>10&&withBaseline>5);console.log('state clone: '+checked+' isolation checks, '+withBaseline+' continuation baselines');
