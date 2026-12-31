// Finite model of topology edits, insertion, deletion and body changes.
// Stable declaration IDs; complete explicit dependency rows; no dynamic resolution,
// artifact equivalence, persistent cache or backend implementation claimed.
function topologyOracle(){
  const n=3,full=(1<<n)-1;
  const pairs=[];for(let u=0;u<n;u++)for(let v=0;v<n;v++)if(u!==v)pairs.push([u,v]);
  const graphs=[];
  for(let live=0;live<=full;live++)for(let bits=0;bits<(1<<pairs.length);bits++){
    const rows=Array(n).fill(0);let valid=true;
    for(let k=0;k<pairs.length;k++)if(bits&(1<<k)){
      const [u,v]=pairs[k];if(!(live&(1<<u))||!(live&(1<<v))){valid=false;break;}rows[u]|=1<<v;
    }
    if(valid)graphs.push({live,rows});
  }
  const check=(ok,msg)=>{if(!ok)throw Error(msg)};
  let transitions=0,cases=0,assertions=0,missedTopology=0,missedTransitive=0;
  function propagate(rows,seeds,once=false){
    let result=seeds;
    do{const old=result;for(let i=0;i<n;i++)if(rows[i]&old)result|=1<<i;if(once||old===result)return result;}while(true);
  }
  function reaches(rows,start,seeds){
    const queue=[start];let seen=0;
    while(queue.length){const x=queue.pop();if(seen&(1<<x))continue;seen|=1<<x;if(seeds&(1<<x))return true;for(let j=0;j<n;j++)if(rows[x]&(1<<j))queue.push(j);}
    return false;
  }
  for(const before of graphs)for(const after of graphs){
    transitions++;
    const common=before.live&after.live,changed=before.live^after.live;
    let topology=changed;
    for(let i=0;i<n;i++)if(before.rows[i]!==after.rows[i])topology|=1<<i;
    const union=before.rows.map((r,i)=>r|after.rows[i]);
    for(let bodies=0;bodies<=full;bodies++){
      if(bodies&~common)continue;
      const seeds=topology|bodies;
      const affected=propagate(union,seeds)&after.live;
      let expected=0;
      for(let i=0;i<n;i++)if((after.live&(1<<i))&&(reaches(before.rows,i,seeds)||reaches(after.rows,i,seeds)))expected|=1<<i;
      check(affected===expected,"union closure differs from separate graph reachability");assertions++;
      check((affected&(seeds&after.live))===(seeds&after.live),"changed live node retained");assertions++;
      check(!(affected&~after.live),"removed node rebuilt");assertions++;
      check(((after.live&~affected)&~common)===0,"new node reused");assertions++;
      for(let i=0;i<n;i++)if((after.live&~affected)&(1<<i)){
        check(before.rows[i]===after.rows[i]&&!(bodies&(1<<i))&&!(union[i]&propagate(union,seeds)),"reused node has changed dependency");assertions++;
      }
      if((propagate(union,changed|bodies)&after.live)!==expected)missedTopology++;
      if((propagate(union,seeds,true)&after.live)!==expected)missedTransitive++;
      cases++;
    }
  }
  check(missedTopology>0&&missedTransitive>0,"mutation controls not discriminating");
  return {graphs:graphs.length,transitions,cases,assertions,missedTopology,missedTransitive};
}
console.log(JSON.stringify(topologyOracle()));
