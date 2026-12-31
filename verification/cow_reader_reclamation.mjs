// Two readers, three distinct root generations, no address reuse or weak-memory proof.
// Validation plus pin is atomic relative to root publication/reclamation. Pending loads never dereference.
function explore(mutant="none") {
  // reader encoding: 0=idle, 1..3=loaded generation, 4..6=pinned generation.
  const q=[{s:[0,0,0,0],trace:[]}], seen=new Set(["0,0,0,0"]), cover=new Set();
  let edges=0,bad=null;
  function add(s,trace,action) {
    edges++;
    const [root,freed,...readers]=s;
    const error=(freed&(1<<root))?"freed published root":readers.some(r=>r>=4&&(freed&(1<<(r-4))))?"pinned reclaimed page":null;
    if(error){bad={error,trace:[...trace,action]};return;}
    const key=s.join(",");
    if(!seen.has(key)){seen.add(key);q.push({s,trace:[...trace,action]});}
  }
  for(let i=0;i<q.length&&!bad;i++){
    const {s,trace}=q[i], [root,freed,...readers]=s;
    if(root<2){cover.add("publish");add([root+1,freed,...readers],trace,"publish new durable root");}
    for(let page=0;page<=root&&!bad;page++){
      if(freed&(1<<page))continue;
      if(page===root&&mutant!=="early_free")continue;
      const active=readers.includes(page+4);
      if(active&&mutant!=="ignore_pin"){cover.add("blocked_reclaim");continue;}
      cover.add("reclaim");add([root,freed|(1<<page),...readers],trace,`reclaim ${page}`);
    }
    for(let reader=0;reader<2&&!bad;reader++){
      const r=readers[reader];
      function set(v,action){const next=s.slice();next[reader+2]=v;add(next,trace,`${reader}: ${action}`);}
      if(!r)set(root+1,"load root");
      else if(r<4){
        if(r-1===root||mutant==="skip_revalidate"){cover.add("pin");set(r+3,"validate and pin");}
        else{cover.add("retry");set(0,"changed root; retry");}
      }else{
        cover.add("read");set(r,"read pinned page");
        cover.add("release");set(0,"release");
      }
    }
  }
  return {states:seen.size,edges,coverage:[...cover].sort(),bad};
}
function verify(){
  const baseline=explore();
  if(baseline.bad)throw Error("baseline violation");
  for(const c of ["publish","blocked_reclaim","reclaim","pin","retry","read","release"])if(!baseline.coverage.includes(c))throw Error("missing "+c);
  const mutants={};
  for(const [m,error] of Object.entries({early_free:"freed published root",ignore_pin:"pinned reclaimed page",skip_revalidate:"pinned reclaimed page"})){
    const r=explore(m);if(r.bad?.error!==error)throw Error("undetected "+m);
    mutants[m]=r.bad;
  }
  return {baseline,mutants};
}
console.log(JSON.stringify(verify(),null,2));
