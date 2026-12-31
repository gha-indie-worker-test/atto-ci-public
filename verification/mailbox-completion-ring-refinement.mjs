// Bounded, serialized completion-window refinement. Models the native ring
// and an independent full-history oracle, not concrete thread synchronization.
// Reduced ceilings retain the production rule that the ceiling is a sentinel.
const events = max => ['reserve','cancel','publish','fault',...Array.from({length:max},(_,i)=>i+1).flatMap(n=>['ack:'+n,'abort:'+n])];
function ringInitial(window){return {next:1,watermark:0,prep:0,firstAbort:0,done:Array(window).fill(0)};}
function oracleInitial(max){return {history:Array(max).fill(0),prep:0,published:0};}
function ringStep(old,event,window,max,mutant){
  const s={...old,done:[...old.done]};let result='ok';
  if(event==='reserve'){
    if(s.next===max)result='exhausted';
    else if(s.next-1-s.watermark+(mutant==='omit_prep'?0:s.prep)>=window)result='full';
    else s.prep++;
  }else if(event==='cancel'){
    if(!s.prep)result='invalid';else s.prep--;
  }else if(event==='publish'||event==='fault'){
    if(!s.prep)result='invalid';
    else if(s.next===max)result='exhausted';
    else if(event==='fault'&&mutant!=='fault_consumes')result='fault';
    else {result='id:'+s.next;s.next++;s.prep--;}
  }else{
    const [kind,raw]=event.split(':');const n=Number(raw);
    const index=n%window;
    if(n<=s.watermark||n>=s.next||s.done[index])result='invalid';
    else {
      s.done[index]=kind==='abort'?2:1;
      if(kind==='abort'&&mutant!=='forget_abort'&&(!s.firstAbort||n<s.firstAbort))s.firstAbort=n;
      while(s.watermark+1<s.next){
        const slot=(s.watermark+1)%window;
        if(!s.done[slot]&&mutant!=='skip_gap')break;
        s.done[slot]=0;s.watermark++;
      }
    }
  }
  return [s,result];
}
function oracleWatermark(s){
  const index=s.history.slice(0,s.published).findIndex(v=>v===0);
  return index<0?s.published:index;
}
function oracleStep(old,event,window,max){
  const s={...old,history:[...old.history]};let result='ok';
  if(event==='reserve'){
    if(s.published===max-1)result='exhausted';
    else if(s.published-oracleWatermark(s)+s.prep===window)result='full';
    else s.prep++;
  }else if(event==='cancel'){
    if(s.prep===0)result='invalid';else s.prep--;
  }else if(event==='publish'||event==='fault'){
    if(s.prep===0)result='invalid';
    else if(s.published===max-1)result='exhausted';
    else if(event==='fault')result='fault';
    else {s.published++;s.prep--;result='id:'+s.published;}
  }else{
    const [kind,raw]=event.split(':');const i=Number(raw)-1;
    if(i>=s.published||s.history[i]!==0)result='invalid';
    else s.history[i]=kind==='abort'?2:1;
  }
  return [s,result];
}
function ringDrain(s,n){
  if(n>=s.next)return 'invalid';
  if(n>s.watermark)return 'pending';
  return s.firstAbort&&s.firstAbort<=n?'aborted':'delivered';
}
function oracleDrain(s,n){
  if(n>s.published)return 'invalid';
  const prefix=s.history.slice(0,n);
  return prefix.includes(0)?'pending':prefix.includes(2)?'aborted':'delivered';
}
function compare(r,o,window,max){
  if(r.next-1!==o.published||r.watermark!==oracleWatermark(o)||r.prep!==o.prep)return 'counter or watermark mismatch';
  if(r.next-1-r.watermark+r.prep>window)return 'window overcommit';
  for(let n=0;n<=max;n++)if(ringDrain(r,n)!==oracleDrain(o,n))return 'drain mismatch';
  for(let n=r.watermark+1;n<r.next;n++)if(r.done[n%window]!==o.history[n-1])return 'ring slot mismatch';
  return null;
}
function explore(window,max,mutant='correct'){
  const start=[ringInitial(window),oracleInitial(max)];
  const work=[start],paths=[[]],seen=new Set([JSON.stringify(start)]);
  let comparisons=0,drains=0;
  for(let i=0;i<work.length;i++){
    const [r,o]=work[i];
    for(const event of events(max)){
      const [nr,rr]=ringStep(r,event,window,max,mutant);
      const [no,ro]=oracleStep(o,event,window,max);
      comparisons++;drains+=max+1;
      const reason=rr!==ro?'event result mismatch':compare(nr,no,window,max);
      if(reason)return {reason,trace:[...paths[i],event],window,max};
      const k=JSON.stringify([nr,no]);
      if(!seen.has(k)){seen.add(k);work.push([nr,no]);paths.push([...paths[i],event]);}
    }
  }
  return {states:work.length,comparisons,drains};
}
const baseline={states:0,comparisons:0,drains:0};
for(let w=1;w<=3;w++)for(let max=2;max<=7;max++){
  const result=explore(w,max);
  if(result.reason)throw Error(JSON.stringify(result));
  for(const k of Object.keys(baseline))baseline[k]+=result[k];
}
const mutants=Object.fromEntries(['omit_prep','fault_consumes','forget_abort','skip_gap'].map(m=>[m,explore(3,7,m)]));
for(const [m,v] of Object.entries(mutants))if(!v.reason)throw Error('surviving mutant '+m);
console.log(JSON.stringify({baseline,mutants}));
