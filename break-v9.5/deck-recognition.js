/* Local, inspectable deck strategy analysis. No network or account data. */
(function(root){
'use strict';
const CL=typeof module!=='undefined'&&module.exports?require('./card-library'):root.BreakCardLibrary;
const PROFILES=typeof module!=='undefined'&&module.exports?require('./deck-recognition-data.json'):root.BREAK_RECOGNITION_DATA||{};
const LABELS={loop:'接球與資源循環',attack:'攻擊得分',receive:'接球防線',block:'攔網防守',serve:'發球壓制',control:'限制對手',guts:'Guts 成本',draw:'抽牌與回收'};
const FLOW_LABELS={'court.guts':'Guts 回手','event':'Event 回手','drop':'棄牌回牌庫底'};
function effects(card){return PROFILES[card.code]?.effects||[];}
function recoveries(card){
  return effects(card).filter(x=>(x.kind==='retrieve'&&x.destination==='self.hand'&&['court.guts','event','drop'].includes(x.from))||(x.kind==='move'&&x.from==='drop'&&/deck/.test(x.destination||'')));
}
function tags(card){
  const x={loop:0,attack:0,receive:0,block:0,serve:0,control:0,guts:0,draw:0};
  if(card.kind==='C'){
    if(card.stats[0]>=4)x.serve+=card.stats[0]>=5?5:2;
    if(card.stats[1]>=3)x.block+=2;
    if(card.stats[2]>=4)x.receive+=card.stats[2]>=5?2:1;
    if(card.stats[4]>=3)x.attack+=2;
  }
  const maxNumeric={};
  for(const e of effects(card)){
    if(e.kind==='numeric'&&['attack','receive','block','serve','toss'].includes(e.parameter)&&Number.isFinite(e.value)&&e.value>0){
      const value=e.operation==='set'?Math.min(e.value,3):Math.min(e.value,5);
      maxNumeric[e.parameter]=Math.max(maxNumeric[e.parameter]||0,value);
    }
    if(e.kind==='keyword'){
      if(/back.attack|back_attack|後排/i.test(e.keyword||''))x.attack+=3;
      if(/one.touch|one_touch/i.test(e.keyword||''))x.block+=2;
      if(/a.pass|a_pass/i.test(e.keyword||''))x.receive+=1;
    }
    if(e.kind==='ban_action'||e.kind==='invalidate_skill')x.control+=e.actor==='opponent'?5:2;
    if(e.kind==='mill'&&e.actor==='opponent')x.control+=Math.min(8,(e.count||1)*2);
    if(e.kind==='draw'||e.kind==='draw_to_hand_size')x.draw+=2;
    if(e.kind==='retrieve'||e.kind==='deck_selection')x.draw+=1;
  }
  x.attack+=(maxNumeric.attack||0)*1.4+(maxNumeric.toss||0)*0.7;
  x.receive+=(maxNumeric.receive||0)*0.8;
  x.block+=(maxNumeric.block||0)*0.8;
  x.serve+=(maxNumeric.serve||0);
  if(/對手[^。]*(?:從手牌棄置|無法透過技能|技能無效化)/.test(card.skill||''))x.control+=2;
  x.guts=(PROFILES[card.code]?.costs||[]).reduce((n,c)=>n+(c.kind==='pay_guts'?c.count:0),0);
  x.loop=recoveries(card).reduce((n,e)=>n+(e.from==='drop'?2:3),0);
  return x;
}
function cardName(card){return card.nameZh||card.name;}
function nameKey(card){return (card.printedName||card.name||'').replace(/\s/g,'');}
function namedCombos(rows){
  const roster=rows.filter(r=>r.card.kind==='C'),out=[];
  for(const source of rows.filter(r=>r.card.skill))for(const target of roster){
    if(source.card.code===target.card.code)continue;
    const names=[nameKey(target.card),(target.card.nameZh||'').replace(/\s/g,'')].filter(n=>n.length>=3);
    if(names.some(n=>source.card.skill.replace(/\s/g,'').includes(n)))out.push({from:source.card.code,to:target.card.code,fromName:cardName(source.card),toName:cardName(target.card),count:source.count+target.count});
  }
  return [...new Map(out.sort((a,b)=>a.count-b.count).map(c=>[c.from+'|'+c.toName,c])).values()].sort((a,b)=>b.count-a.count).slice(0,3);
}
function displayEvidence(rows,key,limit=5){
  const effectWeight=(r)=>{
    if(key==='loop')return r.flows.length*3;
    const numeric=effects(r.card).filter(e=>e.kind==='numeric'&&e.parameter===key&&e.operation==='add'&&e.value>0);
    const peak=Math.max(0,...numeric.map(e=>e.value));
    return peak*2+(key==='control'&&effects(r.card).some(e=>['ban_action','invalidate_skill','mill'].includes(e.kind))?4:0);
  };
  const reason=r=>{
    if(key==='loop')return r.flows.map(f=>f.from==='drop'&&/deck/.test(f.destination||'')?'棄牌角色回牌庫底':FLOW_LABELS[f.from]||'資源回收').join('／');
    if(key==='serve'&&r.card.stats[0]>=4)return `原本發球值 ${r.card.stats[0]}`;
    if(key==='attack'&&effectWeight(r)>0)return '有直接攻擊加值或進攻效果';
    if(key==='receive'&&effectWeight(r)>0)return '有直接接球加值';
    if(key==='control')return effects(r.card).some(e=>e.kind==='mill'&&e.actor==='opponent')?'磨對手牌庫':'限制對手操作';
    return '提供此打法的數值或效果';
  };
  return rows.filter(r=>r.tags[key]>0).sort((a,b)=>(effectWeight(b)*2+b.tags[key])*Math.min(b.count,5)-(effectWeight(a)*2+a.tags[key])*Math.min(a.count,5)).slice(0,limit).map(r=>({code:r.card.code,name:cardName(r.card),count:r.count,skill:r.card.skill||'',reason:reason(r),contribution:r.tags[key]*Math.min(r.count,5)}));
}
function analyze(deck){
  if(!deck||!deck.cards||typeof deck.cards!=='object')throw Error('找不到牌組卡表');
  const rows=Object.entries(deck.cards).map(([id,n])=>{
    const card=CL.card(id);
    if(!card||!Number.isSafeInteger(n)||n<1||n>40)throw Error('卡號或張數無效：'+id);
    return {card,count:n,tags:tags(card),flows:recoveries(card)};
  });
  const total=rows.reduce((n,r)=>n+r.count,0),events=rows.reduce((n,r)=>n+(r.card.kind==='E'?r.count:0),0);
  if(total!==40||events>8)throw Error(`牌組須為 40 張、Event 不超過 8 張；目前 ${total} 張、Event ${events} 張`);
  const scores=Object.fromEntries(Object.keys(LABELS).map(k=>[k,0]));
  const schools={};const grades={};
  for(const r of rows){
    for(const [k,v] of Object.entries(r.tags))scores[k]+=v*(k==='serve'&&r.card.stats[0]>=5?r.count:Math.min(r.count,4));
    if(r.card.kind==='C'){
      for(const s of r.card.schoolTags||[])schools[s]=(schools[s]||0)+(s==='ユース'?r.count:r.count/(r.card.schoolTags.length||1));
      for(const g of r.card.yearTags||[])grades[g]=(grades[g]||0)+r.count/(r.card.yearTags.length||1);
    }
  }
  const flowSources=new Set(rows.flatMap(r=>r.flows.map(f=>f.from)));
  const loopCopies=rows.filter(r=>r.flows.length).reduce((n,r)=>n+r.count,0);
  const hasLoop=loopCopies>=5&&flowSources.has('court.guts')&&flowSources.has('event')&&scores.receive>=20;
  const outcome=Object.entries(scores).filter(([k])=>['attack','serve','control'].includes(k)).sort((a,b)=>b[1]-a[1]);
  const defense=Object.entries(scores).filter(([k])=>['receive','block'].includes(k)).sort((a,b)=>b[1]-a[1]);
  const serveAnchors=rows.filter(r=>r.card.kind==='C'&&r.card.stats[0]>=5).reduce((n,r)=>n+r.count,0);
  const servePlan=serveAnchors>=6&&scores.serve>=30&&scores.serve>=scores.control*0.5;
  const primary=hasLoop?'loop':servePlan?'serve':outcome[0][1]>=Math.max(14,defense[0][1]*0.65)?outcome[0][0]:defense[0][1]>0?defense[0][0]:outcome[0][1]>0?outcome[0][0]:null;
  const ranked=Object.entries(scores).filter(([k])=>!['draw','guts','loop'].includes(k)&&k!==primary).sort((a,b)=>b[1]-a[1]);
  const secondary=ranked.filter(x=>x[1]>=Math.max(6,Math.max(scores.attack,scores.serve,scores.control,scores.receive,scores.block)*0.35)).slice(0,2).map(x=>x[0]);
  const evidence=primary?displayEvidence(rows,primary,primary==='loop'?6:5):[];
  const foundation=displayEvidence(rows,defense[0][0],3);
  const payoff=displayEvidence(rows,outcome[0][0],3);
  const school=Object.entries(schools).sort((a,b)=>b[1]-a[1])[0];
  const schoolLabel=school&&school[1]>=20?school[0]:null;
  const grade=Object.entries(grades).sort((a,b)=>b[1]-a[1])[0];
  const gradeLabel=grade&&grade[1]>=12&&rows.some(r=>new RegExp(`${grade[0]}年`).test(r.card.skill||''))?`${grade[0]}年級`:null;
  const base=primary?LABELS[primary]:'綜合數值';
  const title=[schoolLabel,gradeLabel,base].filter(Boolean).join('・');
  const descriptions={
    loop:'先以接球撐住交換，再反覆回收 Guts、Event 或棄牌角色，延長資源使用；攻擊或限制效果是回收後的施壓方式。',
    attack:'以舉球與攻擊角色堆疊進攻值，尋找能突破對手接球的回合。',
    receive:'以高接球值及接球加值撐過來球，延長交換並保留下一次反擊的資源。',
    block:'以攔網角色與攔網加值攔下來球，減少進入接球的壓力。',
    serve:'以高發球值和發球效果先施壓，爭取對手難以接起的開局。',
    control:'靠限制出場、棄牌或技能無效化，削弱對手的下一次操作。',
    guts:'累積並支付 Guts 換取角色技能加值，重點在資源時機。',
    draw:'用抽牌和回收維持手牌，逐步找齊要用的角色。'
  };
  const flowRows=rows.filter(r=>r.flows.length),flowLines=[];
  for(const [from,label] of Object.entries(FLOW_LABELS)){
    const matching=flowRows.filter(r=>r.flows.some(f=>f.from===from)).sort((a,b)=>b.count-a.count);
    if(matching.length)flowLines.push(`${label}：${matching.slice(0,3).map(r=>`${cardName(r.card)}（${r.card.code}）`).join('、')}`);
  }
  const attackPayoff=displayEvidence(rows,'attack',1)[0],controlPayoff=displayEvidence(rows,'control',1)[0];
  const loopPressure=[attackPayoff&&`${attackPayoff.name}（${attackPayoff.code}）補攻`,controlPayoff&&`${controlPayoff.name}（${controlPayoff.code}）限制對手`].filter(Boolean).join('；');
  const steps=primary==='loop'?[`守住來球：${foundation.slice(0,2).map(x=>`${x.name}（${x.code}）`).join('、')||'接球角色'}維持交換。`,...flowLines,`利用回收的卡反覆配置角色；${loopPressure||'尋找下一次進攻機會'}。`]:[
    `${LABELS[primary]||'主軸'}：${evidence.slice(0,2).map(x=>`${x.name}（${x.code}）`).join('、')||'主要角色'}是主要投入。`,
    `${LABELS[defense[0][0]]}：${foundation.slice(0,2).map(x=>`${x.name}（${x.code}）`).join('、')||'靠角色數值'}支撐下一球。`,
    scores.draw>=6?'抽牌與回收提供後續手牌；需按卡文檢查實際發動條件。':'依卡片登場階段與成本安排出牌。'
  ];
  const uniqueCombos=namedCombos(rows);
  const notes=[];
  const unmapped=rows.filter(r=>r.card.hasSkill&&!PROFILES[r.card.code]);
  const unmappedCopies=unmapped.reduce((n,r)=>n+r.count,0);
  if(unmappedCopies)notes.push(`${unmappedCopies} 張技能卡尚無可分析的結構化效果（${unmapped.slice(0,4).map(r=>r.card.code).join('、')}${unmapped.length>4?'…':''}）；此牌型判斷可能漏掉它們的機制。`);
  const gutsCopies=rows.filter(r=>r.tags.guts>0).reduce((n,r)=>n+r.count,0);
  if(gutsCopies>=4)notes.push(`${gutsCopies} 張卡的技能需要支付 Guts；回收效果也須先滿足各自的登場、場地與付款條件。`);
  if(primary==='loop'&&flowSources.has('drop'))notes.push('棄牌回到牌庫底不等於立即回手；仍需後續抽牌或檢索。');
  if(primary==='loop'){
    for(const r of flowRows){
      const skill=r.card.skill||'',id=r.card.code;
      if(/手牌有\d+張或以下/.test(skill))notes.push(`${id} 的回收有手牌張數條件，不能每回合無條件使用。`);
      if(/牌名各不相同/.test(skill))notes.push(`${id} 要求回收的 Guts 牌名不同。`);
      if(/以外的Event牌/.test(skill))notes.push(`${id} 不能把同名 Event 直接回收到手牌。`);
    }
  }
  const offSchool=schoolLabel?rows.filter(r=>r.card.kind==='C'&&!r.card.schoolTags.includes(schoolLabel)).reduce((n,r)=>n+r.count,0):0;
  if(offSchool&&rows.some(r=>(r.card.skill||'').includes(`角色全部是${schoolLabel}`)))notes.push(`牌組含 ${offSchool} 張非${schoolLabel}角色；發動「場上角色全部是${schoolLabel}」效果時要留意登場配置。`);
  if(events<5)notes.push(`Event 只有 ${events} 張，主要依靠角色效果與基礎數值。`);
  if(evidence.length<2)notes.push('主要打法的可辨識證據較少，建議核對實際卡片效果。');
  return {name:String(deck.name||'未命名牌組'),title,summary:descriptions[primary]||'多種數值與效果混合，尚無特別突出的單一主軸。',primary,secondary,labels:LABELS,scores,school:schoolLabel,grade:gradeLabel,evidence,foundation,payoff,steps,combos:uniqueCombos,notes,unmappedCopies,total,events,rows:rows.map(r=>({code:r.card.code,name:cardName(r.card),count:r.count,kind:r.card.kind}))};
}
// The external card library writes a UTF-8 JSON payload to PNG tEXt/HVBreakDeck.
function readPngDeck(buffer){
  const b=new Uint8Array(buffer);
  if(b.length<12||[137,80,78,71,13,10,26,10].some((v,i)=>b[i]!==v))throw Error('不是 PNG 圖片');
  const view=new DataView(b.buffer,b.byteOffset,b.byteLength),decoder=new TextDecoder('utf-8',{fatal:true});
  let p=8;
  while(p+12<=b.length){
    const len=view.getUint32(p),end=p+12+len;
    if(end>b.length)throw Error('PNG 資料格式異常');
    const type=String.fromCharCode(...b.subarray(p+4,p+8));
    if(type==='tEXt'&&len<=1024*1024){
      const data=b.subarray(p+8,p+8+len),separator=data.indexOf(0);
      if(separator>0&&decoder.decode(data.subarray(0,separator))==='HVBreakDeck'){
        const payload=JSON.parse(decoder.decode(data.subarray(separator+1)));
        if(!payload||!Array.isArray(payload.cards))throw Error('圖片中的牌組資料無效');
        const cards=payload.cards.map(row=>{
          if(!row||typeof row!=='object'||!Number.isSafeInteger(row.count))throw Error('圖片中的牌組張數無效');
          return [row.image_file||row.card_no,row.count];
        });
        return {name:payload.name||'圖片牌組',cards};
      }
    }
    if(type==='IEND')break;
    p=end;
  }
  throw Error('這張圖片沒有內嵌卡表。一般照片目前無法直接辨識；請先在卡牌資料庫「圖片轉牌組」核對卡片，再貼分享碼。');
}
const api={analyze,readPngDeck,tags};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.BreakDeckRecognition=api;
})(typeof globalThis!=='undefined'?globalThis:this);
