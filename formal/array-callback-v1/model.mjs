// Abstract fixed-point reference for synchronous private-page guest callback lifecycle.
function model(){
 const initial={phase:0,charge:0,cap:0,len:0}, key=s=>JSON.stringify(s);
 // phases 0 idle, 1 running, 2 callback outstanding, 3 permanently poisoned.
 const acts=["enter","add","print","return_callback","throw_callback","finish","bounds_fail"];
 function step(s,a,mut=""){
  const t={...s};
  if(a==="enter"&&(s.phase===0||mut==="reenter"&&s.phase===2||mut==="revive"&&s.phase===3))return {phase:1,charge:1,cap:1,len:0};
  if(a==="add"&&s.phase===1){
   if(s.len===s.cap){const next=s.cap*2;if(next>16||s.charge+next>31)return { ...initial };t.cap=next;t.charge+=next;}
   t.len++;return t;
  }
  if(a==="print"&&s.phase===1){t.phase=2;return t;}
  if(a==="return_callback"&&s.phase===2){t.phase=1;return t;}
  if(a==="throw_callback"&&s.phase===2){t.phase=mut==="throw_reuse"?0:3;return t;}
  if((a==="finish"||a==="bounds_fail")&&s.phase===1){return mut==="dirty_exit"?{...s,phase:0}:{...initial};}
  if(a==="finish"&&s.phase===2&&mut==="finish_callback")return {...initial};
  return s;
 }
 function valid(s){return s.phase===0?s.charge===0&&s.cap===0&&s.len===0:[1,2,3].includes(s.phase)&&[1,2,4,8,16].includes(s.cap)&&s.charge===2*s.cap-1&&s.len>=0&&s.len<=s.cap}
 function violation(s,a,t){
  if(!valid(t))return "metadata";
  if(s.phase===3&&key(s)!==key(t))return "poison-absorbing";
  if(s.phase===2){
   if(a==="return_callback")return key(t)===key({...s,phase:1})?null:"callback-return";
   if(a==="throw_callback")return key(t)===key({...s,phase:3})?null:"callback-throw";
   return key(t)===key(s)?null:"outstanding-callback";
  }
  if(s.phase===1){
   if(a==="finish"||a==="bounds_fail")return key(t)===key(initial)?null:"exit";
   if(a==="enter")return key(t)===key(s)?null:"reentry";
  }
  return null;
 }
 const queue=[initial],seen=new Set([key(initial)]),witnesses={},mutants=["reenter","revive","throw_reuse","dirty_exit","finish_callback"];let transitions=0;
 for(let i=0;i<queue.length;i++){const s=queue[i];if(!valid(s))throw Error("invalid state");for(const a of acts){const t=step(s,a);transitions++;const v=violation(s,a,t);if(v)throw Error(v);const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t);}for(const mut of mutants)if(!witnesses[mut]){const x=violation(s,a,step(s,a,mut));if(x)witnesses[mut]={state:s,action:a,violation:x};}}}
 if(Object.keys(witnesses).length!==mutants.length||!queue.some(s=>s.phase===3))throw Error("missing witness");
 return {scope:"bounded-callback-lifecycle-reference",states:queue.length,transitions,witnesses};
}
console.log(JSON.stringify(model()));
