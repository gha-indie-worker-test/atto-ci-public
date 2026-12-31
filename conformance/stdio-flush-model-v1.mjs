// Bounded abstract model, not production scheduler or OS delivery evidence.
function verifyFlushModel(){
  const size=[1,2,0,0], kind=["data","data","flush","flush"];
  let totals={profiles:0,states:0,transitions:0,terminal:0,successfulFlushStates:0,negativeMutations:0};
  function check(ok,msg){if(!ok)throw Error(msg)}
  for(const cap of [1,2,3])for(const itemCap of [1,2]){
    const initial={closed:false,st:Array(4).fill("new"),wait:[],q:[],submitted:[],accepted:[],done:[]};
    const bytes=a=>a.reduce((s,i)=>s+size[i],0);
    const key=s=>JSON.stringify(s), copy=s=>JSON.parse(key(s));
    function fits(s,i){return s.q.length<itemCap&&bytes(s.q)+size[i]<=cap}
    function pump(s){while(s.wait.length&&fits(s,s.wait[0])){const i=s.wait.shift();s.q.push(i);s.accepted.push(i);s.st[i]="queued"}}
    function invariant(s){
      check(s.q.length<=itemCap&&bytes(s.q)<=cap,"queue budget");
      check(bytes(s.wait)+bytes(s.q)<=3,"retained payload bound");
      for(const a of [s.submitted,s.accepted,s.done,s.wait,s.q])check(new Set(a).size===a.length,"duplicate");
      check(s.done.every((i,j)=>s.accepted[j]===i),"completion FIFO");
      check(s.q.every((i,j)=>s.accepted[s.done.length+j]===i),"queued FIFO");
      for(let i=0;i<4;i++){
        check(s.q.includes(i)===(s.st[i]==="queued"),"queue membership");
        check(s.wait.includes(i)===(s.st[i]==="waiting"),"wait membership");
        check(s.done.includes(i)===(s.st[i]==="done"),"done membership");
        if(kind[i]==="flush"&&s.st[i]==="done"){
          const before=s.submitted.slice(0,s.submitted.indexOf(i));
          for(const j of before)check(["done","cancelled","oversize"].includes(s.st[j]),"flush overtook preceding operation");
        }
      }
      if(s.closed)check(s.q.length===0&&s.wait.length===0,"terminal conservation");
      else if(s.wait.length)check(!fits(s,s.wait[0]),"fitting FIFO head not admitted");
    }
    function next(s){
      if(s.closed)return [];
      const out=[];
      for(let i=0;i<4;i++){
        if(s.st[i]==="new"){
          const t=copy(s);t.submitted.push(i);
          if(size[i]>cap)t.st[i]="oversize";else {t.st[i]="waiting";t.wait.push(i);pump(t)}out.push(t);
        }
        if(s.st[i]==="waiting"){const t=copy(s);t.wait.splice(t.wait.indexOf(i),1);t.st[i]="cancelled";pump(t);out.push(t)}
      }
      if(s.q.length){const t=copy(s),i=t.q.shift();t.done.push(i);t.st[i]="done";pump(t);out.push(t)}
      const t=copy(s);t.closed=true;for(const i of [...t.wait,...t.q])t.st[i]="failed";t.wait=[];t.q=[];out.push(t);
      return out;
    }
    const seen=new Set([key(initial)]),work=[initial];let edges=0,terminal=0,flushStates=0;
    for(let j=0;j<work.length;j++){
      const s=work[j];invariant(s);if(s.closed)terminal++;if(s.st[2]==="done"||s.st[3]==="done")flushStates++;
      for(const t of next(s)){edges++;invariant(t);const k=key(t);if(!seen.has(k)){seen.add(k);work.push(t)}}
    }
    const bad=[
      {...initial,st:["waiting","new","done","new"],submitted:[0,2],wait:[0],accepted:[2],done:[2]},
      {...initial,st:["queued","new","new","new"],submitted:[0],q:[0],accepted:[0],closed:true},
      {...initial,submitted:[0,2],accepted:[0,2],done:[2,0],st:["done","new","done","new"]},
      {...initial,submitted:[0,0]}
    ];
    for(const t of bad){let rejected=false;try{invariant(t)}catch{rejected=true}check(rejected,"negative accepted")}
    totals.profiles++;totals.states+=seen.size;totals.transitions+=edges;totals.terminal+=terminal;totals.successfulFlushStates+=flushStates;totals.negativeMutations+=bad.length;
  }
  return totals;
}
console.log(JSON.stringify(verifyFlushModel()));
