// Finite symbolic slot and output-commit reference model, not compiler execution.
function verify(){
 const faults=["none","bind","arg","body"], mutations=["wrong_slot","alias_rebind","outer_local_read","early_output","skip_unused_capture"];let cases=0,permutations=0;const violations=Object.fromEntries(mutations.map(x=>[x,0]));
 // Canonical slot identities are symbolic values. Test reuse after source changes
 // and an isolated callee frame, with faults injected at each transaction phase.
 function visit(order,n){
  if(order.length<n){for(let i=0;i<n;i++)if(!order.includes(i))visit([...order,i],n);return;}
  permutations++;
  for(const fault of faults){
   const expected={status:fault==="none"?0:1,output:fault==="none"?Array.from({length:n},(_,i)=>10+i).concat(77).join(","):"sentinel",captures:n,trace:[]};
   expected.trace=order.map(i=>"c"+i);
   if(fault==="bind"){expected.captures=n-1;expected.trace=expected.trace.slice(0,n-1).concat("trap:bind");}
   else{expected.trace.push("arg");if(fault==="arg")expected.trace.push("trap:arg");else{expected.trace.push("body");if(fault==="body")expected.trace.push("trap:body");}}
   function lowered(mode){
    const caller=[],schema=[],trace=[];let status=0,output="sentinel",captures=0;
    for(let j=0;j<n;j++){
     const k=order[j];if(fault==="bind"&&j===n-1){if(mode==="skip_unused_capture")break;status=1;trace.push("trap:bind");break;}
     trace.push("c"+k);caller.push(10+k);schema[mode==="wrong_slot"?j:k]=caller.length-1;captures++;
    }
    const alias=schema.slice();
    // Add unrelated locals: scoped callee may see only its own frame, not caller indexes.
    caller.push(999,888);
    if(!status){trace.push("arg");if(fault==="arg"){status=1;trace.push("trap:arg");}
     else{const frame=alias.map(i=>caller[i]);frame.push(77);
      if(mode==="alias_rebind")for(let i=0;i<n;i++)frame[i]=20+i;
      if(mode==="outer_local_read")frame[0]=caller.at(-1);
      trace.push("body");
      if(mode==="early_output")output=frame.join(",");
      if(fault==="body"){status=1;trace.push("trap:body");}
      else output=frame.join(",");
     }
    }
    return {status,output,captures,trace};
   }
   const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
   if(!eq(lowered("correct"),expected))throw Error("baseline mismatch");
   for(const m of mutations)if(!eq(lowered(m),expected))violations[m]++;
   cases++;
  }
 }
 for(let n=1;n<=8;n++)visit([],n);
 if(Object.values(violations).some(x=>x===0))throw Error("undetected mutation");
 return {permutations,cases,violations};
}
console.log(JSON.stringify(verify(),null,2));

import './contextual-checked-dag-refinement-model-v1.mjs';
