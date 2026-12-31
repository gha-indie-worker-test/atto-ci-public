// Finite abstract admission model; not an implementation or guest scheduler proof.
function verifyStdioAdmission(){
  const N=3, cap=3, sizes=[1,2,3];
  const initial={phase:"open",st:Array(N).fill("new"),wait:[],q:[],admit:[],deliver:[]};
  const key=s=>JSON.stringify(s);
  const copy=s=>JSON.parse(key(s));
  const bytes=xs=>xs.reduce((a,i)=>a+sizes[i],0);
  function assert(c,m){if(!c)throw Error(m)}
  function pump(s){
    while(s.wait.length && bytes(s.q)+sizes[s.wait[0]]<=cap){
      const i=s.wait.shift();s.q.push(i);s.st[i]="queued";s.admit.push(i);
    }
  }
  function invariant(s){
    assert(bytes(s.q)<=cap,"byte budget");
    assert(new Set(s.admit).size===s.admit.length,"duplicate admission");
    assert(new Set(s.deliver).size===s.deliver.length,"duplicate delivery");
    assert(s.deliver.every((i,k)=>s.admit[k]===i),"FIFO delivery prefix");
    for(let i=0;i<N;i++){
      assert(s.wait.includes(i)===(s.st[i]==="pending"),"wait conservation");
      assert(s.q.includes(i)===(s.st[i]==="queued"),"queue conservation");
      assert(s.deliver.includes(i)===(s.st[i]==="delivered"),"delivery conservation");
      assert(!s.wait.includes(i)||!s.q.includes(i),"double occupancy");
    }
    assert(s.q.every((i,k)=>s.admit[s.deliver.length+k]===i),"FIFO queued order");
    if(s.phase==="closed")assert(!s.wait.length&&!s.q.length,"terminal release");
    if(s.wait.length)assert(bytes(s.q)+sizes[s.wait[0]]>cap,"fitting head left parked");
  }
  function transitions(s){
    if(s.phase==="closed")return [];
    const result=[];
    for(let i=0;i<N;i++){
      if(s.st[i]==="new"){
        const t=copy(s);t.st[i]="pending";t.wait.push(i);pump(t);result.push(t);
      }
      if(s.st[i]==="pending"){
        const t=copy(s);t.wait.splice(t.wait.indexOf(i),1);t.st[i]="cancelled";pump(t);result.push(t);
      }
    }
    if(s.q.length){
      const t=copy(s),i=t.q.shift();t.st[i]="delivered";t.deliver.push(i);pump(t);result.push(t);
    }
    const t=copy(s);t.phase="closed";
    for(const i of [...t.wait,...t.q])t.st[i]="failed";
    t.wait=[];t.q=[];result.push(t);
    return result;
  }
  const seen=new Set([key(initial)]), work=[initial];let edges=0,closed=0;
  for(let pos=0;pos<work.length;pos++){
    const s=work[pos];invariant(s);if(s.phase==="closed")closed++;
    for(const t of transitions(s)){edges++;invariant(t);const k=key(t);if(!seen.has(k)){seen.add(k);work.push(t)}}
  }
  // Negative mutations: the checker must reject each intentionally invalid state.
  const bad=[
    {...initial,st:["queued","queued","queued"],q:[0,1,2],admit:[0,1,2]},
    {...initial,admit:[0,0]},
    {...initial,st:["pending","new","new"],wait:[0]},
    {...initial,st:["delivered","delivered","new"],admit:[0,1],deliver:[1,0]}
  ];
  for(const s of bad){let rejected=false;try{invariant(s)}catch{rejected=true}assert(rejected,"negative accepted")}
  return {states:seen.size,transitions:edges,closedStates:closed,negativeMutations:bad.length};
}
console.log(JSON.stringify(verifyStdioAdmission()));
