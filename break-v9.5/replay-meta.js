/* Presentation metadata derived from anonymous cards, never account/custom names. */
(function(root){'use strict';
const normalize=no=>String(no).replace(/^HV-?/,'');
function signature(cards){const counts={};for(const no of cards)counts[normalize(no)]=(counts[normalize(no)]||0)+1;return JSON.stringify(Object.entries(counts).sort(([a],[b])=>a.localeCompare(b)));}
function schoolCounts(cards,library){
 const counts=new Map();
 for(const no of cards){
  const card=library.card(no);
  if(card?.kind!=='C')continue;
  for(const school of new Set(card.schoolTags||[]))counts.set(school,(counts.get(school)||0)+1);
 }
 return [...counts].sort(([a,n],[b,m])=>m-n||a.localeCompare(b));
}
function schoolUsage(entries,library){
 const counts=new Map();
 const seen=new Map();
 for(const {deck,player,vsAI} of entries){
  if(!player||player==='AI')continue;
  if(vsAI){
   if(!seen.has(player))seen.set(player,new Set());
   const decks=seen.get(player),key=signature(deck.map(no=>library.card(no)?.code||no));
   if(decks.has(key))continue;
   decks.add(key);
  }
  const [[school,first]=[],[,second]=[]]=schoolCounts(deck,library);
  const label=school&&first!==second?school:'混合／無主校';
  counts.set(label,(counts.get(label)||0)+1);
 }
 return [...counts].sort(([a,n],[b,m])=>m-n||a.localeCompare(b));
}
function deckName(cards,catalog,library){
 const key=signature(cards);
 for(const d of Object.values(catalog)){const list=Object.entries(d.cards).flatMap(([no,n])=>Array(n).fill(no));if(signature(list)===key)return d.name;}
 const schools=schoolCounts(cards,library);
 return (schools.length?schools.filter(([,n])=>n>=schools[0][1]/2).map(([s])=>s).join('／'):'混合')+'（自訂牌組）';
}
function dateTime(value){const d=new Date(value);if(!Number.isFinite(d.getTime()))return '時間不明';const p=n=>String(n).padStart(2,'0');return `${d.getFullYear()}/${p(d.getMonth()+1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;}
function labels(record,catalog,library){return record.options.decks.map(d=>deckName(d,catalog,library));}
function number(id){if(!/^[a-f0-9]{32}$/.test(id))throw Error('無效對局編號');return 'BK-'+id.toUpperCase();}
function parseNumber(value){const id=String(value).trim().replace(/^BK-/i,'').toLowerCase();if(!/^\d{8,}$/.test(id)&&!/^[a-f0-9]{32}$/.test(id))throw Error('請輸入完整對局編號，例如26110801');return id;}
const api={dateTime,labels,deckName,number,parseNumber,schoolUsage};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.BreakReplayMeta=api;
})(globalThis);
