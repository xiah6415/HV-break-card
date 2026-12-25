/* Single-state match core. No legacy Game/import/projection dependency. */
'use strict';
const StatusView=require('./status-view');
const ParameterView=require('./parameter-view');
const {Kernel,distinctNameOptions,IllegalAction}=require('./core');
const {cloneState,cloneLog}=require('./state-clone');
const runtime=require('./runtime-data.json');
const library=require('../card-library');
const host=require('./host-contract');
const copy=x=>JSON.parse(JSON.stringify(x));
const identity=cards=>JSON.stringify(Object.values(cards||{}).map(c=>[c.id,c.owner,c.cardNo,c.profileId]).sort((a,b)=>a[0].localeCompare(b[0])));
const full=c=>library.card(c).number;
const short=c=>c.replace(/^HV-?/,'');
const prompts={firstService:'擲骰勝者：選擇先發或先接',roll:'確認首球發球方，開始調度',mulligan:'選擇要放回重抽的手牌',serve:'選擇發球角色',defend:'選擇接球或攔網',block:'選擇攔網角色與中攔',ack:'抽牌階段：確認抽1張',receiver:'選擇接球角色',setter:'選擇舉球角色',attacker:'選擇攻擊角色',event:'選擇要使用的卡片，或繼續',turnEnd:'確認結束回合；交棒前仍可喊Loss',lossConfirm:'本球無法繼續，請確認喊Loss',target:'選擇效果對象',activate_payment:'是否支付費用發動效果？',payment_cards:'選擇用來支付費用的牌',move_cards:'選擇要移動的牌',guts:'選擇要支付的Guts',parameter:'選擇要調整的數值'};
const CORE_VERSION='break.match.local.3';
// The preceding catalog is byte-for-byte identical; only the opt-in choice
// transaction shape changed. Old snapshots continue on their original path.
const PRE_BATCH_FINGERPRINT='003b5836b2e4e8f0ef36bdad559eee5ee35ef2ed56ec2b254d9b07a6ffda13bf';
const PRE_RETRIEVE_FINGERPRINT='6eef6290eec0c16cb9e021735566768c7b68b0782a13f49673997bf31131837a';
const PRE_PAYMENT_PREVIEW_FINGERPRINT='b1f9486918a21f1d8ce3b59b834629d71071902870c9cbf4cc74860459d6b030';
function rewriteFingerprint(state,value){
 state.fingerprint=value;state.match.catalogFingerprint=value;state.match.rulesVersion=value;
 if(state.match.continuation?.baseline)rewriteFingerprint(state.match.continuation.baseline,value);
}
const signature=r=>JSON.stringify({actor:r.actor,origin:r.origin,kind:r.kind,input:r.input,options:r.options,context:r.context,source:r.source,canLoss:r.canLoss,canManual:r.canManual});
const migratedLossSignature=(old,current)=>{try{const a=JSON.parse(old),b=JSON.parse(current);if(a.canLoss!==true||b.canLoss!==false)return false;delete a.canLoss;delete b.canLoss;return JSON.stringify(a)===JSON.stringify(b);}catch{return false;}};
class Boundary extends Error {constructor(request,state){super('Decision boundary');this.request=request;this.state=state;}}
// Presentation boundaries wrap the unchanged rules draw. Existing catalog fingerprints
// and saves remain valid; only explicitly enabled new matches add these decisions.
class InteractiveKernel extends Kernel {
 // Same transaction as Kernel._atomic, with a shared-data checkpoint for rollback.
 _atomic(fn){
  this._requireIdle('Reentrant settlement is not allowed');const saved=cloneState(this.state);this.busy=true;
  try{const result=fn();this.assertState();this.state.revision++;return result;}catch(e){this.state=saved;throw e;}finally{this.busy=false;this.depth=0;this.draining=false;}
 }
 _requireIdle(message){if(this.busy)throw new IllegalAction(message);}
 // Internal checkpoints share frozen data: never expose or edit them. Public
 // snapshot()/restore() keep returning and taking fully independent copies.
 checkpoint(){this._requireIdle('Snapshot requires a settlement boundary');return cloneState(this.state);}
 rewind(checkpoint){this.adopt(cloneState(checkpoint));}
 // Takes ownership of a checkpoint that nobody else will use again.
 adopt(checkpoint){this._requireIdle('Restore requires a settlement boundary');const old=this.state;this.state=checkpoint;try{this.assertState();}catch(e){this.state=old;throw e;}}
 _draw(player,n,ctx,origin='skill',operation='draw'){
  const interactive=origin==='skill'&&n>0&&this.state.match?.interactiveDraws&&this.state.match.wantsAck[player];
  if(!interactive)return super._draw(player,n,ctx,origin,operation);
  const allowed=this._handAllowed(player,ctx,origin),available=allowed?Math.min(n,this.zone(player,'deck').length):0;
  if(available&&this._decide('drawConfirm',ctx,[true],{player,drawCount:available,requestedCount:n})!==true)throw Error('Confirm skill draw');
  const ids=super._draw(player,n,ctx,origin,operation);
  const result=this._decide('drawResult',ctx,ids,{player,count:0,drawCount:ids.length,requestedCount:n,...(!ids.length?{drawReason:allowed?'牌庫已空，沒有抽到牌':'目前效果禁止將牌加入手牌'}:{}),visibility:'private'});
  if(!Array.isArray(result)||result.length)throw Error('Confirm draw result');return ids;
 }
 _run(node,ctx){
  if(node.kind==='draw'&&this.state.match?.interactiveDraws){const player=this.owner(node.actor,ctx);if(!this._handAllowed(player,ctx)){ctx.bind.drawn=this._draw(player,node.count,ctx);return false;}}
  return super._run(node,ctx);
 }
}
class Match {
 constructor({id='pilot',seed=1,decks,mode='strict',wantsAck=[true,true],interactiveDraws=false,openingCoin=false,simultaneousMulligan=false,multiSelectV2=false}={}) {
  if(!['strict','numeric'].includes(mode))throw Error('UNSUPPORTED_MODE');
  if(!Array.isArray(decks)||decks.length!==2)throw Error('Two decks required');
  for(const deck of decks){if(deck.length!==40)throw Error('Deck requires 40 cards');if(deck.filter(c=>library.card(c)?.kind==='E').length>8)throw Error('At most 8 Events');for(const c of deck){const grant=library.permission(c);if(!['basic','shared'].includes(grant?.kind))throw Error('PILOT_UNSUPPORTED_SKILL: '+c);}}
  this._kernel=new InteractiveKernel({catalog:runtime.catalog,ruleIds:runtime.ruleIds,fingerprint:runtime.fingerprint,mode:'live',practiceDrawBeforeReceive:true});
  this._kernel.state.rng={algorithm:'mulberry32-v1',word:seed>>>0,calls:0};
  this.epoch=1;
  this._kernel.state.match={contractVersion:'break.state.v1',hostVersion:'break.host.v1',id,mode,rulesVersion:runtime.fingerprint,catalogFingerprint:runtime.fingerprint,phase:'setup',seed:seed>>>0,pc:'firstService',rally:0,turnNo:0,server:null,firstServer:null,dice:null,diceWinner:null,firstServiceChoice:null,loser:null,lossReason:null,winner:null,outgoing:null,roleTotals:[{},{}],pending:null,decisionIndex:0,history:[],notices:[],continuation:null,wantsAck:[...wantsAck],setupIndex:0};
  this._m.coreVersion=CORE_VERSION;this._m.paymentPreviewV2=true;if(interactiveDraws)this._m.interactiveDraws=true;
  if(simultaneousMulligan)this._m.simultaneousMulligan=true;
  if(multiSelectV2)this._m.multiSelectV2=true;
  // Same shuffle/dice consumption as old Game; IDs assigned after initial shuffle.
  for(let p=0;p<2;p++){const cards=decks[p].map(c=>library.requirePlayable(c,mode));this._shuffleArray(cards);for(const c of cards)this._kernel.addCard(full(c),p,'deck');}
  this._identity=identity(this._kernel.state.cards);
  let a,b;do{a=1+Math.floor(this._random()*6);b=1+Math.floor(this._random()*6);}while(a===b);
  this._m.dice=[a,b];this._m.diceWinner=a>b?0:1;
  if(openingCoin){this._m.openingCoin=true;this._m.coin=null;this._m.dice=null;this._m.diceWinner=null;this._m.pc='coinGuess';}
  this._pump();
 }
 get _m(){return this._kernel.state.match;}
 _random(){return this._kernel._random();}
 _shuffleArray(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(this._random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}}
 _zone(p,z){return this._kernel.zone(p,z);}
 _code(id){return short(this._kernel.card(id).cardNo);}
 _cards(p,role){const k=this._kernel;return this._zone(p,'hand').filter(id=>k.card(id).printed.type==='character'&&k.card(id).printed.parameters[role]!=='dash'&&this._canEnter(p,id,role));}
 _canEnter(p,id,role){const k=this._kernel,c=k.card(id),other=role==='toss'?k.top(p,'receive'):role==='attack'?k.top(p,'toss'):null;return k.entryNames(id).some(name=>(!other||k.effectiveName(other)!==name)&&k.permission({action:'enter_character',player:p,origin:'rule',role:role==='block'?'center_blocker':role,entryOrigin:'hand',entryCount:role==='block'?(k.state.turn.blockEntries?.[p]||0)+1:1,entryCounts:k._entryCounts(p,'hand'),name,printed:c.printed}).allowed);}
 _options(values){return values.map((value,i)=>{const c=typeof value==='string'?this._kernel.state.cards[value]:null,labels={serve:'發球',receive:'接球',block:'攔網',toss:'舉球',attack:'攻擊',heads:'正面',tails:'反面',true:'確認／發動',false:'不發動',null:'不使用，繼續',deck_top:'放回牌庫頂',deck_bottom:'放回牌庫底'};return {id:c?value:'option-'+i,value,label:c?c.printed.display_name||c.printed.name:labels[String(value)]||String(value),...(c?{card:{id:value,incarnation:c.incarnation,cardNo:c.cardNo,name:c.printed.display_name||c.printed.name,effectiveName:this._kernel.effectiveName(value),entryNames:this._kernel.entryNames(value),...(this._m.multiSelectV2?{affiliationTags:c.printed.affiliation_tags}:{}),zone:c.zone}}:{})};});}
 _opponentEffectChoice(actor,origin,source){return origin==='kernel'&&!!source?.id&&this._kernel.state.cards[source.id]?.owner!==undefined&&this._kernel.state.cards[source.id].owner!==actor;}
 _ask(kind,actor,input,values,context={},origin='game',source=null,uiPresentation=null){
  const r={protocol:'break.host.v1',matchId:this._m.id,requestId:this._m.id+':'+this.epoch+':'+this._m.decisionIndex,epoch:this.epoch,revision:this._kernel.state.revision,decisionIndex:this._m.decisionIndex,actor,origin,kind,prompt:context.prompt||prompts[kind]||'請選擇合法選項',input,options:this._options(values).map(o=>({...o,...(context.modeLabels?{label:context.modeLabels[o.value]||o.label}:{}),...(context.optionCards?.[o.value]?{card:context.optionCards[o.value]}:{})})),context,source,timing:this._kernel.state.turn.phase,canLoss:this._m.phase==='rally'&&this._kernel.state.stage==='rally'&&actor===this._kernel.state.turn.player&&!this._opponentEffectChoice(actor,origin,source)&&!['roll','mulligan','lossConfirm'].includes(kind),canManual:false};
  if(uiPresentation)r.uiPresentation=uiPresentation;
  r.canManual=this._m.mode==='numeric'&&origin==='game'&&r.canLoss&&this._m.pc!=='manualApply';
  const sig=signature(r);
  if(this._cursor<this._answers.length){const a=this._answers[this._cursor++];if(a.signature!==sig&&!(this._opponentEffectChoice(actor,origin,source)&&migratedLossSignature(a.signature,sig)))throw Error('Replay decision diverged: '+kind);return copy(a.value);}
  // A suspended choice is a transaction boundary, not a public mid-operation
  // snapshot; the immutable step baseline + answer tape resumes it atomically.
  throw new Boundary(r,cloneState(this._kernel.state));
 }
 _eventChoicePossible(answer){
  const probe=new InteractiveKernel({catalog:runtime.catalog,ruleIds:runtime.ruleIds,fingerprint:runtime.fingerprint,mode:'live',practiceDrawBeforeReceive:true}),base=this._eventPreview.base,id=this._eventPreview.id,prefix=[...this._eventPreview.answers,copy(answer)],budget={left:256};
  class NeedChoice extends Error{constructor(request){super('Preview boundary');this.request=request;}}
  function* choices(r){
   if(r.count!=null){const pick=[];function* walk(start){if(pick.length===r.count){
    if(r.groupChoices&&!r.groupChoices.every(g=>pick.filter(id=>g.ids.includes(id)).length===g.count))return;
    if(r.groupConstraints&&!probe._retrieveCompatible(pick,r.groupConstraints))return;
    yield [...pick];return;
   }for(let i=start;i<=r.options.length-(r.count-pick.length);i++){pick.push(r.options[i]);yield* walk(i+1);pick.pop();}}yield* walk(0);return;}
   yield* [...r.options].reverse();
  }
  function possible(answers){
   if(--budget.left<0)throw Error('Event choice preflight limit');probe.rewind(base);let cursor=0;
   probe.choose=r=>{if(cursor<answers.length)return copy(answers[cursor++]);throw new NeedChoice(r);};
   try{probe.playEvent(id);return true;}catch(e){if(e instanceof NeedChoice){for(const value of choices(e.request))if(possible([...answers,value]))return true;return false;}if(e.code==='ILLEGAL_ACTION'||e.code==='REQUIRES_REVIEW'&&e.message==='OPEN-EVENT-NO-CHANGE')return false;throw e;}
  }
  return possible(prefix);
 }
 _native(req){
  const cards=['target','payment_cards','move_cards','guts','entry','revealResult','drawResult'].includes(req.kind);
  const numbers=['target_count','payment_count','move_count','draw_count','mill_count','entry_count'].includes(req.kind);
  const input=['external_action','external_result','drawConfirm'].includes(req.kind)?{type:'ack'}:cards?{type:'cards',min:req.count,max:req.count,ordered:!!req.ordering}:numbers?{type:'number'}:{type:'single'};
  const options=this._eventPreview?req.options.filter(value=>(value!==0&&value!==false)||this._eventChoicePossible(value)):req.options;
  const destinations={deck_top:'牌庫頂',deck_bottom:'牌庫底',hand:'手牌',drop:'棄牌區',event:'Event區'};
  const destination=String(req.destination||'').split('.').at(-1),placement=destinations[destination]||'指定位置';
  const triggerLabels={},triggerCards={};
  if(req.kind==='trigger_order')for(const value of req.options){
   const job=this._kernel.state.queue.find(q=>q.id===value),card=job?.source?.id?this._kernel.state.cards[job.source.id]:null;
   const type=job?.covered?'被覆蓋時效果':job?.generated?'已觸發效果':'登場時效果';
   triggerLabels[value]=(card?card.printed.display_name||card.printed.name:'效果')+' · '+type+(card?'（'+short(card.cardNo)+'）':'');
   if(card)triggerCards[value]={id:card.id,incarnation:card.incarnation,cardNo:card.cardNo,name:card.printed.display_name||card.printed.name,zone:card.zone};
  }
  const handDiscard=req.kind==='move_cards'&&req.destination?.endsWith('.drop')&&req.options.length>0&&req.options.every(id=>this._kernel.card(id).zone===req.player+'.hand');
  const prompt=req.kind==='drawConfirm'?`請抽 ${req.drawCount} 張牌`:req.kind==='drawResult'?req.drawReason||`已抽 ${req.drawCount} 張牌，請確認本次抽到的卡片，再繼續結算`:['external_action','external_result'].includes(req.kind)?req.actionLabel+(req.kind==='external_action'?'；完成後確認':'；確認結果後結算效果'):req.kind==='reveal'?`點擊查看牌庫頂 ${req.top_count} 張`:req.kind==='revealResult'?req.purpose==='effect'?'公開的牌：確認後依卡片條件結算，再放回牌庫底':req.purpose==='retrieve'?'公開牌：確認後符合條件者加入手牌，未符合則放回牌庫底':req.eligible_count?'確認查看的卡片，再選擇加入手牌':'沒有符合的牌；確認後安排放回牌庫':req.kind==='trigger_order'?'選擇下一個先結算的效果；其餘效果仍會依序處理':req.ordering?`安排放回${placement}的順序（先選的先抽到）`:req.kind==='mode'?req.effectModes?'選擇1項效果':req.keywordOutgoing?'選擇回球進攻值':'其餘牌放回牌庫頂或底？':null;
  const answer=this._ask(req.kind,req.player,input,options,{...(prompt?{prompt}:{}),...(req.kind==='trigger_order'?{modeLabels:triggerLabels,optionCards:triggerCards}:{}),...(req.ordering?{ordering:true}:{}),...(req.groupConstraints?{groupConstraints:req.groupConstraints}:{}),...(req.groupChoices?{groupChoices:req.groupChoices}:{}),...(req.selectionAction==='exchange'?{selectionAction:req.selectionAction,prompt:req.kind==='move_count'?'是否交換兩側各1張？':'選擇交換的卡片'}:{}),...(req.effectDescription?{effectDescription:req.effectDescription,prompt:'是否執行：'+req.effectDescription+'？'}:{}),...(req.effectModes?{effectModes:true,modeLabels:req.modeLabels}:{}),...(req.count!=null?{count:req.count}:{}),...(['drawConfirm','drawResult'].includes(req.kind)?{drawCount:req.drawCount,requestedCount:req.requestedCount,visibility:'private'}:{}),...(req.destination?{destination:req.destination}:{}),...(req.target?{target:req.target}:{}),...(req.payment?{payment:req.payment}:{}),...(req.ineffectiveReason?{ineffectiveReason:req.ineffectiveReason,prompt:req.ineffectiveReason+' 是否仍支付費用？'}:{})},'kernel',req.source?{id:req.source,incarnation:this._kernel.card(req.source).incarnation,cardNo:this._kernel.card(req.source).cardNo}:null,handDiscard?{handDiscard:true,count:req.count}:req.kind==='revealResult'?{purpose:req.purpose||null,eligibleCount:req.eligible_count??null}:null);
  if(this._eventPreview)this._eventPreview.answers.push(copy(answer));return answer;
 }
 _pump(){
  for(let loops=0;loops<2000;loops++){
   if(this._m.pending||this._m.phase==='finished')return;
   const cont=this._m.continuation;
   const baseline=cont?cont.baseline:this._kernel.checkpoint();
   const meta={history:cloneLog(this._m.history),decisionIndex:this._m.decisionIndex};
   this._answers=cont?copy(cont.answers):[];this._cursor=0;
   this._kernel.rewind(baseline);Object.assign(this._m,meta,{pending:null,continuation:null});
   this._kernel.choose=req=>this._native(req);
   try{this._step();if(this._kernel.state.forcedLoss){const lost=this._kernel.state.forcedLoss;delete this._kernel.state.forcedLoss;this._lose(lost.reason);}else if(this._kernel.state.keywordOutgoing?.turn===this._kernel.state.turn.id&&this._kernel.state.turn.phase==='end'&&this._m.pc!=='turnEnd'){this._kernel.advancePhase('end');this._m.outgoingType='attack';this._next('turnEnd');}else if(this._kernel.state.turn.phase==='draw'&&['blockEvent','blockJudge'].includes(this._m.pc)){this._cleanupSides(this._m.actor);this._next('drawAck');}if(this._cursor!==this._answers.length)throw Error('Unconsumed replay answers');}
   catch(e){if(!(e instanceof Boundary))throw e;this._kernel.adopt(e.state);Object.assign(this._m,meta,{pending:e.request,continuation:{baseline,answers:this._answers}});return;}
  }
  throw Error('Match transition limit');
 }
 _next(pc){this._m.pc=pc;}
 _move(id,p,z){this._kernel._atomic(()=>this._kernel._move(id,p,z,this._kernel._context(id,p),'rule'));}
 _setPhase(phase){if(this._kernel.state.turn.phase!==phase||this._kernel.state.turn.step!=='free')this._kernel.advancePhase(phase);}
 _notice(type,payload){this._m.notices.push({type,rally:this._m.rally,...payload});if(['serve','turn','loss'].includes(type))this._kernel._logPublic({type:'rally_notice',notice:type,player:payload.player??this._m.actor,reason:payload.reason||'',offense:payload.ball?.offense??payload.ball?.off??null});}
 _begin(p,phase){
  delete this._m.outgoingResolution;
  if(!this._m.turnNo){this._kernel.state.turn={id:1,player:p,phase,step:'free'};}
  else {this._kernel.state.stage='rally';this._kernel.state.turn.step='cleaned';this._kernel.beginTurn(p,phase);}
  this._m.turnNo=this._kernel.state.turn.id;this._m.actor=p;this._m.roleTotals[p]={};if(this._m.lastTurnParameters)this._m.lastTurnParameters[p]=null;
 }
 _lose(reason){this._m.loser=this._m.actor;this._m.lossReason=reason;this._next(this._m.wantsAck[this._m.actor]?'lossConfirm':'lossResolve');}
 _param(p,area){const id=this._kernel.top(p,area);return id?this._kernel.parameter(id,area):0;}
 _probe(fn){const saved=this._kernel.checkpoint(),choose=this._kernel.choose;this._kernel.choose=r=>{
   if(r.groupChoices)return r.groupChoices.flatMap(g=>g.ids.slice(0,g.count));
   if(r.groupConstraints){const pick=[];const search=start=>{if(pick.length===r.count)return true;for(let i=start;i<r.options.length;i++){pick.push(r.options[i]);if(this._kernel._retrieveCompatible(pick,r.groupConstraints)&&search(i+1))return true;pick.pop();}return false;};return search(0)?pick:[];}
   return r.count!=null?r.options.slice(0,r.count):r.options.includes(true)?true:r.options.length&&r.options.every(Number.isInteger)?Math.max(...r.options):r.options[0];
  };try{return fn();}catch(e){if(e.code==='ILLEGAL_ACTION'||e.code==='REQUIRES_REVIEW'&&e.message==='OPEN-EVENT-NO-CHANGE')return false;throw e;}finally{this._kernel.adopt(saved);this._kernel.choose=choose;}}
 _playable(p){const k=this._kernel,phase=k.state.turn.phase;return [...this._zone(p,'hand')].filter(id=>{const pr=k.profile(id),a=pr.activation;if(!pr.runtime_approved||!['event','active'].includes(a?.skill_type))return false;if(pr.limit&&k.state.locks.some(l=>l.player===p&&l.turn===k.state.turn.id&&l.name===k.effectiveName(id)))return false;if(!a.activation_phases.includes(phase))return false;const result=this._probe(()=>k.card(id).printed.type==='event'?k.playEvent(id):k.useSkill(id));return !!result&&(result.performed||result.played);});}
 _event(next){const p=this._m.actor,opts=this._playable(p);if(!opts.length){
  // Consume an already-recorded empty numeric window from a pre-update snapshot,
  // without creating that window for new play or replay.
  if(this._m.mode==='numeric'&&this._cursor<this._answers.length)this._ask('event',p,{type:'single'},[null]);
  this._next(next);return;}const id=this._ask('event',p,{type:'single'},[...opts,null]);if(id===null){this._next(next);return;}if(this._kernel.card(id).printed.type==='event'){this._eventPreview={base:this._kernel.checkpoint(),id,answers:[]};try{this._kernel.playEvent(id);}finally{this._eventPreview=null;}}else this._kernel.useSkill(id);}
 _pick(role,kind,next){const p=this._m.actor,ids=this._cards(p,role);if(!ids.length){this._lose('沒有能'+({serve:'發球',receive:'接球',toss:'舉球',attack:'攻擊'}[role])+'的角色');return;}const entrySkillIds=ids.filter(id=>this._probe(()=>{const n=this._kernel.state.publicLog.length;this._kernel.enter(id,role);return this._kernel.state.publicLog.slice(n).some(e=>e.type==='skill_resolved'&&e.source===id);}));const id=this._ask(kind,p,{type:'single'},ids,entrySkillIds.length?{entrySkillIds}:{});this._kernel.enter(id,role);this._m.roleTotals[p][role]=this._param(p,role);this._next(next);}
 _blockMax(p){const k=this._kernel;return [3,2,1].find(n=>k.permission({action:'enter_character',player:p,origin:'rule',role:'center_blocker',entryOrigin:'hand',entryCount:(k.state.turn.blockEntries?.[p]||0)+n,entryCounts:k._entryCounts(p,'hand',n),name:'',printed:{position_tags:[],parameters:{receive:'dash'}}}).allowed)||0;}
 _blockLegal(p,answer){const k=this._kernel,ids=answer?.cards;if(!Array.isArray(ids)||!ids.length||ids.length>this._blockMax(p)||new Set(ids).size!==ids.length||!ids.includes(answer.center)||!ids.every(id=>this._cards(p,'block').includes(id)))return false;return distinctNameOptions(ids.map(id=>k.entryNames(id))).length>0;}
 previewBlockSkills(answer){
  if(this._m.pending?.kind!=='block'||!this._blockLegal(this._m.actor,answer))return [];
  return this._probe(()=>{const start=this._kernel.state.publicLog.length;this._enterBlock(answer);return [...new Set(this._kernel.state.publicLog.slice(start).filter(e=>e.type==='skill_resolved'&&answer.cards.includes(e.source)).map(e=>e.source))];})||[];
 }
 _enterBlock(answer){if(!this._blockLegal(this._m.actor,answer))throw Error('Invalid blockers');this._kernel.enterBlock(answer.cards,answer.center);}
 _cleanupSides(p){for(const z of ['side:0','side:1'])for(const id of [...this._zone(p,z)])this._move(id,p,'drop');}
 _outgoing(){const p=this._m.actor,t=this._m.outgoingType;return {kind:t,owner:p,offense:t==='serve'?this._param(p,'serve'):t==='block'?0:this._param(p,'toss')+this._param(p,'attack')};}
 _resolvedOutgoing(){
  const k=this._kernel,base=this._outgoing(),override=k.state.keywordOutgoing,activeOverride=override?.turn===k.state.turn.id&&override.player===this._m.actor?override:null,kind=activeOverride?.kind||base.kind;
  const effects=k.state.effects.filter(e=>e.kind==='keyword'&&e.actor===this._m.actor&&k.active(e)&&e.keyword===(kind==='block'?'doshat':kind==='attack'?'feint':null)),signature=JSON.stringify([k.state.turn.id,kind,activeOverride,effects.map(e=>e.id).sort()]);
  if(this._m.outgoingResolution?.signature!==signature)this._m.outgoingResolution={signature,fixed:!!activeOverride||effects.length>0,value:{...base,...k.outgoing(base.kind,base.offense)}};
  return this._m.outgoingResolution.fixed?copy(this._m.outgoingResolution.value):base;
 }

