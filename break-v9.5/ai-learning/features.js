/* Visible-information features shared by replay export and local neural inference. */
(function(root){'use strict';
const PARAMS=['serve','block','receive','toss','attack'],AREAS=['serve','block','side:0','side:1','receive','toss','attack'],PHASES=['serve','block','draw','receive','toss','attack'];
const SCHEMA='break-visible-rally-v1',clip=(v,s=1)=>Number.isFinite(v)?Math.max(-2,Math.min(2,v/s)):0;
const purposeCache=new WeakMap();function purpose(profile){if(purposeCache.has(profile))return purposeCache.get(profile);const flags=[0,0,0,0];function visit(n){if(!n||typeof n!=='object')return;if(['draw','retrieve','retrieve_slots','draw_to_hand_size','reveal_and_retrieve'].includes(n.kind))flags[0]=1;if(n.kind==='numeric'){if(['receive','chosen','all'].includes(n.parameter))flags[1]=1;if(['serve','toss','attack','chosen','all'].includes(n.parameter))flags[2]=1;}if(['watch','ban_action','invalidate_skill','force_judgment_failure'].includes(n.kind))flags[3]=1;for(const x of Object.values(n))if(x&&typeof x==='object'){if(Array.isArray(x))x.forEach(visit);else visit(x);}}visit(profile.program);purposeCache.set(profile,flags);return flags;}
function extract(m,me,{names=false}={}){const k=m._kernel,s=k.state,x=[],keys=[],push=(name,v,scale=1)=>{keys.push(name);x.push(clip(v,scale));};
 push('own_turn',s.turn.player===me?1:0);for(const phase of PHASES)push('phase_'+phase,s.turn.phase===phase?1:0);
 push('ball_own',s.ball?.owner===me?1:0);push('ball_present',s.ball?1:0);for(const kind of ['serve','attack','block'])push('ball_'+kind,s.ball?.kind===kind?1:0);push('ball_offense',s.ball?.offense||0,12);
 for(const [label,p]of [['self',me],['opponent',1-me]]){
  for(const [z,scale]of [['hand',12],['deck',40],['sets',2],['drop',40],['event',8]])push(label+'_'+z,k.zone(p,z).length,scale);
  push(label+'_event_over5',k.zone(p,'event').length>5?1:0);
  const dropped=k.zone(p,'drop').filter(id=>k.card(id).printed.type==='character');push(label+'_drop_names',new Set(dropped.map(id=>k.effectiveName(id))).size,12);
  for(const area of AREAS){const id=k.top(p,area),prefix=label+'_'+area;push(prefix+'_present',id?1:0);for(const param of PARAMS){const v=id?k.parameter(id,param):0;push(prefix+'_'+param,v==='dash'?-1:v,8);}push(prefix+'_guts',Math.max(0,k.zone(p,area).length-1),8);for(const year of [1,2,3])push(prefix+'_year'+year,id&&k.card(id).printed.year_tags.includes(year)?1:0);push(prefix+'_skill',id&&k.profile(id).program?1:0);}
 }
 // Only the acting player's hand identities are read. Opponent hand/deck/set
 // identities, own deck order, RNG, future commands and outcome never enter x.
 const hand=k.zone(me,'hand'),characters=hand.filter(id=>k.card(id).printed.type==='character');push('hand_characters',characters.length,12);push('hand_events',hand.length-characters.length,8);push('hand_names',new Set(characters.map(id=>k.card(id).printed.name)).size,10);
 for(const param of PARAMS){const values=characters.map(id=>k.card(id).printed.parameters[param]).filter(Number.isInteger);push('hand_'+param+'_legal',values.length,12);push('hand_'+param+'_positive',values.filter(v=>v>0).length,12);push('hand_'+param+'_max',values.length?Math.max(...values):0,8);push('hand_'+param+'_mean',values.length?values.reduce((a,b)=>a+b,0)/values.length:0,8);}
 const masks=Array(8).fill(0);for(const id of characters){const p=k.card(id).printed.parameters;let mask=0;for(const [i,role]of ['receive','toss','attack'].entries())if(p[role]>0)mask|=1<<i;masks[mask]++;}masks.forEach((n,i)=>push('hand_role_mask'+i,n,12));for(const year of [1,2,3])push('hand_year'+year,characters.filter(id=>k.card(id).printed.year_tags.includes(year)).length,12);
 const purposes=[0,0,0,0];for(const id of hand){const flags=purpose(k.profile(id));flags.forEach((v,i)=>purposes[i]+=v);}purposes.forEach((n,i)=>push('hand_purpose'+i,n,8));
 if(x.some(v=>!Number.isFinite(v)))throw Error('Non-finite learned feature');return names?{schema:SCHEMA,names:keys,values:x}:x;
}
const api={SCHEMA,extract};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.BreakLearnedFeatures=api;
})(typeof globalThis!=='undefined'?globalThis:this);
