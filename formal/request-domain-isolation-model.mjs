// Bounded abstract model, not production runtime or guest qualification.
function verify(mode = "baseline") {
  // Two ownership domains; one request per domain; two non-recycling generations.
  // All reachable states are explored, including invalid and stale token attempts.
  const initial = [[0,false,0],[0,false,0]];
  const actions = [];
  for(let owner=0;owner<2;owner++){
    actions.push({op:"begin",owner},{op:"end",owner});
    for(let target=0;target<2;target++)for(let epoch=0;epoch<=2;epoch++)
      for(const op of ["read","write"])actions.push({op,owner,target,epoch});
  }
  const key = s => JSON.stringify(s);
  function transition(s,a){
    const n=s.map(x=>x.slice()), x=n[a.owner];
    if(a.op==="begin"){
      if(x[1]||x[0]===2)return [s,"deny"];
      x[0]++;x[1]=true;if(mode!=="dirty-reuse")x[2]=0;
      return [n,"ok"];
    }
    if(a.op==="end"){
      if(!x[1])return [s,"deny"];
      x[1]=false;if(mode!=="dirty-reuse")x[2]=0;
      return [n,"ok"];
    }
    const t=n[a.target];
    if((mode!=="foreign-owner"&&a.owner!==a.target)||!t[1]||
       (mode!=="stale-generation"&&a.epoch!==t[0]))return [s,"deny"];
    if(a.op==="read")return [s,`value:${t[2]}`];
    t[2]=1-t[2];return [n,"ok"];
  }
  function invariant(s,a,n,result){
    const x=s[a.owner],y=n[a.owner],other=1-a.owner;
    if(key(s[other])!==key(n[other]))return "foreign domain changed";
    // Independent admission oracle: derive authorization from the input domain,
    // not the selected target; active request identity must match exactly.
    const permitted = a.op==="begin" ? !x[1]&&x[0]<2 :
      a.op==="end" ? x[1] : x[1]&&a.target===a.owner&&a.epoch===x[0];
    if(!permitted)return result==="deny"&&key(s)===key(n)?null:"unauthorized operation accepted or modified state";
    if(a.op==="begin")return result==="ok"&&y[0]===x[0]+1&&y[1]&&y[2]===0?null:"invalid initialization";
    if(a.op==="end")return result==="ok"&&y[0]===x[0]&&!y[1]&&y[2]===0?null:"retirement failed to clear request data";
    if(a.op==="read")return result===`value:${x[2]}`&&key(s)===key(n)?null:"read mismatch";
    return result==="ok"&&y[0]===x[0]&&y[1]===x[1]&&y[2]===1-x[2]?null:"write mismatch";
  }
  const queue=[{s:initial,trace:[]}], seen=new Set([key(initial)]);
  let transitions=0;
  const witnesses=new Set();
  for(let i=0;i<queue.length;i++){
    const {s,trace}=queue[i];
    for(const a of actions){
      const [n,result]=transition(s,a);transitions++;
      const error=invariant(s,a,n,result);
      if(error)return {mode,error,trace:[...trace,a],transitions};
      if(a.op==="write"&&result==="ok")witnesses.add(`write-${a.owner}`);
      if(a.op==="read"&&a.target!==a.owner&&result==="deny"&&s[a.target][1]&&a.epoch===s[a.target][0])witnesses.add("foreign-live");
      if(a.op==="read"&&a.target===a.owner&&s[a.owner][1]&&a.epoch===1&&s[a.owner][0]===2&&result==="deny")witnesses.add("stale-live");
      if(a.op==="begin"&&result==="deny"&&!s[a.owner][1]&&s[a.owner][0]===2)witnesses.add("exhaustion");
      if(a.op==="end"&&result==="ok"&&s[a.owner][2]===1)witnesses.add("dirty-retirement");
      if(!seen.has(key(n))){seen.add(key(n));queue.push({s:n,trace:[...trace,a]});}
    }
  }
  return {mode,states:seen.size,transitions,witnesses:[...witnesses].sort()};
}
function run(){
 const base=verify(); const required=["dirty-retirement","exhaustion","foreign-live","stale-live","write-0","write-1"];
 if(base.error||JSON.stringify(base.witnesses)!==JSON.stringify(required))throw Error(JSON.stringify(base));
 const mutants=["foreign-owner","stale-generation","dirty-reuse"].map(verify);
 if(mutants.some(m=>!m.error))throw Error("mutation escaped");
 return {classification:"HOST_ABSTRACT_ONLY; ALL_BACKENDS=NOT_EXECUTED",base,mutants};
}
console.log(JSON.stringify(run(), null, 2));
