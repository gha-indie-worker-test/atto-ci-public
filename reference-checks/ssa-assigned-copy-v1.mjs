// Standalone abstract six-cell conformance reference; not compiler execution.
function verifyAssignedCopyModel(){
 let cases=0,ok=0,denied=0,withScratch=0,stepsTotal=0,mutations=0,mutationsRejected=0,throughCases=0;
 function schedule(bundle,allow){const m=new Map(bundle.filter(([d,s])=>d!==s)),out=[];while(m.size){const src=new Set(m.values());const ready=[...m.keys()].find(d=>!src.has(d));if(ready!==undefined){out.push(["move",ready,m.get(ready)]);m.delete(ready);continue;}if(!allow)return null;const p=m.keys().next().value;let d=p;out.push(["save",p]);while(true){const s=m.get(d);if(s===undefined)throw Error("cycle");m.delete(d);if(s===p){out.push(["restore",d]);break;}out.push(["move",d,s]);d=s;}}return out;}
 function oracle(bundle,steps,through){const start=Array.from({length:6},(_,i)=>100+i),v=[...start];let scratch=null;for(const [op,d,s] of steps){if(op==="save"){if(scratch!==null)return false;scratch=v[d];}else if(op==="restore"){if(scratch===null)return false;v[d]=scratch;scratch=null;}else v[d]=v[s];}return scratch===null&&bundle.every(([d,s])=>v[d]===start[s])&&through.every(i=>v[i]===start[i]);}
 for(let code=0;code<7**6;code++){let k=code;const b=[];for(let d=0;d<6;d++){const x=k%7;k=Math.floor(k/7);if(x)b.push([d,x-1]);}const ds=new Set(b.map(x=>x[0])),through=[0,1,2,3,4,5].filter(x=>!ds.has(x));for(const allow of [false,true]){cases++;const steps=schedule(b,allow);if(steps===null){denied++;continue;}if(!oracle(b,steps,through))throw Error("snapshot mismatch");if(steps.length>2*b.filter(([d,s])=>d!==s).length)throw Error("bound");ok++;stepsTotal+=steps.length;if(steps.some(x=>x[0]==="save"))withScratch++;if(through.length)throughCases++;if(steps.length){mutations++;if(!oracle(b,steps.slice(1),through))mutationsRejected++;else throw Error("lost operation accepted");}}}
 const result={bundles:7**6,cases,ok,denied,withScratch,stepsTotal,throughCases,mutations,mutationsRejected};
 const expected={bundles:117649,cases:235298,ok:183185,denied:52113,withScratch:52113,stepsTotal:805243,throughCases:119722,mutations:183057,mutationsRejected:183057};
 if(JSON.stringify(result)!==JSON.stringify(expected))throw Error("census changed");
 return result;
}
console.log(JSON.stringify(verifyAssignedCopyModel()));
