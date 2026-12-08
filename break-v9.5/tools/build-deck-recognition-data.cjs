'use strict';
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const source=require(path.join(root,'rules/data/cards.json')).cards;
const keep=new Set(['numeric','keyword','draw','draw_to_hand_size','retrieve','retrieve_slots','move','deck_selection','enter','ban_action','invalidate_skill','mill','watch','phase_jump']);
function compact(node){
  const out={kind:node.kind};
  for(const key of ['parameter','operation','value','keyword','count','actor','action','event','duration','destination']){
    if(['string','number'].includes(typeof node[key]))out[key]=node[key];
  }
  if(node.pool?.zone)out.from=node.pool.zone;
  if(node.pool?.filters?.type)out.type=node.pool.filters.type;
  if(node.filters?.exclude_operations)out.exclude=node.filters.exclude_operations;
  if(node.scope?.role)out.role=node.scope.role;
  return out;
}
function collect(program){
  const effects=[],costs=[];
  function walk(node){
    if(!node||typeof node!=='object')return;
    if(node.classification_role==='effect'&&keep.has(node.kind))effects.push(compact(node));
    if(node.classification_role==='payment'&&node.kind==='pay_guts')costs.push({kind:'pay_guts',count:node.count||0});
    for(const [key,value] of Object.entries(node)){
      if(['shared_rule_ids','category_tags','filters','scope','pool','target','condition','source','selector','evaluation_order'].includes(key))continue;
      if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);
    }
  }
  walk(program);
  return {effects:[...new Map(effects.map(x=>[JSON.stringify(x),x])).values()],costs:[...new Map(costs.map(x=>[JSON.stringify(x),x])).values()]};
}
const output={};
for(const card of source){
  const code=card.card_no.replace(/^HV-/,'');
  const effects=[],costs=[];
  for(const profile of card.profiles){const data=collect(profile.program);effects.push(...data.effects);costs.push(...data.costs);}
  if(effects.length||costs.length)output[code]={effects:[...new Map(effects.map(x=>[JSON.stringify(x),x])).values()],costs:[...new Map(costs.map(x=>[JSON.stringify(x),x])).values()]};
}
fs.writeFileSync(path.join(root,'deck-recognition-data.json'),JSON.stringify(output));
console.log('recognition profiles',Object.keys(output).length);
