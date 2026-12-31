// Independent numerical reference; not compiler execution or a validated integrator.
function runNumerics(){
  const finite=a=>Array.isArray(a)&&a.length>0&&Array.from(a).every(Number.isFinite);
  function step(method,f,t,y,h,mutant=""){
    if(!finite(y)||!Number.isFinite(t)||!Number.isFinite(h)||h<=0||!Number.isFinite(t+h)||t+h<=t)throw Error("INVALID_STEP");
    if(method!=="euler"&&method!=="rk4")throw Error("INVALID_METHOD");
    const slope=(s,x)=>{if(!finite(x))throw Error("NONFINITE_STATE");const k=f(s,x.slice());if(!finite(k)||k.length!==y.length)throw Error("INVALID_DERIVATIVE");return k.slice()};
    const add=(a,k,b)=>a.map((v,i)=>v+b*k[i]);
    const k1=slope(t,y);
    let z;
    if(method==="euler")z=add(y,k1,h);
    else if(method==="rk4"){
      const k2=slope(t+h/2,add(y,k1,h/2));
      const k3=slope(t+(mutant==="wrong-time"?0:h/2),add(y,k2,h/2));
      const k4=slope(t+h,add(y,k3,h));
      z=y.map((v,i)=>v+h*(k1[i]+2*k2[i]+2*k3[i]+(mutant==="wrong-weight"?2:1)*k4[i])/6);
    }else throw Error("INVALID_METHOD");
    if(!finite(z))throw Error("NONFINITE_STATE");return z;
  }
  function integrate(method,f,t0,y0,end,n,mutant=""){
    if(!Number.isSafeInteger(n)||n<1||n>100000||!Number.isFinite(t0)||!Number.isFinite(end)||end<=t0)throw Error("INVALID_GRID");
    const h=(end-t0)/n;let y=y0.slice();
    for(let i=0;i<n;i++)y=step(method,f,t0+i*h,y,h,mutant);
    return y;
  }
  function check(c,m){if(!c)throw Error(m)}
  const norm=(a,b)=>Math.max(...a.map((x,i)=>Math.abs(x-b[i])));
  const fixtures=[
    {name:"decay",f:(t,y)=>[-y[0]],init:[1],exact:t=>[Math.exp(-t)]},
    {name:"oscillator",f:(t,y)=>[y[1],-y[0]],init:[1,0],exact:t=>[Math.cos(t),-Math.sin(t)]},
    {name:"periodic-forcing",f:(t,y)=>[-y[0]+Math.cos(t)],init:[0],exact:t=>[(Math.cos(t)+Math.sin(t)-Math.exp(-t))/2]},
    {name:"polynomial-forcing",f:t=>[t*t*t],init:[0],exact:t=>[t**4/4]}
  ];
  function suite(mutant=""){
    const results=[];
    for(const c of fixtures){
      const a=integrate("rk4",c.f,0,c.init,1,16,mutant),b=integrate("rk4",c.f,0,c.init,1,32,mutant);
      const ea=norm(a,c.exact(1)),eb=norm(b,c.exact(1));
      if(c.name==="polynomial-forcing")check(ea<1e-14&&eb<1e-14,"polynomial exactness");
      else check(ea/eb>13&&ea/eb<19&&eb<1e-6,"RK4 convergence "+c.name);
      const e1=norm(integrate("euler",c.f,0,c.init,1,64),c.exact(1)),e2=norm(integrate("euler",c.f,0,c.init,1,128),c.exact(1));
      check(e1/e2>1.8&&e1/e2<2.2,"Euler convergence "+c.name);
      results.push({fixture:c.name,rk4_n16:ea,rk4_n32:eb,euler_ratio:e1/e2});
    }
    return results;
  }
  const results=suite();
  // A legal numerical callback may reuse its output buffer; each stage owns a snapshot.
  for(const c of fixtures){
    const scratch=Array(c.init.length).fill(0);
    const reuse=(t,y)=>{const v=c.f(t,y);for(let i=0;i<v.length;i++)scratch[i]=v[i];return scratch};
    for(const method of ["euler","rk4"]){
      const a=integrate(method,c.f,0,c.init,1,16),b=integrate(method,reuse,0,c.init,1,16);
      check(a.every((v,i)=>Object.is(v,b[i])),"reused derivative buffer changed "+method+" "+c.name);
    }
  }
  let invalidMethodCalls=0;
  try{step("unknown",()=>{invalidMethodCalls++;return [1]},0,[1],1)}catch(e){check(e.message==="INVALID_METHOD","wrong method diagnostic")}
  check(invalidMethodCalls===0,"invalid method executed derivative");
  const rejects=[
    ()=>step("rk4",()=>[NaN],0,[1],1),
    ()=>step("rk4",()=>[1,2],0,[1],1),
    ()=>step("rk4",()=>[1],0,[1],0),
    ()=>step("rk4",()=>[1],1e20,[1],1),
    ()=>step("rk4",()=>[1],0,[Infinity],1),
    ()=>step("rk4",()=>[Number.MAX_VALUE],0,[Number.MAX_VALUE],2),
    ()=>integrate("rk4",()=>[1],0,[1],1,0),
    ()=>step("rk4",()=>[1],0,Array(1),1),
    ()=>step("rk4",()=>Array(1),0,[1],1)
  ];
  for(const r of rejects){let denied=false;try{r()}catch(e){denied=true}check(denied,"missing invalid-input rejection")}
  const initial=[1];step("rk4",(_,y)=>{y[0]=999;return [1]},0,initial,0.1);check(initial[0]===1,"input mutated");
  const witnesses=[];
  for(const m of ["wrong-weight","wrong-time"]){try{suite(m)}catch(e){witnesses.push({mutant:m,property:e.message})}}
  check(witnesses.length===2,"mutation survived");
  // Exact integer checks of R(-z) for z=j/256, 0<=z<=1.
  // Denominator is 24*q^4. This finite check is not a universal proof.
  const q=256n,den=24n*q**4n;
  for(let j=0n;j<=q;j++){
    const num=den-24n*j*q**3n+12n*j*j*q*q-4n*j**3n*q+j**4n;
    check(num>0n&&num<=den,"bounded decay amplification");
    const actual=step("rk4",(_,y)=>[-y[0]],0,[1],Number(j===0n?1n:j)/Number(q))[0];
    if(j!==0n)check(Math.abs(actual-Number(num)/Number(den))<1e-14,"amplification polynomial mismatch");
  }
  return {scope:"REFERENCE_ONLY; host binary64, fixed steps; no guest or certified error bound",results,negativeControls:rejects.length,mutationWitnesses:witnesses,exactRationalPoints:257,callerStatePreserved:true,reusedBufferChecks:8,invalidMethodNoCallback:true};
}
console.log(JSON.stringify(runNumerics(),null,2));
