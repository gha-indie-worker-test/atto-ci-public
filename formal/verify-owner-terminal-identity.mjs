// HOST_ONLY: bounded serialized ledger; not actual scheduler, guest or memory-order evidence.
function verifyTerminalIdentity(){
  const check=(v,m)=>{if(!v)throw Error(m)};
  function explore(N,C,mutant=""){
    const initial={phase:Array(N).fill(0),counts:[0,0,0,0,0,0],sealed:false,receipts:0};
    const key=s=>JSON.stringify(s), states=[initial], seen=new Set([key(initial)]);
    const actions=[["seal",-1],["publish",-1]];
    for(let i=0;i<N;i++)for(const op of ["admit","dispatch","success","fail","abandon"])actions.push([op,i]);
    let edges=0,accepted=0,denied=0,published=0;
    function inv(s){
      const derived=[s.phase.filter(x=>x!==0).length,...[1,2,3,4,5].map(p=>s.phase.filter(x=>x===p).length)];
      check(derived.every((v,i)=>v===s.counts[i]),"phase/count disagreement");
      const [a,q,r,succ,f,b]=s.counts;
      check(a===q+r+succ+f+b&&q+r<=C&&r<=1,"capacity or conservation");
      check(s.receipts===0||s.receipts===1,"duplicate receipt");
      if(s.receipts)check(s.sealed&&q===0&&r===0,"premature receipt");
    }
    for(let cursor=0;cursor<states.length;cursor++){
      const s=states[cursor];inv(s);
      for(const [op,i] of actions){
        const n=JSON.parse(key(s));const p=s.phase[i],c=n.counts;let ok=false;
        if(op==="admit"&&!s.sealed&&c[1]+c[2]<C&&(p===0||(mutant==="reopen"&&p>=3))){n.phase[i]=1;c[0]++;c[1]++;ok=true;}
        if(op==="dispatch"&&!s.sealed&&p===1&&c[2]===0){n.phase[i]=2;c[1]--;c[2]++;ok=true;}
        if((op==="success"||op==="fail")&&p===2){const dest=op==="success"?3:4;n.phase[i]=dest;c[2]--;c[dest]+=mutant==="double-count"?2:1;ok=true;}
        if(op==="abandon"&&s.sealed&&(p===1||(mutant==="abandon-active"&&p===2))){n.phase[i]=5;c[p]--;c[5]++;ok=true;}
        if(op==="seal"&&!s.sealed){n.sealed=true;ok=true;}
        if(op==="publish"&&s.sealed&&(s.receipts===0||mutant==="duplicate-receipt")&&c[1]===0&&(c[2]===0||mutant==="early-receipt")){n.receipts++;ok=true;published++;}
        for(let j=0;j<N;j++){
          if(s.phase[j]>=3)check(n.phase[j]===s.phase[j],"terminal identity reopened");
          if(s.phase[j]===2&&op==="abandon")check(n.phase[j]===2,"active callback abandoned");
        }
        if(s.receipts)check(key(n)===key(s),"published state changed");
        inv(n);edges++;
        if(ok)accepted++;else{denied++;check(key(n)===key(s),"denial changed state");}
        const k=key(n);if(!seen.has(k)){seen.add(k);states.push(n);}
      }
    }
    return {N,C,states:seen.size,edges,accepted,denied,published};
  }
  const profiles=[[1,1],[2,1],[3,2],[4,3]].map(([n,c])=>explore(n,c));
  const controls={};
  for(const mutant of ["reopen","double-count","abandon-active","duplicate-receipt","early-receipt"]){
    try{explore(2,2,mutant);controls[mutant]="ESCAPED";}catch(e){controls[mutant]=e.message;}
    check(controls[mutant]!=="ESCAPED","undetected "+mutant);
  }
  return {profiles,controls};
}
const result=verifyTerminalIdentity();
const expected={"profiles":[{"N":1,"C":1,"states":15,"edges":105,"accepted":16,"denied":89,"published":4},{"N":2,"C":1,"states":63,"edges":756,"accepted":78,"denied":678,"published":15},{"N":3,"C":2,"states":351,"edges":5967,"accepted":576,"denied":5391,"published":63},{"N":4,"C":3,"states":1839,"edges":40458,"accepted":3606,"denied":36852,"published":255}],"controls":{"reopen":"terminal identity reopened","double-count":"phase/count disagreement","abandon-active":"active callback abandoned","duplicate-receipt":"published state changed","early-receipt":"premature receipt"}};
if(JSON.stringify(result)!==JSON.stringify(expected)) throw Error('terminal identity receipt drift');
console.log(JSON.stringify(result));
