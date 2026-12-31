// Bounded abstract placement lifecycle, no production runtime or weak-memory claim.
function check(){
 const assert=(b,m)=>{if(!b)throw Error(m)};
 // Two contexts, two worker slots, nonwrapping bounded lease sequences.
 // Worker inventory fixed within a generation; remove/readd is represented by loss and generation advance.
 function run(cap,strict,mutant=""){
  const initial={phase:0,g:[0,0],healthy:[true,true],active:[null,null],last:[null,null],seq:[0,0],moves:[0,0]};
  const seen=new Set(), q=[initial];let edges=0,migrations=0,retirements=0,stale=0;
  const key=s=>JSON.stringify(s);
  const copy=s=>JSON.parse(key(s));
  const same=(a,b)=>a&&b&&a.w===b.w&&a.g===b.g&&a.n===b.n;
  const offer=s=>{const k=key(s);if(!seen.has(k)){seen.add(k);q.push(s)}};
  seen.add(key(initial));
  for(let i=0;i<q.length;i++){
   const s=q[i], count=s.active.filter(Boolean).length;
   assert(count<=cap,"cap");
   assert(s.phase!==2||count===0,"premature retirement");
   for(let c=0;c<2;c++)if(s.active[c]){
    const a=s.active[c];assert(a.g===s.g[a.w],"generation");
    assert(strict===null||a.w===strict,"strict pin");
    assert(s.last[c]===a.w,"snapshot last");
   }
   if(s.active[0]&&s.active[1])assert(s.active[0].w!==s.active[1].w,"worker overlap");
   const next=(t)=>{edges++;offer(t)};
   if(s.phase===0){const t=copy(s);t.phase=1;next(t)}
   if(s.phase===1&&(count===0||mutant==="retire")){const t=copy(s);t.phase=2;retirements++;next(t)}
   if(s.phase===2)continue;
   for(let w=0;w<2;w++){
    if(s.healthy[w]){const t=copy(s);t.healthy[w]=false;next(t)}
    else if(s.g[w]<1&&!s.active.some(a=>a&&a.w===w)){const t=copy(s);t.g[w]++;t.healthy[w]=true;next(t)}
   }
   for(let c=0;c<2;c++){
    for(let w=0;w<2;w++)if(s.phase===0&&!s.active[c]&&count<cap&&s.healthy[w]&&!s.active.some(a=>a&&a.w===w)&&s.seq[c]<2&&(strict===null||strict===w||mutant==="pin")){
     const t=copy(s);t.seq[c]++;t.active[c]={w,g:s.g[w],n:t.seq[c]};
     if(t.last[c]!==null&&t.last[c]!==w){t.moves[c]++;migrations++}
     t.last[c]=w;next(t);
    }
    for(let w=0;w<2;w++)for(let g=0;g<2;g++)for(let n=1;n<=2;n++){
     const token={w,g,n};const valid=!!same(s.active[c],token);
     const allowed=valid||(mutant==="release"&&s.active[c]&&s.active[c].w===w);
     if(!valid)stale++;
     assert(!allowed||valid,"stale release");
     if(allowed){const t=copy(s);t.active[c]=null;next(t)}
    }
   }
  }
  return {states:seen.size,edges,migrations,retirements,stale};
 }
 const results=[run(1,null),run(2,null),run(1,0)];
 const mutants={};for(const m of ["retire","pin","release"]){try{run(1,m==="pin"?0:null,m);mutants[m]=false}catch(e){mutants[m]=e.message}assert(mutants[m],"mutant survived")}
 return {results,mutants};
}
console.log(JSON.stringify(check()));
