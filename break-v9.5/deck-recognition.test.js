'use strict';
const assert=require('node:assert/strict');
const R=require('./deck-recognition'),D=require('./deck-tools'),E=require('./engine');
const pool=require('./tools/ai-learning/public-deck-pool.json').pool.slice(-4);

for(const [deck,expected] of pool.map((d,i)=>[d,['loop','attack','attack','serve'][i]])){
  const parsed=D.parseShare(D.encodeShare(deck),E.DEF,{mode:'numeric'});
  const result=R.analyze(parsed);
  assert.equal(result.primary,expected,deck.name);
  assert.equal(result.total,40);
  assert(result.evidence.length>0);
  assert(result.evidence.every(x=>parsed.cards[x.code]===x.count));
}

// Player-reported Nekoma 1013: receiving sustains Kenma/Kuroo Event and Guts recovery.
const reported='N4IgdiBcKM-phLmQRgAwIMwgDQgMZQNp4gASAagLQAKKZKAHGQJIB0A7gKYBGADpqgLoZCpStSQAmBI1aceGfoOLkqk8WLIBlad0xiBQpaLGoNW2fP0iVYgCxkAcqcwI9iyzTEB2MgCVHGXQrCyu4AnD5+zoEGKqiSDuzaGNYuQaKoar4JZikGxkjp9n4BFlR5qPTxMjo5lN7uXhRFNRR14vSNWU7Nrda2HVVyzaK0apqdSUN5tBVNUSJ5IUgm45ElrahL-YnOfAC+QA';
const playerDeck=D.parseShare(reported,E.DEF,{mode:'numeric'}),playerResult=R.analyze(playerDeck);
assert.equal(playerResult.primary,'loop');
assert.equal(playerResult.school,'音駒');
assert.deepEqual(new Set(playerResult.evidence.map(x=>x.code)),new Set(['P01-018','P01-021','P03-088','P03-090']));
assert(playerResult.steps.some(s=>s.includes('Event 回手')&&s.includes('P03-090')));
assert(playerResult.steps.some(s=>s.includes('Guts 回手')&&s.includes('P03-088')));
assert(playerResult.steps.some(s=>s.includes('棄牌回牌庫底')&&s.includes('P03-088')));
assert(playerResult.notes.some(s=>s.includes('不等於立即回手')));
assert(playerResult.notes.some(s=>s.includes('P03-088')&&s.includes('手牌張數')));

// Match the external card library's PNG payload: cards are image_file/count objects.
const source=pool[2],cards=Object.entries(source.cards).map(([id,count])=>({image_file:require('./card-library').card(id).versions[0].images[0],count}));
const data=Buffer.concat([Buffer.from('HVBreakDeck\0'),Buffer.from(JSON.stringify({name:source.name,cards}))]);
const chunk=Buffer.alloc(12+data.length);chunk.writeUInt32BE(data.length,0);chunk.write('tEXt',4);data.copy(chunk,8);
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk,Buffer.from([0,0,0,0,73,69,78,68,0,0,0,0])]);
const embedded=R.readPngDeck(png);
const parsed=D.parseDeck({n:embedded.name,c:embedded.cards},E.DEF,{mode:'numeric'});
assert.deepEqual(parsed.cards,source.cards);
assert.equal(R.analyze(parsed).primary,'attack');
assert.throws(()=>R.readPngDeck(Buffer.from([1,2,3])),/不是 PNG/);
assert.throws(()=>R.readPngDeck(Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.from([0,0,0,0,73,69,78,68,0,0,0,0])])),/沒有內嵌卡表/);
console.log('deck recognition: four verified decks, share codes, external PNG, invalid images passed');
