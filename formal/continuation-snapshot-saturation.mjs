const result=(function verify(){
  // Bounded reference only: atomic operations, coherent snapshots, two slots.
  // At saturation, admission is disabled, but close/retire/settle still work.
  const key=JSON.stringify,copy=x=>JSON.parse(key(x));
  function explore(cap,limit,mutant=""){
    const init={v:0,closed:false,slots:[0,0],snap:null};
    const queue=[init], seen=new Map([[key(init),null]]);
    const actions=[{op:"read"},{op:"drop"},{op:"close"},...Array.from({length:2},(_,i)=>["commit","retire","settle"].map(op=>({op,i}))).flat()];
    let attempts=0, edges=0, witness={saturatedDrain:false,staleDenial:false,closedDrain:false,exhaustionDenial:false};
    const busy=s=>s.slots.filter(p=>p===1||p===2).length;
    const eligible=(s,i)=>!s.closed&&s.v<limit&&busy(s)<cap&&s.slots[i]===0;
    function step(s,a){
      const t=copy(s),{op,i}=a;
      const bump=()=>{t.v=mutant==="wrap"?(s.v+1)%(limit+1):Math.min(limit,s.v+1)};
      if(op==="read"){t.snap={v:s.v,closed:s.closed,slots:[...s.slots]};return t;}
      if(op==="drop"){t.snap=null;return t;}
      if(op==="close"&&!s.closed){t.closed=true;bump();return t;}
      if(op==="commit"&&s.snap){
        const old=s.snap;
        const oldOK=(mutant==="ignore-close"||!old.closed)&&(mutant==="allow-saturated"||old.v<limit)&&busy(old)<cap&&old.slots[i]===0;
        if(oldOK&&(mutant==="stale-version"||old.v===s.v)&&(mutant==="allow-saturated"||s.v<limit)&&s.slots[i]===0){
          t.slots[i]=1;bump();
        }
      }
      if(op==="retire"&&s.slots[i]===1&&!(mutant==="block-drain"&&s.v===limit)){t.slots[i]=mutant==="early-refund"?3:2;bump();}
      if(op==="settle"&&s.slots[i]===2&&!(mutant==="block-drain"&&s.v===limit)){t.slots[i]=3;bump();}
      return t;
    }
    function check(s,t,a){
      const {op,i}=a, changed=key(s)!==key(t);
      if(t.v<s.v||t.v>limit)return "version-bound";
      if(s.closed&&!t.closed)return "irreversible-close";
      if(busy(t)>cap)return "capacity";
      if(op==="commit"){
        const permitted=!!s.snap&&eligible(s.snap,i)&&s.snap.v===s.v&&eligible(s,i);
        if(changed!==permitted)return "admission";
        if(changed&&busy(t)!==busy(s)+1)return "admission-charge";
      }
      if(op==="retire"&&s.slots[i]===1){
        if(!changed||t.slots[i]!==2||busy(t)!==busy(s))return "retirement-debt";
      }
      if(op==="settle"&&s.slots[i]===2){
        if(!changed||t.slots[i]!==3||busy(t)!==busy(s)-1)return "settlement";
      }
      if(["commit","retire","settle"].includes(op)&&t.slots[1-i]!==s.slots[1-i])return "foreign-slot";
      if(!["read","drop"].includes(op)&&changed&&t.v!==Math.min(limit,s.v+1))return "version-step";
      return null;
    }
    for(let q=0;q<queue.length;q++){
      const s=queue[q],sk=key(s);
      for(const a of actions){
        attempts++;const t=step(s,a),tk=key(t),changed=tk!==sk,err=check(s,t,a);
        if(err){const trace=[a];let cur=sk;while(seen.get(cur)){const [prev,act]=seen.get(cur);trace.push(act);cur=prev;}return {mutant,err,trace:trace.reverse(),cap,limit};}
        witness.saturatedDrain ||= s.v===limit&&["retire","settle"].includes(a.op)&&changed;
        witness.closedDrain ||= s.closed&&["retire","settle"].includes(a.op)&&changed;
        witness.staleDenial ||= a.op==="commit"&&!!s.snap&&eligible(s.snap,a.i)&&s.snap.v!==s.v&&!changed;
        witness.exhaustionDenial ||= a.op==="commit"&&s.v===limit&&!!s.snap&&s.snap.v===limit&&!s.closed&&busy(s)<cap&&s.slots[a.i]===0&&!changed;
        if(changed){edges++;if(!seen.has(tk)){seen.set(tk,[sk,a]);queue.push(t);}}
      }
    }
    return {states:seen.size,attempts,edges,witness};
  }
  const totals={profiles:0,states:0,attempts:0,edges:0,witness:{saturatedDrain:false,staleDenial:false,closedDrain:false,exhaustionDenial:false}};
  for(let cap=0;cap<=2;cap++)for(let lim=1;lim<=5;lim++){
    const x=explore(cap,lim);if(x.err)throw Error(key(x));totals.profiles++;for(const k of ["states","attempts","edges"])totals[k]+=x[k];for(const k in totals.witness)totals.witness[k] ||= x.witness[k];
  }
  if(Object.values(totals.witness).some(x=>!x))throw Error("missing reachable witness "+key(totals));
  const mutants={"wrap":"version-bound","allow-saturated":"admission","stale-version":"admission","ignore-close":"admission","early-refund":"retirement-debt","block-drain":"retirement-debt"};
  const failures=[];
  for(const [m,expected] of Object.entries(mutants)){
    let f=null;
    for(let cap=1;cap<=2&&!f;cap++)for(let lim=1;lim<=5&&!f;lim++){const x=explore(cap,lim,m);if(x.err)f=x;}
    if(!f||f.err!==expected)throw Error("mutation control "+m+" "+key(f));
    failures.push(f);
  }
  return {summary:{...totals,mutants:failures.length},counterexamples:failures};
})();
console.log(JSON.stringify(result));
