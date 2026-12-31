// Finite split-step settlement model. Locks are abstract exclusive ownership.
// Includes an obsolete receipt, competing commit/cancel, and a shared endpoint.
function verify_settlement_locks(){
  const key=JSON.stringify, clone=x=>JSON.parse(key(x));
  const actors=[{route:0,target:1,gen:2},{route:0,target:0,gen:2},{route:1,target:1,gen:1},{route:0,target:1,gen:1}];
  const initial={cap:[1,0,0],pending:[1,1],gen:[2,1],rl:[-1,-1],sl:[-1,-1,-1],pc:[0,0,0,0],amount:[0,0,0,0],result:["","","",""]};
  function explore(m=""){
    const queue=[{s:initial,trace:[]}],seen=new Set([key(initial)]);
    let edges=0,terminals=0,contended=0,partial=0;
    const fail=(b,msg,tr)=>{if(!b)throw Error(msg+": "+tr.join(" -> "));};
    for(let j=0;j<queue.length;j++){
      const {s,trace}=queue[j];
      const credited=s.pc.reduce((n,p,i)=>n+(p===4?s.amount[i]:0),0);
      fail(s.cap.reduce((a,b)=>a+b,0)+s.pending.reduce((a,b)=>a+b,0)-credited===3,"conservation",trace);
      if(credited)partial++;
      for(let i=0;i<4;i++){
        const {route,target}=actors[i],p=s.pc[i];
        if(p===4)fail(s.rl[route]===i&&s.sl[target]===i,"exposed partial credit",trace);
      }
      for(let r=0;r<2;r++){
        fail(actors.filter((a,i)=>a.route===r&&s.result[i]==="ok").length<=1,"double settlement",trace);
      }
      if(s.pc.every(p=>p===7)){
        terminals++;
        fail(s.rl.every(x=>x===-1)&&s.sl.every(x=>x===-1),"leaked lock",trace);
      }
      for(let i=0;i<4;i++){
        const p=s.pc[i],{route,target,gen}=actors[i];if(p===7)continue;
        const t=clone(s),tr=trace.concat(i+":"+p);
        if(p===0){
          if(s.rl[route]!==-1){t.pc[i]=7;t.result[i]="retry";contended++;}
          else{t.rl[route]=i;t.pc[i]=1;}
        }else if(p===1){
          if(!s.pending[route]||(s.gen[route]!==gen&&m!=="stale")){
            t.rl[route]=-1;t.pc[i]=7;t.result[i]="denied";
          }else{t.amount[i]=s.pending[route];t.pc[i]=2;}
        }else if(p===2){
          if(s.sl[target]!==-1){t.rl[route]=-1;t.pc[i]=7;t.result[i]="retry";contended++;}
          else{t.sl[target]=i;t.pc[i]=3;}
        }else if(p===3){
          fail(gen===s.gen[route],"stale ticket",tr);
          t.cap[target]+=s.amount[i];t.pc[i]=4;
          if(m==="early_unlock")t.sl[target]=-1;
        }else if(p===4){
          if(m!=="skip_clear")t.pending[route]=0;
          t.result[i]="ok";t.pc[i]=5;
        }else if(p===5){t.sl[target]=-1;t.pc[i]=6;}
        else{t.rl[route]=-1;t.pc[i]=7;}
        edges++;const id=key(t);if(!seen.has(id)){seen.add(id);queue.push({s:t,trace:tr});}
      }
    }
    fail(terminals>0&&contended>0&&partial>0,"vacuous",[]);
    return {states:seen.size,edges,terminals,contended,partial};
  }
  const result=explore(),mutations=[];
  for(const m of ["stale","early_unlock","skip_clear"]){try{explore(m);throw Error("surviving "+m);}catch(e){if(!/^(stale ticket|exposed partial credit|conservation):/.test(e.message))throw e;mutations.push({mutant:m,witness:e.message});}}
  return {...result,mutations,scope:"4 one-attempt workers, 2 pending routes, 3 endpoint locks; abstract sequentially consistent lock ownership; no preparation, machine memory ordering or progress proof"};
}
console.log(JSON.stringify(verify_settlement_locks()));
