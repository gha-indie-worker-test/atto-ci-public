// HOST_ONLY finite serialized revision-fenced batch reference; two fixed receipts, bounded revisions.
function verify(){
 function explore(cap,max,mut="correct"){
  const initial={bytes:[0,0],versions:[0,0],live:[true,true]};
  const q=[{s:initial,t:[]}],seen=new Set([JSON.stringify(initial)]);
  let edges=0,accepted=0,denied=0,stale=0,exhausted=0,retired=0;
  for(let i=0;i<q.length;i++){
   const {s,t}=q[i];
   function push(n,label,bad=false){
    edges++;
    if(bad||n.bytes.reduce((a,b)=>a+b,0)>cap||n.bytes.some((b,j)=>b<0||(!n.live[j]&&b!==0))||n.versions.some((v,j)=>v< s.versions[j]||v>max))return {violation:true,trace:[...t,label],before:s,after:n};
    const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);q.push({s:n,t:[...t,label]});}return null;
   }
   const options=[];for(let j=0;j<2;j++)for(let expected=0;expected<=cap;expected++)for(let replacement=0;replacement<=cap;replacement++)for(let version=0;version<=max;version++)options.push({j,expected,replacement,version});
   const apply=batch=>{
    const valid=new Set(batch.map(c=>c.j)).size===batch.length&&batch.every(c=>s.live[c.j]&&s.bytes[c.j]===c.expected&&s.versions[c.j]===c.version&&s.versions[c.j]<max)&&s.bytes.reduce((a,b)=>a+b,0)+batch.reduce((a,c)=>a+c.replacement-c.expected,0)<=cap;
    const allow=new Set(batch.map(c=>c.j)).size===batch.length&&batch.every(c=>s.live[c.j]&&s.bytes[c.j]===c.expected&&(mut==="ignore-version"||s.versions[c.j]===c.version)&&(mut==="wrap"||s.versions[c.j]<max))&&s.bytes.reduce((a,b)=>a+b,0)+batch.reduce((a,c)=>a+c.replacement-c.expected,0)<=cap;
    if(!allow){denied++;if(batch.some(c=>s.versions[c.j]!==c.version))stale++;if(batch.some(c=>s.versions[c.j]===max))exhausted++;return push(s,"reject "+JSON.stringify(batch),valid);}
    accepted++;const n={bytes:[...s.bytes],versions:[...s.versions],live:[...s.live]};
    for(const c of batch){n.bytes[c.j]=c.replacement;n.versions[c.j]=mut==="skip-noop"&&c.expected===c.replacement?s.versions[c.j]:mut==="wrap"?(s.versions[c.j]+1)%(max+1):s.versions[c.j]+1;}
    return push(n,"accept "+JSON.stringify(batch),!valid||batch.some(c=>n.versions[c.j]!==s.versions[c.j]+1));
   };
   for(const a of options){let r=apply([a]);if(r)return r;for(const b of options.filter(x=>x.j!==a.j&&x.expected===s.bytes[x.j])){r=apply([a,b]);if(r)return r;}}
   for(let j=0;j<2;j++)if(s.live[j]){retired++;const n={bytes:s.bytes.map((b,k)=>j===k?0:b),versions:s.versions,live:s.live.map((b,k)=>j===k?false:b)};const r=push(n,"retire "+j);if(r)return r;}
  }
  return {violation:false,states:seen.size,edges,accepted,denied,stale,exhausted,retired};
 }
 const configs=[];for(let cap=1;cap<=2;cap++)for(let max=1;max<=3;max++)configs.push({cap,max,...explore(cap,max)});
 if(configs.some(x=>x.violation))throw Error("invariant");
 const controls=["ignore-version","skip-noop","wrap"].map(m=>({mutation:m,...explore(1,2,m)}));
 if(controls.some(x=>!x.violation))throw Error("mutation escaped");
 const totals=Object.fromEntries(["states","edges","accepted","denied","stale","exhausted","retired"].map(k=>[k,configs.reduce((a,x)=>a+x[k],0)]));
 return {configurations:configs.length,totals,controls};
}
console.log(JSON.stringify(verify(),null,2));
