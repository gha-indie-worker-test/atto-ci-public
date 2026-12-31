import test from "node:test";
import assert from "node:assert/strict";
import { elaborateUnary, dualGraph } from "../scripts/actor-protocol-typestate-par-v1.mjs";

function exercise(elaborate,dual){
  let checks=0,graphs=0;
  const eq=(a,b)=>{checks++;if(JSON.stringify(a)!==JSON.stringify(b))throw Error("mismatch "+JSON.stringify([a,b]));};
  const bad=(f,s)=>{checks++;try{f()}catch(e){if(String(e).includes(s))return;throw e}throw Error("expected "+s)};
  const p={name:"FileSession",actor_kind:"actor",initial:"Unopened",states:["Unopened","Opened","Closed"],terminal_states:["Closed"],transitions:[
    {from:"Unopened",message:"OpenFile",kind:"call",reply:"OpenResult",to:"Opened"},
    {from:"Opened",message:"ReadFile",kind:"call",reply:"ReadResult",to:"Opened"},
    {from:"Opened",message:"CloseFile",kind:"call",reply:"CloseResult",to:"Closed"}]};
  const header={sends:p.transitions.map(t=>t.message),receives:p.transitions.map(t=>t.reply)};
  const c=elaborate(p,header,"client"),s=elaborate(p,{sends:header.receives,receives:header.sends},"server");
  eq(dual(c),s);eq(dual(s),c);eq(c.nodes.length,6);eq(c.edges.length,6);
  eq(c.edges.filter(e=>e[0]===c.initial).map(e=>e.slice(1,3)),[["send","OpenFile"]]);
  eq(c.edges.filter(e=>c.terminals.includes(e[0])).length,0);
  eq(elaborate({...p,states:[...p.states].reverse(),transitions:[...p.transitions].reverse()},{sends:[...header.sends].reverse(),receives:[...header.receives].reverse()},"client"),c);
  eq(Object.isFrozen(c.edges)&&c.edges.every(Object.isFrozen),true);
  bad(()=>elaborate(p,header,undefined),"role");
  bad(()=>elaborate(p,header,"server"),"inventory");
  bad(()=>elaborate(p,{...header,sends:["OpenFile"]},"client"),"inventory");
  bad(()=>elaborate(p,{...header,sends:[...header.sends,"Extra"]},"client"),"inventory");
  bad(()=>elaborate(p,{...header,sends:["OpenFile","OpenFile"]},"client"),"inventory");
  bad(()=>elaborate(p,{...header,sends:Array(3)},"client"),"inventory");
  bad(()=>elaborate(p,{...header,receives:["bad!"]},"client"),"inventory");
  bad(()=>elaborate({...p,transitions:[{from:"Unopened",to:"Opened",message:"OpenFile",kind:"stream",item:"OpenResult"},...p.transitions.slice(1)]},header,"client"),"unary");
  bad(()=>elaborate({...p,transitions:[...p.transitions,{from:"Opened",to:"Closed",message:"OpenFile",reply:"Wrong",kind:"call"}]},header,"client"),"inconsistent");
  // Exhaust forward DAGs plus independent self-loop inclusion at each nonterminal.
  for(let mask=1;mask<64;mask++){
    const states=["A","B","C","D"],ts=[];let bit=0;
    for(let i=0;i<4;i++)for(let j=i+1;j<4;j++,bit++)if(mask&(1<<bit))ts.push({from:states[i],to:states[j],message:"M"+i+j,reply:"R"+i+j,kind:"call"});
    const reach=new Set(["A"]),end=new Set(["D"]);
    for(const t of ts)if(reach.has(t.from))reach.add(t.to);
    for(const t of [...ts].reverse())if(end.has(t.to))end.add(t.from);
    if(reach.size!==4||end.size!==4)continue;
    for(let loops=0;loops<8;loops++){
      graphs++;
      const rules=[...ts];for(let i=0;i<3;i++)if(loops&(1<<i))rules.push({from:states[i],to:states[i],message:"L"+i,reply:"LR"+i,kind:"call"});
      const q={name:"Graph",actor_kind:"actor",initial:"A",states,terminal_states:["D"],transitions:rules};
      const h={sends:rules.map(t=>t.message),receives:rules.map(t=>t.reply)};
      const g=elaborate(q,h,"client"),d=elaborate(q,{sends:h.receives,receives:h.sends},"server");
      eq(dual(g),d);eq(dual(d),g);eq(g.edges.length,2*rules.length);
      for(const t of rules){
        const a=g.edges.filter(e=>e[0]===JSON.stringify(["state",t.from])&&e[2]===t.message);
        eq(a.length,1);eq(a[0][1],"send");
        eq(g.edges.filter(e=>e[0]===a[0][3]),[[a[0][3],"receive",t.reply,JSON.stringify(["state",t.to])]]);
      }
    }
  }
  eq(graphs,80);return {checks,graphs};
}

