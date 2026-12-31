// Bounded serial FIFO fanout reservation model. Strict head-of-line blocking is intentional.
// Fixed producer profiles, aggregate slot/backing and per-recipient logical credits, no native runtime refinement.
function verify(){
 const check=(x,m)=>{if(!x)throw Error(m)}, key=JSON.stringify, clone=x=>JSON.parse(key(x));
 const profiles=[{size:1,mask:3},{size:2,mask:1},{size:2,mask:2}], N=3,C=2,B=3,L=2,E=2;
 const bit=(m,i)=>Boolean(m&(1<<i));
 const ops=[{k:"close"}];
 for(let p=0;p<N;p++){ops.push({k:"request",p});for(let e=1;e<=E+1;e++){for(const k of ["grant","publish","cancel"])ops.push({k,p,e});for(let r=0;r<2;r++)for(const k of ["claim","finish","discard"])ops.push({k,p,e,r});}}
 function explore(mutant=""){
  const initial={closed:false,queue:[],used:0,bytes:0,logical:[0,0],p:profiles.map(()=>({epoch:0,waiting:false,reserved:0,ready:0,active:0}))};
  const todo=[initial],seen=new Set([key(initial)]);let transitions=0,denied=0;
  const coverage={slotBlocked:0,physicalBlocked:0,logicalBlocked:0,headBlockedTailFits:0,rank:0,rollback:0,partialFinish:0,lastFinish:0,closeActive:0,stale:0,waitCancel:0,readyDiscard:0};
  const live=x=>x.reserved|x.ready|x.active;
  function fits(s,i,skip=""){
   const {size,mask}=profiles[i];
   return (skip==="slots"||s.used<C)&&(skip==="physical"||s.bytes+size<=B)&&(skip==="logical"||s.logical.every((n,r)=>!bit(mask,r)||n+size<=L));
  }
  for(let n=0;n<todo.length;n++)for(const a of ops){
   const s=todo[n],t=clone(s),i=a.p??0,p=t.p[i],old=s.p[i],{size,mask}=profiles[i];let ok=false;
   function refund(j,removed){
    const q=t.p[j],cost=profiles[j].size;
    for(let r=0;r<2;r++)if(bit(removed,r))t.logical[r]-=cost;
    if(!live(q)){t.used--;t.bytes-=cost;}else if(mutant==="earlyRefund"){t.used--;t.bytes-=cost;}
   }
   const exact=a.e===old.epoch;
   if(a.k==="request"&&!s.closed&&!old.waiting&&!live(old)&&old.epoch<E){
    p.epoch++;p.waiting=true;t.queue.push(i);ok=true;
   }
   if(a.k==="grant"&&!s.closed&&old.waiting&&exact){
    if(s.queue[0]===i){
     if(s.used===C)coverage.slotBlocked++;
     if(s.bytes+size>B)coverage.physicalBlocked++;
     if(s.logical.some((v,r)=>bit(mask,r)&&v+size>L))coverage.logicalBlocked++;
     if(!fits(s,i)&&s.queue.slice(1).some(j=>fits(s,j)))coverage.headBlockedTailFits++;
    }
    if((s.queue[0]===i||mutant==="bypass")&&fits(s,i,mutant==="ignorePhysical"?"physical":mutant==="ignoreLogical"?"logical":"")){
     t.queue.splice(t.queue.indexOf(i),1);p.waiting=false;p.reserved=mask;t.used++;t.bytes+=size;
     for(let r=0;r<2;r++)if(bit(mask,r))t.logical[r]+=size;ok=true;
    }
   }
   if(a.k==="publish"&&!s.closed&&exact&&p.reserved){p.ready=p.reserved;p.reserved=0;ok=true;}
   if(a.k==="cancel"&&(exact||mutant==="staleCancel")){
    if(p.waiting){p.waiting=false;t.queue.splice(t.queue.indexOf(i),1);ok=true;coverage.waitCancel++;}
    else if(p.reserved){const m=p.reserved;p.reserved=0;refund(i,m);ok=true;coverage.rollback++;}
   }
   if(a.k==="claim"&&!s.closed&&exact&&bit(p.ready,a.r)){p.ready&=~(1<<a.r);p.active|=1<<a.r;ok=true;}
   if(a.k==="finish"&&exact&&bit(p.active,a.r)){
    p.active&=~(1<<a.r);refund(i,1<<a.r);ok=true;if(live(p))coverage.partialFinish++;else coverage.lastFinish++;
   }
   if(a.k==="discard"&&exact&&bit(p.ready,a.r)){p.ready&=~(1<<a.r);refund(i,1<<a.r);ok=true;coverage.readyDiscard++;}
   if(a.k==="close"&&!s.closed){
    t.closed=true;t.queue=[];
    for(let j=0;j<N;j++){const q=t.p[j];q.waiting=false;const m=q.reserved|q.ready;q.reserved=q.ready=0;if(m)refund(j,m);if(q.active)coverage.closeActive++;}
    ok=true;
   }
   if(a.e!==undefined&&!exact&&(old.waiting||live(old))){coverage.stale++;check(!ok,"exact epoch");}
   if(!ok){denied++;check(key(t)===key(s),"denial atomicity");}
   if(ok&&a.k==="grant"){check(s.queue[0]===i,"FIFO");for(const j of t.queue){check(t.queue.indexOf(j)===s.queue.indexOf(j)-1,"rank descent");coverage.rank++;}}
   if(ok&&a.k==="request")check(key(t.queue.slice(0,-1))===key(s.queue),"no overtaking");
   if(ok&&a.k==="cancel"&&old.waiting)check(key(t.queue)===key(s.queue.filter(j=>j!==i)),"cancel order");
   if(ok&&a.k==="close")check(t.p.every((q,j)=>q.active===s.p[j].active),"active retention");
   let bytes=0,used=0,logical=[0,0];
   for(let j=0;j<N;j++){
    const q=t.p[j],m=live(q),prof=profiles[j];check(!(q.ready&q.active)&&(!q.reserved||!(q.ready|q.active)),"exclusive reference phases");
    check(!q.waiting||!m,"request exclusive");check((m&~prof.mask)===0,"recipient subset");
    if(m){used++;bytes+=prof.size;}
    for(let r=0;r<2;r++)if(bit(m,r))logical[r]+=prof.size;
   }
   check(t.used===used&&t.bytes===bytes&&key(t.logical)===key(logical),"credit conservation");
   check(used<=C,"slot capacity");check(bytes<=B,"physical capacity");check(logical.every(v=>v<=L),"logical capacity");
   check(new Set(t.queue).size===t.queue.length&&t.p.every((q,j)=>q.waiting===t.queue.includes(j)),"queue conservation");
   check(!t.closed||(!t.queue.length&&t.p.every(q=>!q.reserved&&!q.ready)),"closed ingress");
   transitions++;const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t);check(todo.length<100000,"state budget");}
  }
  if(!mutant)for(const [k,v] of Object.entries(coverage))check(v>0,"uncovered "+k);
  return {states:seen.size,transitions,denied,coverage};
 }
 const positive=explore(),controls={};
 for(const [m,w] of [["bypass","FIFO"],["ignorePhysical","physical capacity"],["ignoreLogical","logical capacity"],["earlyRefund","credit conservation"],["staleCancel","exact epoch"]]){
  let got;try{explore(m)}catch(e){got=e.message}check(got===w,m+": "+got+" expected "+w);controls[m]=got;
 }
 return {scope:"ABSTRACT_WEIGHTED_FIFO_FANOUT_RESERVATION",bounds:{profiles,slots:C,physical:B,logical:L,epochs:E},positive,controls};
}
console.log(JSON.stringify(verify(),null,2));
