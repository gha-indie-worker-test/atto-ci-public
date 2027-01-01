// Bounded structured-scope join reference: two reusable child slots,
// four globally unique tickets, atomic transitions and trusted physical receipts.
// Model only: no runtime, NativeAOT, memory-ordering, or liveness certification.
function verifyScope() {
  const LIMIT=4, initial={closing:false,disposed:false,next:0,debt:0,slots:[[0,0],[0,0]]};
  // phase 0 empty, 1 running, 2 logical completion, 3 physical completion pending settlement.
  const actions=[{op:"cancel"},{op:"dispose"}];
  for(let i=0;i<2;i++){
    actions.push({op:"spawn",i});
    for(let ticket=0;ticket<=LIMIT;ticket++)
      for(const op of ["finish","physical","settle"])actions.push({op,i,ticket});
  }
  function step(s,a,mutation=""){
    const t={...s,slots:s.slots.map(x=>x.slice())};let ok=false;
    const [p,k]=a.i===undefined?[0,0]:s.slots[a.i];
    const authentic=mutation==="ignore_ticket"||a.ticket===k;
    if(a.op==="cancel"&&!s.closing){t.closing=true;ok=true;}
    if(a.op==="dispose"&&s.closing&&!s.disposed&&(s.debt===0||mutation==="early_dispose")){t.disposed=true;ok=true;}
    if(a.op==="spawn"&&(!s.closing||mutation==="spawn_closed")&&!s.disposed&&p===0&&(s.next<LIMIT||mutation==="wrap")){
      t.next=s.next===LIMIT?1:s.next+1;t.slots[a.i]=[1,t.next];t.debt++;ok=true;
    }
    if(a.op==="finish"&&p===1&&authentic){
      t.slots[a.i]=mutation==="logical_refund"?[0,0]:[2,k];
      if(mutation==="logical_refund")t.debt--;ok=true;
    }
    if(a.op==="physical"&&p===2&&authentic){t.slots[a.i]=[3,k];ok=true;}
    if(a.op==="settle"&&authentic&&(p===3||(mutation==="early_settle"&&p===2))){
      t.slots[a.i]=[0,0];t.debt--;ok=true;
    }
    return {t,ok};
  }
  // Independent acceptance oracle and frame/accounting obligations.
  const allowed={finish:1,physical:2,settle:3};
  function check(s,a,r){
    const t=r.t,[p,k]=a.i===undefined?[0,0]:s.slots[a.i];
    const occupied=t.slots.filter(x=>x[0]!==0);
    if(t.debt!==occupied.length||t.debt<0||t.debt>2)return "debt";
    if(t.disposed&&(!t.closing||t.debt!==0))return "join-before-dispose";
    if(t.next<s.next||t.next>LIMIT||s.closing&&!t.closing||s.disposed&&!t.disposed)return "monotonicity";
    if(new Set(occupied.map(x=>x[1])).size!==occupied.length||occupied.some(x=>x[1]<1||x[1]>t.next))return "ticket-identity";
    let expected=false;
    if(a.op==="cancel")expected=!s.closing;
    else if(a.op==="dispose")expected=s.closing&&!s.disposed&&s.slots.every(x=>x[0]===0);
    else if(a.op==="spawn")expected=!s.closing&&!s.disposed&&p===0&&s.next<LIMIT;
    else expected=p===allowed[a.op]&&k===a.ticket;
    if(r.ok!==expected)return "admission";
    if(!expected&&JSON.stringify(s)!==JSON.stringify(t))return "denial-stutter";
    if(expected&&a.i!==undefined){
      if(JSON.stringify(t.slots[1-a.i])!==JSON.stringify(s.slots[1-a.i]))return "peer-frame";
      const want=a.op==="spawn"?[1,s.next+1]:a.op==="settle"?[0,0]:[p+1,k];
      if(JSON.stringify(t.slots[a.i])!==JSON.stringify(want))return "phase-refinement";
      if(t.debt!==s.debt+(a.op==="spawn"?1:a.op==="settle"?-1:0))return "exact-refund";
    }
    return null;
  }
  function walk(mut=""){
    const key=JSON.stringify,seen=new Set([key(initial)]),q=[{s:initial,trace:[]}],w=new Set();let transitions=0;
    for(let n=0;n<q.length;n++){
      const {s,trace}=q[n];
      for(const a of actions){
        const r=step(s,a,mut),t=r.t;transitions++;
        const bad=check(s,a,r);if(bad)return {bad,trace:[...trace,a]};
        if(a.op==="dispose"&&s.closing&&s.debt&&!r.ok)w.add("join-blocked");
        if(a.op==="dispose"&&r.ok)w.add("join-complete");
        if(a.op==="settle"&&s.closing&&r.ok)w.add("closed-drain");
        if(a.op==="finish"&&s.slots[a.i][0]===1&&a.ticket!==s.slots[a.i][1]&&!r.ok)w.add("foreign-or-stale-denial");
        if(a.op==="spawn"&&s.next===LIMIT&&!s.closing&&s.slots[a.i][0]===0&&!r.ok)w.add("ticket-exhaustion");
        if(a.op==="settle"&&s.slots[a.i][0]===2&&!r.ok)w.add("physical-before-refund");
        if(a.op==="spawn"&&r.ok&&s.debt===1)w.add("two-live-children");
        const k=key(t);if(!seen.has(k)){seen.add(k);q.push({s:t,trace:[...trace,a]});}
      }
    }
    return {states:seen.size,transitions,witnesses:[...w].sort()};
  }
  const baseline=walk();
  if(baseline.bad||baseline.witnesses.length!==7)throw Error(JSON.stringify(baseline));
  const mutants=["ignore_ticket","early_dispose","spawn_closed","wrap","logical_refund","early_settle"].map(name=>({name,...walk(name)}));
  if(mutants.some(x=>!x.bad))throw Error("mutation survived");
  return {baseline,mutants};
}
console.log(JSON.stringify(verifyScope(),null,2));