test("finite unary graphs and dual roles, including productive self-loops",()=>{ const r=exercise(elaborateUnary,dualGraph); assert.equal(r.graphs,80); assert.ok(r.checks>1000); console.log(JSON.stringify(r)); });
test("base validator still rejects unreachable states",()=>assert.throws(()=>elaborateUnary({name:"P",actor_kind:"actor",initial:"A",states:["A","B","C"],terminal_states:["B"],transitions:[{from:"A",to:"B",message:"M",reply:"R",kind:"call"}]},{sends:["M"],receives:["R"]},"client"),/unreachable/));

// Two or three unary sessions share a bounded request FIFO. This is a finite abstract
// product, not a mailbox implementation or a progress theorem. Read self-loops
// deliberately collapse repeat counts; each session may have one pending call.
function checkSharedMailbox(capacity, mutant = "", count = 2) {
  if (![2,3].includes(count) || !Number.isInteger(capacity) || capacity<1 || capacity>count) throw Error("unsupported model bounds");
  const initial = {sessions:Array.from({length:count},()=>0).map(()=>({client:0,server:0,phase:"ready",target:null})), fifo:[]};
  const legal = (q,t) => (q===0&&t===1)||(q===1&&(t===1||t===2));
  const key = JSON.stringify;
  const clone = x => JSON.parse(key(x));
  function invariant(s) {
    if(s.fifo.length>capacity || new Set(s.fifo).size!==s.fifo.length ||
       s.fifo.some(i=>!Number.isInteger(i)||i<0||i>=count)) return "FIFO capacity or ownership";
    for(let i=0;i<count;i++){
      const p=s.sessions[i];
      if(![0,1,2].includes(p.client)||![0,1,2].includes(p.server)) return "state domain";
      if((p.phase==="admitted")!==s.fifo.includes(i)) return "pending/FIFO correspondence";
      if(p.phase==="admitted" && (p.client!==p.server||!legal(p.client,p.target))) return "admission does not advance";
      if(p.phase==="committed" && (p.server!==p.target||!legal(p.client,p.server))) return "commit awaits matching reply";
      if(["ready","done"].includes(p.phase) && (p.client!==p.server||p.target!==null)) return "settled endpoints agree";
      if(p.phase==="done"&&p.client!==2) return "terminal-only completion";
      if(p.phase==="aborted"&&p.target!==null) return "abort settles pending obligation";
      if(!["ready","admitted","committed","done","aborted"].includes(p.phase)) return "phase domain";
    }
    return null;
  }
  function successors(s) {
    const out=[];
    function add(i,op,change){const t=clone(s);change(t,t.sessions[i]);out.push({i,op,t});}
    for(let i=0;i<count;i++){
      const p=s.sessions[i];
      if(p.phase==="ready"){
        for(let dst=1;dst<=2;dst++)if(legal(p.client,dst)){
          if(s.fifo.length<capacity)add(i,"admit",(t,x)=>{
            x.phase="admitted";x.target=dst;t.fifo.push(i);
            if(mutant==="reorder_fifo")t.fifo.reverse();
            if(mutant==="advance_on_admit")x.client=dst;
          });
          else add(i,"reject_full",(_,x)=>{if(mutant==="consume_on_full"){x.phase="admitted";x.target=dst;}});
        }
        if(p.client===2)add(i,"finish",(_,x)=>{x.phase="done";});
      }
      if(p.phase==="admitted"&&(s.fifo[0]===i||mutant==="commit_nonhead"))add(i,"commit",(t,x)=>{
        t.fifo=t.fifo.filter(j=>j!==i);x.server=x.target;x.phase="committed";
      });
      if(p.phase==="committed")add(i,"reply",(t,x)=>{
        const other=t.sessions.findIndex((p,j)=>j!==i&&p.phase==="committed");
        if(mutant==="cross_session_reply"&&other>=0){
          x=t.sessions[other];
        }
        x.client=x.server;x.target=null;x.phase="ready";
      });
      if(["ready","admitted","committed"].includes(p.phase))add(i,"abort",(t,x)=>{
        t.fifo=t.fifo.filter(j=>j!==i);x.phase="aborted";x.target=null;
        if(mutant==="abort_reorders_fifo")t.fifo.reverse();
      });
    }
    return out;
  }
  const todo=[{s:initial,trace:[]}],seen=new Set([key(initial)]);
  let edges=0;
  for(let j=0;j<todo.length;j++){
    const {s,trace}=todo[j];
    for(const {i,op,t} of successors(s)){
      edges++;
      const expectedQueue=op==="admit"?[...s.fifo,i]:op==="commit"?s.fifo.slice(1):op==="abort"?s.fifo.filter(j=>j!==i):s.fifo;
      const error=invariant(t) ||
        (s.sessions.some((p,j)=>j!==i&&key(p)!==key(t.sessions[j]))?"cross-session interference":null) ||
        (op==="commit"&&s.fifo[0]!==i?"commit skips FIFO head":null) ||
        (key(expectedQueue)!==key(t.fifo)?"FIFO order changed":null) ||
        (op==="reject_full"&&key(s)!==key(t)?"rejection changes state":null);
      if(error)return {count,capacity,states:seen.size,edges,error,trace:[...trace,[i,op]]};
      if(!seen.has(key(t))){seen.add(key(t));todo.push({s:t,trace:[...trace,[i,op]]});}
    }
  }
  return {count,capacity,states:seen.size,edges,error:null};
}
test("two and three independent unary sessions on shared bounded FIFO",()=>{
  const cases=[2,3].flatMap(count=>Array.from({length:count},(_,i)=>checkSharedMailbox(i+1,"",count)));
  for(const c of cases){assert.equal(c.error,null);assert.ok(c.states>10);assert.ok(c.edges>c.states);}
  const controls=[["advance_on_admit",1],["consume_on_full",1],["cross_session_reply",1],["reorder_fifo",2],["commit_nonhead",2],["abort_reorders_fifo",3]].map(([m,cap])=>({mutant:m,...checkSharedMailbox(cap,m,3)}));
  for(const c of controls)assert.ok(c.error&&c.trace.length,c.mutant+" must fail");
  console.log(JSON.stringify({scope:"finite two/three-session product; no runtime or liveness proof",cases,controls}));
});


