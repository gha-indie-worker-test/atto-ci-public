// Bounded serialized reference; intentionally small identity and generation domains.
// No claim of native concurrency, allocator or compiler refinement.
function verifyIdentityExhaustion() {
 const max=4, genMax=3, cap=2, initial={gen:1,next:1,closed:false,slots:[0,0],running:[],issued:[]};
 function explore(mut='none'){
 const key=JSON.stringify,q=[{s:initial,t:[]}],seen=new Set();let edges=0,exhausted=0,closedWithLoan=0;
 for(let i=0;i<q.length;i++){
  const {s,t}=q[i],k=key(s);if(seen.has(k))continue;seen.add(k);
  const pending=s.slots.filter(Boolean).length,free=cap-pending;
  if(s.next===max)exhausted++;if(s.closed&&s.running.length)closedWithLoan++;
  const events=[['close',0],...Array.from({length:genMax},(_,j)=>['register',j+1]),...Array.from({length:genMax},(_,j)=>['advance',j+1]),...s.issued.flatMap(x=>[['claim',x.id],['cancel',x.id],['release',x.id]])];
  for(const [kind,arg] of events){
   let n={...s,slots:[...s.slots],running:[...s.running],issued:[...s.issued]},status='denied';
   const ticket=s.issued.find(x=>x.id===arg),idx=ticket?.slot;
   const valid=!!ticket&&s.slots[idx]===ticket.id&&ticket.gen===s.gen;
   let expected='denied';
   if(kind==='register'){
    expected=s.closed?'closed':arg!==s.gen?'stale':pending+s.running.length>=cap?'capacity':s.next===max?'identity':'accepted';
    status=s.closed?'closed':arg!==s.gen?'stale':(mut==='ignore-running'?0:s.running.length)>=free?'capacity':s.next===max&&mut!=='wrap'?'identity':'accepted';
    if(mut==='wrong-precedence'&&s.closed&&arg!==s.gen)status='stale';
    if(status==='accepted'){const slot=n.slots.indexOf(0),id=n.next;n.next=mut==='wrap'&&id===max?1:id+1;n.slots[slot]=id;n.issued.push({id,slot,gen:s.gen});}
   }else if(kind==='claim'){
    expected=!s.closed&&valid?'claimed':'denied';const actual=!s.closed&&(valid||mut==='stale-ticket'&&ticket&&s.slots[idx]!==0);
    if(actual){status='claimed';n.running.push(s.slots[idx]);n.running.sort((a,b)=>a-b);n.slots[idx]=0;}
   }else if(kind==='cancel'){
    expected=valid?'cancelled':'denied';if(valid){status='cancelled';n.slots[idx]=0;}
   }else if(kind==='release'){
    expected=s.running.includes(arg)?'released':'denied';if(s.running.includes(arg)){status='released';n.running=n.running.filter(x=>x!==arg);}
   }else if(kind==='advance'){
    expected=!s.closed&&arg===s.gen&&s.running.length===0?(s.gen===genMax?'generation_exhausted':'advanced'):'denied';
    if(!s.closed&&arg===s.gen&&(s.running.length===0||mut==='advance-live')){status=s.gen===genMax?'generation_exhausted':'advanced';if(status==='advanced'){n.gen++;n.slots=[0,0];}}
   }else if(kind==='close'){
    expected=s.closed?'denied':'closed_now';if(!s.closed){status='closed_now';n.closed=true;n.slots=[0,0];if(mut==='drop-loan')n.running=[];}
   }
   edges++;
   let why=null;
   if(status!==expected)why='status mismatch';
   else if(n.slots.filter(Boolean).length+n.running.length>cap)why='capacity';
   else if(n.next<s.next||n.next>max||new Set(n.issued.map(x=>x.id)).size!==n.issued.length)why='identity monotonicity';
   else if(s.closed&&!n.closed||n.closed&&n.slots.some(Boolean))why='terminal closure';
   else if(kind==='close'&&key(n.running)!==key(s.running))why='physical loan lost';
   else if(kind==='register'&&status!=='accepted'&&key(n)!==k)why='denial mutated state';
   else if(kind==='advance'&&status==='advanced'&&s.running.length)why='generation advanced with live loan';
   if(why)return {states:seen.size,transitions:edges,failure:why,trace:[...t,[kind,arg,status,expected]]};
   if(!seen.has(key(n)))q.push({s:n,t:[...t,[kind,arg,status]]});
  }
 }
 return {states:seen.size,transitions:edges,identity_exhausted_states:exhausted,closed_with_live_loan_states:closedWithLoan,failure:null};
 }
 const reference=explore();if(reference.failure||!reference.identity_exhausted_states||!reference.closed_with_live_loan_states)throw Error('reference failure or vacuity');
 const mutations={};for(const m of ['ignore-running','wrap','wrong-precedence','stale-ticket','advance-live','drop-loan']){mutations[m]=explore(m);if(!mutations[m].failure)throw Error('surviving mutant '+m);}
 return {subject:'bounded_serialized_reference_model',reference,mutations,backend_refinement:'NOT_PROVEN'};
}
console.log(JSON.stringify(verifyIdentityExhaustion()));
