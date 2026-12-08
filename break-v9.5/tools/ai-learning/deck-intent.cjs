'use strict';
// Offline training context. Never pass the opponent oracle to match-ai at inference.
const crypto=require('node:crypto');
const CL=require('../../card-library');
const Recognition=require('../../deck-recognition');
const Actions=require('../../deck-recognition-data.json');
const SCHEMA='break.deck-intent.v1';
function counts(cards){
  if(!Array.isArray(cards)||cards.length!==40)throw Error('Deck intent requires 40 cards');
  const out={};for(const id of cards){const code=CL.code(id);if(!code)throw Error('Unknown deck card '+id);out[code]=(out[code]||0)+1;}return out;
}
function profile(cards){
  const inventory=counts(cards),a=Recognition.analyze({name:'',cards:inventory});
  const effects=Object.fromEntries(Object.keys(inventory).filter(code=>Actions[code]).map(code=>[code,Actions[code]]));
  const deckHash=crypto.createHash('sha256').update(JSON.stringify(Object.entries(inventory).sort())).digest('hex');
  return {deckHash,cards:inventory,effects,primary:a.primary,secondary:a.secondary,coreCards:a.evidence.map(e=>e.code),foundationCards:a.foundation.map(e=>e.code),payoffCards:a.payoff.map(e=>e.code),resourceNotes:a.notes,analysisCoverage:{unmappedCopies:a.unmappedCopies},styleScores:a.scores};
}
function matchup(own,opponent){
  const style=opponent.primary;
  const response=style==='loop'?'盡量縮短交換；以有效攻擊或合法的限制效果干擾對手回收，並保留能突破其接球的牌。':
    style==='serve'?'優先保留能接發球的角色與接球加值，避免一開始耗盡接球手段。':
    style==='attack'?'保留接球／攔網手段，觀察其攻擊加值與 Guts 付款後再決定防線。':
    style==='control'?'維持可替換的角色與手牌餘裕，留意封技能、棄牌及下回合限制。':
    style==='block'?'避開單靠中等攻擊值硬碰攔網，尋找提高進攻值的回合。':
    '先觀察對手公開的主力角色，再按自己的牌組主軸調整攻防。';
  return {opponentStyle:style,response,ownTools:{attack:own.styleScores.attack,receive:own.styleScores.receive,block:own.styleScores.block,serve:own.styleScores.serve,control:own.styleScores.control},oracleOnly:true};
}
function preflight(decks){
  if(!Array.isArray(decks)||decks.length!==2)throw Error('Two decks required');
  const seats=decks.map(profile);
  return {schema:SCHEMA,generatedBeforeMatch:true,seats,matchupOracle:[matchup(seats[0],seats[1]),matchup(seats[1],seats[0])],informationBoundary:'Own full deck is known. Opponent full deck and matchupOracle are offline audit only; live adaptation must use publicly revealed cards.'};
}
function visibleStyle(cardNos){
  const unique=[...new Set(cardNos.map(no=>CL.code(no)).filter(Boolean))],scores={attack:0,receive:0,block:0,serve:0,control:0,loop:0},flow=new Set();
  for(const code of unique){const card=CL.card(code),tags=Recognition.tags(card);for(const key of Object.keys(scores))scores[key]+=tags[key]||0;
    for(const e of Actions[code]?.effects||[])if(e.kind==='retrieve'&&['event','court.guts'].includes(e.from))flow.add(e.from);
  }
  if(unique.length<3)return {style:null,confidence:'insufficient',uniqueCards:unique.length,scores};
  const style=flow.has('event')&&flow.has('court.guts')&&scores.receive>=4?'loop':Object.entries(scores).filter(([key])=>key!=='loop').sort((a,b)=>b[1]-a[1])[0][0];
  return {style,confidence:unique.length>=7?'moderate':'low',uniqueCards:unique.length,scores};
}
module.exports={SCHEMA,counts,profile,preflight,visibleStyle,matchup};
