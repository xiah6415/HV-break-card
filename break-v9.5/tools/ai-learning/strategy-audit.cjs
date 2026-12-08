'use strict';
// Postgame diagnostics from completed anonymous replays. This is measurement,
// not a policy target: a larger hand after Loss alone never means Loss was good.
const fs=require('node:fs'),path=require('node:path');
const Replay=require('../../rules/replay'),CL=require('../../card-library'),Source=require('./source.cjs'),Intent=require('./deck-intent.cjs');
const SCHEMA='break.strategy-audit.v1';
function apply(previous,delta){
  const next=structuredClone(previous||{players:[{},{}]});
  for(const [key,value] of Object.entries(delta)){
    if(key==='players')for(const [p,part] of Object.entries(value))Object.assign(next.players[Number(p)],structuredClone(part));
    else next[key]=structuredClone(value);
  }
  return next;
}
function areaOf(player,id){
  if(player.hand.includes(id))return 'hand';
  if(player.event.includes(id))return 'event';
  if(player.drop.includes(id))return 'drop';
  for(const card of player.court){if(card.id===id)return card.role;if(card.guts.includes(id))return 'guts';}
  return null;
}
function cardCode(record,id){return CL.code(record.cards[id]);}
function audit(row){
  const record=Replay.validate(row.record),frozen=row.meta?.intent?.schema===Intent.SCHEMA;
  const preflight=frozen?row.meta.intent:Intent.preflight(record.options.decks);
  const players=[0,1].map(p=>({
    predicted:preflight.seats[p].primary,coreCards:preflight.seats[p].coreCards,
    coreEntered:0,coreResolved:0,resolvedSkills:{},
    recovery:{gutsToHand:0,eventToHand:0,dropToHand:0,dropToDeck:0},
    loss:[],visibleOpponentCards:new Set(),visibleAtHalf:null,visibleAtEnd:null,
  }));
  let state=apply(null,record.frames[0].patch);
  for(let i=1;i<record.frames.length;i++){
    const before=state,frame=record.frames[i];state=apply(before,frame.patch);
    for(const p of [0,1]){
      const old=before.players[p],now=state.players[p],report=players[p];
      for(const id of now.hand){if(old.hand.includes(id))continue;const origin=areaOf(old,id);
        if(origin==='guts')report.recovery.gutsToHand++;
        else if(origin==='event')report.recovery.eventToHand++;
        else if(origin==='drop')report.recovery.dropToHand++;
      }
      if(now.deck>old.deck&&old.drop.length>now.drop.length)report.recovery.dropToDeck+=Math.min(now.deck-old.deck,old.drop.length-now.drop.length);
    }
    for(const log of frame.logs){
      const p=log.player;
      if(![0,1].includes(p))continue;
      if(log.type==='card_move'&&log.cardNo&&log.from==='hand'&&['serve','receive','toss','attack','block','side:0','side:1','event'].includes(log.to)){
        const code=CL.code(log.cardNo);if(code){players[1-p].visibleOpponentCards.add(code);if(players[p].coreCards.includes(code))players[p].coreEntered++;}
      }
      if(log.type==='skill_resolved'&&log.cardNo){const code=CL.code(log.cardNo);if(code){players[p].resolvedSkills[code]=(players[p].resolvedSkills[code]||0)+1;if(players[p].coreCards.includes(code))players[p].coreResolved++;players[1-p].visibleOpponentCards.add(code);}}
      if(log.type==='rally_notice'&&log.notice==='loss'){
        const key=new Set(players[p].coreCards),preserved=state.players[p].hand.filter(id=>key.has(cardCode(record,id))).length;
        players[p].loss.push({rally:log.rally,voluntary:/主動|放棄/.test(log.reason||''),reason:log.reason||'',setsBefore:before.players[p].sets,setsAfter:state.players[p].sets,handBefore:before.players[p].hand.length,handAfter:state.players[p].hand.length,handDifferenceBefore:before.players[p].hand.length-before.players[1-p].hand.length,handDifferenceAfter:state.players[p].hand.length-state.players[1-p].hand.length,preservedCoreInHand:preserved,counterfactualRequired:true});
      }
    }
    if(state.rally>Math.ceil(record.result.rallies/2))for(const p of [0,1])if(!players[p].visibleAtHalf)players[p].visibleAtHalf=Intent.visibleStyle([...players[p].visibleOpponentCards]);
  }
  const final=players.map((item,p)=>{
    item.visibleAtEnd=Intent.visibleStyle([...item.visibleOpponentCards]);
    const recoveryTotal=Object.values(item.recovery).reduce((n,x)=>n+x,0),coreSeen=item.coreEntered+item.coreResolved;
    const observation=item.predicted==='loop'?(recoveryTotal?'observed':coreSeen?'core_seen_without_observed_recovery':'insufficient_evidence'):(coreSeen?'observed':'insufficient_evidence');
    const oracle=preflight.seats[1-p].primary,seen=item.visibleAtEnd;
    return {predicted:item.predicted,coreCards:item.coreCards,coreEntered:item.coreEntered,coreResolved:item.coreResolved,resolvedSkills:item.resolvedSkills,recovery:item.recovery,planObservation:observation,opponentStyle:{oracleForAuditOnly:oracle,visibleAtHalf:item.visibleAtHalf||Intent.visibleStyle([...item.visibleOpponentCards]),visibleAtEnd:seen,agreement:seen.style===null?'insufficient_evidence':seen.style===oracle||preflight.seats[1-p].secondary.includes(seen.style)?'consistent':'different_public_sample'},loss:item.loss,voluntaryLossReview:item.loss.filter(x=>x.voluntary).length};
  });
  return {schema:SCHEMA,id:row.id,source:row.source||'unknown',preflightStatus:frozen?'frozen_before_match':'reconstructed_after_match',deckHashes:preflight.seats.map(s=>s.deckHash),winner:record.result.winner,rallies:record.result.rallies,matchupOracleOnly:preflight.matchupOracle.map(m=>({opponentStyle:m.opponentStyle,response:m.response})),players:final,limitations:['No conclusion that an unplayed core card was a wrong pregame read.','Voluntary Loss quality requires a legal counterfactual rollout; hand advantage alone is not a label.','Opponent full deck is audit-only; visibleAtHalf/End use revealed cards only.']};
}
function run(input,output,extra){
  if(!input||!output)throw Error('Usage: strategy-audit.cjs games-directory|anonymous-replays.json[.gz] output-directory [extra-public-replays.json.gz]');
  fs.mkdirSync(output,{recursive:true});const fd=fs.openSync(path.join(output,'games.jsonl'),'w');
  const summary={schema:SCHEMA,records:0,frozenPreflight:0,reconstructedPreflight:0,observedPlans:0,insufficientPlans:0,voluntaryLossesForCounterfactual:0,matchupVisibleAgreement:{consistent:0,different_public_sample:0,insufficient_evidence:0},failures:[]};
  try{for(const source of [input,extra].filter(Boolean))for(const {row}of Source.rows(source)){
    try{const result=audit(row);fs.writeSync(fd,JSON.stringify(result)+'\n');summary.records++;summary[result.preflightStatus==='frozen_before_match'?'frozenPreflight':'reconstructedPreflight']++;
      for(const player of result.players){summary[player.planObservation==='observed'?'observedPlans':'insufficientPlans']++;summary.voluntaryLossesForCounterfactual+=player.voluntaryLossReview;summary.matchupVisibleAgreement[player.opponentStyle.agreement]++;}
    }catch(error){summary.failures.push({id:row.id,error:error.message});}
  }}finally{fs.closeSync(fd);}
  fs.writeFileSync(path.join(output,'summary.json'),JSON.stringify(summary,null,2));console.log(JSON.stringify({...summary,failures:summary.failures.slice(0,5)},null,2));if(summary.failures.length)process.exitCode=1;return summary;
}
if(require.main===module)run(...process.argv.slice(2));
module.exports={SCHEMA,audit,run,apply};
