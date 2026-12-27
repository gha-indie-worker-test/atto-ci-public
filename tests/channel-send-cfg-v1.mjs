// Reference CFG checker, not an executable Atto guest or compiler proof.
function checkedSendCfgV1() {
  // Structural witness checker for a restricted standalone send. Not a compiler,
  // proof of source correspondence, type/domain proof or scheduler model.
  const actions=["value_copy","deep_copy","take","static_ref","frozen_retain"];
  const directions=["value_first","sink_first"];
  const fail=(m)=>{throw Error(m)};
  function verify(plan) {
    const {direction,action,source,prepared,ticket,recovery,nodes}=plan;
    if(!directions.includes(direction)||!actions.includes(action))fail("bad action/direction");
    const ids=[source,prepared,ticket,recovery];
    if(ids.some(x=>typeof x!=="string"||!x)||new Set(ids).size!==4)fail("invalid identities");
    if(!Array.isArray(nodes)||!nodes.length||nodes.length>64)fail("node budget");
    const map=new Map();
    for(const n of nodes){
      if(typeof n.id!=="string"||map.has(n.id)||!Array.isArray(n.edges)||n.edges.length>8)fail("invalid node");
      map.set(n.id,n);
    }
    const seed={payload:false,endpoint:false,phase:"empty",sourceLive:true,outcome:"none"};
    const seen=new Set(),reachable=new Set(),q=[["entry",seed]];
    let terminals=0,transitions=0;
    function apply(s,e) {
      const n={...s};const req=(ok)=>{if(!ok)fail("invalid "+e.op+" from "+JSON.stringify(s))};
      const owns=()=>e.owner===prepared;
      const t=()=>e.ticket===ticket;
      switch(e.op){
        case "payload":
          req(!s.payload&&s.phase==="empty"&&s.outcome==="none"&&(direction==="value_first"||s.endpoint)&&e.owner===source);
          n.payload=true;break;
        case "payload_error":
          req(!s.payload&&s.phase==="empty"&&s.outcome==="none"&&(direction==="value_first"||s.endpoint));
          n.outcome="evaluation_error";break;
        case "prepare":
          req(s.payload&&s.phase==="empty"&&s.outcome==="none"&&e.action===action&&e.from===source&&owns());
          n.phase="prepared";n.sourceLive=action!=="take";break;
        case "prepare_error":
          // Restricted profile: preparation failure precedes transfer; fallible
          // post-transfer preparation needs a separate cleanup edge.
          req(s.payload&&s.phase==="empty"&&s.outcome==="none");
          n.outcome="evaluation_error";break;
        case "endpoint":
          req(!s.endpoint&&s.outcome==="none"&&(direction==="value_first"?s.phase==="prepared":!s.payload&&s.phase==="empty"));
          n.endpoint=true;break;
        case "endpoint_error":
          req(!s.endpoint&&s.outcome==="none"&&(direction==="value_first"?s.phase==="prepared":!s.payload&&s.phase==="empty"));
          n.outcome="evaluation_error";break;
        case "register":
          req(s.endpoint&&s.payload&&s.phase==="prepared"&&s.outcome==="none"&&owns()&&t());
          n.phase="pending";break;
        case "retry":
          req(s.phase==="pending"&&s.outcome==="none"&&owns()&&t());break;
        case "commit":
          req(s.phase==="pending"&&s.outcome==="none"&&owns()&&t());
          n.phase="transferred";n.outcome="accepted";break;
        case "reject":
          req(s.phase==="pending"&&s.outcome==="none"&&owns()&&t());
          n.phase="rejected";n.outcome="rejected";break;
        case "recover":
          req(s.phase==="rejected"&&s.outcome==="rejected"&&owns()&&t()&&e.into===recovery);
          n.phase="returned";break;
        case "dispose":
          req(owns()&&((s.phase==="prepared"&&s.outcome==="evaluation_error")||(s.phase==="rejected"&&s.outcome==="rejected"&&t())));
          n.phase="disposed";break;
        case "exit":
          req((s.outcome==="accepted"&&s.phase==="transferred")||
              (s.outcome==="rejected"&&["disposed","returned"].includes(s.phase))||
              (s.outcome==="evaluation_error"&&["empty","disposed"].includes(s.phase)));
          req(e.outcome===s.outcome&&e.sourceLive===s.sourceLive);
          return null;
        default: fail("unknown op");
      }
      return n;
    }
    // This fixture profile deliberately models every alternative, including
    // both rejection settlements. A production proof may prune an alternative
    // only with a separate checked infeasibility/endpoint-contract witness.
    function requiredOps(s) {
      if(s.outcome==="evaluation_error")return s.phase==="prepared"?["dispose"]:["exit"];
      if(s.outcome==="accepted")return ["exit"];
      if(s.outcome==="rejected")return s.phase==="rejected"?["dispose","recover"]:["exit"];
      if(s.phase==="pending")return ["commit","reject","retry"];
      if(s.phase==="prepared")return s.endpoint?["register"]:["endpoint","endpoint_error"];
      if(s.payload)return ["prepare","prepare_error"];
      return direction==="sink_first"&&!s.endpoint?["endpoint","endpoint_error"]:["payload","payload_error"];
    }
    for(let i=0;i<q.length;i++){
      const [id,s]=q[i];const k=id+JSON.stringify(s);
      if(seen.has(k))continue;seen.add(k);reachable.add(id);
      if(seen.size>1024)fail("state budget");
      const node=map.get(id);if(!node||!node.edges.length)fail("unsettled leaf");
      const actual=node.edges.map(edge=>edge.op).sort();
      const expected=requiredOps(s).sort();
      if(JSON.stringify(actual)!==JSON.stringify(expected))fail("incomplete or duplicate profile alternatives at "+id);
      for(const edge of node.edges){
        transitions++;const n=apply(s,edge);
        if(n===null){if(edge.to!==undefined)fail("exit successor");terminals++;}
        else{if(!map.has(edge.to))fail("unknown successor");q.push([edge.to,n]);}
      }
    }
    if(reachable.size!==nodes.length||!terminals)fail("unreachable nodes or no settled exit");
    return {states:seen.size,transitions,terminals};
  }
  function fixture(direction,action){
    const p={direction,action,source:"s",prepared:"p",ticket:"t",recovery:"r",nodes:[]};
    const edge=(op,to,extra={})=>({op,to,...extra});
    const term=(outcome,sourceLive)=>({op:"exit",outcome,sourceLive});
    const add=(id,...edges)=>p.nodes.push({id,edges});
    const live=action!=="take";
    const payloadNode=direction==="value_first"?"entry":"payload";
    const endpointNode=direction==="value_first"?"endpoint":"entry";
    add(payloadNode,edge("payload","prepare",{owner:"s"}),edge("payload_error","early_error"));
    add("prepare",edge("prepare",direction==="value_first"?"endpoint":"register",{action,from:"s",owner:"p"}),edge("prepare_error","early_error"));
    add(endpointNode,edge("endpoint",direction==="value_first"?"register":"payload"),edge("endpoint_error",direction==="value_first"?"cleanup_unregistered":"early_error"));
    add("early_error",term("evaluation_error",true));
    if(direction==="value_first"){
      add("cleanup_unregistered",edge("dispose","late_error",{owner:"p"}));
      add("late_error",term("evaluation_error",live));
    }
    add("register",edge("register","pending",{owner:"p",ticket:"t"}));
    add("pending",edge("retry","pending",{owner:"p",ticket:"t"}),edge("commit","accepted",{owner:"p",ticket:"t"}),edge("reject","rejected",{owner:"p",ticket:"t"}));
    add("accepted",term("accepted",live));
    add("rejected",edge("recover","returned",{owner:"p",ticket:"t",into:"r"}),edge("dispose","disposed",{owner:"p",ticket:"t"}));
    add("returned",term("rejected",live));add("disposed",term("rejected",live));
    return p;
  }
  let positives=0,states=0,transitions=0,terminals=0;
  for(const d of directions)for(const a of actions){const v=verify(fixture(d,a));positives++;states+=v.states;transitions+=v.transitions;terminals+=v.terminals;}
  const faults=[
    ["early_register",p=>p.nodes.find(n=>n.id==="entry").edges[0]={op:"register",owner:"p",ticket:"t",to:"pending"}],
    ["repeat_prepare",p=>p.nodes.find(n=>n.id==="pending").edges[0]={op:"prepare",action:"take",from:"s",owner:"p",to:"pending"}],
    ["wrong_ticket",p=>p.nodes.find(n=>n.id==="pending").edges[1].ticket="other"],
    ["wrong_owner",p=>p.nodes.find(n=>n.id==="register").edges[0].owner="s"],
    ["resurrection",p=>p.nodes.find(n=>n.id==="returned").edges[0].sourceLive=true],
    ["wrong_recovery",p=>p.nodes.find(n=>n.id==="rejected").edges[0].into="s"],
    ["leak",p=>p.nodes.find(n=>n.id==="rejected").edges[0]={op:"exit",outcome:"rejected",sourceLive:false}],
    ["commit_after_reject",p=>p.nodes.find(n=>n.id==="rejected").edges[0]={op:"commit",owner:"p",ticket:"t",to:"accepted"}],
    ["skip_cleanup",p=>p.nodes.find(n=>n.id==="cleanup_unregistered").edges[0]={op:"exit",outcome:"evaluation_error",sourceLive:false}],
    ["wrong_action",p=>p.nodes.find(n=>n.id==="prepare").edges[0].action="value_copy"],
    ["unreachable",p=>p.nodes.push({id:"unused",edges:[{op:"exit",outcome:"accepted",sourceLive:false}]})],
    ["unsettled_leaf",p=>p.nodes.find(n=>n.id==="pending").edges=[]],
    ["omit_retry",p=>p.nodes.find(n=>n.id==="pending").edges.shift()],
    ["omit_payload_failure",p=>p.nodes.find(n=>n.id==="entry").edges.pop()],
    ["omit_prepare_failure",p=>p.nodes.find(n=>n.id==="prepare").edges.pop()],
    ["duplicate_commit",p=>{const n=p.nodes.find(n=>n.id==="pending");n.edges.push({...n.edges[1]})}],
    ["duplicate_recovery",p=>{const n=p.nodes.find(n=>n.id==="rejected");n.edges.push({...n.edges[0]})}]
  ];
  for(const [name,mutate] of faults){const p=fixture("value_first","take");mutate(p);let rejected=false;try{verify(p)}catch{rejected=true}if(!rejected)fail("missed mutation "+name);}
  return {positiveCfgs:positives,states,transitions,terminalEdges:terminals,negativeDetected:faults.length,scope:"restricted standalone event-CFG checker; no source/type/graph proof, actual runtime, liveness or AOT claim"};
}
console.log(JSON.stringify(checkedSendCfgV1(),null,2));
