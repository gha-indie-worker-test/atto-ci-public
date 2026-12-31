// Exhaustive SC interleaving model. Atomic allocation, fence, restart and CAS.
// Two settlers snapshot a live ticket, then try a delayed settlement.
// Finite bounds: one reusable physical slot, three ticket IDs, two generations.
// Ghost history is verification-only, not runtime storage.
function explore(mutant = "none") {
  const initial = {g:1,hi:1,live:1,fenced:false,settled:0,w:[null,null],done:[false,false]};
  const key = s => JSON.stringify(s);
  const q = [{s:initial,trace:[]}], seen = new Set([key(initial)]);
  let edges=0, successes=0, staleDenials=0;
  const clone = s => JSON.parse(JSON.stringify(s));
  for(let at=0;at<q.length;at++) {
    const {s,trace}=q[at];
    const moves=[];
    const step=(label,edit)=>{const n=clone(s);const fault=edit(n);moves.push({n,label,fault});};
    if(!s.fenced && s.live===0 && s.hi<3)
      step("allocate",n=>{n.live=++n.hi;});
    if(mutant==="post-fence-allocate" && s.fenced && s.live===0 && s.hi<3)
      step("allocate while fenced",n=>{n.live=++n.hi;return "post-fence admission";});
    if(!s.fenced)step("fence",n=>{n.fenced=true;});
    if(s.fenced && s.live===0 && s.g<2)
      step("restart",n=>{n.g++;n.fenced=false;});
    for(let i=0;i<2;i++) {
      if(s.done[i])continue;
      if(s.w[i]===null && s.live!==0)
        step("snapshot "+i,n=>{n.w[i]={id:n.live,g:n.g};});
      if(s.w[i]!==null)step("commit "+i,n=>{
        const t=n.w[i], matches=n.live===t.id && n.g===t.g;
        const accepts=mutant==="live-only"?n.live!==0:mutant==="split-check"?true:matches;
        n.done[i]=true;
        if(!accepts){if(!matches)staleDenials++;return;}
        if(!matches)return "stale or duplicate settlement";
        const bit=1<<t.id;
        if(n.settled&bit)return "double settlement";
        n.settled|=bit;n.live=0;successes++;
      });
    }
    for(const {n,label,fault} of moves) {
      edges++;
      if(fault)return {mutant,violation:fault,witness:[...trace,label],states:seen.size,edges};
      // Every issued ID is either still live or has settled exactly once.
      for(let id=1;id<=n.hi;id++){
        if(Number(n.live===id)+Number(Boolean(n.settled&(1<<id)))!==1)
          return {mutant,violation:"ticket conservation",witness:[...trace,label],states:seen.size,edges};
      }
      if(n.live>n.hi||n.hi<s.hi||n.g<s.g)
        return {mutant,violation:"identity monotonicity",witness:[...trace,label],states:seen.size,edges};
      const k=key(n);
      if(!seen.has(k)){seen.add(k);q.push({s:n,trace:[...trace,label]});}
    }
  }
  return {mutant,states:seen.size,edges,successes,staleDenials,violation:null};
}
const good=explore();
if(good.violation||!good.successes||!good.staleDenials)throw Error("positive model failed or vacuous");
console.log(JSON.stringify(good));
for(const [mutant,expected] of [
  ["live-only","stale or duplicate settlement"],
  ["split-check","stale or duplicate settlement"],
  ["post-fence-allocate","post-fence admission"]
]){
  const result=explore(mutant);
  if(result.violation!==expected)throw Error("mutation not detected: "+mutant);
  console.log(JSON.stringify(result));
}
