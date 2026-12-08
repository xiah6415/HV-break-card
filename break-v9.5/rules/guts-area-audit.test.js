'use strict';
// Independent printed-scope checklist: broad Guts effects include all seven stacks;
// effects naming a zone remain restricted to that zone.
const A=require('node:assert/strict'),F=require('./frequent-node-tests'),{matchesPrinted}=require('./batch-fixtures');
const catalog=require('./runtime-data.json').catalog;
const zones=['serve','block','receive','toss','attack','side:0','side:1'];
const expected={
 'HV-P01-019':['attack.guts'],'HV-P01-021':['court.guts'],'HV-P01-076':['court.guts'],
 'HV-P02-046':['receive.guts'],'HV-P02-050':['court.guts'],'HV-P02-060':['attack.guts'],
 'HV-P02-083':['receive.guts'],'HV-P02-087':['court.guts','court.guts'],'HV-P02-096':['attack.guts'],
 'HV-P02-099':['court.guts'],'HV-P03-028':['receive.guts'],'HV-P03-083':['receive.guts','attack.guts'],
 'HV-P03-088':['court.guts'],'HV-P03-093':['receive.guts'],'HV-P04-014':['receive.guts'],
 'HV-P04-016':['court.guts'],'HV-P04-064':['attack.guts'],'HV-P04-073':['court.guts'],'HV-PR-078':['court.guts'],
};
const selectors=[];
function visit(x,card){if(!x||typeof x!=='object')return;if(x.kind==='selector'&&x.zone?.endsWith('.guts'))selectors.push({card,selector:x});for(const v of Object.values(x))if(v&&typeof v==='object')visit(v,card);}
for(const card of catalog.cards)for(const profile of card.profiles)visit(profile.program,card);
const actual={};for(const {card,selector}of selectors)(actual[card.card_no]??=[]).push(selector.zone);
A.deepEqual(actual,expected,'Every executable Guts selector must be reviewed against printed scope');
let cases=0;
for(const {card,selector}of selectors)for(const actor of [0,1])for(const depth of [1,3]){
 const k=F.game(catalog),who=selector.actor==='opponent'?1-actor:actor;
 const positive=catalog.cards.find(c=>matchesPrinted(c.profiles[0],{type:'character',...selector.filters}));
 A(positive,'No printed candidate for '+card.card_no);
 const negative=catalog.cards.find(c=>!matchesPrinted(c.profiles[0],selector.filters));
 const piles=[{},{}],tops=[];
 for(const owner of [0,1])for(const zone of zones){
  piles[owner][zone]=[];
  for(let i=0;i<depth;i++)piles[owner][zone].push(k.addCard(positive.card_no,owner,zone));
  if(negative)k.addCard(negative.card_no,owner,zone);
  tops.push(k.addCard(positive.card_no,owner,zone));
 }
 const scoped=selector.zone==='court.guts'?zones:[selector.zone.slice(0,-5)],want=scoped.flatMap(z=>piles[who][z]);
 const ctx=k._context(null,actor);A.deepEqual(k.pool(selector,ctx),want,card.card_no+' '+selector.zone+' actor '+actor+' depth '+depth);A(want.every(id=>!tops.includes(id)));
 // Exercise real movement with this selector and verify exact physical-card Undo.
 const node={kind:'move',pool:selector,destination:'owner.drop',count:1,count_mode:'exact',bind:'moved'},before=k.snapshot();
 k.resolveProgram(node,actor);A.equal(k.card(want[0]).zone,who+'.drop');A(tops.every(id=>k.card(id).zone.endsWith(k.card(id).zone.split('.').slice(1).join('.'))));
 const after=k.snapshot();k.restore(before);k.resolveProgram(node,actor);A.deepEqual(k.snapshot(),after,'Undo '+card.card_no);cases++;
}
console.log('Guts area audit:',Object.keys(actual).length,'cards,',selectors.length,'selectors,',cases,'cases; seven stacks, depths 1/3, both actors, printed filters, top exclusions, explicit-zone limits and move/Undo passed');
