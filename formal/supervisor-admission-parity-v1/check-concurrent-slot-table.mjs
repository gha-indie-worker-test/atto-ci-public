// Finite SC model with explicit allocation and settlement linearization points.
// Two physical slots, two allocating workers, two settling workers, <=4 issued IDs,
// two generations. Snapshot and commit are separate steps. The atomic commit
// is an assumption, not an implementation of multiword CAS or hardware ordering.
function explore(mutant="none") {
  const init={g:1,hi:1,fence:false,slots:[1,0],settled:0,a:[null,null],s:[null,null]};
  const key=s=>JSON.stringify(s),copy=s=>JSON.parse(JSON.stringify(s));
  const q=[{s:init,parent:-1,label:"initial"}],seen=new Set([key(init)]);
  let edges=0,admits=0,settles=0,denials=0,restarts=0;
  function witness(at,label){const out=[label];while(at>0){out.push(q[at].label);at=q[at].parent;}return out.reverse();}
  for(let at=0;at<q.length;at++){
    const s=q[at].s,moves=[];
    const step=(label,fn)=>{const n=copy(s);const fault=fn(n);moves.push({n,label,fault});};
    if(!s.fence)step("fence",n=>{n.fence=true;});
    if(s.fence&&s.slots.every(x=>x===0)&&s.g<2)
      step("restart",n=>{n.g++;n.fence=false;restarts++;});
    for(let w=0;w<2;w++){
      if(s.a[w]===null&&!s.fence&&s.hi<4)
        for(let k=0;k<2;k++)if(s.slots[k]===0)
          step("allocate snapshot "+w+"/"+k,n=>{n.a[w]=[k,s.hi,s.g];});
      if(Array.isArray(s.a[w]))step("allocate commit "+w,n=>{
        const [k,h,g]=s.a[w];
        const free=s.slots[k]===0, fresh=s.hi===h, epoch=s.g===g, open=!s.fence;
        const expected=free&&fresh&&epoch&&open&&s.hi<4;
        const accepts=(free||mutant==="overwrite"||mutant==="overwrite-and-stale-high")&&
          (fresh||mutant==="stale-high"||mutant==="overwrite-and-stale-high")&&
          (epoch||mutant==="stale-generation")&&(open||mutant==="no-fence")&&s.hi<4;
        n.a[w]=false;
        if(accepts!==expected)return "allocation disagrees with sequential guard";
        if(accepts){n.hi=h+1;n.slots[k]=h+1;admits++;}else denials++;
      });
      if(s.s[w]===null)
        for(let k=0;k<2;k++)if(s.slots[k]!==0)
          step("settle snapshot "+w+"/"+k,n=>{n.s[w]=[k,s.slots[k],s.g];});
      if(Array.isArray(s.s[w]))step("settle commit "+w,n=>{
        const [k,id,g]=s.s[w],expected=s.slots[k]===id&&s.g===g;
        const accepts=mutant==="occupancy-only"?s.slots[k]!==0:expected;
        n.s[w]=false;
        if(accepts!==expected)return "settlement disagrees with sequential guard";
        if(accepts){n.slots[k]=0;n.settled|=1<<id;settles++;}else denials++;
      });
    }
    for(const {n,label,fault} of moves){
      edges++;
      let problem=fault;
      for(let id=1;id<=n.hi;id++){
        if(n.slots.filter(x=>x===id).length+Number(Boolean(n.settled&(1<<id)))!==1)
          problem=problem||"issued ID conservation";
      }
      if(n.hi<s.hi||n.g<s.g||n.slots.some(x=>x<0||x>n.hi))problem=problem||"identity monotonicity";
      if(problem)return {mutant,states:seen.size,edges,violation:problem,witness:witness(at,label)};
      const k=key(n);if(!seen.has(k)){seen.add(k);q.push({s:n,parent:at,label});}
    }
  }
  return {mutant,states:seen.size,edges,admits,settles,denials,restarts,violation:null};
}
const good=explore();
if(good.violation||!good.admits||!good.settles||!good.denials||!good.restarts)throw Error("positive model failed or vacuous");
console.log(JSON.stringify(good));
// With a globally validated high-water mark, the free-slot check is redundant
// in this bounded atomic model: every intervening allocation changes the mark.
// Do not remove it from a real implementation on the strength of this result.
const redundant=explore("overwrite");
if(redundant.violation||redundant.states!==good.states||redundant.edges!==good.edges)
  throw Error("free guard equivalence changed");
console.log(JSON.stringify(redundant));
for(const mutant of ["overwrite-and-stale-high","stale-high","stale-generation","no-fence","occupancy-only"]){
  const r=explore(mutant);
  if(!r.violation)throw Error("undetected mutant: "+mutant);
  console.log(JSON.stringify(r));
}
