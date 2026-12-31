// Bounded serialized reference, not implementation refinement or liveness.
function check(mutant=""){
 const initial={mode:0,phase:[0,0,0],queue:[[],[],[]],active:[-1,-1,-1],written:[[],[],[]],accepted:[],failed:[],flush:[0,0,0],next:0};
 const key=JSON.stringify,clone=s=>JSON.parse(key(s));
 let states=0,edges=0;
 for(const mode of [0,1]){
  const s=clone(initial);s.mode=mode;
  const route=(ch)=>ch===2&&mode===0?1:ch,lanes=mode?[0,1,2]:[0,1];
  const seen=new Set([key(s)]),work=[s];
  for(let i=0;i<work.length;i++){
   const q=work[i];states++;
   const successors=[],add=(op,f)=>{const t=clone(q);f(t);successors.push([op,t]);};
   for(let ch=0;ch<3;ch++){
    const lane=route(ch),physical=mutant==="split-budget"&&mode===0&&ch===2?2:lane;
    if(q.phase[lane]===0&&q.next<3&&q.queue[physical].length+(q.active[physical]>=0?1:0)<2)
     add("admit "+ch,t=>{const id=t.next++;t.accepted.push({id,ch,lane});t.queue[physical].push(id);});
   }
   for(const lane of lanes){
    if(q.active[lane]===-1&&q.queue[lane].length&&q.phase[lane]<2)add("start "+lane,t=>{t.active[lane]=t.queue[lane].shift();});
    if(q.phase[lane]===0)add("seal "+lane,t=>{t.phase[lane]=1;});
    if(q.phase[lane]<2)add("fail "+lane,t=>{t.phase[lane]=2;t.failed.push(...t.queue[lane]);t.queue[lane]=[];if(t.active[lane]>=0)t.failed.push(t.active[lane]);});
    if(q.active[lane]>=0)add("retire "+lane,t=>{const id=t.active[lane];t.active[lane]=-1;if(t.phase[lane]===2&&mutant==="reroute-failed"&&lane===2)t.written[1].push(id);else t.written[lane].push(id);});
    if(q.phase[lane]===1&&q.active[lane]===-1&&!q.queue[lane].length&&q.flush[lane]===0)add("flush "+lane,t=>{t.flush[lane]++;t.phase[lane]=3;});
    if(mutant==="double-flush"&&mode===0&&lane===1&&q.flush[lane]===1)add("flush alias",t=>{t.flush[lane]++;});
   }
   for(const [op,t] of successors){
    edges++;
    const error=()=>{
     if(t.mode!==mode)return "binding changed";
     for(let l=0;l<3;l++){
      if(t.queue[l].length+(t.active[l]>=0?1:0)>2)return "budget";
      if(t.flush[l]>1)return "duplicate physical flush";
      if(!lanes.includes(l)&&(t.queue[l].length||t.active[l]>=0||t.written[l].length||t.flush[l]))return "fallback created extra lane";
      for(const id of [...t.queue[l],...t.written[l],...(t.active[l]>=0?[t.active[l]]:[])])if(t.accepted[id].lane!==l)return "cross-sink route";
      if(t.written[l].some((v,j)=>j>0&&v<=t.written[l][j-1]))return "physical FIFO";
     }
     const live=[...t.queue.flat(),...t.active.filter(x=>x>=0),...t.written.flat()];
     if(new Set(live).size!==live.length)return "duplicate physical ownership";
     for(const a of t.accepted)if(!live.includes(a.id)&&!t.failed.includes(a.id))return "lost record";
     return null;
    };
    const err=error();if(err)return {error:err,op,mode};
    const k=key(t);if(!seen.has(k)){seen.add(k);work.push(t);}
   }
  }
 }
 return {states,edges};
}
const good=check(),mutants=['split-budget','reroute-failed','double-flush'].map(m=>({m,...check(m)}));
if(good.error||mutants.some(m=>!m.error))throw Error('model failed');
console.log(JSON.stringify({good,mutants}));
