import { validateProtocol } from "./actor-protocol-typestate-model.mjs";

function elaborateChecked(p,h,role){
  const fail=s=>{throw new TypeError(s)};
  const sort=xs=>[...xs].sort();
  const distinct=xs=>sort(new Set(xs));
  if(!["client","server"].includes(role))fail("explicit role required");
  if(!h||typeof h!=="object"||Array.isArray(h)||Object.keys(h).sort().join(",")!=="receives,sends")fail("explicit header required");
  function inventory(xs){
    if(!Array.isArray(xs)||xs.length<1||xs.length>256||Array.from(xs).some(x=>typeof x!=="string"||!/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(x))||new Set(xs).size!==xs.length)fail("invalid inventory");
    return sort(xs);
  }
  const sends=inventory(h.sends),receives=inventory(h.receives),responses=new Map();
  for(const t of p.transitions){
    if(t.kind!=="call")fail("unary pilot only");
    if(responses.has(t.message)&&responses.get(t.message)!==t.reply)fail("inconsistent nominal response");
    responses.set(t.message,t.reply);
  }
  const requests=distinct(responses.keys()),replies=distinct(responses.values());
  if(JSON.stringify([sends,receives])!==JSON.stringify(role==="client"?[requests,replies]:[replies,requests]))fail("directional inventory mismatch");
  const state=s=>JSON.stringify(["state",s]),pending=t=>JSON.stringify(["pending",t.from,t.message]);
  const flip=d=>d==="send"?"receive":"send",action=d=>role==="client"?d:flip(d);
  const edges=p.transitions.flatMap(t=>[[state(t.from),action("send"),t.message,pending(t)],[pending(t),action("receive"),t.reply,state(t.to)]]);
  edges.sort((a,b)=>JSON.stringify(a)<JSON.stringify(b)?-1:JSON.stringify(a)>JSON.stringify(b)?1:0);
  return Object.freeze({schema:"attolang.par-unary-pilot.v1",name:p.name,role,sends:Object.freeze(sends),receives:Object.freeze(receives),initial:state(p.initial),nodes:Object.freeze(sort([...p.states.map(state),...p.transitions.map(pending)])),terminals:Object.freeze(sort(p.terminal_states.map(state))),edges:Object.freeze(edges.map(e=>Object.freeze(e)))});
}

function dualGraph(g){
  // Only an elaborated descriptor, never an untrusted wire object.
  return Object.freeze({...g,role:g.role==="client"?"server":"client",sends:g.receives,receives:g.sends,edges:Object.freeze(g.edges.map(([a,d,l,b])=>Object.freeze([a,d==="send"?"receive":"send",l,b])))});
}

export { dualGraph };
export function elaborateUnary(protocol,header,role) { return elaborateChecked(validateProtocol(protocol),header,role); }
