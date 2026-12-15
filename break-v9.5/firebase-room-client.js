/* Players read their seat view; acknowledged spectators receive a separate read-only projection. */
export async function firebaseServices(){
 const sdk=new URL('./vendor/firebase/13.1.0/firebase-sdk.js',import.meta.url).href;
 const {App,A,D}=await (globalThis.BreakOnlineLoader?BreakOnlineLoader.load(sdk,'連線服務'):import(sdk));
 const emulated=['localhost','127.0.0.1'].includes(location.hostname)&&new URLSearchParams(location.search).get('emulator')==='1';
 const config=emulated?{...BREAK_FIREBASE_CONFIG,projectId:'demo-break-multi',authDomain:'localhost',databaseURL:'https://demo-break-multi.firebaseio.com'}:BREAK_FIREBASE_CONFIG;
 const app=App.initializeApp(config),auth=A.getAuth(app),db=D.getDatabase(app);
 if(emulated){A.connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});D.connectDatabaseEmulator(db,'127.0.0.1',9000);}
 return {A,D,auth,db};
}
const code=()=>Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n%32]).join('');
const connection=()=>crypto.randomUUID();
export class FirebaseRooms{
 constructor(services,callbacks={}){Object.assign(this,services);this.cb=callbacks;this.room=null;this.user=null;this.online=false;this.connection=null;this.stops=[];this.generation=0;this.core=null;this.rev=-1;this.log={};this.work=Promise.resolve();this.busy=false;this.pending=null;this.lastView=null;}
 ref(path){return this.D.ref(this.db,path);}
 get canManageEmptyRooms(){return !!(this.roomModerator&&this.user?.emailVerified&&!this.user.isAnonymous&&this.user.providerData?.some(p=>p.providerId==='google.com'));}
 async login(user,name){await this.leave();this.roomModerator=false;this.user=user;this.cb.moderator?.(false);this.name=(name||user.displayName||'匿名玩家').trim().slice(0,40)||'玩家';
  const uid=user.uid;this.stops.push(this.D.onValue(this.ref('roomModerators/'+uid),s=>{if(this.user?.uid!==uid)return;this.roomModerator=s.val()===true;this.cb.moderator?.(this.canManageEmptyRooms);},()=>{this.roomModerator=false;this.cb.moderator?.(false);}));
  this.stops.push(this.D.onValue(this.ref('.info/connected'),snap=>{this.online=snap.val()===true;this.cb.connection?.(this.online);if(this.online)this._sweepDisconnectedRooms();if(this.online)this._connected().catch(e=>this.error(e));else{this.generation++;this.core=null;}}));
  const chat=this.D.query(this.ref('lobbyChat'),this.D.orderByChild('at'),this.D.limitToLast(50));
  this.stops.push(this.D.onValue(chat,s=>{const rows=[];s.forEach(child=>{rows.push(child.val());});this.cb.chat?.(rows);},e=>this.cb.chatError?.(e)));
  this.stops.push(this.D.onValue(this.ref('lobby'),s=>{this.lobbyRooms=s.val()||{};this.cb.lobby?.(this.lobbyRooms);this._sweepDisconnectedRooms();},e=>this.error(e)),this.D.onValue(this.ref('presence'),s=>{this.lobbyPresence=s.val()||{};this.cb.presence?.(this.lobbyPresence);this._sweepDisconnectedRooms();},e=>this.error(e)));
 }
 async sendLobbyChat(text){
  text=String(text).trim();
  if(!this.online||!this.user)throw Error('請先連線登入');
  if(!text||text.length>240)throw Error('請輸入 1 至 240 字');
  const id=this.D.push(this.ref('lobbyChat')).key;
  const at=this.D.serverTimestamp(),uid=this.user.uid;
  await this.D.update(this.ref(),{
   ['lobbyChat/'+id]:{uid,name:this.name,text,at},
   ['lobbyChatRate/'+uid]:{id,at},
  });
 }
 _sweepDisconnectedRooms(){
  if(!this.online||!this.lobbyRooms||!this.lobbyPresence)return;
  const pending=this.disconnectClosures??=new Set();
  for(const room of Object.values(this.lobbyRooms)){
   const {room:id,p0,p1,owner}=room;
   if(!id||!owner||this.lobbyPresence[owner]||this.lobbyPresence[p0]||
      (p1&&p1!=='AI'&&this.lobbyPresence[p1])||id===this.room||pending.has(id))continue;
   const meta='rooms/'+id+'/meta/';
   pending.add(id);
   this.D.update(this.ref(),{[meta+'status']:'closed',[meta+'emptyClosed']:true,
    [meta+'disconnectedClosed']:true,['lobby/'+id]:null})
    .catch(e=>{if(!/permission.denied/i.test(String(e.code||e.message)))this.error(e);})
    .finally(()=>pending.delete(id));
  }
 }
 async updateName(name){
  name=String(name||'').trim().slice(0,20);if(!name||!this.user||!this.online)return;
  const uid=this.user.uid,updates={};if(this.connection)updates['presence/'+uid+'/'+this.connection+'/name']=name;
  if(this.room&&!this.spectating){updates['rooms/'+this.room+'/presence/'+uid+'/'+this.connection+'/name']=name;updates['rooms/'+this.room+'/meta/names/'+uid]=name;updates['rooms/'+this.room+'/meta/'+(this.meta?.p0===uid?'p0Name':'p1Name')]=name;}
  if(Object.keys(updates).length)await this.D.update(this.D.ref(this.db),updates);this.name=name;
 }
 async _connected(){
  this.connection=connection();const path='presence/'+this.user.uid+'/'+this.connection;await this.D.onDisconnect(this.ref(path)).remove();await this.D.set(this.ref(path),{name:this.name,at:this.D.serverTimestamp()});
  if(this.room){this.watchRestoring=!!this.spectating;try{await this._roomPresence();if(this.spectating)this._watchRoomView();await this._inspectLease();}finally{this.watchRestoring=false;}}
 }
 async _roomPresence(){
  if(!this.online||!this.connection||!this.room)return;
  const id=this.room,conn=this.connection,watch=this.spectating;
  const key=id+'/'+(watch?'spectators':'presence')+'/'+this.user.uid+'/'+conn,r=this.ref('rooms/'+key);
  (this.roomConnections??=new Map()).set(key,{id,ref:r});
  await this.D.onDisconnect(r).remove();
  if(this.room!==id||this.connection!==conn||this.spectating!==watch)return;
  await this.D.set(r,{name:this.name,at:this.D.serverTimestamp(),...(watch?{accepted:true}:{})});
 }
 async create({title,deck,aiDeck=null,mode='strict'}){
  if(!this.online)throw Error('請先連線登入');await this.leave();const uid=this.user.uid;
  for(let tries=0;tries<4;tries++){
   const id=code(),meta={id,title:(title||this.name+'的房間').slice(0,60),p0:uid,p0Name:this.name,names:{[uid]:this.name},status:'waiting',mode,createdAt:this.D.serverTimestamp()},settings={[uid]:{deckJSON:JSON.stringify(deck),ready:true}};
   if(aiDeck){meta.p1='AI';meta.p1Name='策略 AI';meta.names.AI=meta.p1Name;meta.startReady={AI:true};settings.AI={deckJSON:JSON.stringify(aiDeck),ready:true};}
   try{await this.D.set(this.ref('rooms/'+id),{meta,authority:{uid,connection:this.connection,term:1},settings});await this._enter(id);return id;}catch(e){if(tries===3)throw e;}
  }
 }
 async join(id,deck){id=String(id).trim().toUpperCase();if(!/^[A-Z0-9]{8}$/.test(id))throw Error('房號為8碼英數字');if(!this.online)throw Error('請先連線登入');await this.leave();const meta=(await this.D.get(this.ref('rooms/'+id+'/meta'))).val();if(!meta||meta.status==='closed')throw Error('房間不存在或已關閉');
  if(![meta.p0,meta.p1].includes(this.user.uid)){
   const joined=await this.D.runTransaction(this.ref('rooms/'+id+'/meta/p1'),v=>v===null?this.user.uid:undefined,{applyLocally:false});if(!joined.committed)throw Error('房間已滿');
  }
  const nameField=meta.p0===this.user.uid?'p0Name':'p1Name';if(!meta[nameField])await this.D.set(this.ref('rooms/'+id+'/meta/'+nameField),this.name);
  if(!meta.names?.[this.user.uid])await this.D.set(this.ref('rooms/'+id+'/meta/names/'+this.user.uid),meta[nameField]||this.name);
  if(meta.status==='waiting')await this.D.set(this.ref('rooms/'+id+'/settings/'+this.user.uid),{deckJSON:JSON.stringify(deck),ready:true});await this._enter(id);return id;
 }
 async confirmStart(){
  if(!this.online||!this.room||!this.user||this.spectating)throw Error('請先進入房間');
  const id=this.room,uid=this.user.uid,meta=(await this.D.get(this.ref('rooms/'+id+'/meta'))).val();
  if(!meta||meta.status!=='waiting'||!meta.p1||![meta.p0,meta.p1].includes(uid))throw Error('等待雙方入房後才能開始');
  const presence=(await this.D.get(this.ref('rooms/'+id+'/presence'))).val()||{};
  if(![meta.p0,meta.p1].every(player=>player==='AI'||Object.keys(presence[player]||{}).length))throw Error('對手目前不在房間');
  await this.D.set(this.ref('rooms/'+id+'/meta/startReady/'+uid),true);
 }
 async spectate(id,{accepted=false}={}){id=String(id).trim().toUpperCase();if(!accepted)throw Error('請先確認觀戰提醒');if(!/^[A-Z0-9]{8}$/.test(id))throw Error('房號為8碼英數字');if(!this.online||!this.user)throw Error('請先連線登入');const meta=(await this.D.get(this.ref('rooms/'+id+'/meta'))).val();if(!meta||!['running','finished'].includes(meta.status))throw Error('對局尚未開始或房間已關閉');if([meta.p0,meta.p1].includes(this.user.uid))throw Error('這是你的對局，請使用回到房間');await this.leave();try{await this._enter(id,true);const view=await this.D.get(this.ref('rooms/'+id+'/bundle/spectator')).catch(()=>{throw Error('尚無可讀取的隱藏手牌觀戰視圖，請房主更新頁面並確認連線');});if(!view.exists()||JSON.parse(view.val()).handVisibility!=='hidden')throw Error('房主尚未支援隱藏手牌觀戰，請房主重新整理頁面');}catch(e){await this.leave();throw e;}return id;}
 _watchRoomView(){this.viewStop?.();this.viewStop=null;const token=this.viewGeneration=(this.viewGeneration||0)+1,id=this.room,watch=this.spectating;if(!id)return;this.viewStop=this.D.onValue(this.ref('rooms/'+id+'/bundle/'+(watch?'spectator':'views/'+this.user.uid)),s=>{if(token!==this.viewGeneration||this.room!==id||this.spectating!==watch||!s.exists())return;try{const v=JSON.parse(s.val());if(watch&&(!v.spectator||v.handVisibility!=='hidden'||v.view?.players.some(p=>Array.isArray(p.hand))))throw Error('觀戰視圖尚未隱藏手牌，請房主更新頁面');this.lastView=v;if(v.receipt?.cmdId===this.pending){this.pending=null;if(!v.receipt.ok)this.cb.error?.(new Error(v.receipt.error));}this.cb.view?.(v);}catch(e){this.error(e);}},e=>{if(token===this.viewGeneration&&!this.watchRestoring)this.error(e);});}
 async _enter(id,spectating=false){this.room=id;this.spectating=spectating;this.roomStops=[];this.meta=null;this.lease=null;this.roomOnline={};this.settings=null;this.lastView=null;this.pending=null;this.cb.room?.(id);await this._roomPresence();const root='rooms/'+id+'/';
  this.roomStops.push(this.D.onValue(this.ref(root+'meta'),s=>{this.meta=s.val();this.cb.meta?.(this.meta);this._schedule();},e=>this.error(e)),this.D.onValue(this.ref(root+'authority'),s=>{this.lease=s.val();this._inspectLease().catch(e=>this.error(e));},e=>this.error(e)),this.D.onValue(this.ref(root+'presence'),s=>{this.roomOnline=s.val()||{};this._inspectLease().catch(e=>this.error(e));this._schedule();},e=>this.error(e)));this._watchRoomView();
 }
 async _inspectLease(){
  const a=this.lease;if(!a||!this.room||!this.online)return;
  const active=!!this.roomOnline[a.uid]?.[a.connection];this.cb.authority?.({lease:a,active,mine:!this.spectating&&a.uid===this.user.uid&&a.connection===this.connection});if(this.spectating)return;
  if(a.uid===this.user.uid&&a.connection===this.connection){if(!this.active&&!this.loading){this.loading=true;try{await this._activate();}finally{this.loading=false;if(!this.active&&this.room)queueMicrotask(()=>this._inspectLease().catch(e=>this.error(e)));}}}
  else {this.core=null;this.active=null;this.generation++;this._stopAuthority();if(!active&&a.uid===this.user.uid)await this.takeover();}
 }
 async takeover(){if(this.claiming)return;this.claiming=true;try{return await this._takeover();}finally{this.claiming=false;}}
 async _takeover(){if(this.spectating)throw Error('觀戰者無法接手');if(!this.room||!this.online)throw Error('目前未連線');await this._roomPresence();const uid=this.user.uid,conn=this.connection;
  const result=await this.D.runTransaction(this.ref('rooms/'+this.room+'/authority'),a=>{if(!a||this.roomOnline[a.uid]?.[a.connection])return;return {uid,connection:conn,term:a.term+1};},{applyLocally:false});if(!result.committed)throw Error('原權威端仍在線，或已有玩家接手');
 }
 _stopAuthority(){clearTimeout(this.undoTimer);this.undoTimer=null;for(const stop of this.authorityStops||[])stop();this.authorityStops=[];this.commands={};}
 async _activate(){
  this._stopAuthority();const gen=++this.generation,id=this.room,term=this.lease.term,conn=this.connection;this.active={gen,id,term,conn};
  // Read the full bundle once: a live listener here re-downloads the whole checkpoint and log on every step.
  const raw=(await this.D.get(this.ref('rooms/'+id+'/bundle'))).val();if(!this._current(gen))return;
  this.rev=raw?.revision??-1;this.log=raw?.logJSON?JSON.parse(raw.logJSON):{};
  if(raw){const cp=JSON.parse(raw.checkpointJSON);this.core=new BreakMatchPilot.RoomAuthority({players:cp.players,checkpoint:cp,log:this.log});await this._save(gen);}
  this.authorityStops.push(this.D.onValue(this.ref('rooms/'+id+'/settings'),s=>{this.settings=s.val()||{};this._schedule();},e=>this.error(e)),this.D.onValue(this.ref('rooms/'+id+'/commands'),s=>{this.commands=s.val()||{};this._schedule();},e=>this.error(e)));
  await this._publishLobby();this._schedule();
 }
 _current(gen){return this.online&&this.room===this.active?.id&&this.generation===gen&&this.lease?.uid===this.user.uid&&this.lease?.connection===this.connection&&this.lease?.term===this.active.term;}
 _schedule(){if(this.queued)return;this.queued=true;queueMicrotask(()=>{this.queued=false;this.work=this.work.then(()=>this._drain()).catch(e=>this.error(e));});}
 async _drain(){
  const gen=this.active?.gen;if(!this._current(gen)||!this.meta||this.meta.status==='closed')return;
  clearTimeout(this.undoTimer);this.undoTimer=null;if(this.core?.expireUndo())await this._save(gen);
  if(!this.core){const players=[this.meta.p0,this.meta.p1];if(!players[1]||!players.every(uid=>this.meta.startReady?.[uid]===true&&this.settings?.[uid]?.ready&&(uid==='AI'||Object.keys(this.roomOnline[uid]||{}).length)))return;const decks=players.map(uid=>JSON.parse(this.settings[uid].deckJSON));this.core=new BreakMatchPilot.RoomAuthority({id:'room-'+this.room,players,decks,seed:crypto.getRandomValues(new Uint32Array(1))[0],mode:this.meta.mode,interactiveDraws:true,openingCoin:true});await this._save(gen);if(!this._current(gen))return;await this.D.set(this.ref('rooms/'+this.room+'/meta/status'),'running');await this._publishLobby();}
  for(let steps=0;steps<100&&this._current(gen);steps++){
   const queued=Object.entries(this.commands||{}).flatMap(([uid,items])=>Object.entries(items||{}).map(([cid,record])=>({uid,cid,record}))).sort((a,b)=>a.cid.localeCompare(b.cid)).find(x=>!this.core.log[x.cid]);
   if(queued){let command;try{if(queued.record.term!==this.lease.term)throw Error('房主已更換，請重新操作');command=JSON.parse(queued.record.body);this.core.apply(queued.uid,queued.cid,command);}catch(e){this.core.log[queued.cid]={cmdId:queued.cid,uid:queued.uid,ok:false,error:String(e.message),command:null};}await this._save(gen);continue;}
   if(this.core.match._m.phase!=='finished'&&this.meta.status==='finished'){await this.D.set(this.ref('rooms/'+this.room+'/meta/status'),'running');await this._publishLobby();}
   const command=this.core.aiCommand();if(command){const cid='AI_'+this.core.config.id+'_'+this.lease.term+'_'+this.core.match.epoch+'_'+this.core.match._m.decisionIndex;const receipt=this.core.apply('AI',cid,command);await this._save(gen);if(!receipt.ok)throw Error('AI操作未完成：'+receipt.error);await new Promise(r=>setTimeout(r,150));continue;}
   if(this.core.match._m.phase==='finished'&&this.meta.status!=='finished'){await this.D.set(this.ref('rooms/'+this.room+'/meta/status'),'finished');await this._publishLobby();}
   if(this.core.match._m.phase==='finished'){await this._publishReplay(gen);await this._rematch(gen);}if(this.core.undoPending)this.undoTimer=setTimeout(()=>this._schedule(),Math.max(1,this.core.undoPending.expiresAt-Date.now()));break;
  }
 }
 _publishReplay(gen){if(this.archiveWork)return this.archiveWork;this.archiveWork=this._doPublishReplay(gen).finally(()=>{this.archiveWork=null;});return this.archiveWork;}
 async _doPublishReplay(gen){
  if(!this._current(gen)||this.core.config.publishVersion!==1||this.publishedReplay===this.core.config.archiveId)return;
  const id=this.core.config.archiveId;
  try{
   const existing=await this.D.get(this.ref('publicReplays/'+id));let record;
   if(existing.exists())record=BreakMatchPilot.Replay.parse(existing.val());
   else{
    await new Promise(r=>setTimeout(r,0));record=this.core.publicReplay();if(!this._current(gen))return;
    await this.D.set(this.ref('archiveWriters/'+id),{uid:this.user.uid,room:this.room,matchId:this.core.config.id});
    if(!this._current(gen))return;await this.D.set(this.ref('publicReplays/'+id),JSON.stringify(record));
   }
   if(globalThis.BreakReplayNumbers)await BreakReplayNumbers.reserve(this,record);
   const index=await this.D.get(this.ref('publicReplayIndex/'+id));if(!index.exists()&&this._current(gen))await this.D.set(this.ref('publicReplayIndex/'+id),{...BreakMatchPilot.Replay.summary(record),createdAt:this.D.serverTimestamp()});
   if(!this._current(gen))return;this.archiveError=null;this.publishedReplay=id;this.cb.archive?.({id,ok:true});
  }catch(e){this.archiveError=e.message;this.cb.archive?.({id,ok:false,message:'匿名回放尚未上傳：'+e.message});}
 }
 async _rematch(gen){
  const old=this.core,id=old.config.id,votes=this.meta.rematch||{};
  if(this.meta.status!=='finished'||!old.players.every(uid=>uid==='AI'||votes[uid]===id))return;
  let seed=crypto.getRandomValues(new Uint32Array(1))[0];if(seed===old.config.seed)seed=(seed+1)>>>0;
  this.core=new BreakMatchPilot.RoomAuthority({...old.config,id:'room-'+this.room+'-'+connection(),players:old.players,seed,log:old.log,interactiveDraws:true,openingCoin:true});
  await this._save(gen);if(!this._current(gen))return;
  await this.D.set(this.ref('rooms/'+this.room+'/meta/status'),'running');await this._publishLobby();this._schedule();
 }
 async _save(gen){if(!this._current(gen))throw Error('權威端已更換');const previous=this.rev,next=previous+1,bundle=this.core.bundle(this.lease.term,next,this.connection);
  // Atomic update without reading the bundle back. Database rules reject any revision that is not current+1.
  try{await this.D.update(this.ref('rooms/'+this.room+'/bundle'),bundle);if(this._current(gen)){this.rev=next;this.recoveries=0;}}
  catch(e){if(this.active?.gen===gen){this.core=null;this.active=null;this.generation++;this._stopAuthority();this.recoveries=(this.recoveries||0)+1;if(this.online&&this.recoveries<=3)setTimeout(()=>this._inspectLease().catch(x=>this.error(x)),200);}throw e;}

 }
 async _publishLobby(){if(!this.meta||!this._current(this.active?.gen))return;await this.D.set(this.ref('lobby/'+this.room),{room:this.room,title:this.meta.title,owner:this.user.uid,p0:this.meta.p0,...(this.meta.p1?{p1:this.meta.p1}:{}),status:this.meta.status,mode:this.meta.mode,createdAt:this.meta.createdAt});}
 async send(command){if(this.spectating)throw Error('觀戰模式僅可觀看');if(command?.kind==='rematch')return this._confirmRematch(command);if(!this.online||!this.room||!this.lastView||this.meta?.status!=='running')throw Error('請等待連線與對戰開始');if(!this.lease||this.lastView.term!==this.lease.term||!this.roomOnline[this.lease.uid]?.[this.lease.connection])throw Error('請等待房主接手與最新視圖');if(this.pending)throw Error('正在等待上一個操作確認');const r=this.ref('rooms/'+this.room+'/commands/'+this.user.uid),cid=this.D.push(r).key;this.pending=cid;this.cb.sending?.(true);
  try{await this.D.set(this.ref('rooms/'+this.room+'/commands/'+this.user.uid+'/'+cid),{body:JSON.stringify(command),term:this.lastView.term,createdAt:this.D.serverTimestamp()});}catch(e){this.pending=null;throw e;}finally{this.cb.sending?.(false);}return cid;
 }
 async _confirmRematch(command){if(this.spectating)throw Error('觀戰模式僅可觀看');
  if(!this.online||!this.room||this.meta?.status!=='finished'||this.lastView?.view.match.phase!=='finished')throw Error('對局結束後才能確認再來一局');
  if(command.matchId!==this.lastView.view.match.id)throw Error('這是舊局的再戰確認，請重新確認');
  this.cb.sending?.(true);try{await this.D.set(this.ref('rooms/'+this.room+'/meta/rematch/'+this.user.uid),command.matchId);}finally{this.cb.sending?.(false);}
  return command.matchId;
 }
 async _flushReplay(){const gen=this.active?.gen;if(this._current(gen)&&this.meta&&this.core?.match._m.phase==='finished'&&this.meta.status!=='closed'){if(this.meta.status!=='finished')await this.D.set(this.ref('rooms/'+this.room+'/meta/status'),'finished');await this._publishReplay(gen);}}
 async deleteRoom(id){if(this.spectating)throw Error('觀戰者無法刪除房間');
  id=String(id||'').toUpperCase();if(!/^[A-Z0-9]{8}$/.test(id)||!this.online||!this.user)throw Error('請先連線登入');
  if(this.room===id){await this._flushReplay();if(this.archiveError)throw Error('回放尚未保存，請稍後重試刪除');}
  const meta=(await this.D.get(this.ref('rooms/'+id+'/meta'))).val(),lease=(await this.D.get(this.ref('rooms/'+id+'/authority'))).val();
  if(!meta)return;
  if(meta.status!=='finished')throw Error('只能刪除已結束的房間');
  if(meta.p0!==this.user.uid&&lease?.uid!==this.user.uid)throw Error('只有房主可以刪除房間');
  await this.D.update(this.D.ref(this.db),{['rooms/'+id]:null,['lobby/'+id]:null});
  if(this.room===id)await this.leave();
 }
 async closeEmptyRoom(id){
  if(!this.canManageEmptyRooms||!this.online)throw Error('請以空房管理員Google帳號登入');
  id=String(id||'').toUpperCase();if(!/^[A-Z0-9]{8}$/.test(id))throw Error('房號為8碼英數字');
  const root='rooms/'+id+'/',[m,p,s]=await Promise.all(['meta','presence','spectators'].map(path=>this.D.get(this.ref(root+path))));
  const meta=m.val();if(!meta)throw Error('房間已不存在');
  const count=rows=>Object.values(rows||{}).some(conns=>Object.keys(conns||{}).length);
  if(count(p.val())||count(s.val()))throw Error('房內還有玩家或觀眾，不能關閉');
  try{await this.D.update(this.ref(root+'meta'),{status:'closed',emptyClosed:true});}
  catch(e){if(/permission.denied/i.test(String(e.code||e.message)))throw Error('權限或房間狀態已改變，未關閉房間，請重新確認');throw e;}
  await this.D.remove(this.ref('lobby/'+id));return id;
 }
 async close(){await this._flushReplay();const id=this.room;if(!this._current(this.active?.gen))throw Error('只有權威端可以關閉房間');await this.D.set(this.ref('rooms/'+this.room+'/meta/status'),'closed');await this.D.remove(this.ref('lobby/'+id));await this.leave();}
 async _closeEmptyRoom(id){
  if(!this.online||!this.user||this.archiveError)return;
  try{
   const root='rooms/'+id+'/',meta=(await this.D.get(this.ref(root+'meta'))).val();
   if(!meta||meta.status==='closed'||![meta.p0,meta.p1].includes(this.user.uid))return;
   const presence=(await this.D.get(this.ref(root+'presence'))).val()||{};
   if(Object.keys(presence[meta.p0]||{}).length||(meta.p1!=='AI'&&Object.keys(presence[meta.p1]||{}).length))return;
   // Rules recheck both seats before allowing a player to close an empty room.
   await this.D.update(this.ref(root+'meta'),{status:'closed',emptyClosed:true});
   await this.D.remove(this.ref('lobby/'+id));
  }catch(e){if(!/permission.denied/i.test(String(e.code||e.message)))this.error(e);}
 }
 async leave(){await this._flushReplay();const id=this.room,conn=this.connection,watch=this.spectating,waiting=this.meta?.status==='waiting';this.viewStop?.();this.viewStop=null;this.generation++;this.core=null;this.active=null;this._stopAuthority();for(const stop of this.roomStops||[])stop();this.roomStops=[];this.room=null;this.spectating=false;this.meta=null;this.lease=null;this.pending=null;this.lastView=null;if(id&&conn&&this.user){
  if(waiting&&!watch)await this.D.remove(this.ref('rooms/'+id+'/meta/startReady/'+this.user.uid)).catch(()=>{});
  const own=[...(this.roomConnections||[])].filter(([,v])=>v.id===id);
  const refs=own.length?own.map(([,v])=>v.ref):[this.ref('rooms/'+id+'/'+(watch?'spectators':'presence')+'/'+this.user.uid+'/'+conn)];
  await Promise.all(refs.map(r=>this.D.remove(r).catch(()=>{})));for(const [key]of own)this.roomConnections.delete(key);
  if(!watch)await this._closeEmptyRoom(id);
 }this.cb.room?.(null);}
 async logout(){await this.leave();if(this.user&&this.connection)await this.D.remove(this.ref('presence/'+this.user.uid+'/'+this.connection)).catch(()=>{});for(const stop of this.stops)stop();this.stops=[];this.online=false;this.user=null;this.lobbyRooms=null;this.lobbyPresence=null;this.roomModerator=false;this.cb.moderator?.(false);this.cb.chat?.([]);}
 error(e){this.cb.error?.(e);}
}
