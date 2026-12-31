// Abstract release/acquire publication litmus with two readers and slot reuse.
// Visibility propagation is nondeterministic; a matching acquire imports the
// payload captured by its release publication. Not a C++/Rust/ARM memory model,
// compiler refinement, or proof of non-atomic data-race freedom.
function explore(mutant="none") {
  const initial={seq:0,stored:0,phase:"free",published:0,release:0,owner:-1,
    visible:[0,0],snap:[0,0],claimed:[0,0],read:[false,false]};
  const q=[{state:initial,parent:-1,step:"init"}];
  const key=s=>JSON.stringify(s),seen=new Set([key(initial)]);
  let edges=0,reads=0,reuses=0,denials=0;
  function trace(at,label){const out=[label];while(at>0){out.push(q[at].step);at=q[at].parent;}return out.reverse();}
  for(let at=0;at<q.length;at++){
    const s=q[at].state,moves=[];
    function add(label,fn){const n=JSON.parse(JSON.stringify(s));const fault=fn(n);moves.push({n,label,fault});}
    if(s.phase==="free"&&s.seq<2)
      add("write payload",n=>{n.seq++;n.stored=n.seq;n.phase="written";if(n.seq===2)reuses++;});
    if(s.phase==="written")add("publish",n=>{n.phase="ready";n.published=n.seq;n.release=mutant==="relaxed-publish"?0:n.stored;});
    for(let i=0;i<2;i++){
      if(s.visible[i]<s.stored)add("propagate "+i,n=>{n.visible[i]=n.stored;});
      if(s.snap[i]===0&&s.published!==0&&s.phase==="ready")
        add("observe "+i,n=>{n.snap[i]=n.published;});
      if(s.snap[i]!==0&&s.claimed[i]===0&&!s.read[i]){
        add("claim "+i,n=>{
          const matches=n.phase==="ready"&&n.published===n.snap[i];
          const allowed=n.phase==="ready"&&(mutant==="no-token-guard"||matches);
          if(!allowed){n.snap[i]=0;denials++;return;}
          if(!matches)return "stale observation claimed replacement";
          n.phase="claimed";n.owner=i;n.claimed[i]=n.snap[i];
          if(mutant!=="relaxed-claim"&&n.release===n.claimed[i])
            n.visible[i]=Math.max(n.visible[i],n.release);
        });
      }
      if(s.claimed[i]!==0&&!s.read[i])
        add("consume "+i,n=>{
          if(n.visible[i]!==n.claimed[i]||n.stored!==n.claimed[i])
            return "payload does not match claimed publication";
          n.read[i]=true;reads++;
        });
      if(s.phase==="claimed"&&s.owner===i&&(s.read[i]||mutant==="early-reuse"))
        add("release slot "+i,n=>{
          if(!n.read[i])return "slot released before consumption";
          n.phase="free";n.owner=-1;n.published=0;n.release=0;
          n.claimed[i]=0;n.snap[i]=0;n.read[i]=false;
        });
    }
    for(const {n,label,fault} of moves){
      edges++;
      if(fault)return {mutant,states:seen.size,edges,violation:fault,witness:trace(at,label)};
      const k=key(n);if(!seen.has(k)){seen.add(k);q.push({state:n,parent:at,step:label});}
    }
  }
  return {mutant,states:seen.size,edges,reads,reuses,denials,violation:null};
}
const good=explore();
if(good.violation||!good.reads||!good.reuses||!good.denials)throw Error("positive model failed or vacuous");
console.log(JSON.stringify(good));
for(const [mutant,expected] of [
  ["relaxed-publish","payload does not match claimed publication"],
  ["relaxed-claim","payload does not match claimed publication"],
  ["no-token-guard","stale observation claimed replacement"],
  ["early-reuse","slot released before consumption"]
]){
  const r=explore(mutant);
  if(r.violation!==expected)throw Error("mutation not detected: "+mutant);
  console.log(JSON.stringify(r));
}
