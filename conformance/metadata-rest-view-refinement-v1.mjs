// Candidate static rest-view forwarding contract; finite model, not compiler proof.
// Ordinary argument frame is already evaluated; metadata is a separate scalar.
// Elements are distinct abstract owned identities even when payloads coincide.
function verify() {
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function oracle(args, fixed, metadata, fail) {
    const events=[];
    if (args.length<fixed) return {status:"arity",events};
    for(let i=0;i<args.length;i++){
      events.push(["eval",args[i].id]);
      if(i===fail){
        for(let j=i-1;j>=0;j--)events.push(["drop",args[j].id]);
        return {status:"arg-trap",events};
      }
    }
    return {status:"ok",events,metadata,fixed:args.slice(0,fixed).map(x=>x.id),
      rest:args.slice(fixed).map(x=>x.id),copies:0};
  }
  function lowered(args,fixed,metadata,fail,mutant="") {
    const events=[],frame=[];
    if(args.length<fixed)return {status:"arity",events};
    for(let i=0;i<args.length;i++){
      events.push(["eval",args[i].id]);
      if(i===fail){
        for(const a of mutant==="forward-drop"?frame:frame.slice().reverse())events.push(["drop",a.id]);
        return {status:"arg-trap",events};
      }
      frame.push(args[i]);
    }
    const view={base:frame,offset:fixed,count:frame.length-fixed};
    const rest=[];
    for(let j=0;j<view.count;j++)rest.push(view.base[view.offset+j].id);
    if(mutant==="reverse")rest.reverse();
    if(mutant==="prepend")rest.unshift(metadata);
    if(mutant==="drop-last")rest.pop();
    return {status:"ok",events,metadata,fixed:frame.slice(0,fixed).map(x=>x.id),rest,copies:mutant==="copy-rest"?rest.length:0};
  }
  const mutants=["reverse","prepend","drop-last","copy-rest","forward-drop"],killed=new Set();
  let cases=0,success=0,arity=0,traps=0;
  function* seq(n,p=[]){if(p.length===n){yield p;return;}for(const value of [0,1])yield* seq(n,[...p,{id:p.length+100,value}]);}
  for(let n=0;n<=8;n++)for(const args of seq(n))for(let fixed=0;fixed<=4;fixed++)
    for(const metadata of [0,1,42])for(let fail=-1;fail<n;fail++){
      const want=oracle(args,fixed,metadata,fail),got=lowered(args,fixed,metadata,fail);
      if(!same(got,want))throw Error("rest forwarding mismatch");
      for(const m of mutants)if(!killed.has(m)&&!same(lowered(args,fixed,metadata,fail,m),want))killed.add(m);
      cases++;if(want.status==="ok")success++;else if(want.status==="arity")arity++;else traps++;
    }
  if(killed.size!==mutants.length||cases!==success+arity+traps)throw Error("incomplete");
  return {cases,success,arity,traps,mutantsRejected:killed.size};
}
console.log(JSON.stringify(verify()));
