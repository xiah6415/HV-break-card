/* One Undo returns to the start of the latest player operation. */
'use strict';
function operationStart(history,actor,latest){
 if(latest<0)return -1;
 for(let i=latest;i>=0;i--){
  const e=history[i];
  if(e.origin==='game'||e.origin==='manual'){
   if(e.actor===actor&&e.kind!=='roll')return i;
   break;
  }
 }
 // A passive effect can ask several questions without a preceding game choice.
 let start=latest;
 while(start>0&&history[start-1].origin==='kernel'&&history[start-1].actor===actor)start--;
 return start;
}
module.exports={operationStart};
