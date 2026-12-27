// Synthetic abstract reference model. A receipt means all ownership retired, not callback-thread quiescence.
// Assumes ticket authenticity, atomic microsteps and nonthrowing cleanup. No production qualification.
export function checkInterleavings(){
 const init={epoch:0,d:0,s:-1,closed:false,reported:false,created:1,pending:0,retired:0,read:[null,null],clean:[-1,-1]};
 const bit=i=>i<0?0:1<<i;
 const key=s=>JSON.stringify(s);
 const actions=[{op:'begin'},{op:'close'},{op:'receipt'}];
 for(let w=0;w<2;w++){
  for(let t=1;t<=2;t++)for(const kind of ['commit','cancel'])actions.push({op:'read',w,t,kind});
  actions.push({op:'finish',w},{op:'clean',w});
  for(let id=0;id<3;id++)actions.push({op:'claim',w,id});
 }
 function step(s,a,m){
  const n={...s,read:s.read.slice(),clean:s.clean.slice()};
  const enqueue=id=>n.pending|=bit(id);
  switch(a.op){
   case 'begin':
    if(s.closed||s.s>=0||s.epoch===2)return null;
    n.epoch++;n.s=n.epoch;n.created|=bit(n.s);break;
   case 'close':
    if(s.closed)return null;
    n.closed=true;enqueue(s.d);enqueue(s.s);n.d=n.s=-1;break;
   case 'receipt':
    if(!s.closed||s.reported||((s.pending||s.clean.some(i=>i>=0))&&m!=='early_receipt'))return null;
    n.reported=true;break;
   case 'read':
    if(s.read[a.w]!==null)return null;
    n.read[a.w]={t:a.t,kind:a.kind,observed:!s.closed&&s.s===a.t};break;
   case 'finish': {
    const r=s.read[a.w];if(!r)return null;
    n.read[a.w]=null;
    const accept=m==='stale_snapshot'?r.observed:!s.closed&&s.s===r.t;
    if(!accept)break;
    if(r.kind==='commit'){enqueue(s.d);n.d=s.s;}
    else enqueue(s.s);
    n.s=-1;break;
   }
   case 'claim':
    if(s.clean[a.w]>=0||!(s.pending&bit(a.id)))return null;
    if(m!=='double_claim')n.pending&=~bit(a.id);
    n.clean[a.w]=a.id;break;
   case 'clean':{
    const id=s.clean[a.w];if(id<0)return null;
    n.clean[a.w]=-1;
    if(m!=='lost_cleanup')n.retired|=bit(id);
    break;
   }
   default:throw Error('unknown action');
  }
  return n;
 }
 function invariant(s,a,n){
  if(a.op==='finish'){
   const r=s.read[a.w];
   if((s.closed||s.s!==r.t)&&[s.d,s.s,s.pending,s.retired].some((x,i)=>x!==[n.d,n.s,n.pending,n.retired][i]))return 'stale callback changes ownership';
  }
  if(n.closed&&(n.d>=0||n.s>=0))return 'closed retains owner';
  for(let i=0;i<3;i++){
   const count=Number(n.d===i)+Number(n.s===i)+Number(Boolean(n.pending&bit(i)))+n.clean.filter(x=>x===i).length+Number(Boolean(n.retired&bit(i)));
   if(count!==Number(Boolean(n.created&bit(i))))return 'ownership conservation/exclusive retirement';
  }
  if(n.reported&&(!n.closed||n.pending||n.clean.some(x=>x>=0)||n.retired!==n.created))return 'closure receipt before quiescence';
  if(a.op==='clean'&&(s.retired&bit(s.clean[a.w])))return 'duplicate physical destruction';
  return null;
 }
 function explore(m){
  const q=[{s:init,parent:-1,action:null}],seen=new Set([key(init)]),coverage=new Set();
  let edges=0,rejected=0;
  for(let i=0;i<q.length;i++)for(const a of actions){
   const s=q[i].s,n=step(s,a,m);
   if(!n){rejected++;continue}
   edges++;
   const bad=invariant(s,a,n);
   if(bad){const trace=[a];for(let j=i;q[j].parent>=0;j=q[j].parent)trace.unshift(q[j].action);return {error:bad,trace}}
   if(a.op==='finish'){
    const r=s.read[a.w];
    if(r.observed&&s.s>=0&&s.s!==r.t)coverage.add('stale-snapshot-after-reuse');
    if(r.observed&&s.closed)coverage.add('callback-after-close');
    if(r.observed&&s.s<0&&!s.closed)coverage.add('duplicate-finish');
    if(!s.closed&&s.s===r.t)coverage.add(r.kind+'-wins');
   }
   if(a.op==='begin'&&(s.pending||s.clean.some(x=>x>=0)))coverage.add('reuse-with-deferred-retirement');
   if(a.op==='close'&&s.clean.some(x=>x>=0))coverage.add('close-with-inflight-cleanup');
   if(a.op==='claim'&&s.clean.some(x=>x>=0))coverage.add('parallel-cleanup');
   if(a.op==='receipt')coverage.add('quiescent-close-receipt');
   const k=key(n);if(!seen.has(k)){seen.add(k);q.push({s:n,parent:i,action:a})}
  }
  return {states:q.length,edges,rejected,coverage:[...coverage].sort()}
 }
 const baseline=explore('');
 if(baseline.error||baseline.coverage.length!==9)throw Error(JSON.stringify(baseline));
 const mutants={};
 for(const m of ['stale_snapshot','double_claim','lost_cleanup','early_receipt']){const r=explore(m);if(!r.error)throw Error('undetected '+m);mutants[m]=r}
 return {baseline,mutants,scope:'two generations, two callback workers, two cleanup workers, atomic abstract microsteps; not a weak-memory, liveness or compiler proof'};
}
