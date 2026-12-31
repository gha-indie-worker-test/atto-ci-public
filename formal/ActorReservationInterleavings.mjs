// Finite interleaving reference: atomic commit and unique receipt identities.
// Not a JVM lock or runtime implementation proof.
function verify(){
  const clone=s=>JSON.parse(JSON.stringify(s));
  const key=s=>JSON.stringify(s);
  const assert=(b,m)=>{if(!b)throw Error(m)};
  // 0 fresh, 1 prepared, 2 accepted, 3 denied, 4 refunded/retired.
  let states=0,edges=0,denied=0,retirements=0;
  const mutants={staleAdmission:0,doubleRefund:0,retireLeak:0,reviveRetired:0};
  for(let cap=0;cap<=4;cap++)for(let w0=1;w0<=3;w0++)for(let w1=1;w1<=3;w1++){
    const w=[w0,w1],initial={live:true,phase:[0,0],seen:[false,false],charge:0};
    const ops=[["prepare",0],["prepare",1],["commit",0],["commit",1],["refund",0],["refund",1],["retire",0]];
    const sum=s=>s.phase.reduce((n,p,i)=>n+(p===2?w[i]:0),0);
    function candidate(s,[op,i],mut=""){
      const n=clone(s);let ok=false;
      if(op==="prepare"&&s.phase[i]===0&&s.live){n.phase[i]=1;n.seen[i]=w[i]<=cap-s.charge;ok=true;}
      else if(op==="commit"&&s.phase[i]===1){
        const admit=(s.live||mut==="reviveRetired")&&(mut==="staleAdmission"?s.seen[i]:w[i]<=cap-s.charge);
        n.phase[i]=admit?2:3;if(admit)n.charge+=w[i];ok=true;
      }else if(op==="refund"&&(s.phase[i]===2||(mut==="doubleRefund"&&s.phase[i]===4))){
        n.phase[i]=4;n.charge-=w[i];ok=true;
      }else if(op==="retire"&&s.live){
        n.live=false;n.phase=n.phase.map(p=>p===2?4:p);
        if(mut!=="retireLeak")n.charge=0;ok=true;
      }
      return {ok,n};
    }
    function oracle(s,[op,i]){
      const n=clone(s);let ok=false;
      if(op==="prepare"&&s.live&&s.phase[i]===0){n.phase[i]=1;n.seen[i]=sum(s)+w[i]<=cap;ok=true;}
      if(op==="commit"&&s.phase[i]===1){n.phase[i]=s.live&&sum(s)+w[i]<=cap?2:3;ok=true;}
      if(op==="refund"&&s.phase[i]===2){n.phase[i]=4;ok=true;}
      if(op==="retire"&&s.live){n.live=false;n.phase=n.phase.map(p=>p===2?4:p);ok=true;}
      n.charge=sum(n);return {ok,n};
    }
    const queue=[initial],seen=new Set([key(initial)]);
    for(let j=0;j<queue.length;j++){
      const s=queue[j];states++;
      assert(s.charge===sum(s)&&s.charge>=0&&s.charge<=cap&&(s.live||s.charge===0),"state invariant");
      for(const o of ops){
        const a=candidate(s,o),b=oracle(s,o);
        assert(key(a)===key(b),"transition oracle");edges++;
        if(!a.ok){denied++;assert(key(a.n)===key(s),"rejected mutation");}
        if(o[0]==="retire"&&a.ok)retirements++;
        for(const m of Object.keys(mutants))if(key(candidate(s,o,m))!==key(b))mutants[m]++;
        const k=key(a.n);if(!seen.has(k)){seen.add(k);queue.push(a.n);}
      }
    }
  }
  assert(Object.values(mutants).every(n=>n>0),"mutation coverage");
  return {states,edges,denied,retirements,mutants};
}
console.log(JSON.stringify(verify()));
