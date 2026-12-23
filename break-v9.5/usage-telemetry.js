/* Optional, anonymous UI funnel. No game contents or account profile are sent. */
const CONSENT_KEY='break_usage_consent_v1';
const SALT_KEY='break_usage_salt_v1';
const DELETE_KEY='break_usage_delete_pending_v1';
const ui=/^\/textui(?:\/|$)/.test(location.pathname)?'textui':'classic';
const box=document.getElementById('usageConsent');
const status=document.getElementById('usageConsentStatus');
let enabled=localStorage.getItem(CONSENT_KEY)==='yes';
let services=null,loading=null,work=Promise.resolve(),active=null,timer=null,generation=0;
const queued=task=>{work=work.catch(()=>{}).then(task);return work;};
const say=s=>{if(status)status.textContent=s;};
const clean=(v,limit=32)=>String(v??'').replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,limit)||'unknown';
const random=()=>crypto.randomUUID().replaceAll('-','');
async function getServices(){
  if(services)return services;
  if(loading)return loading;
  loading=(async()=>{
    if(!globalThis.BREAK_FIREBASE_CONFIG)await import('./firebase-config.js');
    const {App,A,D}=await import('./vendor/firebase/13.1.0/firebase-sdk.js');
    const emulated=['localhost','127.0.0.1'].includes(location.hostname)&&new URLSearchParams(location.search).get('emulator')==='1';
    const config=emulated?{...BREAK_FIREBASE_CONFIG,projectId:'demo-break-multi',authDomain:'localhost',databaseURL:'https://demo-break-multi.firebaseio.com'}:BREAK_FIREBASE_CONFIG;
    const app=App.initializeApp(config,'break-usage-v1');
    const auth=A.getAuth(app),db=D.getDatabase(app);
    if(emulated){A.connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});D.connectDatabaseEmulator(db,'127.0.0.1',9000);}
    const user=auth.currentUser||await new Promise((resolve,reject)=>{const stop=A.onAuthStateChanged(auth,u=>{stop();resolve(u);},reject);});
    const signed=user||((await A.signInAnonymously(auth)).user);
    return services={A,D,auth,db,uid:signed.uid};
  })().catch(e=>{loading=null;throw e;});
  return loading;
}
async function matchKey(id){
  let salt=localStorage.getItem(SALT_KEY);
  if(!salt){salt=random();localStorage.setItem(SALT_KEY,salt);}
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(salt+':'+id));
  return Array.from(new Uint8Array(digest)).map(n=>n.toString(16).padStart(2,'0')).join('').slice(0,32);
}
async function writeVisit(g){
  const s=await getServices();if(!enabled||g!==generation)return;
  await s.D.set(s.D.ref(s.db,`uiUsageVisits/${s.uid}/${random()}`),{ui,openedAt:s.D.serverTimestamp()});
  say('已啟用匿名使用統計');
}
function currentInfo(view){return {phase:clean(view?.turn?.phase||view?.match?.phase),request:'none',rally:Math.max(0,Math.min(9999,Number(view?.match?.rally)||0)),decision:Math.max(0,Math.min(999999,Number(view?.match?.decisionIndex)||0))};}
async function flush(force=false){
  if(!enabled||!active)return;
  const a=active,g=generation;
  if(!force&&Date.now()-a.lastWrite<15000)return;
  a.lastWrite=Date.now();
  await queued(async()=>{
    const s=await getServices();if(!enabled||g!==generation||active!==a)return;
    const key=await matchKey(a.id);if(!enabled||g!==generation||active!==a)return;
    const ref=s.D.ref(s.db,`uiUsageMatches/${s.uid}/${key}`);
    const stamp=s.D.serverTimestamp();
    if(!a.created){
      await s.D.set(ref,{ui,mode:a.mode,startedAt:stamp,updatedAt:stamp,progressAt:stamp,status:a.status,...a.info});
      a.created=true;
    }else{
      const data={updatedAt:stamp,status:a.status,...a.info};
      if(a.progressDirty)data.progressAt=stamp;
      await s.D.update(ref,data);
    }
    a.progressDirty=false;
  }).catch(e=>say('匿名統計連線失敗，稍後重試'));
}
function board(view,mode){
  if(!enabled||!view?.match?.id)return;
  const id=String(view.match.id),info=currentInfo(view);
  if(!active||active.id!==id){active={id,mode:mode==='online'?'online':'solo',info,status:'playing',created:false,progressDirty:true,lastWrite:0};}
  const a=active,finished=view.match.phase==='finished'||view.match.winner!=null;
  if(finished&&a.status==='finished'&&a.created)return;
  if(a.info.phase===info.phase&&a.info.decision===info.decision)info.request=a.info.request||'none';
  const changed=a.info.phase!==info.phase||a.info.rally!==info.rally||a.info.decision!==info.decision;
  a.info=info;if(changed)a.progressDirty=true;
  a.status=finished?'finished':'playing';
  void flush(finished||changed);
}
function request(req){
  if(!enabled||!active||active.status==='finished')return;
  const kind=clean(req?.kind);if(active.info.request!==kind){active.info.request=kind;active.progressDirty=true;void flush();}
}
function leave(){
  if(!enabled||!active||active.status==='finished')return;
  active.status='left';void flush(true);
}
function start(){
  if(!enabled)return;
  const g=++generation;
  if(!timer)timer=setInterval(()=>{if(document.visibilityState==='visible'&&active?.status==='playing')void flush(true);},60000);
  void queued(()=>writeVisit(g)).catch(()=>say('匿名統計連線失敗，稍後重試'));
}
async function stop(){
  enabled=false;generation++;localStorage.removeItem(CONSENT_KEY);active=null;
  localStorage.setItem(DELETE_KEY,'yes');if(box)box.disabled=true;
  if(timer){clearInterval(timer);timer=null;}
  say('正在刪除匿名統計…');
  try{
    await work.catch(()=>{});
    const s=await getServices();
    await Promise.all([s.D.remove(s.D.ref(s.db,`uiUsageVisits/${s.uid}`)),s.D.remove(s.D.ref(s.db,`uiUsageMatches/${s.uid}`))]);
    localStorage.removeItem(SALT_KEY);
    localStorage.removeItem(DELETE_KEY);
    say('已停止並刪除這個裝置的匿名統計');
  }catch{say('已停止傳送；雲端刪除失敗，重新開啟頁面時會再試');}
  finally{if(box)box.disabled=false;}
}
if(box){box.checked=enabled;box.addEventListener('change',()=>{if(box.checked){enabled=true;localStorage.setItem(CONSENT_KEY,'yes');start();}else void stop();});}
if(localStorage.getItem(DELETE_KEY)==='yes')void stop();
else if(enabled)start();
globalThis.BreakUsageTelemetry={board,request,leave};
