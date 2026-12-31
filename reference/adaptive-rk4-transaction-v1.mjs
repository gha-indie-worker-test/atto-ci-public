// HOST_ONLY: adaptive scalar decay reference; estimator is not a certified global bound.
function adaptiveReference(){
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  function advance(state,end,tol,limits,mutant=""){
    const {t,y,h}=state;
    if(![t,y,h,end,tol,limits.min,limits.max].every(Number.isFinite)||!(end>t&&h>0&&tol>0&&limits.min>0&&limits.max>=limits.min)||!Number.isSafeInteger(limits.retries)||limits.retries<1||limits.retries>64)throw Error("INVALID_INPUT");
    function rk(x,s){
      const k1=-x,k2=-(x+s*k1/2),k3=-(x+s*k2/2),k4=-(x+s*k3);
      return x+s*(k1+2*k2+2*k3+k4)/6;
    }
    let dt=Math.min(h,limits.max,end-t), rejected=0;
    for(let i=0;i<limits.retries;i++){
      if(!(dt>0&&dt>=Math.min(limits.min,end-t)&&t+dt>t&&t+dt<=end))return {kind:"failed",reason:"STEP_FLOOR",state,rejected};
      const full=rk(y,dt),half=rk(rk(y,dt/2),dt/2),err=Math.abs(half-full)/15;
      if(![full,half,err].every(Number.isFinite))return {kind:"failed",reason:"NONFINITE",state,rejected};
      if(err<=tol||mutant==="ignore-tolerance"){
        const next=Math.min(limits.max,Math.max(limits.min,dt*(err===0?2:Math.min(2,Math.max(0.5,0.9*(tol/err)**0.2)))));
        return {kind:"accepted",state:{t:mutant==="skip-time"?t:t+dt,y:half,h:next},dt,err,rejected};
      }
      rejected++;
      if(mutant==="reject-write")state.y=half;
      const smaller=dt/2;
      if(!(smaller>=Math.min(limits.min,end-t)&&smaller<dt))return {kind:"failed",reason:"STEP_FLOOR",state,rejected};
      dt=smaller;
    }
    return {kind:"failed",reason:"RETRY_BUDGET",state,rejected};
  }
  const cfg={min:1e-8,max:1,retries:32};
  function suite(mutant=""){
    let cases=0,rejected=0,accepted=0,maxError=0;
    for(const h of [0.01,0.1,0.5,1])for(const tol of [1e-4,1e-6,1e-8])for(const end of [0.17,0.5,1,2]){
      let s={t:0,y:1,h};let steps=0;
      while(s.t<end){
        const snapshot=JSON.stringify(s), old=s;
        const r=advance(s,end,tol,cfg,mutant);
        assert(JSON.stringify(old)===snapshot,"caller state changed");
        assert(r.kind==="accepted","unexpected failure");
        assert(r.state.t>old.t&&r.state.t<=end,"clock progress/event bound");
        assert(r.err<=tol,"estimator tolerance");
        assert(r.state.y>0&&r.state.y<=old.y,"decay invariant");
        assert(++steps<=10000,"nontermination");
        rejected+=r.rejected;accepted++;s=r.state;
      }
      assert(s.t===end,"event localization");
      const e=Math.abs(s.y-Math.exp(-end));assert(e<=2e-4,"analytical trajectory");maxError=Math.max(maxError,e);cases++;
    }
    const s={t:0,y:1,h:1};const snapshot=JSON.stringify(s);
    const fail=advance(s,1,1e-16,{min:1,max:1,retries:1},mutant);
    assert(fail.kind==="failed"&&JSON.stringify(s)===snapshot&&fail.state===s,"rejected failure atomicity");
    const budget=advance(s,1,1e-16,{min:1e-8,max:1,retries:1},mutant);
    assert(budget.kind==="failed"&&budget.reason==="RETRY_BUDGET"&&JSON.stringify(s)===snapshot,"budget failure atomicity");
    const bad=advance({t:0,y:Number.MAX_VALUE,h:1},1,1e-8,cfg);
    assert(bad.kind==="failed"&&bad.reason==="NONFINITE","nonfinite arithmetic failure");
    assert(rejected>0&&accepted>0,"vacuous campaign");
    return {cases,accepted,rejected,maxError};
  }
  const baseline=suite(),mutations=[];
  for(const m of ["ignore-tolerance","skip-time","reject-write"]){try{suite(m)}catch(e){mutations.push({m,reason:e.message})}}
  assert(mutations.length===3,"surviving mutant");
  return {scope:"HOST_ONLY; scalar decay, step-doubling estimator, no certified error or guest proof",baseline,mutations};
}
console.log(JSON.stringify(adaptiveReference(),null,2));
