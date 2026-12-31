// Standalone sequentially consistent abstract model; not an implementation or weak-memory proof.
// Run: node formal/left_right_snapshot_model.mjs
// Single writer, fixed reader slots, non-reused monotonic even/odd tickets, no nested guards.
// Readers announce before loading published side; writer publishes then captures each slot and
// waits for the observed odd ticket to change before replaying. No busy-loop states modeled.
// Bounded progress only: readers eventually release; writer scheduling/fairness not proved.
function explore(readers, reads, publications, mutant = "none") {
  const start = { a:0, pub:0, v:[0,0], w:0, i:0, ticket:-1, r:Array.from({length:readers},()=>({n:0,p:0,s:-1,v:-1})) };
  const nodes = [{s:start, parent:-1, op:"initial"}], seen = new Set([JSON.stringify(start)]);
  let transitions=0, terminals=0;
  const stamp = r => 2*r.n + (r.p===2 || (r.p===1 && mutant!=="late_announce") ? 1 : 0);
  const copy = s => JSON.parse(JSON.stringify(s));
  function violation(s) {
    if(s.v[s.a]!==s.pub) return "published replica/version mismatch";
    for(const r of s.r) if(r.p===2 && (s.v[r.s]!==r.v || r.v>s.pub)) return "live snapshot changed or unpublished data observed";
    if(s.w===0 && s.v[0]!==s.v[1]) return "replicas differ at quiescence";
    return null;
  }
  for(let at=0;at<nodes.length;at++){
    const s=nodes[at].s, next=[];
    const add=(op,fn)=>{const t=copy(s);fn(t);next.push([op,t]);};
    for(let j=0;j<readers;j++){
      const r=s.r[j];
      if(r.p===0 && r.n<reads) add("r"+j+" begin",t=>{t.r[j].p=1;if(mutant==="late_announce") t.r[j].s=t.a;});
      if(r.p===1) add("r"+j+" snapshot",t=>{const q=t.r[j];q.p=2;if(mutant!=="late_announce")q.s=t.a;q.v=t.v[q.s];});
      if(r.p===2) add("r"+j+" release",t=>{t.r[j]={n:r.n+1,p:0,s:-1,v:-1};});
    }
    if(s.w===0 && s.pub<publications) add("writer prepare",t=>{t.v[1-t.a]=t.pub+1;t.w=1;});
    if(s.w===1) add("writer publish",t=>{t.a=1-t.a;t.pub++;t.w=2;t.i=0;t.ticket=-1;});
    if(s.w===2){
      if(mutant==="skip_drain" || s.i===readers) add("writer replay",t=>{t.v[1-t.a]=t.pub;t.w=0;t.i=0;t.ticket=-1;});
      else if(s.ticket===-1) add("writer observe r"+s.i,t=>{t.ticket=stamp(t.r[t.i]);});
      else if(s.ticket%2===0 || stamp(s.r[s.i])!==s.ticket) add("writer drain r"+s.i,t=>{t.i++;t.ticket=-1;});
    }
    if(!next.length){if(s.pub!==publications || s.w!==0 || s.r.some(r=>r.n!==reads || r.p!==0))throw Error("unexpected terminal");terminals++;}
    for(const [op,t] of next){
      transitions++;
      const problem=violation(t);
      if(problem){const trace=[op];for(let k=at;k>=0;k=nodes[k].parent)trace.push(nodes[k].op);return {readers,reads,publications,mutant,states:nodes.length,transitions,problem,trace:trace.reverse()};}
      const key=JSON.stringify(t);
      if(!seen.has(key)){seen.add(key);nodes.push({s:t,parent:at,op});if(nodes.length>300000)throw Error("state bound exceeded");}
    }
  }
  return {readers,reads,publications,mutant,states:nodes.length,transitions,terminals};
}
function main(){
 const results=[[1,2,2],[2,2,2],[3,2,2],[4,1,2]].map(a=>explore(...a));
 for(const r of results)if(r.problem || !r.terminals)throw Error(JSON.stringify(r));
 for(const m of ["skip_drain","late_announce"]){const r=explore(2,2,2,m);if(!r.problem)throw Error("negative control survived: "+m);results.push(r);}
 return results;
}
console.log(JSON.stringify(main(), null, 2));
