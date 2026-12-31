// Serialized preloaded host drain abstraction; not production scheduler proof.
function model() {
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const all=[1,2,3,4], values={1:7,2:7,3:7,4:7};
  const enabled=s=>s.q.map(q=>q[0]).filter(x=>x!==undefined).sort((a,b)=>a-b);
  const sets=Array.from({length:16},(_,mask)=>all.filter((_,i)=>mask&(1<<i)));
  const work=[],seen=new Set(),mutants=["ignore-enabled","ignore-ordinal","ignore-value","fallback-choice","unsticky","prefix-finish","ignore-reserved","advance-on-denial"],killed=new Set();
  const add=s=>{const k=JSON.stringify(s);if(!seen.has(k)){seen.add(k);work.push(s);}};
  for(let a=0;a<=2;a++)for(let b=0;b<=2;b++)for(let pending=0;pending<=1;pending++)for(let limit=0;limit<=4;limit++)
    add({q:[[1,2].slice(0,a),[3,4].slice(0,b)],pending,limit,done:[],status:"running"});
  function transition(s,a,m=""){
    if(s.status!=="running"&&!(m==="unsticky"&&s.status==="failed"))return s;
    const t={...s,q:s.q.map(q=>q.slice()),done:s.done.slice()};
    if(a.kind==="finish"){
      if((m==="prefix-finish"||t.done.length===t.limit&&t.q.every(q=>!q.length))&&(m==="ignore-reserved"||!t.pending))t.status="finished";
      else t.status="failed";
      return t;
    }
    const e=enabled(s);
    const valid=(m==="ignore-ordinal"||a.ordinal===s.done.length)&&s.done.length<s.limit&&
      (m==="ignore-enabled"||same(a.set,e))&&(m==="fallback-choice"||e.includes(a.chosen))&&
      (m==="ignore-value"||a.value===values[a.chosen]);
    const chosen=e.includes(a.chosen)?a.chosen:e[0];
    if(!valid||chosen===undefined){
      t.status="failed";
      if(m==="advance-on-denial"&&e.length){const q=t.q.find(q=>q[0]===e[0]);t.done.push(q.shift());}
      return t;
    }
    const q=t.q.find(q=>q[0]===chosen);t.done.push(q.shift());return t;
  }
  function check(s,a,t){
    if(s.status!=="running")return same(s,t);
    const expected=enabled(s);
    const legal=a.kind==="step"&&a.ordinal===s.done.length&&s.done.length<s.limit&&same(a.set,expected)&&expected.includes(a.chosen)&&a.value===values[a.chosen];
    if(a.kind==="finish"){
      const done=s.done.length===s.limit&&expected.length===0&&s.pending===0;
      return same(t,{...s,status:done?"finished":"failed"});
    }
    if(!legal)return same(t,{...s,status:"failed"});
    return same(t,{...s,q:s.q.map(q=>q[0]===a.chosen?q.slice(1):q),done:[...s.done,a.chosen]});
  }
  let edges=0,denials=0,dispatch=0,finished=0,terminal=0;
  for(let i=0;i<work.length;i++){
    const s=work[i],e=enabled(s);
    if(new Set([...s.done,...s.q.flat()]).size!==s.done.length+s.q.flat().length||s.done.length>s.limit)throw Error("conservation");
    const actions=[{kind:"finish"}];
    for(const set of [...sets,[3,1],[1,1],e])for(const chosen of [...all,99])for(const ordinal of [s.done.length,s.done.length+1])for(const value of [7,8])
      actions.push({kind:"step",set,chosen,ordinal,value});
    for(const a of actions){
      const t=transition(s,a);edges++;
      if(!check(s,a,t))throw Error("refinement "+JSON.stringify({s,a,t}));
      if(s.status!=="running")terminal++;
      else if(t.status==="failed")denials++;
      else if(t.status==="finished")finished++;
      else if(t.done.length>s.done.length)dispatch++;
      for(const m of mutants)if(!killed.has(m)&&!check(s,a,transition(s,a,m)))killed.add(m);
      add(t);
    }
  }
  if(killed.size!==mutants.length||!dispatch||!finished||!denials||!terminal)throw Error("missing coverage "+[...killed]);
  return {states:seen.size,edges,denials,dispatch,finished,terminal,mutants:[...killed].sort()};
}
console.log(JSON.stringify(model(),null,2));
