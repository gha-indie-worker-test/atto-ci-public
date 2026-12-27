// Abstract interleavings and explicit linearization point; no implementation concurrency proof.
function explore(fault=""){
  // Two overlapping publishers, two subscribers of capacity one.
  // Each publish snapshots membership, then commits under a single atomic
  // revalidation/admission boundary. Retry is internal, not a public Full.
  const initial={seq:0,subs:[{epoch:1,active:true,q:0},{epoch:1,active:true,q:0}],pub:[{phase:0,snap:[],result:""},{phase:0,snap:[],result:""}]};
  const key=s=>JSON.stringify(s), copy=s=>JSON.parse(key(s));
  const membership=s=>s.subs.map(x=>x.active?x.epoch:0);
  const ops=[];
  for(let i=0;i<2;i++)for(const k of ["begin","finish","read","leave","rejoin"])ops.push({k,i});
  function step(s,o){
    const n=copy(s),p=n.pub[o.i],a=n.subs[o.i];
    switch(o.k){
      case "begin":if(p.phase===0){p.phase=1;p.snap=membership(n);}break;
      case "finish":{
        if(p.phase!==1)break;
        const now=membership(n);
        if(key(p.snap)!==key(now)&&fault!=="stale_snapshot"){p.snap=now;break;}
        const targets=n.subs.map((x,i)=>({x,i})).filter(({i})=>p.snap[i]!==0);
        p.phase=2;
        if(!targets.length){p.result="EMPTY";break;}
        if(targets.some(({x})=>x.q)){
          p.result="FULL";
          if(fault==="sequence_on_full")n.seq++;
          if(fault==="partial_fanout"){const t=targets.find(({x})=>!x.q);if(t)t.x.q=n.seq+1;}
          break;
        }
        p.result="OK";n.seq++;
        for(const {x} of targets){if(fault==="skip_target"&&x===n.subs[1])continue;x.q=n.seq;}
        break;
      }
      case "read":if(a.active&&a.q)a.q=0;break;
      case "leave":if(a.active){a.active=false;if(fault!=="retained_queue")a.q=0;}break;
      case "rejoin":if(!a.active&&a.epoch===1){a.epoch++;a.active=true;}break;
    }
    return n;
  }
  function verify(s,o,n){
    const check=(ok,msg)=>{if(!ok)throw Error(msg+" "+JSON.stringify({s,o,n}));};
    for(const a of n.subs)check(a.q>=0&&a.q<=n.seq&&(a.active||a.q===0),"queue ownership/sequence");
    if(o.k==="finish"&&s.pub[o.i].phase===1){
      const before=s.pub[o.i],after=n.pub[o.i];
      if(after.phase===1){
        check(key(before.snap)!==key(membership(s))&&key(after.snap)===key(membership(s)),"invalid internal retry");
        check(s.seq===n.seq&&key(s.subs)===key(n.subs),"retry changed visible state");
      }else{
        // Independent abstract sequential publish specification at response
        // boundary; compare complete visible effect, not implementation snapshots.
        const current=s.subs.filter(a=>a.active);
        const expected=!current.length?"EMPTY":current.some(a=>a.q!==0)?"FULL":"OK";
        check(after.result===expected,"nonlinearizable publication response");
        check(key(before.snap)===key(membership(s)),"stale membership committed");
        check(n.seq===s.seq+(expected==="OK"?1:0),"rejected publish consumed sequence");
        for(let i=0;i<2;i++){
          const a=s.subs[i],b=n.subs[i];
          check(a.active===b.active&&a.epoch===b.epoch&&b.q===(expected==="OK"&&a.active?n.seq:a.q),"non-atomic or wrong-incarnation fanout");
        }
      }
    }else check(s.seq===n.seq,"nonpublication consumed sequence");
    if(o.k==="leave"&&s.subs[o.i].active)check(!n.subs[o.i].active&&!n.subs[o.i].q,"retirement queue leak");
  }
  const todo=[initial],seen=new Set([key(initial)]),cover=new Set();let transitions=0;
  for(let j=0;j<todo.length;j++)for(const o of ops){
    const s=todo[j],n=step(s,o);verify(s,o,n);transitions++;
    if(s.pub.every(p=>p.phase===1))cover.add("overlapping_publishers");
    if(o.k==="finish"&&s.pub[o.i].phase===1){
      const a=n.pub[o.i];
      if(a.phase===1&&key(a.snap)!==key(s.pub[o.i].snap))cover.add("membership_retry");
      if(a.phase===2&&a.result==="FULL"&&s.subs.every(x=>x.active)&&s.subs.filter(x=>x.q).length===1)cover.add("one_full_reject_all");
      if(a.phase===2&&a.result==="OK"&&s.subs.every(x=>x.active))cover.add("atomic_two_recipient_commit");
      if(a.phase===2&&a.result==="OK"&&s.subs.some(x=>x.epoch===2&&x.active))cover.add("fresh_incarnation");
      if(a.phase===2&&a.result==="EMPTY")cover.add("empty_fanout");
      if(a.phase===2&&a.result==="OK"&&s.pub[1-o.i].result==="OK")cover.add("two_successes");
    }
    const k=key(n);if(!seen.has(k)){seen.add(k);todo.push(n);}
  }
  if(cover.size!==7)throw Error("missing coverage "+JSON.stringify([...cover]));
  return {states:todo.length,transitions,witnesses:[...cover].sort()};
}
function run(){
  const r=explore(),mutations={};
  for(const f of ["stale_snapshot","sequence_on_full","partial_fanout","skip_target","retained_queue"]){
    let caught=false;try{explore(f)}catch(e){if(e.message.startsWith("missing coverage"))throw e;caught=true;mutations[f]=e.message.split(" {")[0];}
    if(!caught)throw Error("undetected "+f);
  }
  return {...r,mutations,evidence:"BOUNDED_ABSTRACT_INTERLEAVINGS_ONLY"};
}
console.log(JSON.stringify(run(),null,2));
