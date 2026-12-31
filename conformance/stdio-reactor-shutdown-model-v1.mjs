// HOST_ONLY: finite shutdown abstraction, not scheduler or OS evidence.
function verify(){
  // Two independent finite endpoints, two admitted two-byte records each.
  // Offset represents physically delivered bytes, not producer admission.
  const initial={sealed:false,ends:[{n:0,pos:0,failed:false,active:false},{n:0,pos:0,failed:false,active:false}],exit:null};
  const key=s=>JSON.stringify(s), copy=s=>JSON.parse(key(s));
  const check=(b,m)=>{if(!b)throw Error(m)};
  function status(s){return s.ends.some(e=>e.failed)?"failure":s.sealed&&s.ends.every(e=>e.pos===2*e.n&&!e.active)?"success":"pending"}
  function invariant(s){for(const e of s.ends){check(e.n<=2&&e.pos<=2*e.n,"budget/prefix");check(!e.active||e.pos<2*e.n||e.failed,"active charge");}
    if(s.exit==="success")check(status(s)==="success","false success");
    if(s.exit==="failure")check(status(s)==="failure","false failure");}
  function next(s){if(s.exit)return [];const out=[];
    const add=(label,change)=>{const t=copy(s);change(t);out.push([label,t]);};
    if(!s.sealed)add("seal",t=>t.sealed=true);
    for(let i=0;i<2;i++){const e=s.ends[i];
      if(!s.sealed&&!e.failed&&e.n<2)add("admit",t=>t.ends[i].n++);
      if(!e.failed&&!e.active&&e.pos<2*e.n)add("start",t=>t.ends[i].active=true);
      if(e.active&&!e.failed)add("byte",t=>{const x=t.ends[i];x.pos++;if(x.pos%2===0)x.active=false;});
      if(!e.failed)add("fail",t=>t.ends[i].failed=true);
      if(e.active&&e.failed)add("retire",t=>t.ends[i].active=false);
    }
    if(s.sealed&&status(s)!=="pending")add("exit",t=>t.exit=status(t));
    return out;
  }
  const work=[initial],seen=new Set([key(initial)]);let edges=0,success=0,failure=0,retire=0;
  for(let j=0;j<work.length;j++){const s=work[j];invariant(s);if(s.exit==="success")success++;if(s.exit==="failure")failure++;
    for(const [op,t] of next(s)){invariant(t);edges++;
      for(let i=0;i<2;i++){const a=s.ends[i],b=t.ends[i];check(!a.failed||b.failed,"failure not sticky");check(b.pos>=a.pos,"prefix rollback");if(s.sealed)check(a.n===b.n,"post-seal admission");}
      if(op==="retire"){retire++;check(status(t)==="failure","late retirement cannot succeed");}
      const k=key(t);if(!seen.has(k)){seen.add(k);work.push(t);}
    }
  }
  // Negative controls exercise the same exit invariant.
  const mutants=[{...initial,exit:"success"},{...initial,sealed:true,ends:[{n:1,pos:0,failed:false,active:false},initial.ends[1]],exit:"success"},{...initial,sealed:true,ends:[{n:0,pos:0,failed:true,active:false},initial.ends[1]],exit:"success"}];
  for(const m of mutants){let rejected=false;try{invariant(m)}catch{rejected=true}check(rejected,"false-success mutant survived");}
  check(success>0&&failure>0&&retire>0,"vacuous model");
  return {states:seen.size,transitions:edges,successful_exits:success,failed_exits:failure,late_retirements:retire,negative_controls:mutants.length,guest_executions:0};
}
console.log(JSON.stringify(verify()));
