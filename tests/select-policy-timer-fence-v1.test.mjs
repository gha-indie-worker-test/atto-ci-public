// HOST_ONLY: finite abstract timer interleavings, no real scheduler or guest proof.
import {test} from 'node:test';
function verifyTimerFence(){
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const initial={gen:0,reg:0,ver:0,active:false,deadline:0,now:0,wake:false,credit:1,consumed:0,timers:[]};
  const key=t=>[t.gen,t.reg,t.ver,t.deadline].join(":");
  const identity=s=>({gen:s.gen,reg:s.reg,ver:s.ver,deadline:s.deadline});
  const actions=["tick","arm","cancel","policy_change","schedule","fire0","fire1","commit","restart"];
  function step(s,a,mutant){
    const result=(n=s,signal=false,token=null)=>({n,signal,token});
    if(a==="tick")return result(s.now<3?{...s,now:s.now+1}:s);
    if(a==="arm")return result(!s.active&&s.reg<2&&s.credit?{...s,reg:s.reg+1,ver:0,active:true,deadline:s.now+1,wake:false}:s);
    if(a==="cancel")return result(s.active?{...s,active:false,wake:false}:s);
    if(a==="restart")return result(s.gen<1?{...initial,gen:s.gen+1,now:s.now,timers:s.timers}:s);
    if(a==="policy_change")return result(s.active&&s.ver<1?{...s,ver:s.ver+1,deadline:s.now+1,wake:false}:s);
    if(a==="schedule"){
      const token=identity(s);
      return result(s.active&&!s.wake&&s.timers.length<2&&!s.timers.some(t=>key(t)===key(token))?{...s,timers:[...s.timers,token]}:s);
    }
    if(a==="fire0"||a==="fire1"){
      const i=Number(a.at(-1)),token=s.timers[i];if(!token)return result();
      const n={...s,timers:s.timers.filter((_,j)=>i!==j)};
      const ok=s.active&&!s.wake&&(mutant==="ignore_generation"||token.gen===s.gen)&&
        (mutant==="ignore_registration"||token.reg===s.reg)&&(mutant==="ignore_version"||token.ver===s.ver)&&
        (mutant==="early_wake"||s.now>=s.deadline);
      if(!ok)return result(n,false,token);
      return result({...n,wake:true,...(mutant==="callback_consumes"?{credit:0,consumed:s.consumed+1}:{})},true,token);
    }
    if(a==="commit"&&s.active&&s.wake&&s.credit&&s.now>=s.deadline)return result({...s,active:false,wake:false,credit:0,consumed:s.consumed+1});
    return result();
  }
  function check(s,r,a){
    const {n,signal,token}=r;
    if(n.credit<0||n.consumed>1||n.credit+n.consumed!==1)return "credit conservation";
    if(a!=="restart"&&a!=="commit"&&(n.credit!==s.credit||n.consumed!==s.consumed))return "noncommit consumption";
    if(signal){
      if(!s.active||s.wake||!token||key(token)!==key(identity(s)))return "stale/duplicate timer signal";
      if(s.now<s.deadline)return "early timer signal";
    }
    if(!n.active&&n.wake)return "cancelled wake retained";
    if(a.startsWith("fire")&&!signal){
      const strip=x=>({...x,timers:[]});
      if(!eq(strip(s),strip(n)))return "rejected callback mutated registration";
    }
    if(a==="commit"&&n.consumed!==s.consumed&&(!s.active||!s.wake||s.now<s.deadline||!s.credit))return "invalid commit";
    if(n.timers.length>2)return "timer capacity";
    return null;
  }
  function explore(mutant,depth){
    let front=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]),edges=0;
    for(let d=0;d<depth&&front.length;d++){
      const next=[];
      for(const {s,trace} of front)for(const a of actions){
        const r=step(s,a,mutant);edges++;
        const error=check(s,r,a);
        if(error)return {error,trace:[...trace,a],states:seen.size,edges};
        const k=JSON.stringify(r.n);
        if(!seen.has(k)){seen.add(k);next.push({s:r.n,trace:[...trace,a]});}
      }
      front=next;
    }
    return {states:seen.size,edges,frontier:front.length,depth};
  }
  const good=explore("none",18);if(good.error)throw Error(JSON.stringify(good));
  const mutants={};
  for(const m of ["ignore_generation","ignore_registration","ignore_version","early_wake","callback_consumes"]){
    mutants[m]=explore(m,18);if(!mutants[m].error)throw Error("undetected "+m);
  }
  return {good,mutants};
}

test('timer fence safety and mutation counterexamples',()=>console.log(JSON.stringify(verifyTimerFence())));