// Restricted progress research: a supplied, complete wait graph only.
// This is not an extractor of implicit waits and does not establish fairness,
// external I/O progress, bounded response time, or runtime deadlock freedom.
function checkWaitRank(n, edges, rank) {
  return Array.isArray(rank) && rank.length===n &&
    Array.from(rank).every(x=>Number.isSafeInteger(x)&&x>=0&&x<n) &&
    edges.every(([a,b])=>rank[a]>rank[b]);
}
function inferWaitRank(n, edges) {
  const degree=Array(n).fill(0), predecessors=Array.from({length:n},()=>[]);
  for(const [a,b] of edges){degree[a]++;predecessors[b].push(a);}
  const work=degree.flatMap((d,i)=>d===0?[i]:[]), rank=Array(n).fill(0);
  for(let j=0;j<work.length;j++){
    const b=work[j];
    for(const a of predecessors[b]){
      rank[a]=Math.max(rank[a],rank[b]+1);
      if(--degree[a]===0)work.push(a);
    }
  }
  return work.length===n?rank:null;
}
function exhaustiveWaitRank() {
  const n=4;let graphs=0,acyclic=0,cyclic=0;
  for(let mask=0;mask<2**(n*n);mask++){
    const edges=[], reach=Array.from({length:n},()=>Array(n).fill(false));
    for(let a=0;a<n;a++)for(let b=0;b<n;b++)
      if(mask&(1<<(a*n+b))){edges.push([a,b]);reach[a][b]=true;}
    // Independent transitive closure oracle, including self-loops.
    for(let k=0;k<n;k++)for(let a=0;a<n;a++)for(let b=0;b<n;b++)
      reach[a][b] ||= reach[a][k]&&reach[k][b];
    const cycle=reach.some((row,i)=>row[i]);
    const rank=inferWaitRank(n,edges);
    if((rank===null)!==cycle||(!cycle&&!checkWaitRank(n,edges,rank)))
      throw Error("rank/closure mismatch at graph "+mask);
    graphs++;if(cycle)cyclic++;else acyclic++;
  }
  // Hidden cleanup/backpressure edges must not be discarded: removing one
  // edge may make a cyclic graph appear rankable.
  const complete=[[0,1],[1,2],[2,0]], incomplete=complete.slice(0,2);
  const candidate=inferWaitRank(3,incomplete);
  if(!checkWaitRank(3,incomplete,candidate)||checkWaitRank(3,complete,candidate))
    throw Error("hidden dependency control did not distinguish complete graph");
  if(checkWaitRank(2,[[0,1],[1,0]],[0,0]))throw Error("nonstrict rank accepted");
  return {graphs,acyclic,cyclic,controls:2,scope:"complete finite wait graph only"};
}
test("restricted wait-rank certificate agrees with all four-node graph cycles",()=>{
  const r=exhaustiveWaitRank();
  assert.deepEqual([r.graphs,r.acyclic,r.cyclic,r.controls],[65536,543,64993,2]);
  console.log(JSON.stringify(r));
});


