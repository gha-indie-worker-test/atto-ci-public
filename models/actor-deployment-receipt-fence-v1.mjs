// Finite atomic receipt-cache/watermark reference, not durable recovery or concurrent runtime proof.
function verifyReceiptFence(){
 const actions=[];
 for(let ns=1;ns<=2;ns++)for(let seq=1;seq<=3;seq++)for(const fp of ["A","B"])actions.push({op:"apply",ns,seq,fp});
 actions.push({op:"rotate"},{op:"evict"});
 const mutants=["no_watermark","wrong_namespace","ignore_fingerprint","reuse_namespace"];
 const result={configs:0,states:0,edges:0,accepted:0,replays:0,expired:0,conflicts:0,retiredRejected:0,rotations:0,mutants:{}};
 const key=JSON.stringify;
 for(const cap of [1,2]){
  const init={ns:1,high:0,cache:[],history:[],rotated:false};
  function step(s,a,m){
   const n={...s,cache:s.cache.slice(),history:s.history.slice()};
   if(a.op==="rotate"){
    if(s.ns===2&&m!=="reuse_namespace")return [s,"exhausted"];
    n.ns=s.ns===2?1:2;n.high=0;n.cache=[];n.rotated=true;return [n,"rotated"];
   }
   if(a.op==="evict"){if(!s.cache.length)return [s,"empty"];n.cache.shift();return [n,"evicted"]}
   if(a.ns!==s.ns&&m!=="wrong_namespace")return [s,"retired_or_unknown"];
   const cached=s.cache.find(x=>x.seq===a.seq);
   if(cached)return [s,cached.fp===a.fp||m==="ignore_fingerprint"?"existing":"conflict"];
   if(a.seq<=s.high&&m!=="no_watermark")return [s,"expired"];
   n.high=Math.max(s.high,a.seq);n.cache.push({seq:a.seq,fp:a.fp});
   if(n.cache.length>cap)n.cache.shift();
   n.history.push({ns:s.ns,seq:a.seq,fp:a.fp});
   return [n,"applied"];
  }
  function valid(s,a,n,o){
   if(n.cache.length>cap||n.high<0||n.high>3||n.ns<s.ns||n.ns>2)return false;
   if(n.cache.some(x=>x.seq>n.high)||new Set(n.cache.map(x=>x.seq)).size!==n.cache.length)return false;
   if(n.history.length!==new Set(n.history.map(x=>x.ns+":"+x.seq)).size)return false;
   if(o==="applied")return a.ns===s.ns&&a.seq>s.high&&n.high===a.seq&&n.history.length===s.history.length+1;
   if(o==="existing"||o==="conflict"){const c=s.cache.find(x=>x.seq===a.seq);return a.ns===s.ns&&!!c&&(o==="existing")===(c.fp===a.fp)&&key(s)===key(n)}
   if(o==="rotated")return a.op==="rotate"&&n.ns===s.ns+1&&n.high===0&&n.cache.length===0&&key(n.history)===key(s.history);
   if(o==="evicted")return n.high===s.high&&n.ns===s.ns&&key(n.history)===key(s.history)&&n.cache.length===s.cache.length-1;
   return key(s)===key(n);
  }
  function explore(m){
   const q=[init],seen=new Set([key(init)]);let edges=0,counts={};
   for(let i=0;i<q.length;i++)for(const a of actions){const s=q[i],[n,o]=step(s,a,m);edges++;if(!valid(s,a,n,o))return {violation:a.op+"/"+o,states:seen.size,edges};counts[o]=(counts[o]||0)+1;const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n)}}
   return {violation:null,states:seen.size,edges,counts};
  }
  const r=explore("");if(r.violation||!r.counts.existing||!r.counts.expired||!r.counts.conflict||!r.counts.rotated)throw Error(key(r));
  result.configs++;result.states+=r.states;result.edges+=r.edges;result.accepted+=r.counts.applied;result.replays+=r.counts.existing;result.expired+=r.counts.expired;result.conflicts+=r.counts.conflict;result.retiredRejected+=r.counts.retired_or_unknown;result.rotations+=r.counts.rotated;
  for(const m of mutants){const r=explore(m);if(!r.violation)throw Error("mutant survived "+m);result.mutants[m]=(result.mutants[m]||0)+1}
 }
 return result;
}
console.log(JSON.stringify(verifyReceiptFence(), null, 2));
