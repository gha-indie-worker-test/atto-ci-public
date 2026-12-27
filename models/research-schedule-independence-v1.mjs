// Research draft: Bound schedule reduction with conservative independence oracle
// Companion to atto-spec deterministic-actor-execution-v1; not a full DPOR algorithm. Only atomic finite read/write actions.
// Scope: host-only finite oracle. NOT guest/compiler/runtime evidence or a general proof.
// Run: node models/research-schedule-independence-v1.mjs
// Wave 2: stronger finite model and regression assertions; not guest evidence.
(function suite(){
 const check=(x,m)=>{if(!x)throw Error(m)};
 function footprints(a){if(a.kind!=="add"||!["x","y"].includes(a.cell)||!Number.isSafeInteger(a.delta)||Math.abs(a.delta)>2||!Number.isSafeInteger(a.actor))return null;return {read:[a.cell],write:[a.cell]};}
 function independent(a,b){const x=footprints(a),y=footprints(b);return !!x&&!!y&&a.actor!==b.actor&&x.write[0]!==y.write[0];}
 function step(s,a){if(!footprints(a))throw Error("unsupported action");return {...s,[a.cell]:s[a.cell]+a.delta};}
 const actions=[];for(const actor of [1,2])for(const cell of ["x","y"])for(let delta=-2;delta<=2;delta++)actions.push({kind:"add",actor,cell,delta});
 let commutes=0;for(const a of actions)for(const b of actions)if(independent(a,b))for(let x=-2;x<=2;x++)for(let y=-2;y<=2;y++){const s={x,y};check(JSON.stringify(step(step(s,a),b))===JSON.stringify(step(step(s,b),a)),"independent commutation");commutes++;}
 check(commutes===2500,"coverage count");const a=actions[0],b={...a,actor:2,cell:"y"};
 check(independent(a,b),"disjoint");check(!independent(a,{...b,cell:"x"}),"conflict");check(!independent(a,{...b,actor:1}),"same actor");check(!independent(a,{...b,kind:"foreign"}),"unknown effect");
})();
console.log("host model assertions passed");

// Exhaustive bounded trace-equivalence check; no guest execution or DPOR completeness claim.
function auditTraceClasses() {
  // Closed model: two actors, two ordered operations each, two Boolean cells.
  // Reads are observable by operation ID. Writes overwrite; no mailbox/weak memory.
  const ops=[["r",0,0],["r",1,0],["w",0,0],["w",0,1],["w",1,0],["w",1,1]];
  const schedules=[[0,1,2,3],[0,2,1,3],[0,2,3,1],[2,0,1,3],[2,0,3,1],[2,3,0,1]];
  const check=(ok,msg)=>{if(!ok)throw Error(msg)};
  const independent=(p,i,j,mutant=false)=>((i<2)!==(j<2))&&(p[i][1]!==p[j][1]||(p[i][0]==="r"&&p[j][0]==="r")||(mutant&&(p[i][0]==="r"||p[j][0]==="r")));
  function key(p,s,mutant=false){
    // Preserve the order of every dependent pair, not just the last write.
    let k="";
    for(let i=0;i<4;i++)for(let j=i+1;j<4;j++)if(!independent(p,i,j,mutant))k+=s.indexOf(i)<s.indexOf(j)?"1":"0";
    return k;
  }
  function outcome(p,s,initial){
    const cells=[initial&1,(initial>>1)&1], seen=[-1,-1,-1,-1];
    for(const i of s){const [kind,cell,v]=p[i];if(kind==="r")seen[i]=cells[cell];else cells[cell]=v;}
    return JSON.stringify([cells,seen]);
  }
  let programs=0,checks=0,classes=0,mutantWitnesses=0,reduced=0;
  for(const a of ops)for(const b of ops)for(const c of ops)for(const d of ops){
    const p=[a,b,c,d];programs++;
    // Independent reference: enumerate connected components of legal adjacent swaps.
    const component=Array(6).fill(-1);let count=0;
    for(let i=0;i<6;i++){if(component[i]!==-1)continue;
      const todo=[i];component[i]=count++;
      while(todo.length){const j=todo.pop(),s=schedules[j];
        for(let k=0;k<3;k++){const u=s[k],v=s[k+1];if(!independent(p,u,v))continue;
          const t=s.slice();t[k]=v;t[k+1]=u;
          const l=schedules.findIndex(x=>x.every((z,m)=>z===t[m]));check(l>=0,"illegal swap");
          if(component[l]===-1){component[l]=component[j];todo.push(l);}
          else check(component[l]===component[j],"component conflict");
        }
      }
    }
    classes+=count;reduced+=6-count;
    const keys=schedules.map(s=>key(p,s));
    for(let i=0;i<6;i++)for(let j=0;j<6;j++){
      check((keys[i]===keys[j])===(component[i]===component[j]),"trace key vs swap closure");
      for(let init=0;init<4;init++){
        const x=outcome(p,schedules[i],init),y=outcome(p,schedules[j],init);
        if(keys[i]===keys[j])check(x===y,"observation changed");
        if(key(p,schedules[i],true)===key(p,schedules[j],true)&&x!==y)mutantWitnesses++;
        checks++;
      }
    }
  }
  check(programs===1296&&checks===186624&&reduced>0&&mutantWitnesses>0,"nonvacuity");
  return {programs,schedulesPerProgram:6,pairInitialChecks:checks,classes,reduced,mutantWitnesses};
}
console.log(JSON.stringify(auditTraceClasses()));
