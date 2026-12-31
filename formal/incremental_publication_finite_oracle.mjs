// Finite abstract publication model: two builders, four source revisions, atomic snapshots.
// A crash preserves committed state by assumption; no actual filesystem durability,
// cache hashing, compiler semantics or implementation refinement is asserted.
function publicationOracle(){
  const initial={rev:0,pub:[0,0],slots:[null,null]};
  function explore(mutant){
    const key=s=>JSON.stringify(s),seen=new Set([key(initial)]),queue=[initial];let edges=0,assertions=0;
    function transitions(s){
      const out=[],add=(name,t)=>out.push([name,t]),clone=()=>JSON.parse(key(s));
      if(s.rev<3){const t=clone();t.rev++;add("edit",t);}
      for(let i=0;i<2;i++){
        if(s.slots[i]===null){const t=clone();t.slots[i]=[s.rev,0];add("start",t);}
        else{
          const [r,ready]=s.slots[i];
          if(!ready){const t=clone();t.slots[i]=[r,1];add("finish",t);}
          const fail=clone();fail.slots[i]=null;if(mutant==="rollback")fail.pub=null;add("fail",fail);
          if(ready&&(r===s.rev||mutant==="stale")){
            const t=clone();t.slots[i]=null;t.pub=mutant==="split"?[r,s.pub?.[1]??0]:[r,r];add("publish",t);
          }
        }
      }
      const crash=clone();crash.slots=[null,null];if(mutant==="crash")crash.pub=null;add("crash",crash);
      return out;
    }
    for(let q=0;q<queue.length;q++){
      const s=queue[q];
      for(const [op,t] of transitions(s)){
        edges++;
        const predicates=[
          ["coherent snapshot",t.pub!==null&&t.pub[0]===t.pub[1]],
          ["no future artifact",t.pub!==null&&t.pub[0]<=t.rev],
          ["publication monotonic",t.pub!==null&&s.pub!==null&&t.pub[0]>=s.pub[0]],
          ["no stale publish",op!=="publish"||t.pub?.[0]===s.rev],
          ["non-publication preserves committed snapshot",op==="publish"||key(t.pub)===key(s.pub)],
          ["reader current revision or miss",t.pub===null||t.pub[0]!==t.rev||t.pub[1]===t.rev],
          ["crash discards staged candidates",op!=="crash"||t.slots.every(x=>x===null)]
        ];
        for(const [label,ok] of predicates){assertions++;if(!ok)return {states:seen.size,edges,assertions,failure:label,operation:op,before:s,after:t};}
        const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t);}
      }
    }
    return {states:seen.size,edges,assertions,failure:null};
  }
  const correct=explore(null);
  if(correct.failure)throw Error(JSON.stringify(correct));
  const mutations={};for(const m of ["split","stale","rollback","crash"]){mutations[m]=explore(m);if(!mutations[m].failure)throw Error("undetected "+m);}
  return {correct,mutations};
}
console.log(JSON.stringify(publicationOracle()));
