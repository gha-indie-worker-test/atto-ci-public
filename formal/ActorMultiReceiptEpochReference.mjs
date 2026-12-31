// Three epochs, two independent receipts per epoch, one actor slot.
// Atomic transition abstraction, not production runtime or concurrent linearizability.
function verify(){
  const check=(ok,msg)=>{if(!ok)throw Error(msg)};
  const clone=s=>({e:s.e,live:s.live,p:s.p.slice(),used:s.used});
  const key=s=>JSON.stringify(s);
  const ops=[["retire",-1],["advance",-1]];
  for(let i=0;i<6;i++)for(const op of ["prepare","commit","refund"])ops.push([op,i]);
  const mutants={staleCommit:0,staleRefund:0,duplicateRefund:0,partialRetire:0,epochWrap:0};
  let scenarios=0,states=0,edges=0,denied=0,exhausted=0,dualOutstanding=0,stale=0;
  for(const w of [[1,2,1,2,1,2],[2,1,2,1,2,1]])for(let cap=0;cap<=3;cap++){
    scenarios++;
    const initial={e:0,live:true,p:[0,0,0,0,0,0],used:0};
    const charge=s=>s.p.reduce((v,p,i)=>v+(p===2?w[i]:0),0);
    // phases: absent, prepared, charged, rejected, closed.
    function candidate(s,[op,i],mut=""){
      const n=clone(s);let result="denied";
      if(op==="retire"&&s.live){
        n.live=false;
        for(let k=2*s.e;k<2*s.e+2;k++)if(n.p[k]===2&&!(mut==="partialRetire"&&k%2===1)){
          n.p[k]=4;n.used-=w[k];
        }
        result="retired";
      }else if(op==="advance"&&!s.live&&(s.e<2||mut==="epochWrap")){
        n.e=(s.e+1)%3;n.live=true;result="advanced";
      }else if(i>=0){
        const current=s.live&&Math.floor(i/2)===s.e;
        if(op==="prepare"&&current&&s.p[i]===0){n.p[i]=1;result="prepared";}
        if(op==="commit"&&s.p[i]===1){
          if((current||(mut==="staleCommit"&&s.live))&&w[i]<=cap-s.used){n.p[i]=2;n.used+=w[i];result="charged";}
          else{n.p[i]=3;result="rejected";}
        }
        if(op==="refund"&&current&&(s.p[i]===2||(mut==="duplicateRefund"&&s.p[i]===4))){
          n.p[i]=4;n.used-=w[i];result="refunded";
        }else if(op==="refund"&&mut==="staleRefund"&&!current&&s.live&&s.p[i]===4&&s.used>=w[i]){
          n.used-=w[i];result="refunded";
        }
      }
      return {result,n};
    }
    function oracle(s,[op,i]){
      const n=clone(s);let result="denied";
      if(op==="retire"&&s.live){n.live=false;n.p=n.p.map(p=>p===2?4:p);result="retired";}
      else if(op==="advance"&&!s.live&&s.e<2){n.e=s.e+1;n.live=true;result="advanced";}
      else if(i>=0){
        const current=s.live&&Math.floor(i/2)===s.e;
        if(op==="prepare"&&current&&s.p[i]===0){n.p[i]=1;result="prepared";}
        if(op==="commit"&&s.p[i]===1){n.p[i]=2;if(current&&charge(n)<=cap)result="charged";else{n.p[i]=3;result="rejected";}}
        if(op==="refund"&&current&&s.p[i]===2){n.p[i]=4;result="refunded";}
      }
      n.used=charge(n);return {result,n};
    }
    const queue=[initial],seen=new Set([key(initial)]);
    for(let j=0;j<queue.length;j++){
      const s=queue[j];states++;
      check(s.used===charge(s)&&s.used>=0&&s.used<=cap&&(s.live||s.used===0),"charge invariant");
      for(let i=0;i<6;i++)if(s.p[i]===2)check(s.live&&Math.floor(i/2)===s.e,"identity");
      if(s.p[2*s.e]===2&&s.p[2*s.e+1]===2)dualOutstanding++;
      for(const o of ops){
        const a=candidate(s,o),b=oracle(s,o),[op,i]=o;edges++;
        check(key(a)===key(b),"independent oracle");
        if(a.result==="denied"){denied++;check(key(s)===key(a.n),"denial mutation");}
        if(op==="advance"&&!s.live&&s.e===2){exhausted++;check(a.result==="denied","exhaustion");}
        if(i>=0&&Math.floor(i/2)<s.e&&(op==="commit"&&s.p[i]===1||op==="refund"&&s.p[i]===4)){
          stale++;check(a.n.used===s.used,"stale mutation");
        }
        for(const m of Object.keys(mutants))if(key(candidate(s,o,m))!==key(b))mutants[m]++;
        const k=key(a.n);if(!seen.has(k)){seen.add(k);queue.push(a.n);}
      }
    }
  }
  check(exhausted>0&&dualOutstanding>0&&stale>0&&Object.values(mutants).every(n=>n>0),"nonvacuous");
  return {scenarios,states,edges,denied,exhausted,dualOutstanding,stale,mutants};
}
console.log(JSON.stringify(verify()));
