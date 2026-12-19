'use strict';
const assert=require('node:assert/strict');
const catalog=require('./data/cards.json');
const F=require('./frequent-node-tests');
const T=require('./node-module-tests');
const H=require('../host-choice');
const AI=require('../match-ai');
const UI=require('../choice-ui');
const {LocalSession}=require('./local-session');
const {Match}=require('./match');
const {RoomAuthority}=require('./room-authority');
const {TableSession}=require('./table-session');
const decks=[Array(40).fill('D01-009'),Array(40).fill('D01-009')];
const OLD='003b5836b2e4e8f0ef36bdad559eee5ee35ef2ed56ec2b254d9b07a6ffda13bf';
const oldFingerprint=s=>{s.fingerprint=OLD;s.match.catalogFingerprint=OLD;s.match.rulesVersion=OLD;delete s.match.multiSelectV2;if(s.match.continuation?.baseline)oldFingerprint(s.match.continuation.baseline);return s;};
function stamp(state){let n=2166136261;const json=JSON.stringify(state,(key,value)=>['epoch','requestId','uiPresentation','lastTurnParameters'].includes(key)?undefined:value);for(let i=0;i<json.length;i++){n^=json.charCodeAt(i);n=Math.imul(n,16777619);}return (n>>>0).toString(16);}
const program=no=>catalog.cards.find(c=>c.card_no===no).profiles[0].program;
function nodeOf(no,kind){let found;const visit=x=>{if(!x||typeof x!=='object'||found)return;if(x.kind===kind){found=x;return;}for(const v of Object.values(x))visit(v);};visit(program(no));assert(found,no+' '+kind);return found;}

// Physical Attack: all three viewed cards are placed at the deck bottom in
// one ordered answer. The first clicked card is drawn first from that group.
{
 const node=program('HV-D02-012').steps[1],{k,source,shown,tail}=T.deckFixture(catalog,node);
 k.state.match={multiSelectV2:true};const before=k.snapshot(),requests=[];
 k.choose=r=>{requests.push(r);if(r.kind==='reveal')return true;if(r.kind==='revealResult')return [];if(r.kind==='move_count')return 0;if(r.kind==='move_cards')return [...r.options].reverse();throw Error(r.kind);};
 k.resolveProgram(node,0,source);
 const order=requests.filter(r=>r.kind==='move_cards');assert.equal(order.length,1);
 assert.equal(order[0].count,3);assert.equal(order[0].ordering,true);
 assert.deepEqual(order[0].options,shown);assert.deepEqual(k.zone(0,'deck'),[...shown,tail]);
 const after=k.snapshot();k.restore(before);k.resolveProgram(node,0,source);assert.deepEqual(k.snapshot(),after);
}

// Yamamoto/Ari: choose two different-name Nekoma Guts from the same area in
// one answer. The core still rejects a mixed-area answer transactionally.
function guts(){
 const k=F.game(catalog);k.state.match={multiSelectV2:true};
 const add=(area,name)=>{const id=k.addCard('HV-D01-009',0,area);k.card(id).printed.name=name;k.card(id).printed.affiliation_tags=['音駒'];return id;};
 const a=add('receive','研磨'),b=add('receive','黑尾'),c=add('toss','夜久');add('receive','頂牌甲');add('toss','頂牌乙');
 return {k,a,b,c};
}
{
 const node=program('HV-P03-088').steps[0].then.steps[0],{k,a,b,c}=guts(),before=k.snapshot(),requests=[];
 k.choose=r=>{requests.push(r);return [b,a];};k.resolveProgram(node,0);
 assert.equal(requests.length,1);assert.equal(requests[0].kind,'move_cards');assert.equal(requests[0].count,2);
 assert.deepEqual(requests[0].groupConstraints,{single_area:true,distinct_names:true});
 assert.deepEqual(k.zone(0,'hand'),[b,a]);assert(k.zone(0,'toss').includes(c));
 const after=k.snapshot();k.restore(before);k.resolveProgram(node,0);assert.deepEqual(k.snapshot(),after);
}
{
 const node=program('HV-P03-088').steps[0].then.steps[0],{k,a,c}=guts(),before=k.snapshot();
 k.choose=()=>[a,c];assert.throws(()=>k.resolveProgram(node,0),/Invalid physical-card/);
 assert.deepEqual(k.snapshot(),before);
}
{
 const k=F.game(catalog);k.state.match={multiSelectV2:true};
 const add=(area,name)=>{const id=k.addCard('HV-D01-009',0,area);k.card(id).printed.name=name;k.card(id).printed.affiliation_tags=['音駒'];return id;};
 const a=add('receive','研磨'),b=add('toss','黑尾');add('receive','接球頂牌');add('toss','舉球頂牌');
 const drop=k.addCard('HV-D01-009',0,'drop');k.card(drop).printed.affiliation_tags=['音駒'];
 const before=k.snapshot();k.resolveProgram(program('HV-P03-088'),0);
 assert.deepEqual(k.zone(0,'hand'),[],'不能跨區拼成兩張，也不能只回收一張');
 assert(k.zone(0,'receive').includes(a));assert(k.zone(0,'toss').includes(b));
 assert(k.zone(0,'drop').includes(drop),'未回收兩張時不得接續把角色放回牌庫底');
 const after=k.snapshot();k.restore(before);k.resolveProgram(program('HV-P03-088'),0);assert.deepEqual(k.snapshot(),after);
}
{
 const k=F.game(catalog);k.state.match={multiSelectV2:true};
 for(const name of ['研磨','研磨','接球頂牌']){const id=k.addCard('HV-D01-009',0,'receive');k.card(id).printed.name=name;k.card(id).printed.affiliation_tags=['音駒'];}
 k.resolveProgram(program('HV-P03-088'),0);assert.deepEqual(k.zone(0,'hand'),[],'同區但同名也不得回收');
}

