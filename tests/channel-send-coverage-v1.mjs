// Restricted all-outcomes CFG oracle; not production compiler or guest execution.
function sendCoverageV1(){
  const modes=["immediate","wait"],directions=["value_first","sink_first"],actions=["value_copy","deep_copy","take","static_ref","frozen_retain"],policies=["return_owner","dispose"];
  const fail=m=>{throw Error(m)};
  function verify(p){
    if(!modes.includes(p.mode)||!directions.includes(p.direction)||!actions.includes(p.action)||!policies.includes(p.policy))fail("invalid profile");
    const ids=[p.source,p.prepared,p.ticket,p.recovery];
    if(ids.some(x=>typeof x!=="string"||!x)||new Set(ids).size!==4)fail("bad identities");
    if(!Array.isArray(p.nodes)||!p.nodes.length||p.nodes.length>64)fail("node budget");
    const map=new Map();
    for(const n of p.nodes){if(typeof n.id!=="string"||map.has(n.id)||!Array.isArray(n.edges)||n.edges.length>8)fail("bad node");map.set(n.id,n);}
    const forward=p.direction==="value_first";
    const q=[["entry",{stage:forward?"payload":"endpoint",live:true,reason:"none",settlement:"none"}]];
    const seen=new Set(),reached=new Set();let transitions=0,exits=0;
    const key=e=>e.op==="reject"?`reject:${e.reason}`:e.op;
    function required(s){
      switch(s.stage){
        case "payload":return ["payload","payload_error"];
        case "prepare":return ["prepare","prepare_error"];
        case "endpoint":return ["endpoint","endpoint_error"];
        case "register":return ["register"];
        case "pending":return p.mode==="immediate"?["commit","reject:full","reject:closed"]:["commit","retry","reject:closed","reject:cancelled"];
        case "unregistered":return ["dispose"];
        case "rejected":return [p.policy==="return_owner"?"recover":"dispose"];
        case "terminal":return ["exit"];
        default:fail("unknown stage");
      }
    }
    function advance(s,e){
      const n={...s},require=(b,m)=>{if(!b)fail(m)};
      const owner=()=>require(e.owner===p.prepared,"prepared identity mismatch");
      const ticket=()=>require(e.ticket===p.ticket,"ticket mismatch");
      switch(e.op){
        case "payload":require(e.owner===p.source,"source mismatch");n.stage="prepare";break;
        case "payload_error":case "prepare_error":n.stage="terminal";n.reason="evaluation_error";break;
        case "prepare":owner();require(e.from===p.source&&e.action===p.action,"action mismatch");n.live=p.action!=="take";n.stage=forward?"endpoint":"register";break;
        case "endpoint":n.stage=forward?"register":"payload";break;
        case "endpoint_error":n.reason="evaluation_error";n.stage=forward?"unregistered":"terminal";break;
        case "register":owner();ticket();n.stage="pending";break;
        case "retry":owner();ticket();break;
        case "commit":owner();ticket();n.stage="terminal";n.reason="accepted";n.settlement="transferred";break;
        case "reject":owner();ticket();n.stage="rejected";n.reason=e.reason;break;
        case "recover":owner();ticket();require(e.into===p.recovery,"recovery identity mismatch");n.stage="terminal";n.settlement="returned";break;
        case "dispose":owner();if(s.stage==="rejected")ticket();else require(e.ticket===undefined,"unregistered cleanup has ticket");n.stage="terminal";n.settlement="disposed";break;
        case "exit":require(e.reason===s.reason&&e.sourceLive===s.live&&e.settlement===s.settlement,"exit mismatch");require(e.to===undefined,"exit successor");return null;
        default:fail("unknown event");
      }return n;
    }
    for(let i=0;i<q.length;i++){
      const [id,s]=q[i],k=JSON.stringify([id,s]);if(seen.has(k))continue;
      seen.add(k);reached.add(id);if(seen.size>1024)fail("state budget");
      const node=map.get(id);if(!node)fail("missing node");
      const got=node.edges.map(key).sort(),want=required(s).sort();
      if(JSON.stringify(got)!==JSON.stringify(want))fail("incomplete or ambiguous outcome set at "+id);
      for(const e of node.edges){transitions++;const next=advance(s,e);if(next===null)exits++;else{if(!map.has(e.to))fail("bad successor");q.push([e.to,next]);}}
    }
    if(reached.size!==map.size||!exits)fail("unreachable node or no exit");
    return {states:seen.size,transitions,exits};
  }
  function fixture(direction,action,mode,policy){
    const p={direction,action,mode,policy,source:"s",prepared:"p",ticket:"t",recovery:"r",nodes:[]};
    const f=direction==="value_first",live=action!=="take";
    const E=(op,to,extra={})=>({op,to,...extra}),add=(id,...edges)=>p.nodes.push({id,edges}),X=(reason,sourceLive,settlement)=>({op:"exit",reason,sourceLive,settlement});
    add(f?"entry":"payload",E("payload","prepare",{owner:"s"}),E("payload_error","early_error"));
    add("prepare",E("prepare",f?"endpoint":"register",{owner:"p",from:"s",action}),E("prepare_error","early_error"));
    add(f?"endpoint":"entry",E("endpoint",f?"register":"payload"),E("endpoint_error",f?"cleanup":"early_error"));
    add("early_error",X("evaluation_error",true,"none"));
    if(f){add("cleanup",E("dispose","late_error",{owner:"p"}));add("late_error",X("evaluation_error",live,"disposed"));}
    add("register",E("register","pending",{owner:"p",ticket:"t"}));
    const reasons=mode==="immediate"?["full","closed"]:["closed","cancelled"];
    const pending=[E("commit","accepted",{owner:"p",ticket:"t"})];
    if(mode==="wait")pending.push(E("retry","pending",{owner:"p",ticket:"t"}));
    for(const reason of reasons){
      pending.push(E("reject",`settle_${reason}`,{owner:"p",ticket:"t",reason}));
      const returned=policy==="return_owner";
      add(`settle_${reason}`,E(returned?"recover":"dispose",`exit_${reason}`,{owner:"p",ticket:"t",...(returned?{into:"r"}:{})}));
      add(`exit_${reason}`,X(reason,live,returned?"returned":"disposed"));
    }
    add("pending",...pending);add("accepted",X("accepted",live,"transferred"));return p;
  }
  const copy=x=>JSON.parse(JSON.stringify(x));
  const reject=(p,label)=>{let rejected=false;try{verify(p)}catch{rejected=true}if(!rejected)fail("missed "+label);};
  let profiles=0,states=0,transitions=0,exits=0,omissions=0,duplicates=0;
  for(const d of directions)for(const a of actions)for(const m of modes)for(const policy of policies){
    const p=fixture(d,a,m,policy),r=verify(p);profiles++;states+=r.states;transitions+=r.transitions;exits+=r.exits;
    for(let i=0;i<p.nodes.length;i++)for(let j=0;j<p.nodes[i].edges.length;j++){
      const missing=copy(p);missing.nodes[i].edges.splice(j,1);reject(missing,"omitted outcome");omissions++;
      const dup=copy(p);dup.nodes[i].edges.push(copy(dup.nodes[i].edges[j]));reject(dup,"duplicate outcome");duplicates++;
    }
  }
  const edits=[
    ["wrong ticket",p=>p.nodes.find(n=>n.id==="register").edges[0].ticket="stale"],
    ["wrong owner",p=>p.nodes.find(n=>n.id==="prepare").edges[0].owner="s"],
    ["source resurrection",p=>p.nodes.find(n=>n.id==="accepted").edges[0].sourceLive=true],
    ["wrong recovery",p=>p.nodes.find(n=>n.id==="settle_closed").edges[0].into="s"],
    ["wrong settlement",p=>{const e=p.nodes.find(n=>n.id==="settle_closed").edges[0];e.op="dispose";delete e.into}],
    ["retry preparation",p=>p.nodes.find(n=>n.id==="pending").edges.find(e=>e.op==="retry").to="prepare"],
    ["cleanup with ticket",p=>p.nodes.find(n=>n.id==="cleanup").edges[0].ticket="t"],
    ["wrong rejection reason",p=>p.nodes.find(n=>n.id==="pending").edges.find(e=>e.op==="reject"&&e.reason==="closed").reason="full"],
    ["wrong exit reason",p=>p.nodes.find(n=>n.id==="exit_closed").edges[0].reason="cancelled"],
    ["missing settlement",p=>p.nodes.find(n=>n.id==="pending").edges.find(e=>e.op==="reject"&&e.reason==="closed").to="exit_closed"]
  ];
  for(const [label,edit] of edits){const p=fixture("value_first","take","wait","return_owner");edit(p);reject(p,label);}
  return {profiles,states,transitions,exits,omissionsRejected:omissions,duplicatesRejected:duplicates,semanticMutationsRejected:edits.length,scope:"restricted all-outcomes standalone profile; pre-transfer preparation failures, fixed rejection settlement per plan, no source/runtime refinement, no fairness or guest proof"};
}
console.log(JSON.stringify(sendCoverageV1(),null,2));
