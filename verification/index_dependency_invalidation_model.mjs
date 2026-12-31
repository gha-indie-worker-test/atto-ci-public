// Bounded dependency invalidation: union of old and new dependency graphs.
// An edge u->v means cached facts of u may depend on v. Seeds include
// changed units, deleted units, and owners of changed dependency edges.
// This models invalidation scheduling, not actual compiler/cache refinement.
function verifyInvalidation(){
  const n=3, all=7;
  const edges=[];
  for(let u=0;u<n;u++)for(let v=0;v<n;v++)if(u!==v)edges.push([u,v]);
  const bit=(i)=>1<<i;
  const need=(p,m)=>{if(!p)throw Error(m)};
  function step(graph,dirty){
    let next=dirty;
    for(let k=0;k<edges.length;k++)if(graph&bit(k)){
      const [u,v]=edges[k];if(dirty&bit(v))next|=bit(u);
    }
    return next;
  }
  function closure(graph,seeds){
    let current=seeds;
    for(let i=0;i<n;i++){
      const next=step(graph,current);
      if(next===current)return current;
      current=next;
    }
    need(step(graph,current)===current,"fixed point bound");
    return current;
  }
  // Independent oracle: enumerate every simple dependency path from
  // each owner to a seed; revisit-free paths suffice even with cycles.
  function reachable(graph,seeds,owner,visited=0){
    if(seeds&bit(owner))return true;
    if(visited&bit(owner))return false;
    for(let k=0;k<edges.length;k++)if((graph&bit(k))&&edges[k][0]===owner)
      if(reachable(graph,seeds,edges[k][1],visited|bit(owner)))return true;
    return false;
  }
  function oracle(graph,seeds){
    let result=0;
    for(let u=0;u<n;u++)if(reachable(graph,seeds,u))result|=bit(u);
    return result;
  }
  let cases=0,oldOnly=0,newOnly=0,oneStep=0,edgeOwnerOmitted=0,minimality=0;
  for(let old=0;old<64;old++)for(let next=0;next<64;next++)for(let changed=0;changed<=all;changed++){
    let seeds=changed;
    for(let k=0;k<edges.length;k++)if((old^next)&bit(k))seeds|=bit(edges[k][0]);
    const graph=old|next,dirty=closure(graph,seeds);
    need(dirty===oracle(graph,seeds),"path equivalence");
    need((dirty&seeds)===seeds,"seed preservation");
    need(closure(graph,dirty)===dirty,"idempotence");
    for(let candidate=0;candidate<=all;candidate++){
      if((candidate&seeds)===seeds&&step(graph,candidate)===candidate){
        need((candidate&dirty)===dirty,"not least closed superset");
        minimality++;
      }
    }
    if(closure(old,seeds)!==dirty)oldOnly++;
    if(closure(next,seeds)!==dirty)newOnly++;
    if(step(graph,seeds)!==dirty)oneStep++;
    if(closure(graph,changed)!==dirty)edgeOwnerOmitted++;
    cases++;
  }
  // With all changed edge owners seeded, either single graph can be
  // sufficient: any union-only edge originates at an already dirty owner.
  // Verify the stronger theorem, do not invent mutant witnesses.
  need(oldOnly===0&&newOnly===0,"edge-owner seeded graph equivalence");
  need(oneStep>0&&edgeOwnerOmitted>0,"negative controls not exercised");
  return {cases,minimality,oldOnly,newOnly,oneStep,edgeOwnerOmitted};
}
console.log("DEPENDENCY_INVALIDATION "+JSON.stringify(verifyInvalidation()));
