function frameModel(){
  const D=[-2,0,2], M=[0,1,2], ops=["add","sub","trap"];
  const arith=(a,b,op)=>{let v=op==="add"?a+b:a-b;return op==="trap"||v< -2||v>2?null:v};
  function body(slots,op,trace,mutant){
    trace.push(["init",slots[0],slots[1],op]);
    const x=arith(slots[0],slots[1],op);
    if(x===null && mutant!=="skip-init-trap")return ["init-trap",null,trace];
    trace.push(["result",slots[2],x]);
    return ["ok",slots[2],trace];
  }
  function original(values,mask,map,op){
    const trace=[],outer=[];
    for(let i=0;i<3;i++){trace.push(["arg",i,values[i]]);if(mask&(1<<i))return ["arg-trap",i,trace];outer.push(values[i]);}
    const inner=map.map(i=>outer[i]);
    return body(inner,op,trace,"");
  }
  function fused(values,mask,op,mutant="",caller=[9,8,7]){
    const trace=[],slots=[];
    for(let i=0;i<3;i++){
      if(mutant==="drop-arg"&&i===1){slots.push(0);continue;}
      trace.push(["arg",i,values[i]]);
      if(mask&(1<<i))return ["arg-trap",i,trace];
      slots.push(values[i]);
    }
    return body(mutant==="caller-slot"?caller:slots,op,trace,mutant);
  }
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  let admitted=0,denied=0,ok=0,argTrap=0,initTrap=0;
  const mutants={"drop-arg":0,"caller-slot":0,"skip-init-trap":0,"ignore-mapping":0};
  for(const a of D)for(const b of D)for(const c of D)for(let mask=0;mask<8;mask++)
  for(const x of M)for(const y of M)for(const z of M)for(const op of ops){
    const values=[a,b,c],map=[x,y,z],ref=original(values,mask,map,op);
    if(x===0&&y===1&&z===2){
      const actual=fused(values,mask,op);
      if(!same(ref,actual))throw Error("identity fusion mismatch");
      admitted++;if(ref[0]==="ok")ok++;else if(ref[0]==="arg-trap")argTrap++;else initTrap++;
      for(const m of ["drop-arg","caller-slot","skip-init-trap"])if(!same(ref,fused(values,mask,op,m)))mutants[m]++;
    }else{
      denied++;if(!same(ref,fused(values,mask,op)))mutants["ignore-mapping"]++;
    }
  }
  if(admitted!==648||denied!==16848||ok+argTrap+initTrap!==admitted||Object.values(mutants).some(x=>x===0))throw Error("coverage");
  return {admitted,denied,ok,argTrap,initTrap,mutants};
}
console.log(JSON.stringify(frameModel()));
