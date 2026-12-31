// Bounded reference model: two tasks, two exclusive locks, one wait per task.
// No real scheduler, compiler, native lock, arbitrary user cleanup, or liveness claim.
"use strict";
function check(mode="correct") {
  const init={t:[0,1].map(()=>({p:"run",cancel:false,mask:0,stack:[],wait:false}))};
  const key=s=>JSON.stringify(s);
  const clone=s=>JSON.parse(key(s));
  const fail=(s)=>s.t.some(t=>(t.p==="terminal"&&(t.stack.length||t.wait||t.mask))||(t.p==="park")!==t.wait||(t.p==="cleanup"&&t.mask))|| (s.t[0].p==="terminal"&&s.t[1].p!=="terminal")||(s.t[0].cancel&&!s.t[1].cancel)||new Set(s.t.flatMap(t=>t.stack)).size!==s.t.flatMap(t=>t.stack).length;
  const states=[init], seen=new Map([[key(init),null]]);let transitions=0;
  function trace(s,action){let a=[action];let k=key(s);while(seen.get(k)){let v=seen.get(k);a.push(v.action);k=v.from}return a.reverse()}
  for(let cursor=0;cursor<states.length;cursor++){
    let s=states[cursor], bad=null;
    function step(action,edit,releaseIndex=null){
      if(bad)return;let n=clone(s);edit(n);transitions++;
      if(fail(n)||(releaseIndex!==null&&releaseIndex!==s.t[Number(action[0])].stack.length-1)){bad=trace(s,action);return}
      let k=key(n);if(!seen.has(k)){seen.set(k,{from:key(s),action});states.push(n)}
    }
    for(let i=0;i<2;i++){
      let t=s.t[i], a=(label,edit,releaseIndex=null)=>step(`${i}:${label}`,n=>edit(n.t[i],n),releaseIndex);
      if(!t.cancel&&t.p!=="terminal")a("cancel",(x,n)=>{x.cancel=true;if(i===0&&mode!=="no_child_cancel")n.t[1].cancel=true});
      if(t.p==="run"){
        if(!t.cancel&&!t.mask){
          for(let l=0;l<2;l++)if(!s.t.some(x=>x.stack.includes(l)))a(`acquire${l}`,x=>x.stack.push(l));
          a("park",x=>{x.p="park";x.wait=true});
          a("mask",x=>{x.mask=2});
          a("finish",x=>{x.p="cleanup"});
        }
        if(t.mask)a("masked_step",x=>x.mask--);
        if(t.cancel&&!t.mask)a("poll_cancel",x=>{x.p="cleanup"});
      }
      if(t.p==="park"){
        if(!t.cancel)a("wake",x=>{x.p="run";x.wait=false});
        if(t.cancel)a("detach_wait_and_cleanup",x=>{x.p="cleanup";if(mode!=="leak_wait")x.wait=false});
      }
      if(t.p==="cleanup"){
        if(t.stack.length){let idx=mode==="fifo_release"?0:t.stack.length-1;a("release",x=>x.stack.splice(idx,1),idx)}
        if((!t.stack.length||mode==="early_terminal")&&(i===1||s.t[1].p==="terminal"))a("terminal",x=>x.p="terminal");
        if(i===0&&mode==="skip_join")a("skip_join",x=>x.p="terminal");
      }
    }
    if(bad)return {mode,states:seen.size,transitions,counterexample:bad};
  }
  return {mode,states:seen.size,transitions,counterexample:null};
}
const modes=["correct","no_child_cancel","leak_wait","fifo_release","early_terminal","skip_join"];
const receipts=modes.map(check);
console.log(JSON.stringify(receipts,null,2));
if(receipts[0].counterexample||receipts.slice(1).some(x=>!x.counterexample))process.exitCode=1;
