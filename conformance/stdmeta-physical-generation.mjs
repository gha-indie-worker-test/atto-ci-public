// Finite serialized reference, not concrete implementation refinement or weak-memory proof.
function verify(mutant=''){
 const clone=s=>JSON.parse(JSON.stringify(s)),key=JSON.stringify;
 // A descriptor admits one two-byte record per nonwrapping epoch. The
 // owner may revoke at any time. The physical sink can accept a suffix
 // after logical failure. A new epoch cannot reuse the lane before retirement.
 const initial={epoch:0,live:false,active:0,offset:0,receipt:['none','none'],wire:[[],[]]};
 const states=[initial],seen=new Set([key(initial)]);let transitions=0;
 function edges(s){
  const es=[],add=(op,f)=>{const t=clone(s);f(t);es.push([op,t]);};
  if(!s.live&&s.epoch<2&&(!s.active||mutant==='early-reuse'))add('bind',t=>{t.epoch++;t.live=true;t.offset=0;});
  if(s.live&&!s.active&&s.receipt[s.epoch-1]==='none')add('submit',t=>{t.active=t.epoch;t.offset=0;t.receipt[t.epoch-1]='pending';});
  if(s.live)add('revoke',t=>{t.live=false;if(t.active)t.receipt[t.active-1]='failed';});
  for(let ticket=1;ticket<=2;ticket++){
   if(s.active&&(ticket===s.active||mutant==='stale-complete')){
    for(let n=1;n<=2-s.offset;n++)add('partial '+ticket+' '+n,t=>{
      const i=t.active-1;
      for(let b=0;b<n;b++)t.wire[i].push((mutant==='resend-prefix'?0:t.offset)+b);
      t.offset+=n;
      if(t.offset===2){
       if(t.receipt[i]==='pending'||mutant==='late-success')t.receipt[i]='success';
       t.active=0;t.offset=0;
      }
    });
    add('physical error '+ticket,t=>{t.receipt[t.active-1]='failed';t.active=0;t.offset=0;});
   }
  }
  return es;
 }
 function invariant(s){
  if(s.epoch<0||s.epoch>2||s.active&&s.active!==s.epoch)return 'physical lane reused before retirement';
  if(s.active&&s.offset!==s.wire[s.active-1].length)return 'physical offset mismatch';
  for(let i=0;i<2;i++){
   const w=s.wire[i],r=s.receipt[i];
   if(w.length>2||w.some((b,j)=>b!==j))return 'duplicate or non-prefix bytes';
   if(r==='success'&&w.length!==2)return 'success without full physical acceptance';
   if(r==='pending'&&(!s.live||s.active!==i+1))return 'pending without live authority';
   if(i>=s.epoch&&(r!=='none'||w.length))return 'unbound epoch mutated';
  }
  return '';
 }
 for(let i=0;i<states.length;i++){
  const s=states[i];
  for(const [op,t] of edges(s)){
   transitions++;
   let error=invariant(t);
   if(s.receipt.some((r,j)=>r==='failed'&&t.receipt[j]!=='failed'))error='failed receipt changed';
   if(op.startsWith('partial')||op.startsWith('physical error')){
    const ticket=Number(op.split(' ').at(op.startsWith('partial')?1:2));
    if(ticket!==s.active)error='stale physical ticket affected current generation';
   }
   if(error)return {error,op};
   if(!seen.has(key(t))){seen.add(key(t));states.push(t);}
  }
 }
 // A guest capability is sink-specific and epoch-specific; every candidate
 // tuple is exhaustively checked for exact authorization, including absent sink.
 let authorityCases=0;
 for(const state of states)for(let endpoint=0;endpoint<3;endpoint++)for(let tokenSink=0;tokenSink<3;tokenSink++)for(let tokenEpoch=0;tokenEpoch<=3;tokenEpoch++){
  const permit=state.live&&state.epoch===tokenEpoch&&(mutant==='cross-sink'||endpoint===tokenSink);
  const expected=state.live&&state.epoch===tokenEpoch&&endpoint===tokenSink;
  authorityCases++;
  if(permit!==expected)return {error:'cross-sink authority',op:'authorize'};
 }
 return {states:states.length,transitions,authorityCases};
}
const good=verify(),mutants=['early-reuse','stale-complete','resend-prefix','late-success','cross-sink'].map(m=>({m,...verify(m)}));
if(good.error||mutants.some(x=>!x.error))throw Error('model controls failed');
console.log(JSON.stringify({good,mutants}));
