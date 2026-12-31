// Exhaust every ordered four-vertex DAG and its possible prewarmed suffix sets.
// Independent path enumeration versus a memoized height and prefix guard.
const n = 4, edges = [];
for (let i=0;i<n;i++) for(let j=i+1;j<n;j++) edges.push([i,j]);
let cases=0, allowed=0, denied=0, warmOnlyMutants=0, minMutants=0;
function need(ok,message){if(!ok)throw Error(message);}
for(let graph=0;graph<(1<<edges.length);graph++){
  const children=Array.from({length:n},()=>[]);
  edges.forEach(([i,j],k)=>{if(graph&(1<<k))children[i].push(j);});
  function paths(u){return children[u].length?children[u].flatMap(v=>paths(v).map(p=>[u,...p])):[[u]];}
  const heights=Array(n).fill(1);
  for(let u=n-1;u>=0;u--) heights[u]=1+Math.max(0,...children[u].map(v=>heights[v]));
  for(let u=0;u<n;u++)need(heights[u]===Math.max(...paths(u).map(p=>p.length)),"height mismatch");
  for(let mask=0;mask<(1<<n);mask++)for(let cap=1;cap<=5;cap++)for(let prefix=0;prefix<=5;prefix++)for(let root=0;root<n;root++){
    const oracle=paths(root).every(p=>prefix+p.length<=cap);
    function admit(u,d,mutant=false){
      if(d>=cap)return false;
      if(mask&(1<<u))return d+(mutant?1:heights[u])<=cap;
      return children[u].every(v=>admit(v,d+1,mutant));
    }
    const actual=admit(root,prefix);
    need(actual===oracle,"cache dependent admission");
    cases++; if(actual)allowed++;else denied++;
    if(admit(root,prefix,true)!==oracle)warmOnlyMutants++;
    if(children[root].length&&((prefix+1+Math.min(...children[root].map(v=>heights[v]))<=cap)!==oracle))minMutants++;
  }
}
need(warmOnlyMutants>0&&minMutants>0,"mutations not detected");
console.log('QUERY_DEPTH_MODEL '+JSON.stringify({cases,allowed,denied,warmOnlyMutants,minMutants}));
