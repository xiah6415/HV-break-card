/* Read-only replay table. Presentation patches never enter the live session. */
(function(root){'use strict';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const phase={setup:'調度',draw:'抽牌',receive:'接球',toss:'舉球',attack:'攻擊',serve:'發球',block:'攔網',end:'回合結束',loss_set:'失分',interval:'下一球準備'};
const roles={serve:'發球',receive:'接球',toss:'舉球',attack:'攻擊',center_blocker:'中攔',side_blocker:'側攔'};
const action={coinGuess:'猜硬幣',firstService:'選先發／先接',roll:'開始調度',mulligan:'調度手牌',ack:'抽牌',drawConfirm:'確認抽牌',drawResult:'查看抽牌',receiver:'接球出牌',setter:'舉球出牌',attacker:'攻擊出牌',serve:'發球出牌',block:'攔網出牌',event:'事件／技能',activate_payment:'選擇技能費用',payment_cards:'支付費用',guts:'支付Guts',target:'選擇對象',parameter:'選擇數值',turnEnd:'結束回合',loss:'選擇失分',lossConfirm:'確認失分',surrender:'投降',manual:'手動調整'};
function render(el,record,{api,img,name,logText,state:initial={}}){
 api.validate(record);
 let step=Math.max(0,Math.min(record.frames.length-1,Number.isInteger(initial.step)?initial.step:0)),timer=null,alive=true,inspected=null;
 el.innerHTML='<div class="replay-controls"><button type="button" class="chip" data-r-prev>上一步</button><button type="button" class="chip" data-r-play>播放</button><button type="button" class="chip" data-r-next>下一步</button><select data-r-speed aria-label="播放速度"><option value="1500">慢速</option><option value="800" selected>正常</option><option value="250">快速</option></select><select data-r-perspective aria-label="回放視角"><option value="0">A 視角</option><option value="1">B 視角</option><option value="both" selected>雙方明牌</option><option value="none">雙方隱藏</option></select></div><input data-r-range type="range" min="0" max="'+(record.frames.length-1)+'" value="'+step+'" aria-label="回放進度"><p data-r-position role="status"></p><div data-r-board class="replay-table" aria-label="唯讀回放牌桌"></div><div data-r-inspect></div><details class="replay-log"><summary>本場文字紀錄</summary><div class="log" data-r-logs></div></details>';
 const $=s=>el.querySelector(s);
 if(['0','1','both','none'].includes(initial.perspective))$('[data-r-perspective]').value=initial.perspective;
 if(['1500','800','250'].includes(String(initial.speed)))$('[data-r-speed]').value=String(initial.speed);
 const card=id=>{const no=record.cards[id];return '<button type="button" class="replay-card" data-r-card="'+esc(no)+'" aria-label="查看 '+esc(name(no))+'">'+img(no.replace(/^HV-?/,''))+'</button>';};
 const backs=count=>'<div class="replay-hidden" aria-label="隱藏手牌 '+count+' 張">'+Array.from({length:Math.min(count,16)},()=>'<span class="spectator-back" aria-hidden="true"></span>').join('')+'<span>手牌 '+count+' 張（隱藏）</span></div>';
 function hand(p,i,view){const visible=view==='both'||view===String(i);return '<div class="replay-hand-zone" data-r-hand="'+i+'">'+(visible?'<div class="replay-hand">'+(p.hand.map(id=>card(id)).join('')||'<span class="sub">手牌空了</span>')+'</div>':backs(p.hand.length))+'</div>';}
 function area(p,i,role,index=0){const c=p.court.filter(c=>c.role===role)[index],label=roles[role],param=role.includes('blocker')?'block':role;
  return '<div class="replay-slot" data-r-role="'+role+'"><span class="replay-slot-label">'+label+'</span>'+(c?card(c.id)+'<span class="replay-value">'+esc(c.parameters[param]==='dash'?'－':c.parameters[param]??'－')+'</span><button type="button" class="replay-guts" data-r-pile="'+i+':'+c.id+'" aria-label="查看 '+label+' Guts '+c.guts.length+' 張">G '+c.guts.length+'</button>':'<span class="replay-slot-empty">空</span>')+'</div>';
 }
 function side(s,i,view,far){const p=s.players[i],bar='<div class="replay-player-bar"><b>'+('AB'[i])+(s.actor===i?' · 行動方':'')+'</b><span>手牌 '+p.hand.length+'</span><span>牌庫 '+p.deck+'</span><strong>SET '+p.sets+'</strong></div>';
  const court='<div class="replay-court-grid"><div class="replay-line replay-block-line">'+area(p,i,'side_blocker',0)+area(p,i,'center_blocker')+area(p,i,'side_blocker',1)+'</div><div class="replay-line">'+area(p,i,'receive')+area(p,i,'toss')+area(p,i,'attack')+'</div><div class="replay-line replay-back-line">'+area(p,i,'serve')+'<button type="button" class="replay-pile" data-r-pile="'+i+':event">Event <b>'+p.event.length+'</b></button><button type="button" class="replay-pile" data-r-pile="'+i+':drop">棄牌 <b>'+p.drop.length+'</b></button></div></div>';
  return '<section class="replay-table-side '+(far?'replay-far':'replay-near')+'" data-r-seat="'+i+'" aria-label="'+('AB'[i])+' 方牌桌">'+(far?hand(p,i,view)+bar+court:court+bar+hand(p,i,view))+'</section>';
 }
 function stop(){clearTimeout(timer);timer=null;if(alive)$('[data-r-play]').textContent='播放';}
 function show(){if(!alive)return;const {state:s,logs,command}=api.at(record,step),view=$('[data-r-perspective]').value,near=view==='1'?1:0,far=1-near;
  $('[data-r-range]').value=step;$('[data-r-position]').textContent=`第 ${s.rally} 球 · 回合 ${s.turn} · ${phase[s.phase]||s.phase} · ${step}/${record.commands.length} 步`+(s.winner!=null?' · '+('AB'[s.winner])+' 獲勝':'')+(command?' · '+('AB'[command.actor])+'：'+(action[command.kind]||'選擇'):'');
  $('[data-r-prev]').disabled=step===0;$('[data-r-next]').disabled=step===record.frames.length-1;
  const ball=s.winner!=null?('AB'[s.winner])+' 獲勝':s.ball?('AB'[1-s.ball.owner])+' 接球 · '+(phase[s.ball.kind]||s.ball.kind)+' '+s.ball.offense:('AB'[s.server])+' 發球 · '+(phase[s.phase]||'準備中');
  $('[data-r-board]').innerHTML=side(s,far,view,true)+'<div class="replay-net" data-r-net>'+esc(ball)+'</div>'+side(s,near,view,false);
  let pile='';if(inspected){const [seat,key]=inspected.split(':'),p=s.players[+seat],c=p.court.find(c=>c.id===key),ids=key==='event'?p.event:key==='drop'?p.drop:c?.guts||[];pile='<div class="replay-pile-detail"><div class="opts"><b>'+('AB'[+seat])+' · '+(key==='event'?'Event':key==='drop'?'棄牌':'Guts')+' '+ids.length+' 張</b><button type="button" class="chip" data-r-close-pile>收合</button></div><div class="replay-hand">'+(ids.map(id=>card(id)).join('')||'<span class="sub">沒有卡片</span>')+'</div></div>';}
  $('[data-r-inspect]').innerHTML=pile;
  $('[data-r-logs]').innerHTML=logs.slice(-100).map(e=>'<div>'+esc(logText(e))+'</div>').join('');$('[data-r-logs]').scrollTop=999999;
 }
 function tick(){if(!alive)return;if(step>=record.frames.length-1)return stop();step++;show();if(step>=record.frames.length-1)return stop();timer=setTimeout(tick,+$('[data-r-speed]').value);}
 $('[data-r-play]').onclick=()=>{if(timer)return stop();if(step===record.frames.length-1){step=0;show();}$('[data-r-play]').textContent='暫停';timer=setTimeout(tick,+$('[data-r-speed]').value);};
 $('[data-r-prev]').onclick=()=>{stop();step=Math.max(0,step-1);show();};$('[data-r-next]').onclick=()=>{stop();step=Math.min(record.frames.length-1,step+1);show();};
 $('[data-r-range]').oninput=e=>{stop();step=+e.target.value;show();};$('[data-r-perspective]').onchange=show;
 $('[data-r-speed]').onchange=()=>{if(timer){clearTimeout(timer);timer=setTimeout(tick,+$('[data-r-speed]').value);}};
 el.onclick=e=>{const b=e.target.closest('[data-r-card]');if(b){stop();root.dispatchEvent(new CustomEvent('break-replay-card',{detail:b.dataset.rCard}));}const pile=e.target.closest('[data-r-pile]');if(pile){inspected=pile.dataset.rPile;show();}if(e.target.closest('[data-r-close-pile]')){inspected=null;show();}};
 show();return {getState(){return {step,perspective:$('[data-r-perspective]').value,speed:$('[data-r-speed]').value};},destroy(){stop();alive=false;el.onclick=null;for(const n of el.querySelectorAll('button,select,input'))n.onclick=n.onchange=n.oninput=null;}};
}
root.BreakReplayUI={render};})(globalThis);
