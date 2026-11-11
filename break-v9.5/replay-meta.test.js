'use strict';
const A=require('node:assert/strict'),M=require('./replay-meta'),CL=require('./card-library'),decks=require('./online-decks.json');
for(const d of Object.values(decks)){const cards=Object.entries(d.cards).flatMap(([no,n])=>Array(n).fill(no));A.equal(M.deckName(cards.reverse().map(no=>'HV-'+no),decks,CL),d.name);}
A.equal(M.deckName(Array(40).fill('P04-011'),decks,CL),'烏野（自訂牌組）');
A.equal(M.deckName([...Array(20).fill('P04-011'),...Array(20).fill('P01-035')],decks,CL),'烏野／青葉城西（自訂牌組）');
const karasuno=Array(40).fill('P04-011'),seijoh=Array(40).fill('P01-035');
const mixed=[...karasuno.slice(0,20),...seijoh.slice(0,20)];
A.deepEqual(M.schoolUsage([
 {player:'a',deck:karasuno,vsAI:true},{player:'a',deck:karasuno.map(no=>'HV-'+no),vsAI:true},
 {player:'b',deck:karasuno,vsAI:true},{player:'a',deck:seijoh},{player:'a',deck:seijoh},
 {player:'b',deck:mixed,vsAI:true},{player:'b',deck:[...mixed].reverse(),vsAI:true},
 {player:'AI',deck:seijoh},{player:null,deck:seijoh}
],CL),
 [['烏野',2],['混合／無主校',1],['青葉城西',2]].sort(([a,n],[b,m])=>m-n||a.localeCompare(b)));
A.equal(M.parseNumber('26110801'),'26110801');
const id='5a7ab2fb17af45729043ead9a5212940';A.equal(M.parseNumber(M.number(id)),id);A.equal(M.parseNumber('  '+id+'  '),id);A.throws(()=>M.parseNumber('../private'));A.throws(()=>M.parseNumber(id.slice(0,-1)));A.throws(()=>M.number('missing'));
const date=new Date(2026,10,8,3,4,5);A.equal(M.dateTime(date.getTime()),'2026/11/08 03:04:05');A.equal(M.dateTime('broken'),'時間不明');
console.log('Replay metadata: all built-in decks, order/prefix normalization, school-derived labels, stable full IDs, strict lookup and date/time passed');
