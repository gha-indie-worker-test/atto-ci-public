// Host-only finite refinement model; not a proof of production parser or ownership.
function verify() {
  const labels=['a','b','c'], values=['a','b','c','z'];
  const env=new Map([['a',4],['b',2],['c',7]]);
  const atoms=[...values.map(x=>({kind:'pun',label:x,value:x})),
    ...labels.flatMap(label=>values.map(value=>({kind:'named',label,value}))),
    ...values.map(value=>({kind:'pos',value}))];
  const expand=xs=>xs.map(x=>x.kind==='pun'?{...x,kind:'named'}:x);
  function bind(xs,mutant='') {
    const slots=new Map(), trace=[], mapped=[]; let next=0, named=false;
    for(const [i,x] of xs.entries()){
      const positional=x.kind==='pos';
      if(positional&&named&&mutant!=='late-positional')return null;
      if(!positional)named=true;
      const slot=positional?labels[next++]:x.label;
      if(!labels.includes(slot)||(!env.has(x.value)&&mutant!=='unbound')||
          (slots.has(slot)&&mutant!=='duplicate'))return null;
      slots.set(slot,x.value);mapped.push({slot,i,value:x.value});
    }
    if(slots.size!==labels.length&&mutant!=='missing')return null;
    const ordered=mutant==='reorder'?[...mapped].sort((a,b)=>labels.indexOf(a.slot)-labels.indexOf(b.slot)):mapped;
    for(const a of ordered)trace.push(a.i);
    return {slots:labels.map(s=>env.get(slots.get(s))??null),trace};
  }
  // Independent inverse-slot oracle: derive each formal's unique source index.
  function oracle(xs){
    const first=xs.findIndex(x=>x.kind!=='pos');
    if(first>=0&&xs.slice(first).some(x=>x.kind==='pos'))return null;
    if(xs.length!==labels.length||xs.some(x=>!env.has(x.value)))return null;
    const actual=xs.map((x,i)=>x.kind==='pos'?labels[i]:x.label);
    if(actual.some(x=>!labels.includes(x)))return null;
    const inverse=labels.map(l=>actual.reduce((a,x,i)=>x===l?[...a,i]:a,[]));
    if(inverse.some(x=>x.length!==1))return null;
    return {slots:inverse.map(([i])=>env.get(xs[i].value)),trace:xs.map((_,i)=>i)};
  }
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  let checked=0,accepted=0,rejected=0;const killed=new Set();
  function visit(xs,remaining){
    const expected=oracle(expand(xs)),actual=bind(xs);
    if(!eq(expected,actual)||!eq(actual,bind(expand(xs))))throw Error('refinement mismatch');
    if(actual===null)rejected++;else accepted++;
    for(const m of ['late-positional','duplicate','unbound','missing','reorder'])
      if(!eq(expected,bind(xs,m)))killed.add(m);
    checked++;
    if(remaining)for(const atom of atoms)visit([...xs,atom],remaining-1);
  }
  visit([],4);
  if(killed.size!==5)throw Error('mutation control not detected: '+[...killed]);
  return {checked,accepted,rejected,mutantsKilled:[...killed].sort(),scope:'three required slots; zero through four actuals; abstract values and source-order trace'};
}
console.log(JSON.stringify(verify()));
