// Bounded ground-certificate model; not a wire decoder, trusted fact store or authority engine.
function checkGroundCertificate(universe, initial, rules, claimed, trace, maxWork=4096) {
  // Restricted ground proof kernel. No source decoding, authentication or authority.
  // All inputs are trusted-host data, not arbitrary guest objects.
  const invalid=()=>({status:"INVALID"}), exhausted=()=>({status:"INDETERMINATE"});
  if(!Number.isInteger(universe)||universe<0||universe>8||!Number.isInteger(maxWork)||maxWork<0||maxWork>4096)return invalid();
  const all=(1<<universe)-1, mask=x=>Number.isInteger(x)&&x>=0&&x<=all;
  if(!mask(initial)||!mask(claimed)||!Array.isArray(rules)||!Array.isArray(trace))return invalid();
  if(rules.length>256||trace.length>universe)return exhausted();
  let work=0;
  const charge=()=>work++<maxWork;
  for(const r of rules){
    if(!charge())return exhausted();
    if(!r||!mask(r.body)||!Number.isInteger(r.head)||r.head<0||r.head>=universe)return invalid();
  }
  if((initial&claimed)!==initial)return invalid();
  let known=initial;
  for(const step of trace){
    if(!charge())return exhausted();
    if(!Number.isInteger(step)||step<0||step>=rules.length)return invalid();
    const r=rules[step],bit=1<<r.head;
    if((known&r.body)!==r.body||(known&bit)!==0)return invalid();
    known|=bit;
    if((known&claimed)!==known)return invalid();
  }
  if(known!==claimed)return invalid();
  for(const r of rules){
    if(!charge())return exhausted();
    if((known&r.body)===r.body&&(known&(1<<r.head))===0)return invalid();
  }
  return {status:"COMPLETE",work};
}

function verify(check){
  let programs=0,states=0,candidates=0,accepted=0,cutoffs=0;
  const require=(x,m)=>{if(!x)throw Error(m);};
  for(let p=0;p<256;p++){
    const rules=[];
    for(let i=0;i<8;i++)if(p&(1<<i))rules.push({head:i>>2,body:i&3});
    const traces=[[]];
    for(let a=0;a<rules.length;a++){
      traces.push([a]);
      for(let b=0;b<rules.length;b++)traces.push([a,b]);
    }
    for(let initial=0;initial<4;initial++){
      let least=3;
      for(let model=0;model<4;model++)if((model&initial)===initial&&rules.every(r=>(model&r.body)!==r.body||Boolean(model&(1<<r.head))))least&=model;
      let witness;
      for(let claim=0;claim<4;claim++)for(const trace of traces){
        const out=check(2,initial,rules,claim,trace);
        candidates++;
        // independent trace semantics, not the checker algorithm
        const derivable=trace.reduce((state,i)=>{
          if(state===null)return null;
          const r=rules[i],b=1<<r.head;
          return (state&r.body)===r.body&&!(state&b)?state|b:null;
        },initial);
        const expected=claim===least&&derivable===claim;
        require((out.status==="COMPLETE")===expected,"certificate soundness/completeness");
        if(expected){accepted++;witness={claim,trace,work:out.work};}
      }
      require(witness!==undefined,"missing least-model certificate");states++;
      for(let w=0;w<witness.work;w++){
        require(check(2,initial,rules,witness.claim,witness.trace,w).status==="INDETERMINATE","budget cutoff");cutoffs++;
      }
    }programs++;
  }
  // Explicit guard-removal counterexamples: unsupported cycles, missing
  // saturation, bad step index, duplicate step, omitted initial fact.
  const controls=[
    [2,0,[{head:0,body:2},{head:1,body:1}],3,[0,1]],
    [2,1,[{head:1,body:1}],1,[]],
    [2,0,[{head:1,body:0}],2,[1]],
    [2,0,[{head:1,body:0}],2,[0,0]],
    [2,1,[],0,[]],
  ];
  for(const c of controls)require(check(...c).status==="INVALID","negative control");
  return {programs,states,candidates,accepted,cutoffs,negativeControls:controls.length};
}

console.log(JSON.stringify(verify(checkGroundCertificate)));
export { checkGroundCertificate };
