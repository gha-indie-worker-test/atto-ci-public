function verifyDetachedMetadata(){
  // Abstract SC ownership model: two input cells, staging, published snapshot,
  // detached output, one accepted edit and a rejected malformed edit.
  // No concurrent mutation of the input during the copy is permitted.
  function explore(mutant="none"){
    const init={input:[1,1],snapshot:[0,0],revision:0,phase:0,output:null,returned:false,mutated:false,outputMutated:false,rejected:false};
    const q=[{s:init,p:-1,op:"start"}],seen=new Set([JSON.stringify(init)]);
    let edges=0,accept=0,reject=0,mutate=0,outMutate=0,reads=0;
    for(let k=0;k<q.length;k++){
      const s=q[k].s,next=[];
      const add=(op,f)=>{const t=JSON.parse(JSON.stringify(s));f(t);next.push({op,t});};
      if(s.phase===0)add("publish valid input",t=>{t.snapshot=t.input.slice();t.revision=1;t.phase=1;});
      if(s.phase===1&&!s.mutated)add("mutate input after publish",t=>{t.input[0]=9;t.mutated=true;if(mutant==="retain_input_alias")t.snapshot[0]=9;});
      if(s.phase===1&&!s.returned)add("read detached snapshot",t=>{t.output=t.snapshot.slice();t.returned=true;});
      if(s.returned&&!s.outputMutated)add("mutate returned copy",t=>{t.output[0]=7;t.outputMutated=true;if(mutant==="retain_output_alias")t.snapshot[0]=7;});
      if(s.phase===1&&!s.rejected)add("reject malformed batch",t=>{t.rejected=true;if(mutant==="mutate_on_rejection"){t.snapshot[1]=8;}if(mutant==="advance_on_rejection")t.revision++;});
      for(const {op,t} of next){
        edges++;if(op==="publish valid input")accept++;if(op==="reject malformed batch")reject++;if(op==="mutate input after publish")mutate++;if(op==="mutate returned copy")outMutate++;if(op==="read detached snapshot")reads++;
        let bad=null;if(t.phase===1&&(t.snapshot[0]!==1||t.snapshot[1]!==1))bad="published metadata changed outside accepted publication";
        if(t.revision!==t.phase)bad=bad||"revision advanced without accepted publication";
        if(bad){const trace=[op];for(let j=k;j>=0;j=q[j].p)trace.push(q[j].op);return {mutant,states:q.length,edges,bad,trace:trace.reverse()};}
        const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push({s:t,p:k,op});}
      }
    }
    return {mutant,states:q.length,edges,accept,reject,mutate,outMutate,reads};
  }
  const baseline=explore(),controls=["retain_input_alias","retain_output_alias","mutate_on_rejection","advance_on_rejection"].map(explore);
  if(baseline.bad||!baseline.accept||!baseline.reject||!baseline.mutate||!baseline.outMutate||!baseline.reads||controls.some(x=>!x.bad))throw Error("invalid or vacuous model");
  return {baseline,controls};
}
console.log(JSON.stringify(verifyDetachedMetadata(),null,2));