// Host/UI receives group rules and preserves click order before one submit.
// Multi-area Guts cost and two-sided exchange are also one grouped answer.
for(const no of ['HV-P03-073','HV-P03-080','HV-P04-002','HV-P04-044']){
 const node=nodeOf(no,'pay_guts'),k=F.game(catalog);k.state.match={multiSelectV2:true};
 for(const area of node.areas)for(let i=0;i<=node.count_each;i++)k.addCard('HV-D01-009',0,area);
 const requests=[];k.choose=r=>{requests.push(r);return r.groupChoices.flatMap(g=>g.ids.slice(0,g.count));};k.resolveProgram(node,0);
 assert.equal(requests.length,1,no);assert.equal(requests[0].count,node.areas.length*node.count_each,no);
 assert.equal(k.zone(0,'drop').length,node.areas.length*node.count_each,no);
}
// A grouped Guts cost must be affordable by area during the silent payment
// preview, not merely by taking the first six cards across all areas.
{
 const node=program('HV-P03-080').steps[0].payment,k=F.game(catalog);k.state.match={multiSelectV2:true};
 for(const area of ['receive','toss','attack'])for(let i=0;i<3;i++)k.addCard('HV-D01-009',0,area);
 const before=k.snapshot();assert.equal(k._paymentAvailable(node,k._context(null,0)),true);
 assert.deepEqual(k.snapshot(),before,'Grouped payment preview must not spend Guts');
 k.addCard('HV-D01-009',0,'receive');k._move(k.zone(0,'toss')[0],0,'drop',k._context(null,0));
 assert.equal(k._paymentAvailable(node,k._context(null,0)),false,'Extra Guts in another area cannot cover a short area');
}
for(const no of ['HV-P03-083','HV-P04-064']){
 const node=nodeOf(no,'exchange'),k=F.game(catalog);k.state.match={multiSelectV2:true};
 for(const side of node.sides){const area=side.zone.split('.')[0],id=k.addCard('HV-D01-009',0,area);
  k.card(id).printed.affiliation_tags=[...side.filters.tags];if(side.zone.endsWith('.guts'))k.addCard('HV-D01-009',0,area);
 }
 const requests=[];k.choose=r=>{requests.push(r);return r.kind==='move_count'?1:r.groupChoices.map(g=>g.ids[0]).reverse();};
 k.resolveProgram(node,0);assert.equal(requests.length,2,no);assert.equal(requests[1].count,2,no);
 assert.deepEqual(requests[1].groupChoices.map(g=>g.count),[1,1],no);
}
{
 const node=nodeOf('HV-P04-002','pay_guts'),k=F.game(catalog),areas=['toss','attack'];k.state.match={multiSelectV2:true};
 for(const area of areas)for(let i=0;i<3;i++)k.addCard('HV-D01-009',0,area);
 const requests=[];k.choose=r=>{requests.push(r);return r.groupChoices.flatMap(g=>g.ids.slice(0,g.count));};
 k.resolveProgram(node,0);
 assert.equal(requests.length,1);assert.equal(requests[0].count,4);assert.deepEqual(requests[0].groupChoices.map(g=>g.count),[2,2]);
 assert.equal(k.zone(0,'drop').length,4);assert.equal(k.zone(0,'toss').length,1);assert.equal(k.zone(0,'attack').length,1);
}
{
 const node=nodeOf('HV-P03-083','exchange'),k=F.game(catalog);k.state.match={multiSelectV2:true};
 const add=area=>{const id=k.addCard('HV-D01-009',0,area);k.card(id).printed.affiliation_tags=['ユース'];return id;};
 const receive=add('receive'),attack=add('attack');add('receive');add('attack');
 const requests=[];k.choose=r=>{requests.push(r);return r.kind==='move_count'?1:[attack,receive];};
 k.resolveProgram(node,0);assert.equal(requests.length,2);assert.equal(requests[1].count,2);
 assert.deepEqual(requests[1].groupChoices.map(g=>g.count),[1,1]);
 assert(k.zone(0,'attack').includes(receive));assert(k.zone(0,'receive').includes(attack));
}
{
 const node=nodeOf('HV-P03-083','exchange'),k=F.game(catalog);k.state.match={multiSelectV2:true};
 const add=area=>{const id=k.addCard('HV-D01-009',0,area);k.card(id).printed.affiliation_tags=['ユース'];return id;};
 const a=add('receive'),b=add('receive');add('receive');add('attack');add('attack');
 const before=k.snapshot();k.choose=r=>r.kind==='move_count'?1:[a,b];
 assert.throws(()=>k.resolveProgram(node,0),/Invalid physical-card group count/);
 assert.deepEqual(k.snapshot(),before);
}
{
 const req={protocol:'break.host.v1',matchId:'test',requestId:'test:1',epoch:1,revision:0,decisionIndex:0,actor:0,origin:'kernel',kind:'move_cards',prompt:'選擇',input:{type:'cards',min:2,max:2,ordered:false},options:[
  {id:'a',value:'a',label:'研磨',card:{cardNo:'HV-D01-009',zone:'0.receive',effectiveName:'研磨',affiliationTags:['音駒']}},
  {id:'b',value:'b',label:'黑尾',card:{cardNo:'HV-D01-009',zone:'0.receive',effectiveName:'黑尾',affiliationTags:['音駒']}},
  {id:'c',value:'c',label:'夜久',card:{cardNo:'HV-D01-009',zone:'0.toss',effectiveName:'夜久',affiliationTags:['音駒']}}
 ],context:{groupConstraints:{single_area:true,distinct_names:true}},canLoss:false,canManual:false};
 let sel=H.createSelection(req);sel=H.toggle(req,sel,'a');sel=H.toggle(req,sel,'c');assert.deepEqual(sel.picked,['a']);assert.match(sel.error,/同一區域/);
 sel=H.toggle(req,sel,'b');assert.deepEqual(H.selectionValue(req,sel),['a','b']);assert(H.canSubmit(req,sel));
 assert(!H.checkValue(req,['a','c']).ok);assert(H.validate(req,H.aiAnswer(req)).ok);
 assert.match(UI.requestDetail(req),/同一區域、不同名稱/);
 req.input.ordered=true;assert.match(UI.requestDetail(req),/1、2、3/);
 assert(UI.CSS.includes('.hc-card .hc-badge'));
 const grouped={...req,context:{groupChoices:[{ids:['a','b'],count:1,label:'self.receive.guts'},{ids:['c'],count:1,label:'self.toss.guts'}]}};
 assert.match(UI.requestDetail(grouped),/接球區 Guts選 1 張/);
 assert(H.validate(grouped,H.aiAnswer(grouped)).ok);
 assert(!H.checkValue(grouped,['a','b']).ok);
 let groupSelection=H.createSelection(grouped);groupSelection=H.toggle(grouped,groupSelection,'a');groupSelection=H.toggle(grouped,groupSelection,'b');assert.deepEqual(groupSelection.picked,['a']);
 const ordered={...req,input:{type:'cards',min:3,max:3,ordered:true},context:{ordering:true}};
 const doc={getElementById:()=>null,createElement:()=>({}),head:{appendChild(){}}};
 const root={ownerDocument:doc,innerHTML:'',querySelector:()=>({scrollTop:0}),addEventListener(){},removeEventListener(){}};
 const view=UI.render(root,ordered);view.select('a');view.select('b');view.select('c');
 for(const n of [1,2,3])assert(root.innerHTML.includes('class="hc-badge">'+n+'</span>'));
 assert.deepEqual(view.selection.picked,['a','b','c']);view.destroy();
}
{
 const m=new Match({decks,multiSelectV2:true}),k=m._kernel,ids=k.zone(0,'deck').slice(0,2);
 let request;m._ask=(kind,actor,input,values,context)=>{request={kind,actor,input,values,context,options:m._options(values)};return ids;};
 m._native({kind:'move_cards',player:0,options:ids,count:2,source:null,destination:'self.hand',groupConstraints:{single_area:true,distinct_names:true}});
 assert.equal(request.input.max,2);assert.deepEqual(request.context.groupConstraints,{single_area:true,distinct_names:true});
 assert(Array.isArray(request.options[0].card.affiliationTags));
 const groups=[{ids:[ids[0]],count:1,label:'self.receive.guts'},{ids:[ids[1]],count:1,label:'self.toss.guts'}];
 m._native({kind:'guts',player:0,options:ids,count:2,source:null,groupChoices:groups});
 assert.deepEqual(request.context.groupChoices,groups);
 const probe=m._probe(()=>k._selection(ids,2,k._context(null,0),'guts',0,{groupChoices:groups}));
 assert.deepEqual(probe,ids);
 const three=k.zone(0,'deck').slice(0,3),aiRequest={protocol:'break.host.v1',matchId:'ai',requestId:'ai:1',epoch:1,revision:0,decisionIndex:0,actor:0,origin:'kernel',kind:'guts',prompt:'選擇',input:{type:'cards',min:2,max:2,ordered:false},options:m._options(three),context:{groupChoices:[{ids:three.slice(0,2),count:1,label:'self.receive.guts'},{ids:[three[2]],count:1,label:'self.toss.guts'}]},canLoss:false,canManual:false};
 assert(H.validate(aiRequest,AI.answer(m,aiRequest,'normal')).ok);
}
{
 assert.equal(new LocalSession({decks}).match._m.multiSelectV2,true);
 assert.equal(new Match({decks})._m.multiSelectV2,undefined);
 const room=new RoomAuthority({id:'batch',decks,players:['a','b']});assert.equal(room.config.multiSelectV2,true);
 const cp=room.checkpoint();delete cp.multiSelectV2;oldFingerprint(cp.snapshot);
 const legacy=new RoomAuthority({players:['a','b'],checkpoint:cp});assert.equal(legacy.match._m.multiSelectV2,undefined);
 const oldRequest=legacy.match.request(0)||legacy.match.request(1);
 assert(legacy.apply(legacy.players[oldRequest.actor],'old-answer',{kind:'answer',answer:H.aiAnswer(oldRequest)}).ok);
 const solo=new TableSession({id:'old-save',decks,deckKeys:['a','b']}),record=solo.checkpoint();
 oldFingerprint(record.base);record.stamp=stamp(record.base);
 const resumed=TableSession.fromCheckpoint(record);assert.equal(resumed.match._m.multiSelectV2,undefined);
 assert.equal(resumed.match.snapshot().fingerprint,new Match({decks}).snapshot().fingerprint);
 const r=resumed.match.request(0)||resumed.match.request(1);resumed.local.command({kind:'answer',answer:H.aiAnswer(r)});
}
{
 const previous='6eef6290eec0c16cb9e021735566768c7b68b0782a13f49673997bf31131837a';
 const rewrite=s=>{s.fingerprint=previous;s.match.catalogFingerprint=previous;s.match.rulesVersion=previous;if(s.match.continuation?.baseline)rewrite(s.match.continuation.baseline);};
 const m=new Match({id:'before-retrieve-fix',decks,multiSelectV2:true}),saved=m.snapshot();rewrite(saved);
 m.restore(saved);assert.equal(m.snapshot().match.multiSelectV2,true);
 const record=new TableSession({id:'before-retrieve-fix-save',decks,deckKeys:['a','b']}).checkpoint();rewrite(record.base);record.stamp=stamp(record.base);
 assert.equal(TableSession.fromCheckpoint(record).match._m.multiSelectV2,true);
}
{
 const previous='b1f9486918a21f1d8ce3b59b834629d71071902870c9cbf4cc74860459d6b030';
 const record=new TableSession({id:'before-payment-preview-fix',decks,deckKeys:['a','b']}).checkpoint();
 const base=record.base;base.fingerprint=previous;base.match.catalogFingerprint=previous;base.match.rulesVersion=previous;delete base.match.paymentPreviewV2;
 if(base.match.continuation?.baseline){const nested=base.match.continuation.baseline;nested.fingerprint=previous;nested.match.catalogFingerprint=previous;nested.match.rulesVersion=previous;delete nested.match.paymentPreviewV2;}
 record.stamp=stamp(base);const resumed=TableSession.fromCheckpoint(record);
 assert.equal(resumed.match._m.paymentPreviewV2,true);assert.equal(resumed.match.snapshot().fingerprint,new Match({decks}).snapshot().fingerprint);
}
console.log('multi-card choice: real cards, ordered return, grouped Guts payment/exchange, host selection and old/new match compatibility passed');
