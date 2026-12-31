// Source-free bounded actor-transaction model. One actor, up to three unique
// tickets, three generations, two execution pins, one stable shared binding.
// Atomic transitions abstract away real scheduler races and physical resources.
// Foreign actor ID 2 is never a valid target for this actor's transaction.
// Exhaustion is explicit: no ticket reuse or generation wrap.
// This model is NOT guest compiler evidence or proof of runtime refinement.
import test from 'node:test';
import assert from 'node:assert/strict';

function modelCheck() {
  const initial={phase:"running",gen:1,next:1,ticket:0,pins:0,retired:0,shared:7};
  const actions=[["stage",1],["stage",2],["pin"],["unpin"],["link"],["retire",1],["retire",2],["retire",3],...["freeze","commit","abort"].flatMap(op=>[1,2,3].flatMap(id=>[1,2].map(actor=>[op,actor,id])))];
  function step(s,[op,actor,id],mutation="") {
    if(op==="stage"){
      if(actor!==1||s.phase!=="running"||s.next>3||s.gen===3)return s;
      return {...s,phase:"staged",ticket:s.next,next:s.next+1};
    }
    if(op==="pin")return s.phase!=="frozen"&&s.pins<2?{...s,pins:s.pins+1}:s;
    if(op==="unpin")return s.pins?{...s,pins:s.pins-1}:s;
    if(op==="link")return s; // ordinary link never replaces existing binding
    if(op==="retire")return actor<s.gen&&!(s.retired&(1<<actor))?{...s,retired:s.retired|(1<<actor)}:s;
    const valid=(actor===1||mutation==="foreign")&&(id===s.ticket||mutation==="stale")&&s.ticket>0;
    if(!valid)return s;
    if(op==="freeze"&&s.phase==="staged")return {...s,phase:"frozen"};
    if(op==="abort"&&s.phase!=="running")return {...s,phase:"running",ticket:0};
    if(op==="commit"&&s.phase==="frozen"&&(s.pins===0||mutation==="pins"))return {...s,phase:"running",gen:s.gen+1,ticket:0};
    return s;
  }
  function check(s,a,n){
    const [op,actor,id]=a;
    if(n.shared!==initial.shared||n.gen<s.gen||n.gen>3||n.next<s.next||n.next>4)throw Error("stable binding or bounded counter");
    if(n.phase==="running"&&n.ticket!==0||n.phase!=="running"&&(n.ticket===0||n.ticket>=n.next))throw Error("invalid ticket");
    if(n.retired&(1<<n.gen))throw Error("active generation retired");
    if(n.gen!==s.gen&&(op!=="commit"||actor!==1||id!==s.ticket||s.phase!=="frozen"||s.pins!==0||n.gen!==s.gen+1))throw Error("invalid publication");
    if(["freeze","commit","abort"].includes(op)&&(actor!==1||id!==s.ticket||s.ticket===0)&&n!==s)throw Error("invalid ticket changed state");
    if(op==="stage"&&n!==s&&(actor!==1||n.ticket!==s.next||n.next!==s.next+1||n.gen!==s.gen))throw Error("invalid stage");
    if(op==="pin"&&s.phase==="frozen"&&n!==s)throw Error("frozen admission");
    if(op==="retire"&&n!==s&&actor>=s.gen)throw Error("live retirement");
    if(op==="link"&&n!==s)throw Error("link mutated lifecycle");
  }
  const visited=new Map([[JSON.stringify(initial),initial]]),queue=[initial];let edges=0,publications=0,exhausted=0,stale=0;
  for(let i=0;i<queue.length;i++){
    const s=queue[i];
    for(const a of actions){
      const n=step(s,a);check(s,a,n);edges++;
      if(n.gen>s.gen)publications++;
      if(a[0]==="stage"&&a[1]===1&&s.phase==="running"&&s.next>3){if(n!==s)throw Error("wrapped transaction");exhausted++;}
      if(["freeze","commit","abort"].includes(a[0])&&s.ticket>0&&a[2]<s.ticket)stale++;
      const key=JSON.stringify(n);if(!visited.has(key)){visited.set(key,n);queue.push(n);}
    }
  }
  let killed=0;
  for(const mutation of ["foreign","stale","pins"]){
    let caught=false;
    outer:for(const s of queue)for(const a of actions){try{check(s,a,step(s,a,mutation))}catch(e){caught=true;break outer;}}
    if(!caught)throw Error("mutation survived "+mutation);killed++;
  }
  if(!publications||!exhausted||!stale)throw Error("vacuous exploration");
  return {states:visited.size,edges,publications,exhausted,stale,killed};
}

test('actor-scoped single-use transactions, stale ticket denial and bounded exhaustion',()=>{
  assert.deepEqual(modelCheck(),{"states":96,"edges":2496,"publications":7,"exhausted":21,"stale":324,"killed":3});
});
