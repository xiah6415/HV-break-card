/* Permanent public replay aliases. Atomic paired create prevents collisions. */
(function(root){'use strict';
function day(time){const d=new Date(time+8*3600000);if(!Number.isFinite(d.getTime()))throw Error('無效日期');return d.toISOString().slice(2,10).replaceAll('-','');}
function format(date,seq){return date+String(seq).padStart(2,'0');}
async function reserve(s,record){
 const date=day(record.createdAt),path='replayNumbers/'+date,ref=s.D.ref(s.db,path),id=record.id;
 for(let retry=0;retry<100;retry++){
  const row=(await s.D.get(ref)).val()||{};if(row.byId?.[id])return format(date,row.byId[id]);
  const n=Object.keys(row.slots||{}).reduce((max,k)=>Math.max(max,Number(k)),0)+1;
  try{await s.D.update(ref,{['slots/'+n]:id,['byId/'+id]:n});return format(date,n);}
  catch(error){const latest=(await s.D.get(ref)).val();if(latest?.byId?.[id])return format(date,latest.byId[id]);if(retry===99||!latest?.slots?.[n]||!String(error.code||error.message).toLowerCase().includes('permission'))throw error;}
 }
}
async function lookup(s,record){const date=day(record.createdAt),n=(await s.D.get(s.D.ref(s.db,'replayNumbers/'+date+'/byId/'+record.id))).val();return Number.isSafeInteger(n)&&n>0?format(date,n):null;}
async function resolve(s,number){if(!/^\d{8,}$/.test(number))throw Error('請輸入完整對局編號，例如26110801');const date=number.slice(0,6),seq=Number(number.slice(6));if(!Number.isSafeInteger(seq)||seq<1||format(date,seq)!==number)throw Error('無效對局編號');return (await s.D.get(s.D.ref(s.db,'replayNumbers/'+date+'/slots/'+seq))).val();}
const api={day,format,reserve,lookup,resolve};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.BreakReplayNumbers=api;
})(globalThis);
