// Bounded SC model of writer drain wake registration; not scheduler integration or fairness proof.
// New leases are restricted to between publications; no new arrivals during drain.
// Run: node formal/left_right_writer_wake_model.mjs
function explore(N,rounds,mutant="none"){
 const initial={round:0,phase:0,idx:0,obs:0,gen:0,reg:0,pending:0,slots:Array(N).fill(1)};
 const nodes=[{s:initial,p:-1,op:"initial"}],seen=new Set([JSON.stringify(initial)]);let edges=0,parks=0,wakes=0,completed=0;
 for(let k=0;k<nodes.length;k++){
  const s=nodes[k].s,next=[];const add=(op,f)=>{const t=JSON.parse(JSON.stringify(s));f(t);next.push([op,t]);};
  for(let i=0;i<N;i++)if(s.slots[i]%2===1)add("r"+i+" retire",t=>{t.slots[i]++;if(t.reg&&t.idx===i&&t.obs!==t.slots[i]&&mutant!=="drop_wake")t.pending=t.reg;});
  if(s.phase===0&&s.round<rounds)add("publish",t=>{t.phase=1;t.idx=0;});
  if(s.phase===1){
   if(s.idx===N)add("repair",t=>{t.phase=0;t.round++;t.idx=0;});
   else add("observe slot "+s.idx,t=>{t.obs=t.slots[t.idx];if(t.obs%2===0)t.idx++;else t.phase=2;});
  }
  if(s.phase===2)add("register",t=>{t.gen++;t.reg=t.gen;t.phase=3;});
  if(s.phase===3)add("recheck",t=>{if(mutant!=="skip_recheck"&&t.slots[t.idx]!==t.obs){t.reg=0;t.pending=0;t.idx++;t.phase=1;}else t.phase=4;});
  if(s.phase===4)add("park or consume",t=>{if(t.pending===t.reg&&mutant!=="ignore_pending"){t.pending=0;t.reg=0;t.idx++;t.phase=1;}else {t.phase=5;if(mutant==="ignore_pending")t.pending=0;}});
  if(s.phase===5&&s.pending===s.reg&&s.reg!==0)add("resume",t=>{t.pending=0;t.reg=0;t.idx++;t.phase=1;});
  if(s.phase===0&&s.round>0&&s.round<rounds)for(let i=0;i<N;i++)if(s.slots[i]===2*s.round)add("new lease "+i,t=>{t.slots[i]++;});
  if(s.phase===0&&s.round===rounds)completed++;
  for(const [op,t] of next){edges++;if(op==="park or consume"&&t.phase===5)parks++;if(op==="resume")wakes++;
    let bad=null;
    if(t.phase===5&&t.slots[t.idx]!==t.obs&&t.pending!==t.reg)bad="lost wake: physically retired reader, writer parked without notification";
    if(t.phase===1&&t.idx>s.idx&&s.phase>=2&&t.slots[s.idx]===s.obs)bad="writer advanced while observed reader lease live";
    if(t.phase===0&&s.phase===1&&s.idx===N&&t.slots.some(x=>x%2))bad="repair before all old readers retired";
    if(bad){const trace=[op];for(let j=k;j>=0;j=nodes[j].p)trace.push(nodes[j].op);return {N,rounds,mutant,states:nodes.length,edges,bad,trace:trace.reverse()};}
    const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);nodes.push({s:t,p:k,op});if(nodes.length>200000)throw Error("bound exceeded");}
  }
 }
 return {N,rounds,mutant,states:nodes.length,edges,parks,wakes,completed};
}
function run(){const r=[[1,1],[2,1],[2,2],[3,2]].map(a=>explore(...a));for(const x of r)if(x.bad||!x.completed||!x.wakes||!x.parks)throw Error(JSON.stringify(x));for(const m of ["skip_recheck","drop_wake","ignore_pending"]){const x=explore(2,1,m);if(!x.bad)throw Error("mutant survived "+m);r.push(x);}return r;}
console.log(JSON.stringify(run(),null,2));
