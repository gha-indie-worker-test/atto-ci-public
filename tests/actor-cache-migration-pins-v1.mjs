// Bounded model of migration admission, destination charge, publication and source drain.
// Existing turns and lifetime pins block movement; retiring credits remain releasable offline.
// Trusted abstract copy/discard/drain attestations; not a production heap implementation.
function verify_migration() {
  const key=JSON.stringify, clone=x=>JSON.parse(key(x)), MAX=2;
  const initial={online:3,actors:[0,1].map(node=>({node,phase:0,epoch:0,turn:false,pin:false}))};
  const actions=[{op:"offline",i:0},{op:"offline",i:1},{op:"online",i:0},{op:"online",i:1}];
  for(let i=0;i<2;i++){
    for(const op of ["enter","leave","pin","unpin","prepare"]) actions.push({op,i});
    for(let g=0;g<=MAX;g++)for(const op of ["copy","switch","cancel","drain"])actions.push({op,i,g});
  }
  // Phase 0: local; 1: destination reserved; 2: copy complete;
  // 3: destination published, source still physically charged.
  function charges(s){const c=[0,0];for(const a of s.actors){c[a.node]++;if(a.phase)c[1-a.node]++;}return c;}
  function step(s,a,m,limits){
    const t=clone(s),i=a.i,x=s.actors[i],y=t.actors[i];
    if(a.op==="offline"){t.online&=~(1<<i);return t;}
    if(a.op==="online"){t.online|=1<<i;return t;}
    switch(a.op){
      case "enter":if(x.turn||x.phase||!(s.online&(1<<x.node)))return null;y.turn=true;break;
      case "leave":if(!x.turn)return null;y.turn=false;break;
      case "pin":if(!x.turn||x.pin||x.phase)return null;y.pin=true;break;
      case "unpin":if(!x.pin)return null;y.pin=false;break;
      case "prepare":
        if(x.phase||x.turn||(x.pin&&m!=="ignore_pin")||x.epoch===MAX||!(s.online&(1<<(1-x.node)))||(charges(s)[1-x.node]>=limits[1-x.node]&&m!=="overbook"))return null;
        y.phase=1;y.epoch++;break;
      default:
        if(!x.phase||!a.g||(x.epoch!==a.g&&m!=="stale"))return null;
        if(a.op==="copy"){if(x.phase!==1)return null;y.phase=2;}
        else if(a.op==="switch"){
          if(x.phase!==2||(!(s.online&(1<<(1-x.node)))&&m!=="offline_switch"))return null;
          y.node=1-x.node;y.phase=m==="early_refund"?0:3;
        }else if(a.op==="cancel"){if(x.phase!==1&&x.phase!==2)return null;y.phase=0;}
        else if(a.op==="drain"){if(x.phase!==3)return null;y.phase=0;}
        else throw Error("unknown");
    }
    return t;
  }
  function explore(limits,m=""){
    const seen=new Set([key(initial)]),queue=[{s:initial,tr:[]}];let admitted=0,denied=0,switched=0,drained=0,cancelled=0,offlineDrain=0,bothMoving=0,capacityDenied=0;
    const assert=(ok,msg,tr)=>{if(!ok)throw Error(msg+": "+tr.map(key).join(" -> "));};
    for(let k=0;k<queue.length;k++){
      const {s,tr}=queue[k];
      assert(charges(s).every((n,i)=>n<=limits[i]),"capacity",tr);
      if(s.actors.every(a=>a.phase))bothMoving++;
      for(const a of s.actors){
        assert(!a.phase||(!a.turn&&!a.pin),"live authority during migration",tr);
        assert(a.epoch<=MAX,"generation",tr);
      }
      for(const a of actions){
        const t=step(s,a,m,limits);if(!t){denied++;if(a.op==="prepare"){const x=s.actors[a.i],dst=1-x.node;if(!x.phase&&!x.turn&&!x.pin&&x.epoch<MAX&&(s.online&(1<<dst))&&charges(s)[dst]>=limits[dst])capacityDenied++;}continue;}
        admitted++;const next=tr.concat(a),x=s.actors[a.i],y=t.actors[a.i];
        if(["copy","switch","cancel","drain"].includes(a.op))assert(a.g===x.epoch,"stale ticket",next);
        if(a.op==="switch"){
          switched++;assert(s.online&(1<<y.node),"offline publication",next);
          assert(y.phase===3&&key(charges(t))===key(charges(s)),"early source refund",next);
        }
        if(a.op==="drain"){drained++;if(!(s.online&(1<<(1-x.node))))offlineDrain++;}
        if(a.op==="cancel")cancelled++;
        const id=key(t);if(!seen.has(id)){seen.add(id);queue.push({s:t,tr:next});}
      }
    }
    assert(switched&&drained&&cancelled&&offlineDrain,"vacuous",[]);
    return {states:seen.size,admitted,denied,switched,drained,cancelled,offlineDrain,bothMoving,capacityDenied};
  }
  const constrained=explore([1,2]),overlap=explore([2,2]),mutations=[];
  if(!constrained.capacityDenied||!overlap.bothMoving)throw Error("vacuous coverage");
  for(const m of ["ignore_pin","overbook","stale","offline_switch","early_refund"]){
    try{explore([1,2],m);throw Error("surviving "+m);}catch(e){if(!/^(capacity|live authority during migration|stale ticket|offline publication|early source refund):/.test(e.message))throw e;mutations.push({mutant:m,witness:e.message});}
  }
  return {constrained,overlap,mutations,scope:"two actors, two nodes, capacities [1,2] and [2,2], epochs 0..2; atomic abstract transitions, trusted copy/discard/physical drain attestations; no physical migration or fairness proof"};
}
console.log(JSON.stringify(verify_migration()));
