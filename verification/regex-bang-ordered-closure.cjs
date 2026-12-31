"use strict";
function verifyClosure(){
  const n=3,ins=[{op:"terminal"}];
  for(let i=0;i<n;i++){ins.push({op:"jump",x:i},{op:"save",x:i});for(let j=0;j<n;j++)ins.push({op:"split",x:i,y:j});}
  function recursive(p,start,mask){
    const seen=new Set([0,1,2].filter(i=>mask&(1<<i))),out=[];
    function visit(q,c){if(seen.has(q))return;seen.add(q);const i=p[q];switch(i.op){
      case "terminal":out.push([q,c]);break;
      case "jump":visit(i.x,c);break;
      case "save":visit(i.x,[...c,q]);break;
      case "split":visit(i.x,c);visit(i.y,c);break;
    }}
    visit(start,[]);return {out,seen:[...seen]};
  }
  function iterative(p,start,mask){
    const seen=new Set([0,1,2].filter(i=>mask&(1<<i))),out=[],stack=[[start,[]]];
    let peak=1,pops=0;
    while(stack.length){pops++;const [q,c]=stack.pop();if(seen.has(q))continue;seen.add(q);const i=p[q];switch(i.op){
      case "terminal":out.push([q,c]);break;
      case "jump":stack.push([i.x,c]);break;
      case "save":stack.push([i.x,[...c,q]]);break;
      case "split":stack.push([i.y,c],[i.x,c]);break;
    }peak=Math.max(peak,stack.length);}
    if(peak>n+1||pops>1+2*n)throw Error("worklist bound");
    return {out,seen:[...seen]};
  }
  let programs=0,checks=0;
  for(const a of ins)for(const b of ins)for(const c of ins){const p=[a,b,c];programs++;for(let s=0;s<n;s++)for(let m=0;m<8;m++){const x=recursive(p,s,m),y=iterative(p,s,m);if(JSON.stringify(x)!==JSON.stringify(y))throw Error("priority refinement disagreement");checks++;}}
  return {programs,checks,states:n,initialVisitedMasks:8,stackBound:n+1,popBound:1+2*n};
}
console.log(JSON.stringify(verifyClosure()));
