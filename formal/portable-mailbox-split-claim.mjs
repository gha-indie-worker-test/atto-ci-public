// Bounded abstract split observe/consume protocol; not production memory-model proof.
function model() {
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const copy=s=>JSON.parse(JSON.stringify(s));
  const start={gen:1,next:0,revision:0,queue:[],claims:[null,null],delivered:[],discarded:[]};
  const actions=[{op:"admit"},{op:"restart"},...([0,1].flatMap(w=>["observe","consume","cancel"].map(op=>({op,w}))))];
  const key=x=>`${x.gen}:${x.serial}`;
  function step(s,a,mutant="") {
    const t=copy(s);
    if(a.op==="admit"&&t.next<2) {
      t.queue.push({gen:t.gen,serial:++t.next}); t.revision++;
    } else if(a.op==="restart"&&t.gen===1) {
      t.discarded.push(...t.queue); t.queue=[]; t.gen++;t.next=0;t.revision++;
      // Outstanding observations may outlive the receiver; commit must fence them.
    } else if(a.op==="observe"&&!t.claims[a.w]&&t.queue.length) {
      t.claims[a.w]={...t.queue[0],revision:t.revision};
    } else if(a.op==="cancel"&&t.claims[a.w]) {
      t.claims[a.w]=null;
    } else if(a.op==="consume"&&t.claims[a.w]&&t.queue.length) {
      const c=t.claims[a.w],q=t.queue[0];
      if(c.serial===q.serial&&(mutant==="no-scope"||c.gen===q.gen)&&(mutant==="no-revision"||mutant==="no-scope"||c.revision===t.revision)) {
        t.delivered.push(t.queue.shift());t.claims[a.w]=null;t.revision++;
        if(mutant==="double-receipt")t.delivered.push(q);
      } else if(mutant==="advance-on-denial")t.delivered.push(q);
    }
    return t;
  }
  function invariant(s) {
    const all=[...s.queue,...s.delivered,...s.discarded];
    const expected=[];
    for(let g=1;g<=s.gen;g++) {
      // Previous generation may have admitted fewer than two IDs.
      const max=g===s.gen?s.next:Math.max(0,...all.filter(x=>x.gen===g).map(x=>x.serial));
      for(let n=1;n<=max;n++)expected.push(`${g}:${n}`);
    }
    return s.gen>=1&&s.gen<=2&&s.next>=0&&s.next<=2&&
      eq(all.map(key).sort(),expected.sort())&&
      s.queue.every((q,i)=>q.gen===s.gen&&(!i||s.queue[i-1].serial<q.serial))&&
      s.claims.every(c=>!c||(c.gen<=s.gen&&c.revision<=s.revision&&all.some(x=>key(x)===key(c))))&&
      s.revision===all.length+s.delivered.length+(s.gen-1);
  }
  function validate(s,a,t) {
    if(!invariant(t))return false;
    const q=s.queue[0], c=s.claims[a.w];
    if(a.op==="consume") {
      const eligible=!!q&&!!c&&key(q)===key(c)&&c.revision===s.revision;
      if(!eligible)return eq(s,t);
      const claims=s.claims.slice();claims[a.w]=null;
      return eq(t,{...s,revision:s.revision+1,queue:s.queue.slice(1),claims,delivered:[...s.delivered,q]});
    }
    // Independent transition checks for non-consume events.
    if(a.op==="admit")return s.next===2?eq(s,t):eq(t,{...s,next:s.next+1,revision:s.revision+1,queue:[...s.queue,{gen:s.gen,serial:s.next+1}]});
    if(a.op==="restart")return s.gen===2?eq(s,t):eq(t,{...s,gen:2,next:0,revision:s.revision+1,queue:[],discarded:[...s.discarded,...s.queue]});
    const claims=s.claims.slice();
    if(a.op==="observe"&&!c&&q)claims[a.w]={...q,revision:s.revision};
    if(a.op==="cancel")claims[a.w]=null;
    return eq(t,{...s,claims});
  }
  const pending=[start], seen=new Set([JSON.stringify(start)]);
  let transitions=0,denials=0,staleScope=0,staleRevision=0,deliveries=0;
  const killed=new Set(),mutants=["no-scope","no-revision","double-receipt","advance-on-denial"];
  for(let i=0;i<pending.length;i++){
    const s=pending[i];if(!invariant(s))throw Error("bad invariant");
    for(const a of actions){
      const t=step(s,a);transitions++;
      if(!validate(s,a,t))throw Error("bad transition "+JSON.stringify({s,a,t}));
      if(a.op==="consume"){
        if(eq(s,t)){denials++;const c=s.claims[a.w],q=s.queue[0];if(c&&q&&c.serial===q.serial&&c.gen!==q.gen)staleScope++;if(c&&q&&key(c)===key(q)&&c.revision!==s.revision)staleRevision++;}
        else deliveries++;
        for(const m of mutants)if(!validate(s,a,step(s,a,m)))killed.add(m);
      }
      const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);pending.push(t);}
    }
  }
  if(killed.size!==mutants.length||!staleScope||!staleRevision||!deliveries)throw Error("missing witness");
  return {states:seen.size,transitions,denials,staleScope,staleRevision,deliveries,mutants:[...killed].sort()};
}
console.log(JSON.stringify(model(),null,2));
