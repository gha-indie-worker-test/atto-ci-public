"use strict";
function verifyComposite(){
  const outcomes=["MATCH","NO_MATCH","INVALID_INPUT","DOMAIN"];
  const leaves=[];
  for(const cost of [0,1,2])for(const outcome of outcomes)leaves.push({cost,outcome});
  const ops=["ALL","ANY","NOT","FIRST"];
  function evaluate(op,items,limit){
    let remaining=limit,visited=0;
    for(const leaf of items){
      visited++;
      if(leaf.cost>remaining){remaining=0;return {kind:"BUDGET",used:limit,visited};}
      remaining-=leaf.cost;
      if(leaf.outcome!=="MATCH"&&leaf.outcome!=="NO_MATCH")return {kind:leaf.outcome,used:limit-remaining,visited};
      if(op==="NOT")return {kind:leaf.outcome==="MATCH"?"NO_MATCH":"MATCH",used:limit-remaining,visited};
      if((op==="ANY"||op==="FIRST")&&leaf.outcome==="MATCH")return {kind:"MATCH",used:limit-remaining,visited};
      if(op==="ALL"&&leaf.outcome==="NO_MATCH")return {kind:"NO_MATCH",used:limit-remaining,visited};
    }
    return {kind:op==="ALL"?"MATCH":"NO_MATCH",used:limit-remaining,visited};
  }
  // Independent oracle: locate earliest terminal event using cumulative prefix sums.
  function oracle(op,items,limit){
    const sums=items.map((_,i)=>items.slice(0,i+1).reduce((a,b)=>a+b.cost,0));
    const terminal=items.findIndex((x,i)=>sums[i]>limit||!["MATCH","NO_MATCH"].includes(x.outcome)||op==="NOT"||((op==="ANY"||op==="FIRST")&&x.outcome==="MATCH")||(op==="ALL"&&x.outcome==="NO_MATCH"));
    if(terminal<0)return {kind:op==="ALL"?"MATCH":"NO_MATCH",used:sums.at(-1)??0,visited:items.length};
    const x=items[terminal],over=sums[terminal]>limit;
    return {kind:over?"BUDGET":op==="NOT"&&["MATCH","NO_MATCH"].includes(x.outcome)?x.outcome==="MATCH"?"NO_MATCH":"MATCH":x.outcome,used:over?limit:sums[terminal],visited:terminal+1};
  }
  let checks=0,budget=0,failures=0,short=0;
  function check(items){
    for(const op of ops){if(op==="NOT"&&items.length!==1)continue;for(let limit=0;limit<=6;limit++){
      const a=evaluate(op,items,limit),b=oracle(op,items,limit);
      if(JSON.stringify(a)!==JSON.stringify(b)||a.used<0||a.used>limit||a.visited>items.length)throw Error("refinement disagreement");
      checks++;if(a.kind==="BUDGET")budget++;if(["INVALID_INPUT","DOMAIN"].includes(a.kind))failures++;if(a.visited<items.length)short++;
    }}
  }
  function enumerate(prefix){check(prefix);if(prefix.length===3)return;for(const leaf of leaves)enumerate([...prefix,leaf]);}
  enumerate([]);
  return {checks,budget,failures,short};
}
console.log(JSON.stringify(verifyComposite()));
