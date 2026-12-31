// Finite cross-check of conservative effective arity intervals and same-owner delegation graphs.
// Run with Node; ignores nominal types, argument expressions, effects, inheritance and compiler refinement.
function checkResolution() {
  // bounded model: effective arity interval admission (not type-based overloading)
  const signatures=[];
  for(let required=0;required<=4;required++)for(let total=required;total<=4;total++)signatures.push({required,total});
  const intersects=(a,b)=>Math.max(a.required,b.required)<=Math.min(a.total,b.total);
  function admitted(s,n){return n>=s.required&&n<=s.total;}
  let pairs=0,overlaps=0,disjoint=0;
  for(const a of signatures)for(const b of signatures){
    pairs++;
    const witness=[0,1,2,3,4].find(n=>admitted(a,n)&&admitted(b,n));
    if(intersects(a,b)!==(witness!==undefined))throw Error("arity disagreement");
    if(witness!==undefined)overlaps++;else disjoint++;
  }
  // delegation is a partial function on 4 constructor slots; -1 = terminal.
  const count=4; let graphs=0,acyclic=0,cyclic=0;
  function check(g){
    const color=Array(count).fill(0);
    function visit(i){if(i===-1)return true;if(color[i]===1)return false;if(color[i]===2)return true;color[i]=1;if(!visit(g[i]))return false;color[i]=2;return true;}
    const dfs=g.every((_,i)=>visit(i));
    // independent oracle: follow every path for at most count edges.
    const bounded=g.every((_,i)=>{for(let k=0;k<=count;k++){if(i===-1)return true;i=g[i];}return false;});
    if(dfs!==bounded)throw Error("delegation disagreement");
    graphs++;if(dfs)acyclic++;else cyclic++;
  }
  function enumerate(g){if(g.length===count){check(g);return;}for(let i=-1;i<count;i++)enumerate([...g,i]);}
  enumerate([]);
  if(!overlaps||!disjoint||!cyclic||!acyclic)throw Error("vacuous model");
  return {signatures:signatures.length,pairs,overlaps,disjoint,graphs,acyclic,cyclic};
}
console.log(JSON.stringify(checkResolution(), null, 2));
