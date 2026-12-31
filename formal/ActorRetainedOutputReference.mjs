// Normal actor retirement retains unread output. Runtime shutdown is separate.
function verify(){
  const check=(b,m)=>{if(!b)throw Error(m)};
  const copy=s=>({live:s.live.slice(),heap:s.heap.slice(),phase:s.phase.slice(),charged:s.charged.slice()});
  const key=s=>JSON.stringify(s);
  const mutants={earlyRefund:0,leakDrain:0,peerRetire:0,ignoreRetained:0,emitAfterRetire:0};
  let scenarios=0,states=0,edges=0,retiredWithOutput=0,postRetireDrain=0,quotaDenied=0;
  // Each actor has two ordered output identities: 0 unused, 1 buffered, 2 consumed.
  const ops=[];for(let a=0;a<2;a++)for(const op of ["alloc","free","emit","drain","retire"])ops.push([op,a]);
  for(const w of [[1,2,2,1],[2,1,1,2]])for(const cap of [2,3])for(const gc of [1,2,3,4]){
    scenarios++;
    const init={live:[true,true],heap:[0,0],phase:[0,0,0,0],charged:[0,0]};
    const output=(s,a)=>[2*a,2*a+1].reduce((n,i)=>n+(s.phase[i]===1?w[i]:0),0);
    const derived=s=>[0,1].map(a=>s.heap[a]+output(s,a));
    const total=s=>s.charged[0]+s.charged[1];
    function candidate(s,[op,a],mut=""){
      const n=copy(s);let ok=false;
      const available=gc-total(s)+(mut==="ignoreRetained"?[0,1].reduce((v,i)=>v+(!s.live[i]?output(s,i):0),0):0);
      if(op==="alloc"&&s.live[a]&&s.charged[a]<cap&&available>=1){n.heap[a]++;n.charged[a]++;ok=true;}
      if(op==="free"&&s.live[a]&&s.heap[a]>0){n.heap[a]--;n.charged[a]--;ok=true;}
      if(op==="emit"&&(s.live[a]||mut==="emitAfterRetire")){
        const i=[2*a,2*a+1].find(k=>s.phase[k]===0);
        if(i!==undefined&&w[i]<=cap-s.charged[a]&&w[i]<=available){n.phase[i]=1;n.charged[a]+=w[i];ok=true;}
      }
      if(op==="drain"){
        const i=[2*a,2*a+1].find(k=>s.phase[k]===1);
        if(i!==undefined){n.phase[i]=2;if(mut!=="leakDrain")n.charged[a]-=w[i];ok=true;}
      }
      if(op==="retire"&&s.live[a]){
        n.live[a]=false;n.charged[a]-=s.heap[a];n.heap[a]=0;
        if(mut==="earlyRefund")n.charged[a]=0;
        if(mut==="peerRetire")n.charged[1-a]=0;
        ok=true;
      }
      return {ok,n};
    }
    function oracle(s,[op,a]){
      const n=copy(s);let ok=false;
      if(op==="alloc"&&s.live[a]){n.heap[a]++;ok=true;}
      if(op==="free"&&s.live[a]&&s.heap[a]>0){n.heap[a]--;ok=true;}
      if(op==="emit"&&s.live[a]){
        const i=[2*a,2*a+1].find(k=>s.phase[k]===0);
        if(i!==undefined){n.phase[i]=1;ok=true;}
      }
      if(op==="drain"){
        const i=[2*a,2*a+1].find(k=>s.phase[k]===1);
        if(i!==undefined){n.phase[i]=2;ok=true;}
      }
      if(op==="retire"&&s.live[a]){n.live[a]=false;n.heap[a]=0;ok=true;}
      n.charged=derived(n);
      if(n.charged[a]>cap||total(n)>gc)return {ok:false,n:copy(s)};
      return {ok,n};
    }
    const queue=[init],seen=new Set([key(init)]);
    for(let j=0;j<queue.length;j++){
      const s=queue[j];states++;
      check(key(s.charged)===key(derived(s))&&total(s)<=gc&&s.charged.every((v,a)=>v>=0&&v<=cap&&(s.live[a]||s.heap[a]===0)),"invariant");
      for(const o of ops){
        const [op,a]=o,c=candidate(s,o),b=oracle(s,o);edges++;
        check(key(c)===key(b),"oracle");
        if(!c.ok)check(key(c.n)===key(s),"denial mutation");
        check(c.n.charged[1-a]===s.charged[1-a],"peer frame");
        if(op==="retire"&&c.ok&&output(s,a)>0){retiredWithOutput++;check(c.n.charged[a]===output(s,a),"retained charge");}
        if(op==="drain"&&c.ok&&!s.live[a])postRetireDrain++;
        if(op==="alloc"&&s.live[a]&&s.charged[a]<cap&&total(s)===gc&&[0,1].some(i=>!s.live[i]&&output(s,i)>0)){quotaDenied++;check(!c.ok,"retained global quota");}
        for(const m of Object.keys(mutants))if(key(candidate(s,o,m))!==key(b))mutants[m]++;
        const k=key(c.n);if(!seen.has(k)){seen.add(k);queue.push(c.n);}
      }
    }
  }
  check(retiredWithOutput>0&&postRetireDrain>0&&quotaDenied>0&&Object.values(mutants).every(n=>n>0),"nonvacuous");
  return {scenarios,states,edges,retiredWithOutput,postRetireDrain,quotaDenied,mutants};
}
console.log(JSON.stringify(verify()));
