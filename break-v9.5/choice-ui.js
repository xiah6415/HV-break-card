/* BREAK 通用選擇 UI（C）：依 break.host.v1 request 的 input 自動產生介面；所有回答先經 BreakHostChoice 驗證。
   用法：BreakChoiceUI.render(容器, request, { onAnswer(answer), onLoss(), imgSrc(cardNo), onCard(cardRef) }) → { destroy() }
   卡片以實體 ID 為 key，同卡號多張分開顯示；不改規則狀態。Claude 2026-10-21。 */
(function (root) {
'use strict';
const H = root.BreakHostChoice || (typeof require !== 'undefined' ? require('./host-choice') : null);
const CSS = `
.hc[data-kind]{display:grid;gap:10px;min-width:0;font:inherit;color:var(--ink,#122326)}
.hc[data-kind] *{box-sizing:border-box}
.hc-content{display:grid;gap:10px;min-width:0;min-height:0}
.hc-head{display:flex;gap:10px;align-items:flex-start;min-width:0}
.hc-head .hc-src{flex:0 0 44px;width:44px}
.hc-q{font-weight:700;font-size:15px;line-height:1.4;min-width:0;overflow-wrap:anywhere}
.hc-q small{display:block;font-weight:400;font-size:12px;color:var(--muted,#566b6e);margin-top:2px}
.hc-heading{min-width:0;flex:1}
.hc-source-name{display:block;font-size:13px;line-height:1.4;margin-bottom:4px;overflow-wrap:anywhere}
[data-kind="drawConfirm"] .hc-src,[data-kind="drawConfirm"] .hc-effect-text,[data-kind="drawConfirm"] .hc-timing,[data-kind="drawConfirm"] .hc-step{display:none}
.hc-step{display:inline-block;padding:2px 8px;border-radius:6px;font-size:11px;font-weight:700;background:var(--sunk,#d9e4e3);color:var(--teal,#0e7175);margin-bottom:5px}
.hc-current{display:block;background:transparent;color:inherit;border-left:3px solid var(--court,#d96a1f);padding-left:8px}
.hc-effect-text{font-size:12px;line-height:1.5;color:var(--muted,#566b6e)}
.hc-effect-text summary{cursor:pointer}.hc-effect-text p{white-space:pre-line;margin:6px 0}
.hc-public-summary{padding:8px 10px;border-radius:8px;background:var(--sunk,#d9e4e3);font-size:13px;overflow-wrap:anywhere}
.hc-card:disabled{cursor:default}.hc-card:disabled img{opacity:1}
.hc-ctx{display:flex;gap:8px;align-items:center;font-size:12.5px;color:var(--muted,#566b6e);flex-wrap:wrap}
.hc-ctx .hc-rev{width:56px}
.hc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(64px,1fr));gap:8px;min-width:0}
.hc-item{min-width:0;display:grid;align-content:start;gap:4px}
.hc-info{font:inherit;font-size:11px;border:1px solid var(--line,#c3d3d2);border-radius:6px;background:transparent;color:inherit;min-height:28px;cursor:pointer}
.hc-card{position:relative;border:0;padding:0;background:none;cursor:pointer;display:grid;gap:3px;min-width:0;text-align:center;color:inherit;font:inherit;border-radius:7px}
.hc-card img,.hc-src img,.hc-rev img{display:block;width:100%;aspect-ratio:300/419;object-fit:cover;border-radius:6px;background:var(--sunk,#d9e4e3)}
.hc-card span.hc-nm{font-size:11px;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hc .hc-nm.renamed{white-space:normal;overflow:visible;overflow-wrap:anywhere}
.hc[data-kind="trigger_order"] .hc-nm{white-space:normal;overflow:visible;overflow-wrap:anywhere}
.hc-zone{display:block;font-size:12px;font-weight:700;line-height:1.5;color:var(--ink,#122326);background:var(--sunk,#d9e4e3);padding:4px 5px;border-radius:5px;white-space:normal;overflow-wrap:anywhere}.hc-code{font-size:11px;color:var(--muted,#566b6e)}
.hc-card.on img{box-shadow:0 0 0 3px var(--court,#d96a1f)}
.hc-card[aria-pressed="false"] img{opacity:.92}
.hc-card .hc-badge{position:absolute;top:-6px;right:-4px;min-width:22px;height:22px;padding:0 6px;border-radius:999px;background:var(--court,#d96a1f);color:#fff;font-size:12px;font-weight:700;display:grid;place-items:center}
.hc-card .hc-badge.ctr{background:var(--teal,#0e7175)}
.hc-opts{display:flex;flex-wrap:wrap;gap:8px;min-width:0}
.hc-opt{border:1px solid var(--line,#c3d3d2);background:var(--sunk,#d9e4e3);border-radius:999px;padding:9px 14px;min-height:42px;cursor:pointer;font:inherit;font-size:14px;color:inherit;text-align:left;max-width:100%;overflow-wrap:anywhere}
.hc-opt.on{background:var(--court,#d96a1f);border-color:var(--court,#d96a1f);color:#fff;font-weight:700}
.hc-opt.num{min-width:52px;text-align:center;font-size:17px;font-weight:700}
.hc-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.hc-go{order:3;margin-left:auto;border:0;border-radius:999px;padding:11px 20px;min-height:44px;background:var(--court,#d96a1f);color:#fff;font:inherit;font-weight:700;cursor:pointer}
.hc-go[disabled]{opacity:.4;cursor:not-allowed}
.hc-quiet{order:2;border:1px solid var(--line,#c3d3d2);background:transparent;border-radius:999px;padding:9px 14px;min-height:42px;font:inherit;color:inherit;cursor:pointer}
.hc-loss-confirm{order:3!important;margin-left:auto!important}
.hc-loss{order:1;margin-left:0;border:1px solid var(--bad,#b83229);color:var(--bad,#b83229);background:transparent;border-radius:999px;padding:9px 14px;min-height:42px;font:inherit;cursor:pointer}
.hc-prog{font-size:12.5px;color:var(--muted,#566b6e)}
.hc-err{font-size:12.5px;color:var(--bad,#b83229);min-height:1em}
.hc-chips{display:flex;flex-wrap:wrap;gap:6px}
.hc-chip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line,#c3d3d2);border-radius:999px;padding:3px 4px 3px 10px;font-size:12.5px;background:var(--sunk,#d9e4e3)}
.hc-chip.ctr{border-color:var(--teal,#0e7175)}
.hc-chip button{border:0;background:var(--surface,#fff);color:inherit;border-radius:999px;padding:3px 9px;font:inherit;font-size:11.5px;cursor:pointer;min-height:28px}
.hc-timing{font-size:13px;font-weight:700;color:var(--ev,#8a5900)}
.hc-timing.ready{color:#936000}
.hc-ready img{outline:3px solid #e4ac20;outline-offset:1px;box-shadow:0 0 12px #e4ac2080}
@keyframes hc-pulse{50%{box-shadow:0 0 20px #e4ac20bb}}
@media (prefers-reduced-motion:no-preference){.hc-ready img{animation:hc-pulse 1.6s ease-in-out infinite}}
@media (prefers-reduced-motion:no-preference){.hc-card img{transition:box-shadow .12s}}`;
function ensureCss(doc) {
  if (doc.getElementById('hc-style')) return;
  const s = doc.createElement('style'); s.id = 'hc-style'; s.textContent = CSS; doc.head.appendChild(s);
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const key = v => JSON.stringify(v);
const GO_LABEL = { ack: '確認', block: '確認攔網', cards: '確認', single: '確認', number: '確認' };

// Presentation only: the core still determines candidates, affordability and effects.
const zoneNames={hand:'手牌',deck:'牌庫',deck_top:'牌庫頂',deck_bottom:'牌庫底',drop:'棄牌區',event:'Event區',serve:'發球區',block:'攔網區',receive:'接球區',toss:'舉球區',attack:'攻擊區',court:'球場','side:0':'側攔區','side:1':'側攔區'};
function zoneText(zone){const parts=String(zone||'').split('.');return parts.at(-1)==='guts'?(zoneNames[parts.at(-2)]||'指定區域')+' Guts':zoneNames[parts.at(-1)]||'指定區域';}
function describePayment(node){
 if(!node||typeof node!=='object')return '';
 if(node.kind==='sequence')return (node.steps||[]).map(describePayment).filter(Boolean).join('；再');
 const count=Number.isInteger(node.count)?String(node.count):'指定數量',quantity=node.count_mode==='upto'?'至多 '+count:count;
 switch(node.kind){
  case 'pay_guts':return (node.areas==='source_area'?'從此卡所在區域':node.areas==='court'?'從球場':Array.isArray(node.areas)?'從'+node.areas.map(zoneText).join('、'):'')+'支付 '+(node.count_mode==='one_of_exact'?'可選數量的':quantity+' 張')+' Guts';
  case 'move_self':return node.destination==='owner.drop'?'將此卡送到棄牌區':'將此卡放到'+zoneText(node.destination);
  case 'move':return '從'+zoneText(node.pool?.zone)+'選'+(node.count_mode==='all'?'全部':quantity+' 張')+'符合條件的牌，放到'+zoneText(node.destination);
  case 'mill':return '將牌庫頂'+quantity+' 張送到棄牌區';
  case 'cover_source_with_guts':return '從'+zoneText(node.pool?.zone)+'選'+quantity+' 張符合條件的牌，覆蓋此卡';
  case 'external_action':return node.action==='coin'?'擲 1 次硬幣':node.action==='tilt_card'?'傾斜此卡':'完成卡上指定的口號／動作';
  default:return '支付卡上指定的費用';
 }
}
const quantityActions={draw_count:['抽牌','不抽牌'],move_count:['移動／回收卡片','不移動卡片'],mill_count:['將牌庫頂的牌送到棄牌區','不送出牌庫的牌'],payment_count:['支付費用','不支付此項費用'],entry_count:['讓角色登場','不讓角色登場'],target_count:['選擇效果對象','不選擇對象']};
function requestPrompt(request){
 if(request.kind==='turnEnd')return '確認結束回合；交棒前仍可選擇失分';
 if(request.kind==='lossConfirm')return '本球無法繼續，請確認失分';
 if(request.kind==='event'&&request.timing==='draw')return '抽牌階段：可發動技能，接著選接球角色';
 if(request.kind==='event'&&request.timing==='receive')return '接球判定前：可發動技能';
 if(request.uiPresentation?.handDiscard)return '請棄掉 '+request.uiPresentation.count+' 張手牌';
 // Preserve card-specific instructions and ordering supplied by the core.
 if(request.prompt&&request.prompt!=='請選擇合法選項')return request.prompt;
 if(request.context?.selectionAction==='exchange')return '是否交換兩側各1張？';
 const action=quantityActions[request.kind];
 if(action)return request.kind==='target_count'?'選擇本次效果的對象數量':'選擇本次'+action[0]+'的張數';
 if(request.kind==='guts_destination')return '選擇 Guts 放置區域';
 return request.prompt||'請選擇合法選項';
}
function optionLabel(request,option){
 if(request.context?.selectionAction==='exchange'&&request.kind==='move_count')return option.value===0?'不交換':option.value===1?'交換兩側各1張':option.label;
 if(quantityActions[request.kind]&&Number.isInteger(option.value)&&option.label===String(option.value)){
  const unit=request.kind==='target_count'?' 個對象':' 張',zero=quantityActions[request.kind][1];
  return option.value+unit+(option.value===0?'（'+zero+'）':'');
 }
 if(request.kind==='guts_destination'&&zoneNames[option.value])return zoneText(option.value);
 const current=option.card?.effectiveName,printed=option.card?.name,normalize=s=>String(s||'').normalize('NFKC').replace(/\s/g,'');
 if(current&&printed&&normalize(current)!==normalize(printed))return current+'（'+option.label+'）';
 return option.label;
}
function locationLabel(request,option,location){
 const parts=String(option.card?.zone||'').split('.'),zone=parts.at(-1);
 if(!zoneNames[zone]&&!['side:0','side:1'].includes(zone))return '';
 const owner=parts.length===2?(+parts[0]===request.actor?'我方':'對方'):'';
 const guts=location?.guts??(['guts','entry'].includes(request.kind)&&['serve','block','receive','toss','attack','side:0','side:1'].includes(zone));
 return owner+zoneText(zone)+(guts?'・Guts':'');
}
function requestDetail(request){
 if(request.kind==='activate_payment')return describePayment(request.context?.payment);
 if(quantityActions[request.kind]&&request.context?.selectionAction!=='exchange')return '請從目前提供的數量中選擇，再按確認；下一步依此數量結算。';
 if(request.context?.groupChoices&&request.input?.type==='cards')return request.context.groupChoices.map(g=>zoneText(g.label)+'選 '+g.count+' 張').join('；')+'。選齊後按一次確認。';
 if(request.input?.ordered&&request.input.type==='cards')return '依點選順序標上 1、2、3；數字就是放回順序。點錯可再點一次取消。';
 if(request.context?.groupConstraints&&request.input?.type==='cards'){
  const c=request.context.groupConstraints,terms=[c.single_area?'同一區域':'',c.distinct_names?'不同名稱':'',c.shared_affiliation?'相同隊伍':''].filter(Boolean);
  return '一次選齊 '+request.input.max+' 張'+(terms.length?'（'+terms.join('、')+'）':'')+'，再按確認'+(request.context.destination?'；目的地：'+zoneText(request.context.destination):'')+'。';
 }
 if(['move_cards','payment_cards','entry'].includes(request.kind)&&request.context?.destination)return '目的地：'+zoneText(request.context.destination);
 return '';
}

function stepLabel(r){
 if(['activate_payment','optional'].includes(r.kind))return '發動選擇';
 if(['payment_cards','payment_count','guts','gutsCourt','cost'].includes(r.kind))return '支付費用';
 if(r.kind==='drawConfirm')return '抽牌效果';if(r.kind==='drawResult')return '本次抽到的卡片';if(r.kind==='reveal')return '公開卡片';
 if(['revealResult','external_result'].includes(r.kind))return '確認結果';
 if(r.kind==='external_action')return '執行指定動作';
 if(r.kind==='trigger_order')return '安排結算順序';
 if(r.source)return r.input.ordered?'安排卡片順序':'選擇效果內容';
 return '';
}
function actionLabel(r,sel){
 const value=H.selectionValue(r,sel),n=Array.isArray(value)?value.length:r.options.some(o=>o.card&&key(o.value)===key(value))?1:0;
 const count=Number.isInteger(value)?value:'所選';
 if(r.kind==='drawConfirm')return '抽 '+r.context.drawCount+' 張';if(r.kind==='drawResult')return '確認抽牌結果';if(r.kind==='revealResult')return '確認公開結果';
 if(r.kind==='activate_payment')return value===false?'不發動':'支付並發動';
 if(r.kind==='optional')return value===false?'略過此效果':'執行效果';
 if(['payment_cards','guts','gutsCourt'].includes(r.kind))return '支付 '+n+(r.kind==='payment_cards'?' 張牌':' Guts');
 if(r.kind==='payment_count')return '確認支付 '+count+' 張';
 if(r.kind==='draw_count')return value===0?'不抽牌':'抽 '+count+' 張';
 if(r.kind==='mill_count')return value===0?'不送出牌庫的牌':'送出 '+count+' 張';
 if(r.kind==='move_count')return r.context?.selectionAction==='exchange'?(value===0?'不交換':'交換兩側各 1 張'):value===0?'不移動卡片':'選擇要移動的 '+count+' 張';
 if(r.kind==='entry_count')return value===0?'不讓角色登場':'選擇登場的 '+count+' 人';
 if(r.kind==='target_count')return '選擇 '+count+' 個對象';
 if(r.kind==='mode')return '確認所選效果／模式';
 if(['move_cards','retrieve','discard'].includes(r.kind))return r.input.ordered?'確認放回順序':(r.kind==='discard'?'棄掉':r.kind==='retrieve'?'回收':'移動')+' '+n+' 張';
 if(r.kind==='target')return '選定效果對象';
 if(r.kind==='parameter')return '選定'+({receive:'接球',toss:'舉球',attack:'攻擊',serve:'發球',block:'攔網'}[value]||'調整數值');
 if(r.kind==='name')return '確認角色名稱';
 if(r.kind==='trigger_order')return '先結算此效果';
 if(r.kind==='external_action')return '已完成，繼續';
 if(r.kind==='external_result')return '確認結果';
 return GO_LABEL[r.input.type];
}

function timingHint(request){
 const c=request.context||{};
 if(['receiver','setter','attacker','serve'].includes(request.kind)&&c.entrySkillIds?.length)return {label:'登場技能可觸發',active:true,candidates:true,ids:c.entrySkillIds};
 if(request.kind==='event'&&request.options.some(o=>o.card))return {label:request.timing==='draw'?'抽牌階段技能可發動（接球前）':'卡片／技能可使用',active:true,candidates:true};
 if(request.kind==='activate_payment'&&request.options.some(o=>o.value===true))return c.ineffectiveReason?{label:'效果可能無效，請確認費用',active:false}:{label:'技能可發動',active:true};
 if(request.kind==='optional'&&request.options.some(o=>o.value===true))return {label:'可選效果',active:true};
 if(request.kind==='trigger_order')return {label:'觸發效果待結算',active:true,candidates:true};
 return null;
}
function render(rootEl, request, opts = {}) {
  const doc = rootEl.ownerDocument; ensureCss(doc);
  const chk = H.checkRequest(request);
  if (!chk.ok) { rootEl.innerHTML = `<div class="hc"><p class="hc-err" role="alert">無法顯示這個選擇：${esc(chk.error)}</p></div>`; return { destroy() { rootEl.innerHTML = ''; } }; }
  let timing=timingHint(request);
  const t = request.input.type, imgSrc = opts.imgSrc || (() => ''), cardImg = c => `<img src="${esc(imgSrc(c.cardNo))}" alt="${esc(c.name || c.cardNo)}" loading="lazy" draggable="false">`;
  let sel = H.restoreSelection(request, opts.selection), lossArm = false, done = false;
  const byKey = new Map(request.options.map(o => [key(o.value), o]));
  const hasCards = request.options.some(o => o.card);
  const readOnlyCards=t==='cards'&&request.input.max===0;
  const sourceInfo=request.source ? opts.sourceInfo?.(request.source)||request.source : null;

  function body() {
    if (t === 'ack') return '';
    if (t === 'cards' || t === 'block' || (t === 'single' && hasCards)) {
      const picked = t === 'single' ? (sel.value === undefined ? [] : [sel.value]) : sel.picked;
      return `<div class="hc-grid" role="group" aria-label="候選卡片">${request.options.map(o => {
        const i = picked.findIndex(v => key(v) === key(o.value)), on = i >= 0;
        let badge = '';
        if (on && t === 'cards' && request.input.ordered) badge = `<span class="hc-badge">${i + 1}</span>`;
        else if (on && t === 'block') badge = `<span class="hc-badge${key(sel.center) === key(o.value) ? ' ctr' : ''}">${key(sel.center) === key(o.value) ? '中' : '側'}</span>`;
        else if (on) badge = '<span class="hc-badge">✓</span>';
        const c = o.card || { cardNo: '', name: o.label };
        const location=locationLabel(request,o,opts.cardLocation?.(c));
        return `<div class="hc-item${o.card?'':' hc-nocard'}"><button type="button" class="hc-card${timing?.active&&timing.candidates&&o.card&&(!timing.ids||timing.ids.includes(o.value))?' hc-ready':''}${on ? ' on' : ''}" aria-pressed="${on}" ${readOnlyCards?'disabled':''} data-hc-v="${esc(key(o.value))}"${o.card?.cardNo?` data-card="${esc(o.card.cardNo.replace(/^HV-?/,''))}"`:''}>${location?`<small class="hc-zone">${esc(location)}</small>`:''}${c.cardNo ? cardImg(c) : ''}<span class="hc-nm${o.card?.effectiveName&&optionLabel(request,o)!==o.label?' renamed':''}">${esc(optionLabel(request,o))}</span>${o.card?`<small class="hc-code">${esc(o.card.cardNo.replace(/^HV-?/,''))}</small>`:''}${badge}</button>${o.card&&opts.onCard?`<button type="button" class="hc-info" data-hc-info="${esc(o.id)}" aria-label="查看 ${esc(optionLabel(request,o))} 卡片">查卡</button>`:''}</div>`;
      }).join('')}</div>`;
    }
    return `<div class="hc-opts" role="group">${request.options.map(o => `<button type="button" class="hc-opt${t === 'number' ? ' num' : ''}${sel.value !== undefined && key(sel.value) === key(o.value) ? ' on' : ''}" aria-pressed="${sel.value !== undefined && key(sel.value) === key(o.value)}" data-hc-v="${esc(key(o.value))}" data-opt-val="${esc(String(o.value))}">${esc(optionLabel(request,o))}</button>`).join('')}</div>`;
  }
  function chips() {
    if (t !== 'block' || !sel.picked.length) return '';
    return `<div class="hc-chips">${sel.picked.map(v => { const o = byKey.get(key(v)), ctr = key(sel.center) === key(v);
      return `<span class="hc-chip${ctr ? ' ctr' : ''}">${ctr ? '中攔' : '側攔'}・${esc(optionLabel(request,o))}${ctr ? '' : `<button type="button" data-hc-ctr="${esc(key(v))}">設為中攔</button>`}<button type="button" data-hc-rm="${esc(key(v))}" aria-label="移除">✕</button></span>`; }).join('')}</div>`;
  }
  function ctx() {
    const c = request.context || {}, out = [], detail=requestDetail(request);
    if(detail)out.push(`<span class="hc-detail">${esc(detail)}</span>`);
    if (c.ball) { const kind=c.ball.kind || c.ball.type, value=c.ball.offense ?? c.ball.off; out.push(`來球：${esc({ serve: '發球', attack: '攻擊', block: '攔網回球' }[kind] || kind)} ${esc(value)}`); }
    if (c.revealed) out.push(`<span class="hc-rev">${cardImg(c.revealed)}</span><span>翻開：${esc(c.revealed.name || c.revealed.cardNo)}</span>`);
    if(c.coin){const face=v=>v==='heads'?'正面':'反面',who=p=>p===request.actor?'你':'對手';out.push(`<strong class="hc-coin-result">硬幣：${face(c.coin.result)} · ${who(c.coin.guesser)}猜${face(c.coin.guess)} · ${who(c.coin.winner)}獲得先發／先接選擇權</strong>`);}
    if(request.kind==='mulligan'&&c.role)out.push(`<strong class="hc-opening-server">首球發球：${c.role==='serve'?'你':'對手'} · 調度完成後開始</strong>`);
    if (c.dice) out.push(`擲骰 ${esc(c.dice[0])} : ${esc(c.dice[1])}`);
    if(request.kind==='drawResult'&&hasCards)out.push(`<div class="hc-public-summary">本次抽到：${request.options.filter(o=>o.card).map(o=>esc(optionLabel(request,o))).join('、')}。已加入你的手牌，確認後繼續結算。</div>`);
    if(request.kind==='revealResult'&&hasCards){
      const info=request.uiPresentation,n=info?.eligibleCount;
      const result=Number.isInteger(n)?(n===0?'沒有符合條件的牌。':`符合條件：${n} 張。`):'';
      const next=info?.purpose==='retrieve'?(n===0?'確認後放回牌庫底。':'確認後依規則回收符合條件的牌，其餘放回牌庫底。'):'';
      out.push(`<div class="hc-public-summary">已公開 ${request.options.filter(o=>o.card).length} 張：${request.options.filter(o=>o.card).map(o=>esc(optionLabel(request,o))).join('、')}。${result}${next}${readOnlyCards?'這一步只確認結果，不需選牌。':'請依提示選擇卡片。'}</div>`);
    }
    return out.length ? `<div class="hc-ctx">${out.join('')}</div>` : '';
  }
  function draw() {
    const scrollTop=rootEl.querySelector('.hc-content')?.scrollTop||0;
    const effectOpen=rootEl.querySelector('.hc-effect-text')?.open;
    if(t==='block'&&opts.previewBlockSkills){const ids=opts.previewBlockSkills(H.selectionValue(request,sel));timing=ids.length?{label:'此攔網組合可觸發技能',active:true,candidates:true,ids}:null;}
    const ok = t === 'ack' || H.canSubmit(request, sel), prog = readOnlyCards?'':H.progress(request, sel);
    const step=stepLabel(request),sourceName=sourceInfo?.name||request.source?.cardNo;
    const src = request.source ? `<button type="button" class="hc-card hc-src${timing?.active?' hc-ready':''}" data-hc-src="1" aria-label="查看 ${esc(request.source.name || request.source.cardNo)}">${cardImg(request.source)}</button>` : '';
    const loss = request.canLoss && opts.onLoss ? (lossArm
      ? `<button type="button" class="hc-loss hc-loss-confirm" data-hc-act="lossyes">確認本球失分</button><button type="button" class="hc-quiet" data-hc-act="lossno">繼續本球</button>`
      : `<button type="button" class="hc-loss" data-hc-act="loss">選擇失分</button>`) : '';
    rootEl.innerHTML = `<div class="hc" data-kind="${esc(request.kind)}" data-input="${t}">
      <div class="hc-content"><div class="hc-head">${src}<div class="hc-heading">${sourceName?`<strong class="hc-source-name">${esc(sourceName)} <small>${esc(request.source.cardNo)}</small></strong>`:''}${step?`<span class="hc-step">${esc(step)}</span>`:''}<div class="hc-q">${opts.hidePrompt?'':`<mark class="hc-current">${esc(requestPrompt(request))}</mark>`}${prog ? `<small class="hc-prog">${esc(prog)}</small>` : ''}</div></div></div>
      ${sourceInfo?.skill?`<details class="hc-effect-text"><summary>查看卡片效果全文</summary><p>${esc(sourceInfo.skill)}</p></details>`:''}
      ${timing?`<div class="hc-timing${timing.active?' ready':''}" role="status">✦ ${esc(timing.label)}</div>`:''}${ctx()}${body()}${chips()}
      <div class="hc-err" role="alert">${esc(sel.error || '')}</div></div>
      <div class="hc-bar">${lossArm?'':`<button type="button" class="hc-go" data-hc-act="go" ${ok ? '' : 'disabled'}>${esc(opts.goLabel || actionLabel(request,sel))}</button>`}${!lossArm && (t === 'cards' || t === 'block') && sel.picked.length ? '<button type="button" class="hc-quiet" data-hc-act="clear">清除</button>' : ''}${loss}</div></div>`;
    if(opts.actionsRoot){
      const a=opts.actionsRoot, left=opts.leftActionsRoot||a;
      a.replaceChildren(); if(left!==a)left.replaceChildren();
      const moveLeft=b=>left.append(b), moveRight=b=>a.append(b);
      for(const b of rootEl.querySelectorAll('[data-hc-act]')){
        if(['loss','lossyes','lossno'].includes(b.dataset.hcAct))moveLeft(b);
        else if(['turnEnd','lossConfirm'].includes(request.kind)&&b.dataset.hcAct==='go')moveRight(b);
        else if(opts.midlineActions&&b.dataset.hcAct==='go'&&['ack','drawConfirm','serve','receiver','setter','attacker','event'].includes(request.kind)){
          if(['serve','receiver','setter','attacker','event'].includes(request.kind)){if(!b.disabled){b.textContent='確認出牌';moveRight(b);}}
          else moveRight(b);
        }
      }
      if(opts.midlineActions){
        if(request.kind==='defend'){
          for(const b of rootEl.querySelectorAll('.hc-opt[data-opt-val]'))moveRight(b);
        } else if(request.kind==='event'){
          const skipBtn=rootEl.querySelector('.hc-nocard .hc-card[data-hc-v="null"]');
          if(skipBtn){skipBtn.classList.add('hc-quiet','ra-skip');moveRight(skipBtn);}
        } else if(['activate_payment','optional'].includes(request.kind)){
          for(const b of rootEl.querySelectorAll('.hc-opt[data-opt-val]')){
            if(b.dataset.optVal==='true')b.classList.add('hc-go');
            else b.classList.add('hc-quiet');
            moveRight(b);
          }
        }
      }
      a.hidden=!a.childElementCount;
      if(left!==a)left.hidden=!left.childElementCount;
    }
    rootEl.querySelector('.hc-content').scrollTop=scrollTop;
    if(effectOpen&&rootEl.querySelector('.hc-effect-text'))rootEl.querySelector('.hc-effect-text').open=true;
  }
  function choose(value) { if (done) return; sel = H.toggle(request, sel, value); draw(); opts.onSelection && opts.onSelection(sel); }
  function onClick(e) {
    if (done) return;
    const b = e.target.closest('button'); if (!b || !(rootEl.contains(b)||opts.actionsRoot?.contains(b)||opts.leftActionsRoot?.contains(b))) return;
    const d = b.dataset;
    if (d.hcInfo) { const o=request.options.find(o=>o.id===d.hcInfo); if(o?.card)opts.onCard?.(o.card);return; }
    if (d.hcSrc) { opts.onCard && opts.onCard(request.source); return; }
    if (d.hcRm) { sel = H.toggle(request, sel, JSON.parse(d.hcRm)); draw(); opts.onSelection && opts.onSelection(sel); return; }
    if (d.hcCtr) { sel = H.setCenter(request, sel, JSON.parse(d.hcCtr)); draw();opts.onSelection?.(sel);return; }
    if (d.hcV !== undefined) {
      const value=JSON.parse(d.hcV),skip=request.kind==='event'&&value===null||['optional','activate_payment'].includes(request.kind)&&value===false;
      const midlineQuick=!!opts.midlineActions&&['defend','activate_payment','optional'].includes(request.kind);
      const quickOpt=!!opts.quickSubmit&&!hasCards&&['single','number'].includes(t);
      const quickSingleCard=!!opts.quickSubmit&&hasCards&&t==='cards'&&request.input.min<=1&&request.input.max===1&&!request.input.ordered&&!['mulligan','drawResult','revealResult'].includes(request.kind);
      if(skip||midlineQuick||quickOpt){const answer=H.makeAnswer(request,value),check=H.validate(request,answer);if(!check.ok)return;done=true;opts.onAnswer?.(answer);return;}
      if(quickSingleCard){const answer=H.makeAnswer(request,[value]),check=H.validate(request,answer);if(!check.ok)return;done=true;opts.onAnswer?.(answer);return;}
      return choose(value);
    }
    switch (d.hcAct) {
      case 'clear': sel = H.createSelection(request); draw(); opts.onSelection && opts.onSelection(sel); return;
      case 'loss': lossArm = true; return draw();
      case 'lossno': lossArm = false; return draw();
      case 'lossyes': done = true; opts.onLoss && opts.onLoss(); return;
      case 'go': {
        const ans = H.makeAnswer(request, H.selectionValue(request, sel)), v = H.validate(request, ans);
        if (!v.ok) { sel = { ...sel, error: v.error }; return draw(); }
        done = true; opts.onAnswer && opts.onAnswer(ans); return;
      }
    }
  }
  rootEl.addEventListener('click', onClick);
  opts.actionsRoot?.addEventListener('click',onClick);
  if(opts.leftActionsRoot&&opts.leftActionsRoot!==opts.actionsRoot)opts.leftActionsRoot.addEventListener('click',onClick);
  draw();
  return { destroy() { rootEl.removeEventListener('click', onClick);if(opts.actionsRoot){opts.actionsRoot.removeEventListener('click',onClick);opts.actionsRoot.replaceChildren();opts.actionsRoot.hidden=true;}if(opts.leftActionsRoot&&opts.leftActionsRoot!==opts.actionsRoot){opts.leftActionsRoot.removeEventListener('click',onClick);opts.leftActionsRoot.replaceChildren();opts.leftActionsRoot.hidden=true;} rootEl.innerHTML = ''; }, select: choose, get selection() { return sel; }, get timing() { return timing; } };
}
const api = { render, CSS, describePayment, requestDetail, locationLabel, requestPrompt, optionLabel, timingHint, stepLabel, actionLabel };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BreakChoiceUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
