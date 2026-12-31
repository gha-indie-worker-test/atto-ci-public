// Independent bounded model: one actor, two shared credits, four unique receipt IDs, two generations.
// Owner 0 is authentic; owner 1 is a foreign receipt. No real runtime or concurrent proof.
function verify(){
  const cap=2, maxId=4, maxGen=2;
  const initial={g:1,phase:"open",next:1,rows:[]};
  const key=JSON.stringify, need=(ok,msg)=>{if(!ok)throw Error(msg)};
  const live=r=>["P","E","X"].includes(r.s);
  const events=[];
  for(let g=1;g<=maxGen+1;g++){
    for(const op of ["register","retain","advance"]) events.push({op,g});
    for(let id=1;id<=maxId;id++) for(const op of ["claim","cancel","release"])
      for(const owner of [0,1]) events.push({op,g,id,owner});
  }
  events.push({op:"stop"},{op:"reclaim"});
  function step(s,e,mutation=""){
    const n={...s,rows:s.rows.map(r=>({...r}))}, active=s.rows.filter(live).length;
    const executing=s.rows.filter(r=>r.s==="E"||r.s==="X").length;
    const open=s.phase==="open", current=e.g===s.g;
    const row=n.rows.find(r=>r.id===e.id && r.g===e.g && (e.owner===0||mutation==="foreign-release"&&e.op==="release"));
    if((e.op==="register"||e.op==="retain")&&open&&current&&s.next<=maxId&&(active<cap||mutation==="omit-cap"&&e.op==="retain")){
      n.rows.push({id:n.next++,g:s.g,s:e.op==="register"?"P":"X"});
    }
    if(e.op==="claim"&&open&&current&&row?.s==="P")row.s="E";
    if(e.op==="cancel"&&row?.s==="P")row.s="R";
    if(e.op==="release"&&row&&(row.s==="E"||row.s==="X"))row.s="R";
    if(e.op==="advance"&&open&&current&&(executing===0||mutation==="advance-live")&&s.g<maxGen){
      n.g++;for(const r of n.rows)if(r.s==="P")r.s="R";
    }
    if(e.op==="stop"&&open){n.phase="closed";for(const r of n.rows)if(r.s==="P"||mutation==="stop-forges-release"&&live(r))r.s="R";}
    if(e.op==="reclaim"&&s.phase==="closed"&&(active===0||mutation==="early-reclaim"))n.phase="reclaimed";
    if(mutation==="replay-release"&&e.op==="release"&&e.owner===0&&!s.rows.some(r=>r.id===e.id&&r.g===e.g&&["E","X"].includes(r.s))){
      const victim=n.rows.find(r=>["E","X"].includes(r.s));if(victim)victim.s="R";
    }
    return n;
  }
  function check(s,e,n){
    need(n.rows.length===n.next-1&&n.next>=s.next&&n.next<=maxId+1,"identity bounds");
    need(n.rows.every((r,i)=>r.id===i+1&&r.g>=1&&r.g<=n.g&&["P","E","X","R"].includes(r.s)),"identity uniqueness");
    need(n.rows.filter(live).length<=cap,"shared capacity");
    need(n.rows.filter(live).every(r=>r.g===n.g),"generation isolation");
    need(n.phase==="open"||!n.rows.some(r=>r.s==="P"),"sealed pending");
    need(n.phase!=="reclaimed"||!n.rows.some(live),"premature reclaim");
    need(s.phase==="open"||n.next===s.next,"sealed admission");
    need(s.phase!=="reclaimed"||key(s)===key(n),"terminal stability");
    const target=s.rows.find(r=>r.id===e.id&&r.g===e.g&&e.owner===0);
    const physical=s.rows.some(r=>r.s==="E"||r.s==="X");
    const current=e.g===s.g,open=s.phase==="open";
    const admitted=["register","retain"].includes(e.op)&&open&&current&&s.next<=maxId&&s.rows.filter(live).length<cap;
    const advances=e.op==="advance"&&open&&current&&!physical&&s.g<maxGen;
    const stops=e.op==="stop"&&open;
    const reclaims=e.op==="reclaim"&&s.phase==="closed"&&!s.rows.some(live);
    need(n.g===s.g+Number(advances),"generation transition");
    need(n.phase===(stops?"closed":reclaims?"reclaimed":s.phase),"phase transition");
    need(n.next===s.next+Number(admitted),"exact admission");
    if(admitted)need(key(n.rows.at(-1))===key({id:s.next,g:s.g,s:e.op==="register"?"P":"X"}),"new receipt");
    for(const r of s.rows){
      const m=n.rows[r.id-1];need(m.id===r.id&&m.g===r.g,"immutable receipt");
      const change=r===target&&e.op==="claim"&&open&&current&&r.s==="P"?"E":
       (r===target&&e.op==="cancel"&&r.s==="P")||(r===target&&e.op==="release"&&["E","X"].includes(r.s))||((stops||advances)&&r.s==="P")?"R":r.s;
      need(m.s===change,"exact receipt transition");
    }
  }
  const q=[initial],seen=new Set([key(initial)]),mutants=["omit-cap","advance-live","stop-forges-release","early-reclaim","foreign-release","replay-release"],caught={};
  let transitions=0,deniedReleases=0,reclaimed=0,drain=0;
  for(let i=0;i<q.length;i++){
    const s=q[i];if(s.phase==="reclaimed")reclaimed++;
    if(s.phase==="closed"){
      const held=s.rows.filter(live).length;
      need(events.some(e=>{const n=step(s,e);return held?n.rows.filter(live).length<held:n.phase==="reclaimed"}),"conditional drain");
      drain++;
    }
    for(const e of events){
      const n=step(s,e);check(s,e,n);transitions++;
      if(e.op==="release"&&key(s)===key(n))deniedReleases++;
      const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);}
      for(const m of mutants)if(!caught[m])try{check(s,e,step(s,e,m))}catch(err){caught[m]=String(err.message);}
    }
  }
  need(mutants.every(m=>caught[m]),"mutation survived");
  return {scope:"BOUNDED_SHARED_CAPACITY_IDENTITY_MODEL_ONLY",states:seen.size,transitions,deniedReleases,reclaimed,conditionalDrain:drain,mutationsDetected:Object.keys(caught).length,backendRefinement:"NOT_VERIFIED"};
}
console.log(JSON.stringify(verify()));