 _step(){
  const p=this._m.actor,k=this._kernel;
  switch(this._m.pc){
   case 'manualApply': {
    const action=this._m.manualAction,actor=this._m.actor,player=action.player??actor;
    if(action.kind==='discard'&&player!==actor&&!action.ref){const id=this._ask('discard',player,{type:'single'},[...this._zone(player,'hand')],{prompt:'手動調整：請自行選1張手牌棄掉'});action.ref={id,incarnation:k.card(id).incarnation};}
    k._atomic(()=>{const ctx=k._context(null,actor);
     if(action.kind==='draw')k._draw(player,1,ctx,'rule');
     else if(action.kind==='discard')k._move(action.ref.id,player,'drop',ctx,'manual');
     else{const node={kind:'numeric',operation:'add',parameter:action.kind==='ball'?'offense':action.parameter,value:action.delta,target:action.kind==='ball'?'opponent_ball':'$target',target_scope:{mode:'single',binding:'reference',membership:'snapshot_on_resolution'},duration:'current_turn_cleanup_or_role_exit'};if(action.ref)ctx.bind.target=action.ref;k._numeric(node,ctx);}
     k._drain();k.state.publicLog.push({type:'manual',actor,action:copy(action)});
    });
    const pc=this._m.manualReturnPc;delete this._m.manualAction;delete this._m.manualReturnPc;this._next(pc);break;
   }
   case 'coinGuess': {const guess=this._ask('coinGuess',0,{type:'single'},['heads','tails'],{prompt:'猜硬幣正面或反面；猜中可選先發或先接'}),result=this._random()<0.5?'heads':'tails';this._m.coin={guess,result,guesser:0,winner:guess===result?0:1};this._m.diceWinner=this._m.coin.winner;this._next('firstService');break;}
   case 'firstService': {const w=this._m.diceWinner,c=this._ask('firstService',w,{type:'single'},['serve','receive'],{...(this._m.openingCoin?{coin:this._m.coin,prompt:'猜硬幣勝方：選擇先發或先接'}:{dice:this._m.dice}),winner:w});this._m.firstServiceChoice=c;this._m.server=this._m.firstServer=c==='serve'?w:1-w;this._m.rollIndex=0;this._next('roll');break;}
   case 'roll': {const i=this._m.rollIndex;if(i<2){if(this._m.wantsAck[i])this._ask('roll',i,{type:'ack'},[true],{...(this._m.openingCoin?{coin:this._m.coin}:{dice:this._m.dice}),winner:this._m.diceWinner,choice:this._m.firstServiceChoice,server:this._m.server});this._m.rollIndex++;}else this._next('setupDraw');break;}
   case 'setupDraw': {const q=this._m.setupIndex===0?this._m.server:1-this._m.server;if(this._m.simultaneousMulligan){if(this._m.setupIndex===0){k.drawRule(this._m.server,6);k.drawRule(1-this._m.server,6);}}else k.drawRule(q,6);this._m.setupPlayer=q;this._next('mulligan');break;}
   case 'mulligan': {const q=this._m.setupPlayer,hand=[...this._zone(q,'hand')],ids=this._ask('mulligan',q,{type:'cards',min:0,max:hand.length,ordered:false},hand,{role:q===this._m.server?'serve':'receive'});if(ids.length){for(const id of [...ids].sort((a,b)=>hand.indexOf(b)-hand.indexOf(a)))this._move(id,q,'deck');this._shuffleArray(this._zone(q,'deck'));k.drawRule(q,ids.length);}for(let i=0;i<2;i++)this._move(k.top(q,'deck'),q,'sets');this._m.setupIndex++;this._next(this._m.setupIndex<2?'setupDraw':'rallyStart');break;}
   case 'rallyStart': this._m.phase='rally';this._m.rally++;this._begin(this._m.server,'serve');this._notice('serve',{player:this._m.server});this._next('serve');break;
   case 'serve': this._pick('serve','serve','serveEvent');break;
   case 'serveEvent': this._event('serveDone');break;
   case 'serveDone': this._m.outgoingType='serve';this._next('turnEnd');break;
   case 'defendStart': {const q=1-k.state.ball.owner;this._begin(q,'draw');this._notice('turn',{player:q,ball:copy(k.state.ball),...(this._m.outgoingDetails||{})});this._next('defend');break;}
   case 'defend': {if(k.state.ball.kind==='attack'&&this._cards(p,'block').length&&this._blockMax(p)){const c=this._ask('defend',p,{type:'single'},['receive','block'],{ball:copy(k.state.ball)});this._next(c==='block'?'block':'drawAck');}else this._next('drawAck');break;}
   case 'block': {this._setPhase('block');const ids=this._cards(p,'block'),a=this._ask('block',p,{type:'block',min:1,max:Math.min(ids.length,this._blockMax(p))},ids,{block:{maxCount:this._blockMax(p),distinctEffectiveNames:true,centerRequired:true},ball:copy(k.state.ball)});this._enterBlock(a);this._next('blockEvent');break;}
   case 'blockEvent': this._event('blockJudge');break;
   case 'blockJudge': {const n=['block','side:0','side:1'].reduce((n,z)=>n+(k.top(p,z)&&Number.isInteger(k.parameter(k.top(p,z),'block'))?k.parameter(k.top(p,z),'block'):0),0);this._m.roleTotals[p].block=n;if(k.judgmentFails(p,'block',n)){this._cleanupSides(p);this._lose('技能效果：攔網防禦 '+n+' 符合必定失敗條件');}else if(n<k.state.ball.offense){this._cleanupSides(p);this._lose('攔網 '+n+' 小於進攻 '+k.state.ball.offense);}else{k._atomic(()=>{k._emit({type:'block_success',player:p,defense:n});k._drain();});this._cleanupSides(p);this._m.outgoingType='block';this._next('turnEnd');}break;}
   case 'drawAck': if(this._m.wantsAck[p])this._ask('ack',p,{type:'ack'},[true],{ball:copy(k.state.ball)});this._next('drawRule');break;
   case 'drawRule': k.drawRule(p,1);if(k.state.turn.step!=='free')k.advancePhase('draw');this._next('drawEvent');break;
   case 'drawEvent': this._event('receive');break;
   case 'receive': this._setPhase('receive');this._pick('receive','receiver','receiveEvent');break;
   case 'receiveEvent': this._event('receiveJudge');break;
   case 'receiveJudge': {const n=this._param(p,'receive');this._m.roleTotals[p].receive=n;if(n<k.state.ball.offense)this._lose('接球 '+n+' 小於來球 '+k.state.ball.offense);else this._next('toss');break;}
   case 'toss': this._setPhase('toss');this._pick('toss','setter','tossEvent');break;
   case 'tossEvent': this._event('attack');break;
   case 'attack': this._setPhase('attack');this._pick('attack','attacker','attackEvent');break;
   case 'attackEvent': this._event('attackDone');break;
   case 'attackDone': this._m.roleTotals[p].toss=this._param(p,'toss');this._m.roleTotals[p].attack=this._param(p,'attack');this._m.outgoingType='attack';this._next('turnEnd');break;
   case 'turnEnd': {const out=this._resolvedOutgoing();if(this._m.wantsAck[p])this._ask('turnEnd',p,{type:'ack'},[true],{outgoing:copy(out)});this._m.outgoing=copy(out);const parts={toss:this._param(p,'toss'),attack:this._param(p,'attack')};this._m.outgoingDetails=out.kind==='attack'&&Number.isInteger(parts.toss)&&Number.isInteger(parts.attack)&&parts.toss+parts.attack===out.offense?parts:null;this._m.lastTurnParameters||=[null,null];this._m.lastTurnParameters[p]={turn:k.state.turn.id,rally:this._m.rally,cards:k.view(p).players[p].court.map(c=>({id:c.id,incarnation:k.card(c.id).incarnation,details:Object.fromEntries(Object.entries(ParameterView.parameterDetails(k,c.id)).filter(([,d])=>ParameterView.formatParameter(d,d.total).changed))})).filter(c=>Object.keys(c.details).length)};k.endTurn();k.state.ball=out;this._next('defendStart');break;}
   case 'lossConfirm': this._ask('lossConfirm',p,{type:'ack'},[true],{reason:this._m.lossReason});this._next('lossResolve');break;
   case 'lossResolve': {this._cleanupSides(p);k.loss(p,{voluntary:false});k.finishLoss();this._m.phase='loss';this._notice('loss',{player:p,reason:this._m.lossReason,winner:1-p,final:!this._zone(p,'sets').length});if(!this._zone(p,'sets').length){this._m.winner=1-p;this._m.phase='finished';this._next('done');}else this._next('interval');break;}
   case 'interval': {this._m.phase='interval';for(let q=0;q<2;q++)k.drawRule(q,Math.max(0,6-this._zone(q,'hand').length));this._move(k.top(p,'sets'),p,'hand');this._m.server=1-p;this._next('rallyStart');break;}
   default: throw Error('Unknown match pc '+this._m.pc);
  }
 }
 request(actor){if(!this._m.pending||this._m.pending.actor!==actor)return null;return copy(this._m.pending);}
 openingRequest(actor){
  const r=this._m.pending;
  if(!this._m.simultaneousMulligan||r?.kind!=='mulligan'||r.actor!==this._m.server||actor!==1-r.actor||this._m.setupIndex!==0)return null;
  const hand=[...this._zone(actor,'hand')],request=copy(r);
  request.actor=actor;request.requestId=this._m.id+':'+this.epoch+':opening:'+actor;
  request.options=this._options(hand);request.input.max=hand.length;request.context.role='receive';
  return request;
 }
 command(command){
  if(command?.kind==='answer')return this.dispatch(command.answer);
  if(command?.kind==='surrender'){
   const actor=command.actor;if(![0,1].includes(actor)||command.matchId!==this._m.id||command.epoch!==this.epoch||this._m.phase==='finished')throw Error('INVALID_OR_STALE_COMMAND');
   this._m.history.push({kind:'surrender',actor,origin:'game',signature:'surrender',value:true});this._m.decisionIndex++;
   this._m.loser=actor;this._m.winner=1-actor;this._m.endReason='surrender';this._m.surrendered=actor;this._m.phase='finished';this._m.pc='done';this._m.pending=null;this._m.continuation=null;delete this._m.manualAction;delete this._m.manualReturnPc;this._kernel.state.queue=[];this._kernel._logPublic({type:'surrender',player:actor});this._kernel.state.revision++;return this.view(actor);
  }
  if(command?.kind==='manual'){if(this._m.mode!=='numeric')throw Error('UNSUPPORTED_COMMAND');return this._manual(command);}
  if(command?.kind!=='loss')throw Error('UNSUPPORTED_COMMAND');
  const r=this._m.pending;
  if(!r||!r.canLoss||this._opponentEffectChoice(r.actor,r.origin,r.source)||command.matchId!==r.matchId||command.requestId!==r.requestId||command.epoch!==this.epoch||command.actor!==r.actor)throw Error('INVALID_OR_STALE_COMMAND');
  const baseline=this._kernel.checkpoint();
  try{
   this._m.history.push({kind:'loss',actor:r.actor,origin:'game',signature:signature(r),value:{loss:true}});this._m.decisionIndex++;
   delete this._m.manualAction;delete this._m.manualReturnPc;this._m.loser=r.actor;this._m.lossReason='主動 Loss（放棄這球）';this._m.pending=null;this._m.continuation=null;this._next('lossResolve');this._pump();return this.view(r.actor);
  }catch(e){this._kernel.adopt(baseline);throw e;}
 }
 _manual(command){
  const r=this._m.pending,k=this._kernel,action=copy(command.action??null);
  if(!r||!r.canManual||command.matchId!==r.matchId||command.requestId!==r.requestId||command.epoch!==this.epoch||command.actor!==r.actor)throw Error('INVALID_OR_STALE_COMMAND');
  const player=action?.player??r.actor;
  if(![0,1].includes(player)||!action||!['draw','discard','adjust','ball'].includes(action.kind))throw Error('INVALID_MANUAL_ACTION');
  const ref=action.ref,c=ref&&k.state.cards[ref.id];
  if(['adjust','ball'].includes(action.kind)&&![1,-1].includes(action.delta))throw Error('INVALID_MANUAL_DELTA');
  if(action.kind==='adjust'&&(!c||c.incarnation!==ref.incarnation||c.owner!==player||!['serve','receive','toss','attack','center_blocker','side_blocker'].includes(k.role(ref.id))||!['serve','block','receive','toss','attack'].includes(action.parameter)||k.parameter(ref.id,action.parameter)==='dash'))throw Error('INVALID_MANUAL_TARGET');
  if(action.kind==='ball'&&(!k.state.ball||k.state.ball.owner!==1-r.actor))throw Error('INVALID_MANUAL_BALL');
  if(action.kind==='draw'&&!this._zone(player,'deck').length)throw Error('EMPTY_DECK');
  if(action.kind==='discard'&&(!this._zone(player,'hand').length||player===r.actor&&!ref||ref&&(!c||c.incarnation!==ref.incarnation||c.zone!==player+'.hand')))throw Error('INVALID_MANUAL_CARD');
  if(action.kind==='discard'&&player!==r.actor&&ref)throw Error('AFFECTED_PLAYER_MUST_CHOOSE');
  const saved=k.checkpoint();
  try{this._m.history.push({kind:'manual',actor:r.actor,origin:'manual',signature:signature(r),value:copy(action)});this._m.decisionIndex++;this._m.manualAction=action;this._m.manualReturnPc=this._m.pc;this._m.pending=null;this._m.continuation=null;this._next('manualApply');this._pump();return this.view(r.actor);}catch(e){k.adopt(saved);throw e;}
 }
 dispatch(answer){const r=this._m.pending;if(!host.validateAnswer(r,answer)||answer.epoch!==this.epoch||r.input.type==='block'&&!this._blockLegal(r.actor,answer.value))throw Error('INVALID_OR_STALE_ANSWER');const baseline=this._kernel.checkpoint();try{const a={signature:signature(r),value:copy(answer.value)};this._m.history.push({kind:r.kind,actor:r.actor,origin:r.origin,...a});this._m.decisionIndex++;this._m.continuation.answers.push(a);this._m.pending=null;this._pump();return this.view(answer.actor);}catch(e){this._kernel.adopt(baseline);throw e;}}
 snapshot(){const s=this._kernel.snapshot();s.match.rng=copy(s.rng);return s;}
 restore(snapshot){
  const old=snapshot?.fingerprint,legacy=(old===PRE_BATCH_FINGERPRINT&&!snapshot.match?.multiSelectV2||old===PRE_RETRIEVE_FINGERPRINT||old===PRE_PAYMENT_PREVIEW_FINGERPRINT)&&snapshot.match?.catalogFingerprint===old&&snapshot.match?.rulesVersion===old;
  if(legacy){snapshot=copy(snapshot);rewriteFingerprint(snapshot,runtime.fingerprint);}
  const m=snapshot?.match;
  if(m?.id!==this._m.id||m?.contractVersion!=='break.state.v1'||m.hostVersion!=='break.host.v1'||m.coreVersion!==CORE_VERSION||m.mode!==this._m.mode||m.seed!==this._m.seed||m.catalogFingerprint!==runtime.fingerprint||m.rulesVersion!==runtime.fingerprint)throw Error('Snapshot match/contract mismatch');
  if(identity(snapshot.cards)!==this._identity)throw Error('Snapshot physical identity mismatch');
  if(!m.rng||!snapshot.rng||['algorithm','word','calls'].some(key=>m.rng[key]!==snapshot.rng[key])||m.rng.algorithm!=='mulberry32-v1'||!Number.isSafeInteger(m.rng.calls)||m.rng.calls<0||m.rng.word!==((m.seed>>>0)+Math.imul(m.rng.calls,0x6D2B79F5)>>>0)||m.decisionIndex!==m.history?.length||!['setup','rally','loss','interval','finished'].includes(m.phase)||m.pending&&!host.validateRequest(m.pending))throw Error('Invalid match checkpoint');
  const state=copy(snapshot);delete state.match.rng;this._kernel.restore(state);this.epoch++;if(this._m.pending){this._m.pending.epoch=this.epoch;this._m.pending.requestId=this._m.id+':'+this.epoch+':'+this._m.decisionIndex;if(this._opponentEffectChoice(this._m.pending.actor,this._m.pending.origin,this._m.pending.source))this._m.pending.canLoss=false;}return this;
 }
 view(actor){if(![0,1].includes(actor))throw Error('Unknown viewer');const view=this._kernel.view(actor);for(const p of view.players)for(const c of [...(Array.isArray(p.hand)?p.hand:[]),...p.court])c.incarnation=this._kernel.card(c.id).incarnation;for(const [player,p] of view.players.entries())for(const c of p.court){c.parameterDetails=ParameterView.parameterDetails(this._kernel,c.id);const last=this._m.lastTurnParameters?.[player],saved=this._m.phase==='rally'&&last?.rally===this._m.rally&&player!==view.turn.player?last.cards.find(x=>x.id===c.id&&x.incarnation===c.incarnation):null;if(saved)c.previousTurnParameters={turn:last.turn,details:copy(saved.details)};}const pending=this._m.pending,waitingFor=pending?.uiPresentation?.handDiscard?{actor:pending.actor,kind:'discard',count:pending.input.min}:null;return {...view,statuses:StatusView.statuses(this._kernel,actor),waitingFor,match:{id:this._m.id,mode:this._m.mode,phase:this._m.phase,rally:this._m.rally,server:this._m.server,winner:this._m.winner,...(this._m.endReason?{endReason:this._m.endReason,surrendered:this._m.surrendered}:{}),dice:copy(this._m.dice),decisionIndex:this._m.decisionIndex,notices:copy(this._m.notices)},request:this.request(actor)};}
}
module.exports={Match,signature,formatParameter:ParameterView.formatParameter};
