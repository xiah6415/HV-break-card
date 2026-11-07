/* Public payloads are rebuilt from the engine whitelist. History is independent of private slots. */
export function researchReplay(record){
 if(record?.kind!=='solo'||record.status!=='finished'||!record.replay?.checkpoint)throw Error('僅提供已完成的單人對局');
 const s=BreakMatchPilot.TableSession.fromCheckpoint(record.replay.checkpoint);try{return BreakMatchPilot.Replay.build(s.options,s.match);}finally{s.stop();}
}
export class ResearchMatches{
 constructor(services,agreement,records){Object.assign(this,services);this.agreement=agreement;this.records=records;this.pending=new Map();this.done=new Set();}
 ref(path){return this.D.ref(this.db,path);}
 owner(uid){if(!uid||this.records.uid!==uid||this.auth.currentUser?.uid!==uid)throw Error('帳號已變更，請重新操作');}
 check(uid){this.owner(uid);if(!this.agreement.enabled)throw Error('研究分享未啟用，請確認新版資料說明');}
 async erase(uid,key,row,collection='researchPublications'){
  if(!row)return;this.owner(uid);const id=row.id,writer=await this.D.get(this.ref('researchWriters/'+id));this.owner(uid);
  if(writer.exists()){await this.D.update(this.D.ref(this.db),{['publicReplays/'+id]:null,['publicReplayIndex/'+id]:null});this.owner(uid);await this.D.remove(this.ref('researchWriters/'+id));}
  this.owner(uid);await this.D.runTransaction(this.ref(collection+'/'+uid+'/'+key),v=>v?.id===id?null:undefined,{applyLocally:false});
 }
 async putOnce(path,value,uid){
  this.check(uid);const existing=await this.D.get(this.ref(path));this.check(uid);if(existing.exists())return existing.val();
  try{await this.D.set(this.ref(path),value);this.check(uid);return value;}
  catch(error){this.check(uid);const winner=await this.D.get(this.ref(path));this.check(uid);if(winner.exists())return winner.val();throw error;}
 }
 async submit(record){
  const uid=this.records.uid;this.check(uid);const token=uid+':'+record.id;if(this.done.has(token))return;if(this.pending.has(token))return this.pending.get(token);
  const work=(async()=>{
   let replay=researchReplay(record);this.check(uid);
   const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(record.id)),key='r'+Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');this.check(uid);
   const path='researchHistory/'+uid+'/'+key,previous=await this.D.get(this.ref(path));let row=previous.exists()?previous.val():null;this.check(uid);
   if(!row){
    const rows=(await this.D.get(this.ref('personalMatchIndex/'+uid))).val()||{};this.check(uid);
    const sourceSlot=Object.keys(rows).find(slot=>rows[slot].recordId===record.id);if(!sourceSlot)throw Error('請先完成私人備份');
    const proposed={id:replay.id,recordId:record.id,sourceSlot,createdAt:this.D.serverTimestamp()};
    const reserved=await this.D.runTransaction(this.ref(path),v=>v===null?proposed:undefined,{applyLocally:false});this.check(uid);
    row=reserved.committed?proposed:(await this.D.get(this.ref(path))).val();this.check(uid);
   }
   if(!row||row.recordId!==record.id)throw Error('研究資料索引不一致，請稍後重試');
   replay.id=row.id;
   const writer=await this.putOnce('researchWriters/'+row.id,{uid,slot:key,recordId:record.id},uid);
   if(writer.uid!==uid||writer.slot!==key||writer.recordId!==record.id)throw Error('研究資料擁有者不一致');
   const payload=await this.putOnce('publicReplays/'+row.id,JSON.stringify(replay),uid);replay=BreakMatchPilot.Replay.parse(payload);if(replay.id!==row.id)throw Error('研究回放編號不一致');
   if(globalThis.BreakReplayNumbers)await BreakReplayNumbers.reserve(this,replay);
   this.check(uid);const ai=record.replay.checkpoint.options?.aiLevel||'normal';
   await this.putOnce('publicReplayIndex/'+row.id,{...BreakMatchPilot.Replay.summary(replay),origin:'solo-ai-research',aiLevel:['easy','normal','hard'].includes(ai)?ai:'normal',aiVersion:record.replay.checkpoint.options?.aiVersion||'unknown'},uid);
   this.check(uid);this.done.add(token);if(this.done.size>100)this.done.delete(this.done.values().next().value);
  })();this.pending.set(token,work);return work.finally(()=>{if(this.pending.get(token)===work)this.pending.delete(token);});
 }
 async withdraw(){
  const uid=this.records.uid;this.owner(uid);await this.agreement.disable();await Promise.allSettled([...this.pending.values()]);this.owner(uid);
  for(const collection of ['researchPublications','researchHistory']){
   const rows=(await this.D.get(this.ref(collection+'/'+uid))).val()||{};this.owner(uid);
   for(const [key,row]of Object.entries(rows)){this.owner(uid);await this.erase(uid,key,row,collection);}
  }
  this.done.clear();
 }
}
