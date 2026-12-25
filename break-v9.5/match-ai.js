/* BREAK 策略 AI（單一狀態 Match／break.host.v1）。Claude 2026-10-24。
   介面：BreakMatchAI.answer(match, request) → 合法 answer（與 host-choice.aiAnswer 相同封套）。
   作法：
   - 結構選擇（發球／接球／舉球／攻擊角色、重抽、付 Guts、棄牌）用規則：看自己的卡片數值與目前來球。
   - 會改變數值的選擇（Event、是否付費發動、效果對象、參數、模式、名稱、數量、接球或攔網）做短距模擬：
     複製對局 → 套用選項 → 由規則策略接手到下一個結構決策或真正交棒 → 靜態評分，取最高分。
     效果中暫由對手棄牌／選擇時，在資訊遮蔽的抽樣局面接續模擬，不提早當成換回合。
   - 公平性：以未知區剩餘牌池抽樣，不使用實際手牌位置、牌庫順序或未來亂數；目前請求已知的卡保留。
   純函式：不修改傳入的 match。 */
(function (root) {
'use strict';
const H = typeof module !== 'undefined' && module.exports ? require('./host-choice') : root.BreakHostChoice;
const {cloneState} = typeof module !== 'undefined' && module.exports ? require('./rules/state-clone') : root.BreakStateClone;
const Learned = typeof module !== 'undefined' && module.exports ? require('./ai-learning/network') : root.BreakLearnedValue;
const activeModel = typeof module !== 'undefined' && module.exports ? require('./ai-learning/active-model.json') : null;
let valueContext=null;
if(activeModel?.enabled){try{valueContext={model:Learned.validate(activeModel),scale:25};}catch{/* A corrupt optional model must not prevent the table from loading. */}}
const PARAMS = ['serve', 'block', 'receive', 'toss', 'attack'];
const STRUCTURAL = new Set(['event', 'receiver', 'setter', 'attacker', 'serve', 'turnEnd', 'defend', 'block', 'lossConfirm', 'mulligan', 'firstService', 'roll']);
const SIMULATE = new Set(['event', 'activate_payment', 'optional', 'skill', 'target', 'parameter', 'mode', 'name', 'move_count', 'draw_count', 'mill_count', 'payment_count', 'target_count', 'entry_count', 'trigger_order', 'defend']);
const VERSION=valueContext?activeModel.version:'evidence-v2-20261110';
const W = { hand: 3.5, handExtra: 1, handCap: 5, opponentHand: 0.85, offense: 4, offenseCap: 9, offenseExtra: 1, guts: 0.3, failReceive: 300, rally: 1000 };

const int = v => Number.isInteger(v) ? v : 0;
const K = m => m._kernel;
const printed = (m, id, p) => { const v = K(m).card(id).printed.parameters?.[p]; return Number.isInteger(v) ? v : null; };
const current = (m, id, p) => { const v = K(m).parameter(id, p); return Number.isInteger(v) ? v : null; };
const worth = (m, id) => { const c = K(m).card(id); return c.printed.type === 'character' ? PARAMS.reduce((s, p) => s + int(c.printed.parameters?.[p]), 0) : 4; };
const top = (m, p, area) => K(m).top(p, area);
const zone = (m, p, z) => K(m).zone(p, z);
const ball = m => K(m).state.ball;

// ---------- 複製與資訊遮蔽
function rng(seed) { let w = seed >>> 0; return () => { w = (w + 0x6D2B79F5) >>> 0; let t = w; t = Math.imul(t ^ t >>> 15, 1 | t); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
// deep: also copy the continuation baseline, needed when the copy will be masked.
function clone(m, deep=false) {
  const c = Object.create(Object.getPrototypeOf(m)), k = Object.create(Object.getPrototypeOf(m._kernel));
  Object.assign(k, m._kernel); k.state = cloneState(m._kernel.state, deep); k.depth = 0; k.draining = false; k.busy = false;
  Object.assign(c, { _kernel: k, epoch: m.epoch, _identity: m._identity, _answers: [], _cursor: 0, _eventPreview: null });
  return c;
}
function shuffle(a, r) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } }
function hideUnknown(m, me, seed) {
  const current=K(m).state,known=new Set(zone(m,me,'hand'));
  for(const c of Object.values(current.cards))if(!['hand','deck','sets'].includes(c.zone.split('.')[1]))known.add(c.id);
  const remember=value=>{if(typeof value==='string'&&current.cards[value])known.add(value);else if(value&&typeof value==='object')for(const v of Object.values(value))remember(v);};
  remember(current.match.pending?.options);remember(current.match.pending?.source);remember(current.match.pending?.context);
  for(const a of current.match.continuation?.answers||[])remember(a.value);
  // A pending choice resumes from its immutable baseline. Mask both snapshots;
  // fixed known slots retain cards already revealed/drawn during this step.
  for(let state=current;state;state=state.match?.continuation?.baseline){
    for(const p of [me,1-me]){
      const names=p===me?[p+'.deck']:[p+'.hand',p+'.deck'];
      const pool=names.flatMap(z=>state.zones[z]).filter(id=>!known.has(id)).sort();
      shuffle(pool,rng((seed^Math.imul(p+1,2246822519))>>>0));let i=0;
      for(const z of names)for(let j=0;j<state.zones[z].length;j++)if(!known.has(state.zones[z][j])){const id=pool[i++];state.zones[z][j]=id;state.cards[id].zone=z;}
    }
    state.rng={algorithm:'mulberry32-v1',word:seed>>>0,calls:0};
    state.match.seed=seed>>>0;if(state.match.rng)state.match.rng={...state.rng};
  }
}
function simulation(m,me,seed){const c=clone(m,true);hideUnknown(c,me,seed);return c;}

// ---------- 靜態評分（自己視角）
const handValue = n => W.hand * Math.min(n, W.handCap) + W.handExtra * Math.max(0, n - W.handCap);
// Hand counts are public. No opponent card identities are inspected here.
const resourceValue=(m,me)=>handValue(zone(m,me,'hand').length)-W.opponentHand*handValue(zone(m,1-me,'hand').length);
const offenseValue = o => W.offense * Math.min(o, W.offenseCap) + W.offenseExtra * Math.max(0, o - W.offenseCap);
function rallyOver(m, base) { return m._m.phase === 'finished' || m._m.rally !== base.rally || m._m.phase === 'loss' || m._m.pc === 'lossResolve' || m._m.pc === 'lossConfirm'; }
function evaluate(m, me, base) {
  if (rallyOver(m, base)) { const l = m._m.loser; if (l === me) return -W.rally; if (l === 1 - me) return W.rally; }
  const k = K(m), b = ball(m);
  let v = resourceValue(m,me);
  for (const a of PARAMS) v += W.guts * Math.max(0, zone(m, me, a).length - 1);
  if (b && b.owner === me) v += offenseValue(b.offense);
  else {
    const t = top(m, me, 'toss'), a = top(m, me, 'attack');
    if (t && a) v += offenseValue(int(current(m, t, 'toss')) + int(current(m, a, 'attack')));
    else if (t) v += W.offense * 0.5 * int(current(m, t, 'toss'));
    if (b && b.owner === 1 - me && k.state.turn.player === me) {
      const r = top(m, me, 'receive');
      if (r && ['receive', 'draw'].includes(k.state.turn.phase) && int(current(m, r, 'receive')) < b.offense) v -= W.failReceive;
    }
  }
  return v;
}

// ---------- 規則策略（模擬內部與結構決策共用）
function cardIds(r) { return r.options.filter(o => typeof o.value === 'string' && o.card).map(o => o.value); }
function best(list, score) { let b = null, s = -Infinity; for (const x of list) { const v = score(x); if (v > s) { s = v; b = x; } } return b; }
// A future receive/toss/attack line needs distinct physical cards and different
// adjacent names. Keep alternative entry names for duo cards.
function coverage(m,me,hand=zone(m,me,'hand')){
 const choices=['receive','toss','attack'].map(role=>{
  const groups=new Map();for(const id of hand){if(K(m).card(id).printed.type!=='character')continue;
   const value=printed(m,id,role);if(value===null)continue;const score=2+(value>0?3:0)+Math.min(6,Math.max(0,value))*.25;
   for(const name of K(m).entryNames(id)){const a=groups.get(name)||[];a.push({id,name,score});groups.set(name,a);}
  }
  // Only two other cards/names can be occupied. These bounds retain alternatives
  // without letting large hands turn the three-role matching into an unbounded search.
  const order=[...groups.values()].map(a=>a.sort((a,b)=>b.score-a.score).slice(0,3)).sort((a,b)=>b[0].score-a[0].score);
  return [{id:null,name:null,score:0},...order.slice(0,4).flat()];
 });let value=0;
 for(const r of choices[0])for(const s of choices[1]){
  if(r.id&&s.id&&(r.id===s.id||r.name===s.name))continue;
  for(const a of choices[2]){if(a.id&&(a.id===r.id||a.id===s.id||s.id&&a.name===s.name))continue;value=Math.max(value,r.score+s.score+a.score);}
 }
 return value;
}
function resourceCards(m,r,toHand=false){
 const ids=cardIds(r),selected=[];
 for(let i=0;i<r.input.min;i++){
  const score=id=>{const c=K(m).card(id),owner=c.owner,hand=zone(m,owner,'hand').filter(x=>!selected.includes(x));
   if(toHand){const held=[...hand,...selected.filter(x=>K(m).card(x).owner===owner)];return worth(m,id)+4*(coverage(m,owner,[...new Set([...held,id])])-coverage(m,owner,held));}
   const p=purpose(K(m).profile(id)),event=hand.includes(id)&&c.printed.type==='event'?3+(p.receive?5:0)+(p.resource?2:0):0;
   return -worth(m,id)-event-(hand.includes(id)?4*(coverage(m,owner,hand)-coverage(m,owner,hand.filter(x=>x!==id))):0);
  };
  const id=best(ids.filter(x=>!selected.includes(x)),score);if(id===null)break;selected.push(id);
 }
 return selected;
}
function rulesValue(m, r) {
  const me = r.actor, b = ball(m), off = b && b.owner !== me ? b.offense : 0, ids = cardIds(r);
  switch (r.kind) {
    case 'firstService': return r.options.some(o => o.value === 'serve') ? 'serve' : r.options[0].value;
    case 'mulligan': {
      // 起手要有能接（≥4）、能舉（≥1）、能攻（≥3）各一；其餘低價值角色放回
      const hand = ids.slice(), keep = new Set(), take = f => { const id = best(hand.filter(x => !keep.has(x) && f(x)), x => -worth(m, x)); if (id) keep.add(id); return !!id; };
      const ok = [take(x => int(printed(m, x, 'receive')) >= 4), take(x => int(printed(m, x, 'toss')) >= 1), take(x => int(printed(m, x, 'attack')) >= 3)].every(Boolean);
      if (ok) return [];
      return hand.filter(x => !keep.has(x) && K(m).card(x).printed.type === 'character' && worth(m, x) <= 6).slice(0, r.input.max);
    }
    case 'serve': return best(ids, x => 2 * int(printed(m, x, 'serve')) - 0.3 * worth(m, x));
    case 'receiver': {
      const ok = ids.filter(x => int(printed(m, x, 'receive')) >= off);
      return ok.length ? best(ok, x => -worth(m, x) + 0.5 * int(printed(m, x, 'receive'))) : best(ids, x => int(printed(m, x, 'receive')));
    }
    case 'setter': return best(ids, x => 3 * int(printed(m, x, 'toss')) - 0.3 * worth(m, x) - (int(printed(m, x, 'attack')) >= 3 ? 2 : 0));
    case 'attacker': return best(ids, x => 3 * int(printed(m, x, 'attack')) - 0.5 * worth(m, x));
    case 'block': {
      const max = Math.min(r.input.max, r.context?.block?.maxCount ?? r.input.max), order = ids.slice().sort((a, b) => int(printed(m, b, 'block')) - int(printed(m, a, 'block')));
      let cards = [];
      for (const id of order) { if (cards.length >= max) break; const next = { cards: [...cards, id], center: cards[0] || id }; if (H.checkValue(r, next).ok && (!m._blockLegal || m._blockLegal(me, next))) cards = next.cards; }
      if (!cards.length) return H.aiValue(r);
      return { cards, center: cards[0] };
    }
    case 'guts': case 'payment_cards': return resourceCards(m,r);
    case 'move_cards': {
      const toHand = /hand/.test(String(r.context?.destination || ''));
      return resourceCards(m,r,toHand);
    }
    case 'defend': return 'receive';
    case 'parameter': return preferredParameter(m,r)||H.aiValue(r);
    case 'event': return null;
    default: return H.aiValue(r);
  }
}
function legal(r, value) { return H.validate(r, H.makeAnswer(r, value)).ok; }
function safeRules(m, r) { const v = rulesValue(m, r); return v !== undefined && legal(r, v) ? v : H.aiValue(r); }
function preferredParameter(m,r){
 if(r.kind!=='parameter')return null;const id=r.context?.target?.id,role=id&&K(m).state.cards[id]?K(m).role(id):K(m).state.turn.phase;
 const value=['center_blocker','side_blocker'].includes(role)?'block':role;
 return r.options.some(o=>o.value===value)?value:null;
}
function parameterFirst(m,r,list){const value=preferredParameter(m,r),at=list.indexOf(value);if(value&&at>0)list.unshift(...list.splice(at,1));return list;}
// A skill may ask the opponent to discard/choose during our own turn. Resolve
// that response on the information-masked sample, then continue our turn.
function sameTurnResponse(m,r,me){return r.actor!==me&&r.origin==='kernel'&&K(m).state.stage==='rally'&&K(m).state.turn.player===me;}

// ---------- 候選與模擬
function candidates(r) {
  const t = r.input.type;
  if (t === 'single' || t === 'number') return r.options.map(o => o.value);
  if (t === 'cards' && r.input.min === r.input.max && r.input.max === 1) return r.options.map(o => [o.value]);
  return null;
}
function rollout(m0, me, value, seed, longHorizon) {
  const base = { rally: m0._m.rally };
  const m = simulation(m0, me, seed);
  try {
    let r = m.request(me); m.command({ kind: 'answer', answer: H.makeAnswer(r, value) });
    for (let i = 0; i < (longHorizon ? 40 : 12); i++) {
      if (rallyOver(m, base)) break;
      r = m.request(0) || m.request(1); if (!r) break;
      if (r.actor !== me&&!sameTurnResponse(m,r,me)) break;
      if (!longHorizon && r.actor===me&&STRUCTURAL.has(r.kind) && r.kind !== 'lossConfirm') break;
      m.command({ kind: 'answer', answer: H.makeAnswer(r, safeRules(m, r)) });
    }
  } catch (e) { return -Infinity; }
  return evaluate(m, me, base);
}
// easy＝原normal；normal＝原hard；hard＝完整自身回合＋有限後續窗口、留牌與門檻評分。
const LEVELS = {
  easy: { slip: 0, samples: 1, roles: false, block: true },
  normal: { slip: 0, samples: 2, roles: true, block: true },
  hard: { slip: 0, samples: 2, roles: true, block: true, planning: true },
};
const ROLE_KINDS = new Set(['receiver', 'setter', 'attacker', 'serve']);
function roleCandidates(m, r) {
  const ids = cardIds(r); if (ids.length < 2) return null;
  const pick = safeRules(m, r), rest = ids.filter(x => x !== pick);
  const score = x => { const p = { receiver: 'receive', setter: 'toss', attacker: 'attack', serve: 'serve' }[r.kind]; return int(printed(m, x, p)) - 0.2 * worth(m, x); };
  return [pick, ...rest.sort((a, b) => score(b) - score(a)).slice(0, 1)];
}
// Scripts describe purposes once for the entire library; no per-card AI branches.
const purposes=new WeakMap();
function purpose(profile){
 if(purposes.has(profile))return purposes.get(profile);
 const p={receive:false,attack:false,resource:false,control:false,guts:[]};
 const walk=n=>{if(!n||typeof n!=='object')return;if(n.kind==='numeric'){if(['receive','chosen'].includes(n.parameter))p.receive=true;if(['attack','toss','serve','chosen'].includes(n.parameter))p.attack=true;}if(['draw','retrieve','reveal_and_retrieve','draw_to_hand_size'].includes(n.kind))p.resource=true;if(['ban_action','invalidate_skill','force_judgment_failure'].includes(n.kind))p.control=true;if(n.kind==='pay_guts'&&Number.isInteger(n.count))p.guts.push(n.count);for(const v of Object.values(n))if(v&&typeof v==='object'){if(Array.isArray(v))v.forEach(walk);else walk(v);}};
 walk(profile.program);purposes.set(profile,p);return p;
}
function reserve(m,me){
 let v=0;const copies=new Map();
 for(const id of zone(m,me,'hand')){
  const c=K(m).card(id);if(c.printed.type!=='event')continue;
  const p=purpose(K(m).profile(id)),n=copies.get(c.cardNo)||0;copies.set(c.cardNo,n+1);
  v+=(2+(p.receive?5:0)+(p.attack?2:0)+(p.resource?2:0)+(p.control?3:0))/(1+n*.7);
 }
 return v;
}
function planningValue(m,me,base){
 if(rallyOver(m,base)){if(m._m.loser===me)return -W.rally;if(m._m.loser===1-me)return W.rally;}
 const k=K(m),hand=zone(m,me,'hand');let v=resourceValue(m,me)+reserve(m,me);
 // Preserve future role coverage and enough Guts for the exposed character's skill.
 v+=coverage(m,me,hand);
 for(const role of [...PARAMS,'side:0','side:1']){const n=Math.max(0,zone(m,me,role).length-1),id=top(m,me,role);v+=n*.8;if(id){const costs=purpose(k.profile(id)).guts.filter(c=>c>0);if(costs.length&&n>=Math.min(...costs))v+=3;}}
 const b=ball(m);
 if(b?.owner===me){
  // This is evaluated only on an information-masked sample, never the true hand.
  const defenses=zone(m,1-me,'hand').filter(id=>k.card(id).printed.type==='character').map(id=>printed(m,id,'receive')).filter(Number.isInteger),def=defenses.length?Math.max(...defenses):0,margin=b.offense-def;
  v+=margin>0?Math.max(0,def)*3+32+Math.min(10,margin)*.3:Math.max(0,b.offense)*3;
 }
 return v+learnedValue(m,me);
}
function learnedValue(m,me){if(!valueContext)return 0;try{const p=Learned.predict(valueContext.model,m,me);return Number.isFinite(p)?valueContext.scale*(2*p-1):0;}catch{return 0;}}
// Synchronous scoped inference keeps offline experiments separate from the
// promoted default; it never changes the Match or the card rules.
function withValueModel(model,run,{scale=25}={}){
 if(!Learned||!Number.isFinite(scale)||scale<0||scale>100||typeof run!=='function')throw Error('Invalid learned evaluator');
 Learned.validate(model);const previous=valueContext;valueContext={model,scale};
 try{const result=run();if(result&&typeof result.then==='function')throw Error('Learned evaluator callback must be synchronous');return result;}finally{valueContext=previous;}
}
function planningCandidates(r,limit=10){
 const list=(candidates(r)||[]).filter(v=>legal(r,v)),pass=list.findIndex(v=>v===null||v===false);
 // Keep pass even when a large request is truncated; ties prefer holding resources.
 if(pass>=0)list.unshift(...list.splice(pass,1));return list.slice(0,limit);
}
function planRules(m,r){
 // Use the same resource ordering in previews and in the real answer.
 if(r.kind==='parameter'){const value=preferredParameter(m,r);if(value&&legal(r,value))return value;}
 return safeRules(m,r);
}
const PLAN_COMMAND_LIMIT=96;
function planCommand(m,r,value,budget){if(--budget.left<0)throw Error('AI_PLAN_BUDGET');m.command({kind:'answer',answer:H.makeAnswer(r,value)});}
function finishPlan(m,me,base,windows=0,budget={left:PLAN_COMMAND_LIMIT}){
 for(let steps=0;steps<64;steps++){
  if(rallyOver(m,base))break;const r=m.request(0)||m.request(1);if(!r||r.actor!==me&&!sameTurnResponse(m,r,me))break;
  let value=planRules(m,r);
  if(r.actor===me&&windows>0&&['event','activate_payment','optional'].includes(r.kind)){
   const list=planningCandidates(r,2);let score=-Infinity;windows--;
   for(const next of list){const trial=clone(m);let n=-Infinity;try{planCommand(trial,trial.request(me),next,budget);finishPlan(trial,me,base,0,budget);n=planningValue(trial,me,base);}catch(e){if(budget.left<0)throw e;}if(n>score+1e-6){score=n;value=next;}}
  }
  planCommand(m,r,value,budget);
 }
 const pending=m.request(0)||m.request(1);if(!rallyOver(m,base)&&pending&&(pending.actor===me||sameTurnResponse(m,pending,me)))throw Error('AI_PLAN_BUDGET');
 return m;
}
function planningRollout(m,me,value,seed,budget={left:PLAN_COMMAND_LIMIT}){
 const trial=simulation(m,me,seed),base={rally:m._m.rally};
 try{planCommand(trial,trial.request(me),value,budget);finishPlan(trial,me,base,1,budget);return planningValue(trial,me,base);}catch{return -Infinity;}
}
function planningChoose(m,r,L,seed){
 let list=planningCandidates(r);
 if(ROLE_KINDS.has(r.kind)){const first=roleCandidates(m,r)||[safeRules(m,r)];list=[...new Set([...first,...cardIds(r)])].slice(0,4);}
 if(!list.length)return planRules(m,r);
 if(list.length===1)return list[0];
 parameterFirst(m,r,list);
 let value=list[0],score=-Infinity;const budget={left:PLAN_COMMAND_LIMIT},stats=list.map(value=>({value,sum:0,count:0,cost:0}));let comparable=[];
 // Compare candidates on one common sample before spending the second sample
 // on leading choices. A long first branch must not consume both samples and
 // leave every other choice unexamined; partial budget failures keep no score.
 for(let sample=0;sample<L.samples&&budget.left>0;sample++){
  const round=sample===0?stats:stats.filter(s=>s.count).slice().sort((a,b)=>b.sum/b.count-a.sum/a.count).slice(0,2);
  if(sample>0&&budget.left<round.reduce((n,s)=>n+s.cost,0))break;
  for(const s of round){if(budget.left<=0)break;const before=budget.left,n=planningRollout(m,r.actor,s.value,(seed+Math.imul(sample,0x632BE5AB))>>>0,budget);if(sample===0)s.cost=before-budget.left;if(Number.isFinite(n)){s.sum+=n;s.count++;}}
  // Only compare scores evaluated on the same sample set. Unsampled runners-up
  // must not beat two-sample leaders merely because their one sample was lucky.
  if(sample===0)comparable=stats.filter(s=>s.count).map(s=>({value:s.value,score:s.sum/s.count}));
  else if(round.length&&round.every(s=>s.count===sample+1))comparable=round.map(s=>({value:s.value,score:s.sum/s.count}));
 }
 for(const s of comparable)if(s.score>score+.25){score=s.score;value=s.value;}
 // Failed previews must not turn into automatic payment or throwing away a card.
 return Number.isFinite(score)?value:(list.includes(null)?null:list.includes(false)?false:planRules(m,r));
}
function choose(m, r, level = 'normal') {
  const L = LEVELS[level] || LEVELS.normal;
  if (r.input.type === 'ack') return true;
  if (r.context?.ineffectiveReason && r.options.some(o => o.value === false)) return false;
  const seed = (m._m.seed ^ Math.imul(m._m.decisionIndex + 1, 2654435761)) >>> 0;
  if(L.planning&&(SIMULATE.has(r.kind)||ROLE_KINDS.has(r.kind)))return planningChoose(m,r,L,seed);
  if (r.kind === 'defend' && !L.block && r.options.some(o => o.value === 'receive')) return 'receive';
  let list = SIMULATE.has(r.kind) ? candidates(r) : null, long = r.kind === 'defend';
  if (!list && L.roles && ROLE_KINDS.has(r.kind)) { list = roleCandidates(m, r); long = true; }
  if (!list || list.length < 2) return safeRules(m, r);
  list = parameterFirst(m,r,list.filter(v => legal(r, v)));const pass=list.find(v=>v===null||v===false);if(list.length>10){list=list.slice(0,10);if(pass!==undefined&&!list.includes(pass))list[9]=pass;} if (!list.length) return safeRules(m, r);
  if (L.slip && rng(seed ^ 0x9E3779B9)() < L.slip) return list[Math.floor(rng(seed)() * list.length)];
  let bestValue = list[0], bestScore = -Infinity;
  for (const value of list) {
    let score = 0;
    const n = long ? 1 : L.samples; // 長距模擬成本高，只抽樣一次
    for (let s = 0; s < n; s++) score += rollout(m, r.actor, value, (seed + Math.imul(s, 0x632BE5AB)) >>> 0, long);
    score /= n;
    if (score > bestScore + 1e-9) { bestScore = score; bestValue = value; }
  }
  return bestValue;
}
function answer(m, r, options = {}) {
  let value;
  try { value = choose(m, r, options.level); } catch (e) { value = undefined; }
  if (value === undefined || !legal(r, value)) return H.aiAnswer(r);
  return H.makeAnswer(r, value);
}
// 以暫時權重回答（調參／難度用）：同步執行，結束後還原
function answerWith(weights, m, r, options) { const saved = { ...W }; Object.assign(W, weights || {}); try { return answer(m, r, options); } finally { Object.assign(W, saved); } }
const api = { VERSION, LEVELS, answer, answerWith, withValueModel, rollout, choose, evaluate, rulesValue, clone, simulation, planningValue, planningCandidates, planningRollout, finishPlan, reserve, coverage, PLAN_COMMAND_LIMIT, W };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BreakMatchAI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
