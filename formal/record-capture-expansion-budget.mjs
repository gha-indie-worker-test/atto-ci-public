// Abstract unfolded-tree budget, not a production compiler proof.
function checkExpansion(){
 const limit=4096,depthLimit=24;let checks=0,denials=0,mutants=0;
 const measure=(node,depth,budget)=>{if(depth>=depthLimit||budget<1)return -1;let remaining=budget-1;for(const child of node){if(remaining===0)return -1;remaining--;if(child!==null){remaining=measure(child,depth+1,remaining);if(remaining<0)return -1;}}return remaining;};
 const exact=(node)=>({cost:1n+node.reduce((sum,child)=>sum+1n+(child===null?0n:exact(child).cost),0n),height:1+Math.max(0,...node.filter(x=>x!==null).map(x=>exact(x).height))});
 // Independent dynamic recurrence for shared binary DAG, no expansion.
 for(let fanout=1;fanout<=4;fanout++){let node=[null],cost=2n,height=1;for(let level=0;level<=30;level++){const expected=cost<=BigInt(limit)&&height<=depthLimit;const actual=measure(node,0,limit)>=0;if(actual!==expected)throw Error("budget mismatch");checks++;if(!actual){denials++;if(level<depthLimit&&level+2<limit)mutants++;}node=Array(fanout).fill(node);cost=1n+BigInt(fanout)*(1n+cost);height++;}}
 const small=[[],[null],[null,null],[[null]],[[null],[null]]];
 for(const a of small)for(const b of small)for(const budget of [1,2,3,4,5,8,16,4096]){const row=[a,b];const e=exact(row);const actual=measure(row,0,budget);if((actual>=0)!==(e.cost<=BigInt(budget)))throw Error("exact cost mismatch");if(actual>=0&&BigInt(budget-actual)!==e.cost)throw Error("remaining mismatch");checks++;}
 return {checks,denials,uniqueNodeBudgetCounterexamples:mutants,limit,depthLimit,evidence:"HOST_ONLY"};
}
console.log(JSON.stringify(checkExpansion()));
