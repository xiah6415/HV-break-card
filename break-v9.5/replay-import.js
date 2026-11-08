/* Local-only file conversion. Never calls a network or publication service. */
(function(root){'use strict';
async function parse(text,api){
 if(typeof text!=='string'||text.length>20000000)throw Error('檔案過大');
 let data;try{data=JSON.parse(text);}catch{throw Error('檔案不是有效的JSON紀錄');}
 if(data?.format==='break.match-record'){
  const r=data.record;if(data.version!==1||r?.version!==1)throw Error('不支援此紀錄版本');
  if(r.kind!=='solo')throw Error('多人文字紀錄沒有完整牌桌資料，請使用匿名回放檔');
  if(r.status!=='finished')throw Error('這場對局尚未結束，目前只支援完賽紀錄回放');
  if(typeof r.id!=='string'||!Number.isFinite(r.startedAt)||r.replay?.format!=='break.solo.checkpoint.v1'||!r.replay.checkpoint)throw Error('缺少單人對局重建資料');
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(r.id)),id=Array.from(new Uint8Array(digest).slice(0,16),n=>n.toString(16).padStart(2,'0')).join('');
  let session;try{session=api.TableSession.fromCheckpoint(r.replay.checkpoint);const record=api.Replay.build(session.options,session.match,{id,createdAt:r.startedAt});const deckNames=Array.isArray(r.deckNames)&&r.deckNames.length===2&&r.deckNames.every(n=>typeof n==='string')?r.deckNames.map(n=>n.slice(0,80)):null;return [{record,deckNames}];}
  catch(error){throw Error('此紀錄無法在目前規則下重建：'+error.message);}finally{session?.stop();}
 }
 if(data?.format==='break.replay-dataset'){
  if(data.version!==1||!Array.isArray(data.records)||!data.records.length||data.records.length>20)throw Error('無效回放資料集');
  return data.records.map(record=>({record:api.Replay.validate(record),deckNames:null}));
 }
 if(data?.format==='break.public-replay')return [{record:api.Replay.validate(data),deckNames:null}];
 throw Error('請匯入單人歷史紀錄、回放檔或回放資料集');
}
if(typeof module!=='undefined'&&module.exports)module.exports={parse};else root.BreakReplayImport={parse};
})(globalThis);
