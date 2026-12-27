// Bounded SC oracle for ordinary buffered stdio on one physical guest carrier.
// Two independent unit-capacity sinks, each initially full; one write per producer.
// Not a weak-memory, unbounded fairness, actual compiler or guest proof.
function verify(){
  // Two ordinary writers, independent full sinks, one guest carrier, one peer.
  // Each writer has one record. An independent driver can free either sink.
  function explore(mutant="",gated=false){
    const initial={owner:-1,p:["ready","ready","ready"],queue:[0,1,2],sink:[1,1],evals:[0,0],admit:[0,0],out:[0,0],peer:false};
    const key=JSON.stringify,copy=s=>JSON.parse(key(s));
    const todo=[initial],seen=new Set([key(initial)]),prev=new Map();
    let edges=0,peerWhileParked=0,earlyCompletion=0,complete=0,deadEnds=0;
    function add(s,n,label){
      edges++;
      function fail(reason){let trace=[label],k=key(s);while(prev.has(k)){const a=prev.get(k);trace.push(a.label);k=a.parent;}const e=Error(reason);e.trace=trace.reverse();throw e;}
      if(n.queue.length!==new Set(n.queue).size)fail("duplicate ready token");
      if(n.owner>=0&&!["run","retiring"].includes(n.p[n.owner]))fail("parked task retains carrier");
      for(let i=0;i<3;i++){
        if((n.p[i]==="ready")!==n.queue.includes(i))fail("ready ownership");
        if(["run","retiring"].includes(n.p[i])&&n.owner!==i)fail("early continuation dispatch");
      }
      for(let i=0;i<2;i++){
        if(n.evals[i]>1||n.admit[i]>1)fail("repeated evaluation or admission");
        if(n.out[i]>n.admit[i]||n.sink[i]>1)fail("sink accounting");
        if(n.p[i]==="parked"&&n.admit[i])fail("lost wake");
        if(n.p[i]==="done"&&n.admit[i]!==1)fail("return before admission");
      }
      const k=key(n);if(!seen.has(k)){seen.add(k);prev.set(k,{parent:key(s),label});todo.push(n);}
    }
    for(let j=0;j<todo.length;j++){
      const s=todo[j], before=edges;
      if(s.peer&&s.p.slice(0,2).includes("parked"))peerWhileParked++;
      if(s.p.slice(0,2).some((p,i)=>p==="retiring"&&s.admit[i]))earlyCompletion++;
      if(s.p.every(p=>p==="done")&&s.sink.every(x=>x===0))complete++;
      if(s.owner===-1&&s.queue.length){
        const n=copy(s),i=n.queue.shift();n.owner=i;n.p[i]="run";add(s,n,"dispatch "+i);
      }
      const i=s.owner;
      if(i===2){const n=copy(s);n.peer=true;n.p[2]="done";n.owner=-1;add(s,n,"peer executes");}
      if(i>=0&&i<2&&s.p[i]==="run"){
        const n=copy(s);
        if(n.evals[i]===0||mutant==="reevaluate")n.evals[i]++;
        if(n.admit[i]||n.sink[i]===0){
          if(!n.admit[i]){n.admit[i]=1;n.sink[i]=1;}
          n.owner=-1;n.p[i]="done";add(s,n,"write returns "+i);
        }else{n.p[i]="retiring";add(s,n,"full buffer "+i);}
      }
      if(i>=0&&i<2&&s.p[i]==="retiring"){
        const n=copy(s);n.owner=mutant==="block-carrier"?i:-1;
        if(n.admit[i]&&mutant!=="lose-early-wake"){n.p[i]="ready";n.queue.push(i);}
        else n.p[i]="parked";
        add(s,n,"retire physical frame "+i);
      }
      for(let k=0;k<2;k++)if(s.sink[k]&&(!gated||s.peer)){
        const n=copy(s);n.sink[k]=0;
        if(n.admit[k])n.out[k]=1;
        else if(["retiring","parked"].includes(n.p[k])){
          n.admit[k]=1;n.sink[k]=1;
          if(n.p[k]==="parked"||mutant==="early-dispatch"){
            n.p[k]="ready";n.queue.push(k);
            if(mutant==="duplicate-wake")n.queue.push(k);
          }
        }
        add(s,n,"independent driver drains "+k);
      }
      if(edges===before){
        if(!s.p.every(p=>p==="done")||s.sink.some(x=>x!==0)||s.owner!==-1||s.queue.length)throw Error("nonterminal dead end");
        deadEnds++;
      }
      if(gated&&!s.peer&&(s.admit.some(Boolean)||s.out.some(Boolean)))throw Error("sink released before peer");
    }
    if(!peerWhileParked||(!gated&&!earlyCompletion)||!complete||!deadEnds)throw Error("vacuous coverage");
    return {states:seen.size,edges,peerWhileParked,earlyCompletion,complete,deadEnds};
  }
  const baseline=explore(),gated=explore("",true),controls={};
  for(const [m,expected] of [["block-carrier","parked task retains carrier"],["lose-early-wake","lost wake"],["early-dispatch","parked task retains carrier"],["duplicate-wake","duplicate ready token"],["reevaluate","repeated evaluation or admission"]]){
    try{explore(m);}catch(e){if(e.message!==expected)throw e;controls[m]={reason:e.message,trace:e.trace};continue;}
    throw Error("mutant survived "+m);
  }
  return {baseline,gated,controls};
}
console.log(JSON.stringify(verify()));
