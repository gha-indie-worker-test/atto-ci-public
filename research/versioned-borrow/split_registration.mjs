// Bounded SC model; not production code or weak-memory proof.
// Load/pin/validate are separate SC transitions; cancellation requests retain pins until physical retirement.
// Exact generation identity is required. A different contract could refresh the candidate on validation.
function run(){
  const bound=3, payload=g=>[g*g+3*g, 17-g*2];
  const initial={g:0,slots:[[0,...payload(0)],[0,...payload(0)]],phase:"idle",r:[null,null]};
  const active=s=>s.g%2;
  const key=s=>JSON.stringify(s);
  function bad(s){
    const a=s.slots[active(s)];
    if(key(a)!==key([s.g,...payload(s.g)]))return "partial or incorrect publication";
    if(s.phase==="idle"&&key(s.slots[0])!==key(s.slots[1]))return "copies diverged";
    for(const r of s.r) if(r&&r[0]==="held"){
      if(key(s.slots[r[1]])!==key([r[2],...payload(r[2])]))return "held snapshot changed";
    }
    return null;
  }
  function* steps(s,fault){
    const a=active(s), b=1-a;
    const pin=s.r.some(r=>r&&r[1]===b&&(r[0]==="pinned"||r[0]==="held")&&!(fault==="cancel_unpins"&&r[3]));
    const read=(i,r)=>({...s,r:s.r.map((x,j)=>i===j?r:x)});
    const slot=(i,v,p)=>({...s,phase:p,slots:s.slots.map((x,j)=>i===j?v:x)});
    for(let i=0;i<2;i++){
      const r=s.r[i];
      if(!r){yield [`load ${i}`,read(i,["loaded",a,s.g,false])];continue;}
      const [p,j,g,c]=r;
      if(p==="loaded"&&!c) yield [`pin ${i}`,read(i,["pinned",j,g,c])];
      if(p==="pinned"&&!c){
        const valid=fault==="no_validate"||(j===a&&(fault==="slot_only"||g===s.g));
        yield [`validate ${i}`,read(i,valid?["held",j,g,false]:null)];
      }
      if(!c)yield [`cancel ${i}`,read(i,[p,j,g,true])];
      yield [`retire ${i}`,read(i,null)];
    }
    if(s.phase==="idle"&&s.g<bound&&!pin){
      yield ["write first field",slot(b,[s.g+1,payload(s.g+1)[0],s.slots[b][2]],"writing")];
    }
    if(s.phase==="writing"){
      yield ["write second field",slot(b,[s.g+1,...payload(s.g+1)],"staged")];
      yield ["rollback partial",slot(b,[s.g,...payload(s.g)],"idle")];
      if(fault==="early_publish")yield ["publish partial",{...s,g:s.g+1,phase:"drain"}];
    }
    if(s.phase==="staged"){
      yield ["publish",{...s,g:s.g+1,phase:"drain"}];
      yield ["rollback staged",slot(b,[s.g,...payload(s.g)],"idle")];
    }
    if(s.phase==="drain"&&(!pin||fault==="early_reuse")){
      const val=fault==="bad_replay"?[s.g,payload(s.g)[0],payload(s.g-1)[1]]:[s.g,...payload(s.g)];
      yield ["replay",slot(b,val,"idle")];
    }
  }
  function explore(fault){
    const states=[initial], parents=[null], seen=new Map([[key(initial),0]]);let edges=0;
    for(let q=0;q<states.length;q++){
      const s=states[q], violation=bad(s);
      if(violation){const trace=[];let i=q;while(parents[i]){const [p,label]=parents[i];trace.push(label);i=p;}return {states:states.length,edges,violation,trace:trace.reverse()};}
      for(const [label,n] of steps(s,fault)){edges++;const k=key(n);if(!seen.has(k)){seen.set(k,states.length);states.push(n);parents.push([q,label]);}}
    }
    return {states:states.length,edges,violation:null};
  }
  const faults=[null,"no_validate","slot_only","cancel_unpins","early_publish","early_reuse","bad_replay"];
  const results=faults.map(f=>({fault:f??"baseline",...explore(f)}));
  if(results.some((r,i)=>Boolean(r.violation)!==Boolean(i)))throw Error(JSON.stringify(results));
  return results;
}
for (const result of run()) console.log(JSON.stringify(result));
