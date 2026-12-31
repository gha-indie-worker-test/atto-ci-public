// Bounded host-side abstract index model. Closed unit facts and exact-name linking only.
function verifyIncrementalIndex(){
  const need=(p,m)=>{if(!p)throw Error(m)};
  // Each unit's parsed fact set depends on its own content plus compiler/schema
  // profile. The index only models closed-unit local facts and link resolution
  // by exact exported identity. No claims about arbitrary imported semantics.
  const units=["A","B","C"];
  const variants=[null,{exports:["x"],refs:[]},{exports:["y"],refs:[]},{exports:["x"],refs:["x"]},{exports:[],refs:["y"]}];
  const snapshots=[];
  for(let a=0;a<variants.length;a++)for(let b=0;b<variants.length;b++)for(let c=0;c<variants.length;c++)snapshots.push([a,b,c]);
  function compile(unit,version,profile){
    const v=variants[version];
    if(v===null)return null;
    return {unit,version,profile,decls:v.exports.map(x=>unit+"::"+x),refs:v.refs.map(x=>profile===0?x:x+"@2")};
  }
  function buildIndex(cache){
    const entries=[...cache.values()].sort((a,b)=>a.unit.localeCompare(b.unit));
    const names=new Map();
    for(const e of entries)for(const d of e.decls){const key=d.split("::")[1]+(e.profile===0?"":"@2");if(!names.has(key))names.set(key,[]);names.get(key).push(d);}
    const edges=[],unresolved=[];
    for(const e of entries)for(const r of e.refs){
      const candidates=names.get(r)??[];
      if(candidates.length===1)edges.push([e.unit,candidates[0]]);
      else unresolved.push([e.unit,r,candidates.length]);
    }
    return JSON.stringify({entries,edges,unresolved});
  }
  // Separate clean reconstruction uses a flat declaration table and direct scans.
  function clean(snapshot,profile){
    const entries=units.flatMap((u,i)=>snapshot[i]?[compile(u,snapshot[i],profile)]:[]);
    const all=entries.flatMap(e=>e.decls.map(d=>[d,d.split("::")[1]+(profile===0?"":"@2")]));
    const edges=[],unresolved=[];
    for(const e of entries)for(const r of e.refs){const hits=all.filter(x=>x[1]===r);if(hits.length===1)edges.push([e.unit,hits[0][0]]);else unresolved.push([e.unit,r,hits.length]);}
    return JSON.stringify({entries,edges,unresolved});
  }
  function seed(snapshot,profile){
    return new Map(units.flatMap((u,i)=>snapshot[i]?[[u,compile(u,snapshot[i],profile)]]:[]));
  }
  function update(previous,snapshot,profile,mutant="none"){
    const next=new Map(previous);
    for(let i=0;i<units.length;i++){
      const u=units[i],v=snapshot[i],old=next.get(u);
      if(v===0){if(mutant!=="retain-deleted")next.delete(u);continue;}
      if(old&&old.version===v&&(old.profile===profile||mutant==="ignore-profile"))continue;
      next.set(u,compile(u,v,profile));
    }
    return next;
  }
  let cases=0,deleted=0,profile=0,staleEdges=0,reused=0;
  for(const old of snapshots)for(const next of snapshots)for(let p=0;p<2;p++)for(let q=0;q<2;q++){
    const cache=seed(old,p),oldResult=buildIndex(cache),expected=clean(next,q);
    const actual=update(cache,next,q);
    need(buildIndex(actual)===expected,"incremental versus clean mismatch");
    need(buildIndex(cache)===oldResult,"prior snapshot mutated");
    need(buildIndex(update(actual,next,q))===expected,"idempotence");
    for(let i=0;i<units.length;i++)if(old[i]&&old[i]===next[i]&&p===q){need(actual.get(units[i])===cache.get(units[i]),"unnecessary recompile");reused++;}
    if(buildIndex(update(cache,next,q,"retain-deleted"))!==expected)deleted++;
    if(buildIndex(update(cache,next,q,"ignore-profile"))!==expected)profile++;
    const oldDoc=JSON.parse(oldResult),newDoc=JSON.parse(expected);
    // Negative control: refreshing fact rows while retaining old link results.
    if(JSON.stringify({entries:newDoc.entries,edges:oldDoc.edges,unresolved:oldDoc.unresolved})!==expected)staleEdges++;
    cases++;
  }
  need(deleted>0&&profile>0&&staleEdges>0,"missing negative control");
  return {snapshots:snapshots.length,profileVariants:2,cases,reused,retainDeletedWitnesses:deleted,ignoreProfileWitnesses:profile,staleLinkWitnesses:staleEdges};
}
console.log('INCREMENTAL_INDEX '+JSON.stringify(verifyIncrementalIndex()));
