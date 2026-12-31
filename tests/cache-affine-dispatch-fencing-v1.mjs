// Cache-affine dispatch reference v2: bounded model, not production code.
function verify(){
 const N=2,C=2,G=3;
 const phases=["q","r","dead","sealed"];
 const init=Array.from({length:N},(_,i)=>({phase:"q",lane:i,gen:0}));
 const key=JSON.stringify;
 const assert=(x,m)=>{if(!x)throw Error(m)};
 function step(s,a,mut=""){
  const x=s[a.i],y={...x};
  switch(a.op){
   case "claim":
    if(x.phase!=="q"||x.lane!==a.lane||(x.gen!==a.gen&&mut!=="stale-claim"))return null;
    y.phase="r";break;
   case "move":
    if((x.phase!=="q"&&!(mut==="running-move"&&x.phase==="r"))||x.gen===G||x.lane===a.lane)return null;
    y.lane=a.lane;y.gen++;break;
   case "finish":
    if(x.phase!=="r"||x.lane!==a.lane||x.gen!==a.gen)return null;
    if(x.gen===G){if(mut==="stranded-running")return null;if(mut==="wrap"){y.phase="q";y.gen=0;}else y.phase="sealed";}
    else {y.phase="q";y.gen++;}break;
   case "retire":
    if(x.phase!=="q")return null;
    if(x.gen===G)y.phase="sealed";else {y.phase="dead";y.gen++;}break;
   case "restart":
    if((x.phase!=="dead"&&!(mut==="resurrect"&&x.phase==="sealed"))|| (x.gen===G&&mut!=="resurrect"))return null;
    if(x.gen===G){y.phase="q";y.gen=0;}else {y.phase="q";y.gen++;}y.lane=a.lane;break;
   case "seal":
    if(x.phase!=="dead"||x.gen!==G)return null;
    y.phase="sealed";break;
   default:throw Error("unknown action");
  }
  return s.map((v,i)=>i===a.i?y:v);
 }
 function oracle(x,a){
  const same=x.gen===a.gen&&x.lane===a.lane;
  switch(x.phase){
   case "q":
    if(a.op==="claim"&&same)return {...x,phase:"r"};
    if(a.op==="move"&&x.gen<G&&x.lane!==a.lane)return {...x,lane:a.lane,gen:x.gen+1};
    if(a.op==="retire")return x.gen===G?{...x,phase:"sealed"}:{...x,phase:"dead",gen:x.gen+1};
    break;
   case "r":
    if(a.op==="finish"&&same)return x.gen===G?{...x,phase:"sealed"}:{...x,phase:"q",gen:x.gen+1};
    break;
   case "dead":
    if(a.op==="restart"&&x.gen<G)return {...x,phase:"q",lane:a.lane,gen:x.gen+1};
    if(a.op==="seal"&&x.gen===G)return {...x,phase:"sealed"};
    break;
   case "sealed":break;
  }
  return null;
 }
 const actions=[];
 for(let i=0;i<N;i++)for(let lane=0;lane<C;lane++){
  for(let gen=0;gen<=G;gen++)for(const op of ["claim","finish"])actions.push({op,i,lane,gen});
  for(const op of ["move","retire","restart","seal"])actions.push({op,i,lane});
 }
 const seen=new Set([key(init)]),todo=[init];
 let attempted=0,accepted=0,stale=0,exhaustionSettlements=0,sealedDenials=0,exhaustionStates=0;
 const mutants={"stale-claim":0,"running-move":0,"stranded-running":0,wrap:0,resurrect:0};
 for(let k=0;k<todo.length;k++){
  const s=todo[k];
  for(let i=0;i<N;i++){
   const x=s[i];if(x.gen!==G||x.phase==="sealed")continue;
   exhaustionStates++;
   const a={i,lane:x.lane,gen:G,op:x.phase==="r"?"finish":x.phase==="q"?"retire":"seal"};
   assert(step(s,a)?.[i].phase==="sealed","exhausted live identity must have terminal settlement");
  }
  for(const a of actions){
   const x=s[a.i],expected=oracle(x,a),before=key(s),t=step(s,a);attempted++;
   assert(key(t?.[a.i]??null)===key(expected),"transition differs from phase oracle");
   assert(key(s)===before,"input mutated");
   if((a.op==="claim"||a.op==="finish")&&a.gen!==x.gen){stale++;assert(!t,"stale ticket");}
   if(x.phase==="sealed"){sealedDenials++;assert(!t,"sealed identity revived");}
   if(t){
    accepted++;const y=t[a.i];
    assert(t.every((v,i)=>i===a.i||key(v)===key(s[i])),"actor isolation");
    assert(phases.includes(y.phase)&&y.gen>=x.gen&&y.gen<=G,"monotonic generation");
    assert(x.phase!=="r"||a.op==="finish","running ownership");
    if(y.phase==="sealed"){assert(y.gen===G,"seal only at max");exhaustionSettlements++;}
    const id=key(t);if(!seen.has(id)){seen.add(id);todo.push(t);}
   }
   for(const m of Object.keys(mutants))if(key(step(s,a,m)?.[a.i]??null)!==key(expected))mutants[m]++;
  }
 }
 let sweeps=0,maxProbes=0,brokenSweep=0;
 for(let lanes=1;lanes<=8;lanes++)for(let K=1;K<=5;K++)for(let cursor=0;cursor<lanes;cursor++)for(let phase=0;phase<K;phase++)for(let target=0;target<lanes;target++){
  let c=cursor,p=phase,found=0,broken=0;
  for(let i=1;i<=lanes*K;i++){if(p===K-1){if(c===target&&!found)found=i;if(cursor===target)broken=1;c=(c+1)%lanes;}p=(p+1)%K;}
  assert(found>0,"bounded global probe");sweeps++;maxProbes=Math.max(maxProbes,found);if(!broken)brokenSweep++;
 }
 assert(Object.values(mutants).every(n=>n>0)&&brokenSweep>0,"negative controls");
 return {states:seen.size,attempted,accepted,stale,exhaustionStates,exhaustionSettlements,sealedDenials,mutants,sweeps,maxProbes,brokenSweep,scope:"bounded abstract atomic actions; terminal settlement enabled, not eventual progress or production refinement"};
}
console.log(JSON.stringify(verify()));
