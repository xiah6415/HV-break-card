/* UI scheduling and read-only presentation. Match is the only rules state. */
'use strict';
const {LocalSession}=require('./local-session');
const H=require('../host-choice'),AI=require('../match-ai');
const short=c=>c.replace(/^HV-?/,'');
const copy=x=>JSON.parse(JSON.stringify(x));
const PRE_BATCH_FINGERPRINT='003b5836b2e4e8f0ef36bdad559eee5ee35ef2ed56ec2b254d9b07a6ffda13bf';
const PRE_RETRIEVE_FINGERPRINT='6eef6290eec0c16cb9e021735566768c7b68b0782a13f49673997bf31131837a';
const PRE_PAYMENT_PREVIEW_FINGERPRINT='b1f9486918a21f1d8ce3b59b834629d71071902870c9cbf4cc74860459d6b030';
function rewriteFingerprint(state,value){state.fingerprint=value;state.match.catalogFingerprint=value;state.match.rulesVersion=value;if(state.match.continuation?.baseline)rewriteFingerprint(state.match.continuation.baseline,value);}
function checkpointStamp(state){let n=2166136261;const json=JSON.stringify(state,(key,value)=>['epoch','requestId','uiPresentation','lastTurnParameters'].includes(key)?undefined:value);for(let i=0;i<json.length;i++){n^=json.charCodeAt(i);n=Math.imul(n,16777619);}return (n>>>0).toString(16);}
const fields={srv:'serve',blk:'block',rcv:'receive',tos:'toss',atk:'attack'};
function boardView(view,deckKeys){
 const players=view.players.map((p,idx)=>{
  const court=p.court.map((c,i)=>({...c,key:c.role==='center_blocker'?'block':c.role==='side_blocker'?'side:'+p.court.slice(0,i).filter(x=>x.role==='side_blocker').length:c.role}));
  const area=Object.fromEntries(['serve','block','receive','toss','attack'].map(key=>{const c=court.find(c=>c.key===key);return [key,c?[...c.guts.map(x=>short(x.cardNo)),short(c.cardNo)]:[]];}));
  const parameter=(key,param)=>{const n=court.find(c=>c.key===key)?.parameters[fields[param]||param];return n==='dash'||n==null?null:n;};
  return {idx,deckKey:deckKeys[idx],hand:Array.isArray(p.hand)?p.hand.map(c=>short(c.cardNo)):{length:p.hand.count},deck:{length:p.deck.count},sets:{length:p.sets.count},area,ev:p.event.map(c=>short(c.cardNo)),drop:p.drop.map(c=>short(c.cardNo)),
   court,handRefs:Array.isArray(p.hand)?p.hand:[],top:key=>area[key]?.at(-1)||null,guts:key=>Math.max(0,(area[key]?.length||0)-1),
   ts:{finished:view.match.phase!=='rally',receiver:area.receive.at(-1),setter:area.toss.at(-1),attacker:area.attack.at(-1),rcv:parameter('receive','rcv'),toss:parameter('toss','tos'),atk:parameter('attack','atk'),sides:court.filter(c=>c.role==='side_blocker').map(c=>short(c.cardNo))},parameter};
 });
 return {native:true,endReason:view.match.endReason,surrendered:view.match.surrendered,statuses:view.statuses||[],waitingFor:view.waitingFor||null,mode:view.match.mode,players,turnNo:view.match.rally?view.turn.id:0,matchPhase:view.match.phase,rallyNo:view.match.rally,server:view.match.server,firstServer:view.match.server,target:view.ball?1-view.ball.owner:null,turnP:view.match.phase==='rally'?players[view.turn.player]:null,winner:view.match.winner==null?null:players[view.match.winner],ball:view.ball?{type:view.ball.kind,off:view.ball.offense}:null,
  cardName:(p,key)=>p.court.find(c=>c.key===key)?.name||'',parameter:(p,key,param)=>p.parameter(key,param),
  courtTargets:p=>p.court.map(c=>({key:c.key,card:short(c.cardNo)})),roleReference:(p,key)=>{const c=p.court.find(c=>c.key===key);return c?{id:c.id,incarnation:c.incarnation}:null;},cardReference:(p,zone,index)=>zone==='hand'&&p.handRefs[index]?{id:p.handRefs[index].id,incarnation:p.handRefs[index].incarnation}:null};
}
class TableSession {
 constructor(options,callbacks={}){this.options=copy(options);this.saveBase=null;this.local=new LocalSession(options);this.match=this.local.match;this.callbacks=callbacks;this.deckKeys=options.deckKeys;this.aiLevel=options.aiLevel||'normal';this.delay=options.delay??200;this.token=0;this.timer=null;this.noticeIndex=0;this.stopped=true;this.waiting=null;}
 checkpoint(){
  if(!this.saveBase)this.saveBase=this.match.snapshot();const state=this.match.snapshot(),offset=this.saveBase.match.history.length;
  if(state.match.history.length<offset)throw Error('SAVE_BASE_DIVERGED');
  return {version:1,options:copy(this.options),base:copy(this.saveBase),journal:state.match.history.slice(offset).map(e=>({kind:e.kind,actor:e.actor,value:copy(e.value)})),stamp:checkpointStamp(state),noticeIndex:this.noticeIndex};
 }
 static fromCheckpoint(record,callbacks={}){
  if(record?.version!==1||!Array.isArray(record.journal)||record.journal.length>50000||!Number.isInteger(record.noticeIndex))throw Error('INVALID_SOLO_SAVE');
  const s=new this(record.options,callbacks);s.match.restore(record.base);s.saveBase=copy(record.base);
  const legacyPaymentPreview=!record.base?.match?.paymentPreviewV2;
  if(legacyPaymentPreview)s.match._kernel._legacyPaymentPreview=true;
  try{for(const e of record.journal){if(e.kind==='surrender'){s.local.command({kind:'surrender',actor:e.actor,matchId:s.match._m.id,epoch:s.match.epoch});continue;}const r=s.match.request(0)||s.match.request(1);if(!r||r.actor!==e.actor)throw Error('SOLO_REPLAY_DIVERGED');
   if(e.kind==='manual'||e.kind==='loss')s.local.command({kind:e.kind,matchId:r.matchId,requestId:r.requestId,epoch:r.epoch,actor:r.actor,...(e.kind==='manual'?{action:copy(e.value)}:{})});
   else{if(r.kind!==e.kind)throw Error('SOLO_REPLAY_DIVERGED');s.local.command({kind:'answer',answer:H.makeAnswer(r,e.value)});}
  }}finally{delete s.match._kernel._legacyPaymentPreview;}
  const state=s.match.snapshot(),legacy=[PRE_BATCH_FINGERPRINT,PRE_RETRIEVE_FINGERPRINT,PRE_PAYMENT_PREVIEW_FINGERPRINT].includes(record.base?.fingerprint)?record.base.fingerprint:null;
  if(legacy)rewriteFingerprint(state,legacy);
  if(checkpointStamp(state)!==record.stamp||record.noticeIndex<0||record.noticeIndex>s.match._m.notices.length)throw Error('SOLO_SAVE_MISMATCH');
  if(legacyPaymentPreview){s.match._legacyReplayPaymentPreviewUntil=s.match._m.history.length;s.options.legacyPaymentPreviewUntil=s.match._m.history.length;s.match._m.paymentPreviewV2=true;s.saveBase=s.match.snapshot();}
  else if(Number.isSafeInteger(record.options.legacyPaymentPreviewUntil))s.match._legacyReplayPaymentPreviewUntil=record.options.legacyPaymentPreviewUntil;
  s.noticeIndex=record.noticeIndex;return s;
 }
 board(){return boardView(this.match.view(0),this.deckKeys);}
 status(){return this.local.status();}
 request(){return this.match.request(0);}
 start(){if(!this.saveBase)this.saveBase=this.match.snapshot();this.stopped=false;this._drive();}
 stop(){this.stopped=true;this.token++;clearTimeout(this.timer);this.waiting=null;}
 _guard(token,fn){return (...args)=>{if(!this.stopped&&token===this.token)return fn(...args);};}
 _drive(){
  if(this.stopped)return;clearTimeout(this.timer);const token=++this.token;this.waiting=null;
  try{
   const view=this.match.view(0),board=boardView(view,this.deckKeys);this.callbacks.onBoard?.(board,view);
   const notices=view.match.notices;
   if(this.noticeIndex<notices.length){const raw=notices[this.noticeIndex++],data={...raw,...(raw.ball?{ball:{type:raw.ball.kind,off:raw.ball.offense}}:{})};this.callbacks.onNotice?.(board,data,this._guard(token,()=>this._drive()));return;}
   const r=this.match.request(0)||this.match.request(1);if(!r)return;
   if(r.actor===0){this.waiting=r;this.callbacks.onRequest?.(r);return;}
   this.timer=setTimeout(this._guard(token,()=>{try{this.local.command({kind:'answer',answer:AI.answer(this.match,r,{level:this.aiLevel})});this._drive();}catch(e){this._error(e);}}),this.delay);
  }catch(e){this._error(e);}
 }
 _error(e){this.stop();this.callbacks.onError?.(e);}
 submit(command){if(this.stopped||!this.waiting)throw Error('NO_LOCAL_DECISION');this.local.command(command);this._drive();}
 surrender(){if(this.stopped)throw Error('SESSION_STOPPED');clearTimeout(this.timer);this.token++;this.local.command({kind:'surrender',actor:0,matchId:this.match._m.id,epoch:this.match.epoch});this.noticeIndex=this.match._m.notices.length;this._drive();}
 undo(){if(this.stopped||!this.local.undo())return false;this.noticeIndex=Math.min(this.noticeIndex,this.match.view(0).match.notices.length);this._drive();return true;}
}
module.exports={TableSession,boardView};