// A versioned complete dependency graph must change atomically with its
// certificate. This checks an abstract CAS boundary, not a lock-free runtime,
// scheduler fairness, hidden dependency extraction, or actual guest behavior.
function exhaustiveWaitUpdate() {
  const n=4, limit=2**(n*n), edgesOf=mask=>Array.from({length:n*n},(_,i)=>i)
    .filter(i=>mask&(1<<i)).map(i=>[Math.floor(i/n),i%n]);
  const valid=Array(limit).fill(false);
  for(let mask=0;mask<limit;mask++){
    const reach=Array.from({length:n},()=>Array(n).fill(false));
    for(const [a,b] of edgesOf(mask))reach[a][b]=true;
    for(let k=0;k<n;k++)for(let a=0;a<n;a++)for(let b=0;b<n;b++)
      reach[a][b] ||= reach[a][k]&&reach[k][b];
    valid[mask]=!reach.some((row,i)=>row[i]);
  }
  const state=(mask,version)=>({mask,version,rank:inferWaitRank(n,edgesOf(mask))});
  function prepare(s, bit){
    const mask=s.mask|(1<<bit);
    return {baseVersion:s.version,baseMask:s.mask,bit,mask,rank:inferWaitRank(n,edgesOf(mask))};
  }
  function commit(s,t) {
    if(s.version===Number.MAX_SAFE_INTEGER||t.baseVersion!==s.version||
       t.baseMask!==s.mask||t.mask!==(s.mask|(1<<t.bit))||
       !checkWaitRank(n,edgesOf(t.mask),t.rank))return s;
    return {mask:t.mask,version:s.version+1,rank:t.rank};
  }
  let inserts=0,accepted=0,rejected=0,stale=0,conflictingPairs=0,replanned=0;
  for(let mask=0;mask<limit;mask++)if(valid[mask]){
    const s=state(mask,7);
    const absent=Array.from({length:n*n},(_,i)=>i).filter(i=>!(mask&(1<<i)));
    const proposals=absent.map(bit=>prepare(s,bit));
    for(const a of proposals){
      const u=commit(s,a);inserts++;
      if(valid[a.mask]){
        if(u===s||u.mask!==a.mask||u.version!==8||!checkWaitRank(n,edgesOf(u.mask),u.rank))
          throw Error("valid insertion rejected");
        accepted++;
        for(const b of proposals)if(b.bit!==a.bit&&valid[b.mask]){
          stale++;
          if(commit(u,b)!==u)throw Error("stale certificate committed");
          const v=commit(u,prepare(u,b.bit));replanned++;
          const merged=a.mask|(1<<b.bit);
          if(valid[merged]){
            if(v===u||v.mask!==merged||v.version!==9||!checkWaitRank(n,edgesOf(v.mask),v.rank))
              throw Error("valid replan rejected");
          }else{
            conflictingPairs++;
            if(v!==u)throw Error("combined cycle committed");
          }
        }
      }else{
        rejected++;
        if(u!==s)throw Error("cyclic insertion mutated graph");
      }
    }
  }
  // A pair of individually legal insertions can close a cycle together.
  const s=state(0,7), a=prepare(s,1), b=prepare(s,4), u=commit(s,a);
  if(valid[u.mask|(1<<b.bit)]||commit(u,b)!==u||commit(u,prepare(u,b.bit))!==u)
    throw Error("cycle-race control");
  // A forged certificate is rejected; exhaustion never wraps the version.
  if(commit(s,{...a,rank:[0,0,0,0]})!==s)throw Error("forged certificate accepted");
  const exhausted=state(0,Number.MAX_SAFE_INTEGER);
  if(commit(exhausted,prepare(exhausted,1))!==exhausted)throw Error("version exhaustion");
  return {inserts,accepted,rejected,stale,conflictingPairs,replanned,controls:3,
    scope:"bounded abstract atomic dependency graph updates"};
}
test("versioned dependency graph admission rejects stale and cycle-closing updates",()=>{
  const r=exhaustiveWaitUpdate();
  assert.equal(r.inserts,r.accepted+r.rejected);
  assert.ok(r.accepted>0&&r.rejected>0&&r.conflictingPairs>0);
  assert.equal(r.stale,r.replanned);
  console.log(JSON.stringify(r));
});
