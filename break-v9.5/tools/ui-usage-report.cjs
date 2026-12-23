/* Owner CLI: aggregate only. Reads optional, anonymous UI telemetry. */
'use strict';
const path=require('node:path');
const ROOT=path.join(__dirname,'..');
function summarize(visits,matches,{now=Date.now(),days=7}={}){
  const since=now-days*86400000,interfaces=['classic','textui'];
  const result={periodDays:days,asOf:new Date(now).toISOString(),scope:'僅計入自願啟用匿名統計的裝置；多人為玩家場次',interfaces:{},dropoff:[]};
  const stalls=new Map();
  for(const ui of interfaces){
    const users=new Set();let pages=0,started=0,finished=0,left=0,stale=0,active=0,idle=0;
    const modes={solo:{starts:0,finishes:0,left:0,stale:0,idle:0,active:0},online:{starts:0,finishes:0,left:0,stale:0,idle:0,active:0}};
    for(const [uid,rows] of Object.entries(visits||{}))for(const row of Object.values(rows||{}))if(row?.ui===ui&&Number(row.openedAt)>=since){users.add(uid);pages++;}
    for(const rows of Object.values(matches||{}))for(const row of Object.values(rows||{})){
      if(row?.ui!==ui||Number(row.startedAt)<since)continue;
      started++;const mode=row.mode==='online'?'online':'solo';modes[mode].starts++;
      const age=now-Number(row.updatedAt||row.startedAt),progressAge=now-Number(row.progressAt||row.startedAt);
      if(row.status==='finished'){finished++;modes[mode].finishes++;continue;}
      if(row.status==='left'){left++;modes[mode].left++;}
      else if(age>20*60000){stale++;modes[mode].stale++;}
      else if(progressAge>5*60000){idle++;modes[mode].idle++;}
      else {active++;modes[mode].active++;}
      if(row.status==='left'||age>20*60000){
        const key=[ui,mode,String(row.phase||'unknown').slice(0,32),String(row.request||'none').slice(0,32)].join('/');stalls.set(key,(stalls.get(key)||0)+1);
      }
    }
    result.interfaces[ui]={consentingDevices:users.size,pageOpens:pages,matchStarts:started,matchFinishes:finished,completionPercent:started?Math.round(finished/started*1000)/10:null,left,staleOver20Min:stale,idleOver5Min:idle,active,modes};
  }
  const total=interfaces.reduce((n,ui)=>n+result.interfaces[ui].pageOpens,0);
  for(const ui of interfaces)result.interfaces[ui].pageSharePercent=total?Math.round(result.interfaces[ui].pageOpens/total*1000)/10:null;
  result.dropoff=[...stalls].sort((a,b)=>b[1]-a[1]).slice(0,12).map(([stage,count])=>({stage,count}));
  return result;
}
async function report(days=7){
  const cli=process.env.FIREBASE_TOOLS_LIB||'/Users/xiah/.hermes/node/lib/node_modules/firebase-tools/lib';
  const {configstore}=require(cli+'/configstore'),{getAccessToken}=require(cli+'/auth');
  const refresh=configstore.get('tokens')?.refresh_token;
  if(!refresh)throw Error('Firebase CLI 尚未登入');
  const token=await getAccessToken(refresh,[]);
  const {databaseURL}=require(path.join(ROOT,'firebase-config.js'));
  if(!databaseURL)throw Error('缺少 Firebase 資料庫設定');
  async function read(node){
    const res=await fetch(databaseURL+'/'+node+'.json',{headers:{Authorization:'Bearer '+token.access_token}});
    if(!res.ok)throw Error(node+' 讀取失敗 HTTP '+res.status);
    return await res.json()||{};
  }
  const [visits,matches]=await Promise.all([read('uiUsageVisits'),read('uiUsageMatches')]);
  return summarize(visits,matches,{days});
}
if(require.main===module){const days=Number(process.argv[2]||7);if(!Number.isInteger(days)||days<1||days>90)throw Error('天數須為 1–90');report(days).then(x=>console.log(JSON.stringify(x,null,2))).catch(e=>{console.error(e.message);process.exitCode=1;});}
module.exports={summarize,report};
