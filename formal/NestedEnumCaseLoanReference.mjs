// Bounded portable contract: two stable owned roots, two nested lexical arms; no compiler refinement, generations or concurrency claim.
function verifyNestedEnumLoans(){
 const ops=["enter","leave","unwind","borrow0","borrow1","move0","move1","readOuter0","readOuter1","readInner0","readInner1","take0","take1","return0","return1","suspend","temporary"];
 const mutants=["forgetOuter","retainInner","retainUnwind","ignoreOuterMove","ignoreOuterSuspend","wrongFrameRead","takeLoan","returnLoan","blockDisjointMove","temporaryRoot"];
 const hits=Object.fromEntries(mutants.map(m=>[m,0])),positive=Object.fromEntries(ops.map(a=>[a,0]));
 const key=s=>JSON.stringify(s);
 // State: depth (0..2), owned root bitset, outer and inner loan bitsets.
 function step(s,a,m=""){
   let [d,o,l0,l1]=s,ok=false; const b=a.endsWith("1")?2:1,all=l0|l1;
   if(a==="enter"&&d<2){d++;ok=true;}
   else if(a==="leave"&&d>0){if(d===2){if(m!=="retainInner")l1=0;if(m==="forgetOuter")l0=0;}else l0=0;d--;ok=true;}
   else if(a==="unwind"&&d>0){d=0;l0=0;if(m!=="retainUnwind")l1=0;ok=true;}
   else if(a.startsWith("borrow")&&d>0&&(o&b)&&!((d===1?l0:l1)&b)){if(d===1)l0|=b;else l1|=b;ok=true;}
   else if(a.startsWith("move")&&(o&b)&&!((m==="ignoreOuterMove"?l1:all)&b)&&!(m==="blockDisjointMove"&&all)){o&=~b;ok=true;}
   else if(a.startsWith("readOuter")&&d>=1&&((m==="wrongFrameRead"?l1:l0)&b))ok=true;
   else if(a.startsWith("readInner")&&d===2&&(l1&b))ok=true;
   else if(a.startsWith("take")&&(all&b)&&m==="takeLoan")ok=true;
   else if(a.startsWith("return")&&(all&b)&&m==="returnLoan")ok=true;
   else if(a==="suspend"&&!(m==="ignoreOuterSuspend"?l1:all))ok=true;
   else if(a==="temporary"&&d>0&&m==="temporaryRoot"){if(d===1)l0|=1;else l1|=1;ok=true;}
   return {ok,s:[d,o,l0,l1]};
 }
 // Independent set/stack specification, without bitwise admission logic.
 function oracle(s,a){
   const roots=[0,1],decode=n=>new Set(roots.filter(i=>Math.floor(n/2**i)%2===1)),encode=set=>[...set].reduce((x,i)=>x+2**i,0);
   const owners=decode(s[1]),frames=Array.from({length:s[0]},(_,i)=>decode(s[i+2]));
   const root=Number(a.slice(-1)),borrowed=i=>frames.some(f=>f.has(i));let ok=false;
   switch(a){
     case "enter":if(frames.length<2){frames.push(new Set());ok=true;}break;
     case "leave":if(frames.length){frames.pop();ok=true;}break;
     case "unwind":if(frames.length){frames.splice(0);ok=true;}break;
     case "borrow0":case "borrow1":if(frames.length&&owners.has(root)&&!frames.at(-1).has(root)){frames.at(-1).add(root);ok=true;}break;
     case "move0":case "move1":if(owners.has(root)&&!borrowed(root)){owners.delete(root);ok=true;}break;
     case "readOuter0":case "readOuter1":ok=frames[0]?.has(root)??false;break;
     case "readInner0":case "readInner1":ok=frames[1]?.has(root)??false;break;
     case "suspend":ok=frames.every(f=>f.size===0);break;
   }
   return {ok,s:[frames.length,encode(owners),encode(frames[0]??new Set()),encode(frames[1]??new Set())]};
 }
 function invariant(s){const [d,o,l0,l1]=s;return d>=0&&d<=2&&(d>=1||l0===0)&&(d===2||l1===0)&&((l0|l1)&o)===(l0|l1);}
 const q=[[0,3,0,0]],seen=new Set(q.map(key));let checks=0;
 for(let i=0;i<q.length;i++)for(const a of ops){const s=q[i],actual=step(s,a),expected=oracle(s,a);checks++;
   if(!invariant(actual.s)||key(actual)!==key(expected))throw Error(`mismatch ${key(s)} ${a}`);
   if(actual.ok)positive[a]++;
   if(!seen.has(key(actual.s))){seen.add(key(actual.s));q.push(actual.s);}
   for(const m of mutants){const v=step(s,a,m);if(!invariant(v.s)||key(v)!==key(expected))hits[m]++;}
 }
 if(Object.values(hits).some(n=>n===0))throw Error("surviving mutation");
 for(const a of ops.filter(a=>!a.startsWith("take")&&!a.startsWith("return")&&a!=="temporary"))if(!positive[a])throw Error("missing positive "+a);
 return {states:seen.size,checks,positive,mutants:hits};
}
console.log(JSON.stringify(verifyNestedEnumLoans()));
