import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

function checkUnaryGraphContract() {
  const assert=(p,m)=>{if(!p)throw Error(m)};
  const state=(p,s)=>["state",p,s];
  const pending=(p,s,m)=>["pending",p,s,m];
  const sort=rows=>rows.slice().sort((a,b)=>{const x=JSON.stringify(a),y=JSON.stringify(b);return x<y?-1:x>y?1:0});
  const protocol={name:"FileSession",initial:"Unopened",states:["Unopened","Opened","Closed"],terminal:["Closed"],transitions:[["Unopened","OpenFile","OpenResult","Opened"],["Opened","ReadFile","ReadResult","Opened"],["Opened","CloseFile","CloseResult","Closed"]]};
  function build(p,role,mutant){
    const request=role==="client"?"send":"receive",response=role==="client"?"receive":"send";
    const edges=p.transitions.flatMap(([from,msg,reply,to])=>{
      const q=mutant==="collapse_pending"?state(p.name,to):pending(p.name,from,msg);
      return [[state(p.name,from),request,msg,q],[q,mutant==="same_direction"?request:response,reply,state(p.name,to)]];
    });
    return {schema:"attolang.unary-session-graph.v1",protocol:p.name,role,initial:state(p.name,p.initial),terminals:sort(p.terminal.map(s=>state(p.name,s))),nodes:sort([...p.states.map(s=>state(p.name,s)),...p.transitions.map(([s,m])=>pending(p.name,s,m))]),edges:sort(edges)};
  }
  function check(p,g){
    const identity=x=>JSON.stringify(x),eq=(a,b)=>identity(a)===identity(b);
    if(g.protocol!==p.name||!["client","server"].includes(g.role)||!eq(g.initial,state(p.name,p.initial)))return "scope or initial mismatch";
    const nodes=new Set(g.nodes.map(identity));
    if(nodes.size!==p.states.length+p.transitions.length||g.nodes.length!==nodes.size||g.edges.length!==2*p.transitions.length)return "node/edge multiplicity";
    if(!eq(g.terminals,sort(p.terminal.map(s=>state(p.name,s)))))return "terminal identity";
    for(const [from,msg,reply,to] of p.transitions){
      const a=state(p.name,from),q=pending(p.name,from,msg),b=state(p.name,to);
      const expectedRequest=g.role==="client"?"send":"receive",expectedReply=g.role==="client"?"receive":"send";
      if(!nodes.has(identity(a))||!nodes.has(identity(q))||!nodes.has(identity(b)))return "missing scoped node";
      if(g.edges.filter(e=>eq(e[0],a)&&e[2]===msg&&e[1]===expectedRequest&&eq(e[3],q)).length!==1)return "request edge";
      if(g.edges.filter(e=>eq(e[0],q)&&e[1]===expectedReply&&e[2]===reply&&eq(e[3],b)).length!==1)return "correlated reply edge";
      if(g.edges.filter(e=>eq(e[0],q)).length!==1)return "pending must have exactly one reply";
    }
    if(g.edges.some(e=>g.terminals.some(t=>eq(t,e[0]))))return "terminal outgoing";
    return null;
  }
  const client=build(protocol,"client"),server=build(protocol,"server");
  const dual=g=>({...g,role:g.role==="client"?"server":"client",edges:sort(g.edges.map(([a,d,m,b])=>[a,d==="send"?"receive":"send",m,b]))});
  assert(!check(protocol,client)&&!check(protocol,server),"reference graph invalid");
  assert(JSON.stringify(dual(client))===JSON.stringify(server),"dual mismatch");
  assert(JSON.stringify(dual(dual(client)))===JSON.stringify(client),"double dual mismatch");
  const other=build({...protocol,name:"DatabaseSession"},"client");
  assert(!other.nodes.some(n=>client.nodes.some(x=>JSON.stringify(x)===JSON.stringify(n))),"scope collision");
  const controls=[
    ["collapse_pending",build(protocol,"client","collapse_pending")],
    ["same_direction",build(protocol,"client","same_direction")],
    ["foreign_scope",{...client,initial:other.initial}],
    ["drop_reply",{...client,edges:client.edges.slice(1)}],
    ["duplicate_reply",{...client,edges:[...client.edges,client.edges[0]]}],
    ["wrong_terminal",{...client,terminals:[client.initial]}]
  ].map(([name,graph])=>({name,violation:check(protocol,graph)}));
  assert(controls.every(c=>c.violation),"undetected mutation");
  return {protocol,client,server,controls,scope:"compilation-unit scoped unary graph vectors, not runtime capability or package nominal proof"};
}

test('canonical FileSession graph, duality and mutation controls', () => {
  const v = JSON.parse(readFileSync(new URL('../contracts/par-unary-session-graph-v1.json', import.meta.url), 'utf8'));
  const checked = checkUnaryGraphContract();
  assert.equal(v.schema, 'attolang.par-unary-session-graph-v1');
  assert.match(v.status, /NOT_COMPILER_OR_GUEST_EVIDENCE/);
  assert.deepEqual(v.protocol, checked.protocol);
  assert.deepEqual(v.client, checked.client);
  assert.deepEqual(v.server, checked.server);
  assert.deepEqual(v.expected_negative_controls, checked.controls.map(x=>x.name));
  assert.deepEqual(Object.keys(v.backend_status).sort(), ['cranelift','forge','hdl','java','js','llvm','net','rs','wasm']);
  assert.ok(Object.values(v.backend_status).every(x=>x==='NOT_VERIFIED'));
});

test('dependency-free graph fixture matches both JSON role graphs', () => {
  const v = JSON.parse(readFileSync(new URL('../contracts/par-unary-session-graph-v1.json', import.meta.url), 'utf8'));
  const rows = ['client','server'].flatMap(role => v[role].edges.map(([from,dir,msg,to]) =>
    [role,from.join(':'),dir,msg,to.join(':')].join('\t'))).sort().join('\n') + '\n';
  assert.equal(readFileSync(new URL('../fixtures/actor-protocol-typestate-v1/file-session-unary-graph-v1.tsv', import.meta.url), 'utf8'), rows);
  assert.equal(rows.trimEnd().split('\n').length, 12);
});
