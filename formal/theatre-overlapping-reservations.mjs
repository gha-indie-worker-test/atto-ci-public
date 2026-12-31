// MODEL ONLY: three overlapping read/write sets and canonical lock ordering.
// Assumes durable per-resource atomic reservations, current authority, and a conservative exclusive read lock.
// Conditional finite progress: after faults stop, a driver must eventually take a productive
// non-abort transition if enabled. No network implementation or unbounded starvation claim.
const result=(function run(){
 // Three transactions, each has two ordered resources. T0 writes A/B,
 // T1 writes B/C, T2 reads A/C. All locks exclusive in this conservative model.
 // Per-transaction atomic metadata and resource-side durable reservation are assumptions.
 function explore(defect="none"){
  const sets=[[0,1],[1,2],[0,2]], initial=[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0];
  // state: for each tx phase 0 idle 1 acquiring 2 active 3 committing/applying
  // 4 terminal 5 aborted; lock mask, apply/sample mask, online(0 online/1 down), incarnation
  // phase 2 reader may sample only full set; writer commit advances to 3.
  const full=sets.map(a=>a.reduce((x,r)=>x|(1<<r),0));
  const q=[{s:initial,p:-1,e:"initial"}],seen=new Set([initial.join(",")]);
  let edges=0, productiveEdges=0, unfinished=0;const cover={};
  const pop=m=>((m&1)!==0)+((m&2)!==0)+((m&4)!==0);
  // Rank: phase dominates all local within-phase counters; release
  // increases the terminal subrank. Restart increases durable epoch.
  const rank=s=>[0,1,2].reduce((sum,i)=>{
   const [p,l,w,,epoch]=s.slice(i*5,i*5+5);
   return sum+16*p+(p>=4?2-pop(l):pop(l))+pop(w)+epoch;
  },0);
  const done=s=>[0,1,2].every(i=>s[i*5]>=4&&s[i*5+1]===0);
  for(let j=0;j<q.length;j++){
   const s=q[j].s, ph=i=>s[i*5],lock=i=>s[i*5+1],work=i=>s[i*5+2],down=i=>s[i*5+3],epoch=i=>s[i*5+4];
   function fault(why){const trace=[];for(let k=j;k>=0;k=q[k].p)trace.push(q[k].e);return{defect,why,trace:trace.reverse(),state:s}}
   const hit=e=>cover[e]=(cover[e]||0)+1;
   let progress=0,rankFailure=false;
   function add(e,i,changes){
    if((defect==="never_restart"&&e.startsWith("restart"))||(defect==="never_release"&&e.startsWith("release")))return;
    const t=s.slice();for(const [k,v] of changes)t[i*5+k]=v;edges++;hit(e);
    // Recovery should not require aborting a healthy transaction. Crashes
    // are excluded only from the progress subgraph, not reachability.
    if(!e.startsWith("crash")&&!e.startsWith("abort")){
     productiveEdges++;progress++;if(rank(t)<=rank(s))rankFailure=true;
    }
    const key=t.join(",");if(!seen.has(key)){seen.add(key);q.push({s:t,p:j,e})}
   }
   const next=i=>{const a=defect==="reverse_order"&&i===2?sets[i].slice().reverse():sets[i];return a.find(r=>!(lock(i)&1<<r))};
   for(let i=0;i<3;i++)for(let k=i+1;k<3;k++)if(lock(i)&lock(k))return fault("overlapping exclusive reservations");
   const wait=[0,0,0];for(let i=0;i<3;i++)if(ph(i)===1){const r=next(i);if(r!==undefined)for(let k=0;k<3;k++)if(k!==i&&(lock(k)&1<<r))wait[i]|=1<<k;}
   for(let i=0;i<3;i++){let seenWait=wait[i];for(let x=0;x<3;x++)for(let k=0;k<3;k++)if(seenWait&1<<k)seenWait|=wait[k];if(seenWait&1<<i)return fault("circular resource wait")}
   for(let i=0;i<3;i++){
    const p=ph(i),l=lock(i),w=work(i);
    if((p===2||p===3)&&l!==full[i])return fault("active transaction lost full reservation");
    if(p===4&&w!==full[i])return fault("terminal before all work");
    if(p===5&&w!==0)return fault("aborted transaction applied or sampled");
    if(p===3&&i===2)return fault("reader entered writer application");
    if(p===0&&!down(i))add("start "+i,i,[[0,1]]);
    // One crash and one restart per transaction keeps this exploration finite.
    if(p===1||p===2||p===3){
     if(!down(i)&&epoch(i)===0)add("crash "+i,i,[[3,1]]);
     if(down(i))add("restart "+i,i,[[3,0],[4,1]]);
    }
    if(p===1&&!down(i)){
     const r=next(i),occupied=r!==undefined&&[0,1,2].some(k=>k!==i&&(lock(k)&1<<r));
     if(r!==undefined&&(!occupied||defect==="ignore_conflict"))add("acquire "+i+"/"+r,i,[[1,l|1<<r]]);
     if(occupied)hit("blocked");
     if(l===full[i]||defect==="early_activate"&&l)add("activate "+i,i,[[0,2]]);
     add("abort "+i,i,[[0,5]]);
    }
    if(p===2&&!down(i)){
     if(i===2){for(const r of sets[i])if(!(w&1<<r))add("sample "+r,i,[[2,w|1<<r]]);
      if(w===full[i]||defect==="early_finish"&&w)add("complete read",i,[[0,4]]);
      if(!w)add("abort reader",i,[[0,5]]);
     }else{add("commit "+i,i,[[0,3]]);add("abort writer "+i,i,[[0,5]])}
    }
    if(p===3&&!down(i)){
     for(const r of sets[i])if(!(w&1<<r))add("apply "+i+"/"+r,i,[[2,w|1<<r]]);
     if(w===full[i])add("complete write "+i,i,[[0,4]]);
    }
    if(p===4||p===5||defect==="early_release"&&p===3||defect==="drop_crashed_lock"&&down(i))
      for(const r of sets[i])if(l&1<<r)add("release "+i+"/"+r,i,[[1,l^1<<r]]);
    if(p===1&&l&&down(i))hit("partial acquisition crash");
    if(p===3&&w&&w!==full[i])hit("partial application");
    if(epoch(i)&&p===4)hit("recovered completion");
   }
   if(rankFailure)return fault("productive transition failed strict rank");
   if(!done(s)){
    unfinished++;if(!progress)return fault("no healthy progress toward released terminal states");
   }
  }
  if(defect!=="none")throw Error("undetected "+defect);
  for(const e of ["blocked","partial acquisition crash","partial application","recovered completion","complete read","complete write 0","complete write 1"])if(!cover[e])throw Error("vacuous "+e);
  return {defect,states:q.length,edges,productiveEdges,unfinished,cover};
 }
 return [explore(),...["reverse_order","ignore_conflict","early_activate","early_finish","early_release","drop_crashed_lock","never_restart","never_release"].map(explore)];
})();
console.log(JSON.stringify(result,null,2));
