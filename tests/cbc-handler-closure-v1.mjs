// Bounded nominal error-effect closure oracle. Handler masks are assumptions of already verified total handling, not inferred from syntax. Trap/Result, cleanup and feasibility remain outside this model.
function verifyHandlerClosure(){
  // Four abstract channels: two nominal recoverable errors, panic, unknown.
  // Edge masks represent already-verified, total, active handlers only.
  const A=1,B=2,PANIC=4,UNKNOWN=8,RECOVERABLE=A|B;
  function infer(direct,edges,mutant){
    const sets=direct.slice();
    let changed=true;
    while(changed){
      changed=false;
      for(const [from,to,mask] of edges){
        const effective=mutant==='catch-panic'?mask|(mask?PANIC:0):mask;
        const before=sets[from];
        sets[from]|=sets[to]&~effective;
        if(before!==sets[from])changed=true;
      }
    }
    return sets;
  }
  // Independent per-channel reachability. Propagation direction is callee -> caller.
  function oracle(direct,edges){
    return direct.map((_,root)=>{
      let out=0;
      for(const bit of [A,B,PANIC,UNKNOWN]){
        const pending=[root],seen=new Set();
        while(pending.length){
          const n=pending.pop();
          if(seen.has(n))continue;
          seen.add(n);
          if(direct[n]&bit){out|=bit;break}
          for(const [from,to,mask] of edges)if(from===n&&!(mask&bit))pending.push(to);
        }
      }
      return out;
    });
  }
  function admitted(mask){return (mask&(RECOVERABLE|UNKNOWN))===0}
  const controls={};
  let cases=0,roots=0,admittedRoots=0,deniedRoots=0;
  const pairs=[[0,0],[0,1],[1,0],[1,1]];
  for(let code=0;code<625;code++){
    let digits=code,edges=[];
    for(const [from,to] of pairs){
      const choice=digits%5;digits=Math.floor(digits/5);
      if(choice!==0)edges.push([from,to,choice-1]);
    }
    for(let d0=0;d0<16;d0++)for(let d1=0;d1<16;d1++){
      const direct=[d0,d1],expected=oracle(direct,edges),actual=infer(direct,edges);
      if(actual.some((v,i)=>v!==expected[i]))throw Error('closure mismatch');
      cases++;
      for(const v of actual){roots++;if(admitted(v))admittedRoots++;else deniedRoots++;}
      if(!controls.catchPanic&&infer(direct,edges,'catch-panic').some((v,i)=>v!==expected[i]))controls.catchPanic={direct,edges};
    }
  }
  // Handler body throws a fresh error: a distinct call edge, not suppressed
  // by the protected call's handler. Unknown calls cannot be masked.
  const fresh=infer([0,A,B],[[0,1,A],[0,2,0]]);
  const unknown=infer([0,UNKNOWN],[[0,1,RECOVERABLE]]);
  const panic=infer([0,PANIC],[[0,1,RECOVERABLE]]);
  if(fresh[0]!==B||admitted(fresh[0])||admitted(unknown[0])||!admitted(panic[0])||panic[0]!==PANIC)throw Error('control failure');
  if(!controls.catchPanic)throw Error('mutant survived');
  // Negative control: ignoring unknown is an unsound admission.
  if((unknown[0]&RECOVERABLE)!==0)throw Error('unknown mutant witness missing');
  // Negative control: masking the handler's own failure is unsound.
  if(infer([0,A,B],[[0,1,A],[0,2,B]])[0]!==0)throw Error('handler-body mutant witness missing');
  return {cases,roots,admittedRoots,deniedRoots,mutationControls:3,handlerBody: fresh[0],unknown:unknown[0],panic:panic[0]};
}
console.log(JSON.stringify(verifyHandlerClosure(),null,2));
