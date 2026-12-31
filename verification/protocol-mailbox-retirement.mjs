// Bounded abstract sealed-stop model: two fixed, one-shot protocol operations.
// Logical cancellation never acknowledges physical work. Not scheduler refinement.
// phase: prepared=0 queued=1 acquired=2 callback_complete=3 retired=4
// logical: pending=0 cancelled=1 replied=2. Per-slot admitted/released bits.
const initial = [0,0,0,0,0,0,0,0,0,0];
const ops = ['admit','acquire','cancel','abandon','complete','cleanup'];
const events = ['close','stop',...ops.flatMap(op=>[op+'0',op+'1'])];
const key = s => s.join(',');
const slot = (s,i) => s.slice(2+4*i,6+4*i);
function next(s,event,mutation) {
  if(s[1]) return null;
  const t=s.slice();
  if(event==='close') { if(s[0])return null; t[0]=1; return t; }
  if(event==='stop') {
    if(!s[0]||![0,1].every(i=>mutation==='early_stop'?slot(s,i)[1]!==0:slot(s,i)[0]===4))return null;
    t[1]=1;return t;
  }
  const i=Number(event.slice(-1)), op=event.slice(0,-1), k=2+4*i;
  const [p,l,a,r]=slot(s,i);
  if(op==='admit'&&p===0&&l===0&&!s[0]) {t[k]=1;t[k+2]=1;}
  else if(op==='acquire'&&p===1&&(l===0||mutation==='acquire_cancelled')&&!s[0])t[k]=2;
  else if(op==='cancel'&&l===0&&p<4){t[k+1]=1;if(p===0)t[k]=4;else if(mutation==='cancel_refund')t[k+3]=1;}
  else if(op==='abandon'&&p===1&&(s[0]||l===1)&&mutation!=='no_abandon'){t[k]=4;t[k+1]=1;t[k+3]=1;}
  else if(op==='complete'&&p===2){t[k]=3;if(mutation==='callback_refund')t[k+3]=1;}
  else if(op==='cleanup'&&p===3){t[k]=4;t[k+1]=l===0?2:l;t[k+3]=1;if(mutation==='peer_release')t[2+4*(1-i)+3]=1;}
  else return null;
  return t;
}
function invariant(s,t,event){
  if(t[0]<s[0]||t[1]<s[1])throw Error('nonmonotonic close');
  for(let i=0;i<2;i++){
    const [p,l,a,r]=slot(t,i),[old,logical,admitted,released]=slot(s,i);
    if(r>a||a<admitted||r<released||a-r!==Number(p>=1&&p<=3))throw Error('physical debt mismatch');
    if(logical!==0&&l!==logical)throw Error('logical settlement replay');
    if(p<old)throw Error('phase regression');
    if(old===1&&p===2&&(logical!==0||s[0]))throw Error('acquisition after cancellation or close');
    if(r!==released&&event!==`abandon${i}`&&event!==`cleanup${i}`)throw Error('unowned release');
    if(p===4&&l===0)throw Error('unsettled retirement');
    if(t[1]&&(p!==4||a!==r||l===0))throw Error('premature STOP');
  }
}
function explore(mutation='correct'){
  const states=[initial], seen=new Map([[key(initial),0]]), pred=[[]], reverse=[[]];
  let edges=0,denied=0;
  for(let n=0;n<states.length;n++)for(const e of events){
    const s=states[n],t=next(s,e,mutation);if(!t){denied++;continue;}
    try{invariant(s,t,e);}catch(err){return {reason:err.message,trace:[...pred[n],e]};}
    let id=seen.get(key(t));if(id===undefined){id=states.length;states.push(t);seen.set(key(t),id);pred.push([...pred[n],e]);reverse.push([]);}
    reverse[id].push(n);edges++;
  }
  const drain=new Set();const work=[];for(let n=0;n<states.length;n++)if(states[n][1]){drain.add(n);work.push(n);}
  for(let n=0;n<work.length;n++)for(const p of reverse[work[n]])if(!drain.has(p)){drain.add(p);work.push(p);}
  if(drain.size!==states.length){const n=states.findIndex((_,i)=>!drain.has(i));return {reason:'no path to STOP',trace:pred[n]};}
  return {states:states.length,edges,denied,drain:drain.size};
}
const baseline=explore();if(!baseline.states)throw Error(JSON.stringify(baseline));
const mutants=Object.fromEntries(['early_stop','acquire_cancelled','cancel_refund','callback_refund','peer_release','no_abandon'].map(m=>[m,explore(m)]));
for(const [m,result] of Object.entries(mutants))if(!result.reason)throw Error('surviving mutant '+m);
console.log(JSON.stringify({baseline,mutants}));
