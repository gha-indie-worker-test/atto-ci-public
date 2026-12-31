// HOST_ONLY bounded abstract STOP/commit model, not real scheduler or memory-model verification.
import {test} from 'node:test';
function verifyGroupStop(){
 const initial={gen:1,stopped:false,reg:0,next:1,pending:false,lease:0,phase:"idle",stock:3,credit:1,commits:0,wakes:[],dirty:false};
 const actions=["begin","queue","deliver0","deliver1","claim","commit","miss","release","cancel","stop","advance","write0","write1"];
 function step(s,a,m){
  let n={...s,wakes:[...s.wakes]},commit=false,signal=false,token=null;
  if(a==="begin"&&!s.stopped&&s.phase==="idle"&&s.next<=3){
    n.reg=s.next;n.next++;n.pending=true;n.phase="wait";n.dirty=true;
  }else if(a==="queue"&&s.phase==="wait"&&s.pending&&s.wakes.length<2){
    n.wakes.push({gen:s.gen,reg:s.reg});
  }else if(a.startsWith("deliver")){
    const i=Number(a.at(-1));if(i<s.wakes.length){
      token=s.wakes[i];n.wakes.splice(i,1);
      if(!s.stopped&&s.phase==="wait"&&s.pending&&
         (m==="stale_wake"||token.gen===s.gen&&token.reg===s.reg)){n.dirty=true;signal=true;}
    }
  }else if(a==="claim"&&s.phase==="wait"&&s.pending&&!s.stopped){
    n.pending=false;n.lease=s.gen;n.phase="claimed";n.dirty=false;
  }else if(a==="commit"&&s.phase==="claimed"&&s.lease===s.gen&&(m==="stop_commit"||!s.stopped)&&s.credit&&
       (m==="partial" ? s.stock!==0 : s.stock===3)){
    n.stock=m==="partial"?(s.stock&~1):0;n.credit=0;n.commits++;n.phase="published";commit=true;
  }else if(a==="miss"&&s.phase==="claimed"&&!s.stopped&&(s.stock!==3||!s.credit)){
    n.phase="wait";n.lease=0;n.pending=true;n.dirty=false;
  }else if(a==="release"&&s.lease!==0){
    n.lease=0;n.phase="idle";n.reg=0;n.pending=false;n.dirty=false;
  }else if(a==="cancel"&&s.phase==="wait"){
    n.phase="idle";n.reg=0;n.pending=false;n.dirty=false;
  }else if(a==="stop"&&!s.stopped){
    n.stopped=true;n.pending=false;n.dirty=false;
    if(s.phase==="wait"){n.phase="idle";n.reg=0;}
    if(m==="premature_lease_release"&&s.lease!==0)n.lease=0;
  }else if(a==="advance"&&!s.stopped&&s.lease===0&&s.gen<2){
    n={...initial,gen:s.gen+1,wakes:s.wakes,stock:s.stock};
  }else if(a==="write0")n.stock|=1;
  else if(a==="write1")n.stock|=2;
  return {n,commit,signal,token};
 }
 function check(s,a,r){
  const {n,commit,signal,token}=r;
  if(commit&&(s.stopped||s.stock!==3||s.credit!==1||s.lease!==s.gen||n.stock!==0||n.credit!==0))return "unauthorized or partial group commit";
  if(a!=="advance"&&!commit&&(n.credit!==s.credit||n.commits!==s.commits))return "noncommit credit mutation";
  if(n.commits+n.credit!==1)return "credit conservation";
  if(signal&&(s.stopped||!s.pending||token.gen!==s.gen||token.reg!==s.reg))return "stale wake";
  if(a==="stop"&&s.lease!==0&&n.lease!==s.lease)return "STOP released physical lease early";
  if(n.stopped&&(n.pending||n.dirty))return "STOP retained logical authority";
  if(n.lease!==0&&n.lease!==n.gen)return "generation changed while lease held";
  if(a==="advance"&&n.gen!==s.gen&&s.lease!==0)return "advance while executing";
  return null;
 }
 function explore(m){
   const queue=[{s:initial,t:[]}],seen=new Set([JSON.stringify(initial)]);let edges=0;
   for(let i=0;i<queue.length;i++){const {s,t}=queue[i];for(const a of actions){
      edges++;const r=step(s,a,m),error=check(s,a,r);
      if(error)return {states:seen.size,edges,error,trace:[...t,a]};
      const k=JSON.stringify(r.n);if(!seen.has(k)){seen.add(k);queue.push({s:r.n,t:[...t,a]});}
   }}
   return {states:seen.size,edges,frontier:0};
 }
 const good=explore("none");if(good.error)throw Error(JSON.stringify(good));
 const mutants={};for(const m of ["stale_wake","stop_commit","partial","premature_lease_release"]){mutants[m]=explore(m);if(!mutants[m].error)throw Error("undetected "+m);}
 return {good,mutants};
}

test('group commit and generation lease safety',()=>console.log(JSON.stringify(verifyGroupStop())));
