// Abstract resource-bound model, not a production compiler proof.
function verifyUnfoldedBudget(){
 const assert=(x,m)=>{if(!x)throw Error(m)};
 const limit=4096, depthLimit=24;
 const scalar=Object.freeze({tag:"scalar"});
 const record=(...children)=>Object.freeze({tag:"record",children});
 // Algebraic oracle: every Record node and every outgoing field each cost one.
 const exact=n=>1n+BigInt(n.children.length)+n.children.reduce((a,c)=>a+(c.tag==="record"?exact(c):0n),0n);
 const height=n=>1+Math.max(0,...n.children.filter(c=>c.tag==="record").map(height));
 function admission(n,budget=limit,maxDepth=depthLimit){
   const stack=[[n,0]];let used=0;
   while(stack.length){const [x,d]=stack.pop();if(d>=maxDepth||++used>budget)return false;
     for(const c of x.children){if(++used>budget)return false;if(c.tag==="record")stack.push([c,d+1]);}
   }
   return true;
 }
 const leaves=[record(),record(scalar),record(scalar,scalar)];
 let nodes=leaves.slice();
 for(let i=0;i<3;i++){let prev=nodes.slice(-12);nodes.push(...prev.flatMap(a=>[record(a),record(a,a),record(a,scalar),record(scalar,a)]));}
 let checks=0;for(const n of nodes){const cost=exact(n),h=height(n);for(let b=0;b<=60;b++)for(let d=1;d<=7;d++){assert(admission(n,b,d)===(cost<=BigInt(b)&&h<=d),"oracle disagreement");checks++;}}
 let bomb=record(scalar),level=0,unique=1;
 while(admission(bomb)){bomb=record(bomb,bomb);level++;unique++;}
 const cost=exact(bomb);
 assert(cost>BigInt(limit)&&unique<24,"missing repeated-reference budget witness");
 let chain=record(scalar);for(let i=1;i<25;i++)chain=record(chain);
 assert(!admission(chain,limit,24)&&exact(chain)<BigInt(limit),"missing depth witness");
 const exactAt=record(...Array(63).fill(record(...Array(63).fill(scalar))));
 assert(exact(exactAt)===4096n&&admission(exactAt),"inclusive budget boundary");
 const over=record(...Array(63).fill(record(...Array(63).fill(scalar))),scalar);
 assert(exact(over)===4097n&&!admission(over),"exclusive budget boundary");
 return {graphs:nodes.length,checks,firstDoublingRejection:level,expandedCost:String(cost),uniqueRecordNodes:unique,depthWitness:height(chain),boundary:[4096,4097]};
}
console.log(JSON.stringify(verifyUnfoldedBudget(),null,2));
