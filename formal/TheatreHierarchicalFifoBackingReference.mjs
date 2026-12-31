// Bounded abstract two-level supervisor quota model; physical credit means occupied/reserved extent.
// Strict FIFO, monotonic group/root sealing; no allocator, scheduler, native refinement or unbounded hierarchy claim.
function verify(){
 const profiles=[{group:0,bytes:1,mask:3},{group:0,bytes:2,mask:1},{group:1,bytes:2,mask:2}];
 const rootCap=3,groupCap=[2,2],recipientCap=[2,2],slotCap=2,maxEpoch=2;
 const bit=(x,r)=>Boolean(x&(1<<r)),key=JSON.stringify,clone=x=>JSON.parse(key(x)),assert=(x,m)=>{if(!x)throw Error(m)};
 const actions=[{kind:"closeRoot"},{kind:"closeGroup",g:0},{kind:"closeGroup",g:1}];
 for(let i=0;i<3;i++){actions.push({kind:"request",i});for(let epoch=1;epoch<=3;epoch++){
  for(const kind of ["grant","publish","cancel"])actions.push({kind,i,epoch});
  for(let r=0;r<2;r++)for(const kind of ["claim","finish","discard"])actions.push({kind,i,epoch,r});
 }}
 function run(mutant=""){
  const initial={closed:false,sealed:[false,false],queue:[],root:0,group:[0,0],logical:[0,0],slots:0,p:profiles.map(()=>({epoch:0,waiting:false,reserved:0,ready:0,active:0}))};
  const todo=[initial],seen=new Set([key(initial)]);let transitions=0,denied=0;
  const cover={rootDenied:0,groupDenied:0,recipientDenied:0,slotDenied:0,rollback:0,partial:0,final:0,groupCloseActive:0,rootCloseActive:0,unrelatedPreserved:0,stale:0,rankDescent:0};
  const live=p=>p.reserved|p.ready|p.active;
  for(let at=0;at<todo.length;at++)for(const a of actions){
   const s=todo[at],t=clone(s),i=a.i??0,p=t.p[i],old=s.p[i],f=profiles[i];let ok=false;
   function refund(j,mask){
    const q=t.p[j],v=profiles[j];
    for(let r=0;r<2;r++)if(bit(mask,r))t.logical[r]-=v.bytes;
    if(!live(q)||mutant==="earlyRefund"){t.root-=v.bytes;t.group[v.group]-=v.bytes;t.slots--;}
   }
   function seal(g){
    t.sealed[g]=true;t.queue=t.queue.filter(j=>profiles[j].group!==g);
    for(let j=0;j<3;j++)if(profiles[j].group===g){
     const q=t.p[j];q.waiting=false;const m=q.reserved|q.ready;q.reserved=q.ready=0;if(m)refund(j,m);
     if(q.active){if(a.kind==="closeRoot")cover.rootCloseActive++;else cover.groupCloseActive++;}
    }
   }
   const open=!s.closed&&!s.sealed[f.group],exact=a.epoch===old.epoch;
   if(a.kind==="request"&&open&&!old.waiting&&!live(old)&&old.epoch<maxEpoch){p.epoch++;p.waiting=true;t.queue.push(i);ok=true;}
   if(a.kind==="grant"&&open&&old.waiting&&exact&&s.queue[0]===i){
    const ro=s.root+f.bytes<=rootCap,gr=s.group[f.group]+f.bytes<=groupCap[f.group],lo=s.logical.every((n,r)=>!bit(f.mask,r)||n+f.bytes<=recipientCap[r]),sl=s.slots<slotCap;
    if(!ro)cover.rootDenied++;if(!gr)cover.groupDenied++;if(!lo)cover.recipientDenied++;if(!sl)cover.slotDenied++;
    if((ro||mutant==="rootBypass")&&(gr||mutant==="groupBypass")&&(lo||mutant==="recipientBypass")&&sl){
     t.queue.shift();p.waiting=false;p.reserved=f.mask;t.root+=f.bytes;t.group[f.group]+=f.bytes;t.slots++;
     for(let r=0;r<2;r++)if(bit(f.mask,r))t.logical[r]+=f.bytes;ok=true;
    }
   }
   if(a.kind==="publish"&&open&&exact&&p.reserved){p.ready=p.reserved;p.reserved=0;ok=true;}
   if(a.kind==="cancel"&&(exact||mutant==="staleCancel")){
    if(p.waiting){p.waiting=false;t.queue.splice(t.queue.indexOf(i),1);ok=true;}
    else if(p.reserved){const m=p.reserved;p.reserved=0;refund(i,m);ok=true;cover.rollback++;}
   }
   if(a.kind==="claim"&&open&&exact&&bit(p.ready,a.r)){p.ready&=~(1<<a.r);p.active|=1<<a.r;ok=true;}
   if(a.kind==="finish"&&exact&&bit(p.active,a.r)){p.active&=~(1<<a.r);refund(i,1<<a.r);ok=true;if(live(p))cover.partial++;else cover.final++;}
   if(a.kind==="discard"&&exact&&bit(p.ready,a.r)){p.ready&=~(1<<a.r);refund(i,1<<a.r);ok=true;}
   if(a.kind==="closeGroup"&&!s.sealed[a.g]){seal(a.g);if(mutant==="closeSibling")seal(1-a.g);ok=true;}
   if(a.kind==="closeRoot"&&!s.closed){t.closed=true;seal(0);seal(1);ok=true;}
   if(a.epoch!==undefined&&!exact&&(old.waiting||live(old))){cover.stale++;assert(!ok,"exact epoch");}
   if(!ok){denied++;assert(key(s)===key(t),"denial atomicity");}
   if(ok&&a.kind==="grant"){assert(s.queue[0]===i,"FIFO");for(const j of t.queue){assert(t.queue.indexOf(j)===s.queue.indexOf(j)-1,"rank");cover.rankDescent++;}}
   if(ok&&a.kind==="closeGroup"){
    const g=1-a.g;assert(t.sealed[g]===s.sealed[g]&&t.group[g]===s.group[g]&&t.p.every((q,j)=>profiles[j].group!==g||key(q)===key(s.p[j])),"sibling isolation");cover.unrelatedPreserved++;
   }
   if(ok&&(a.kind==="closeGroup"||a.kind==="closeRoot"))assert(t.p.every((q,j)=>q.active===s.p[j].active),"active retention");
   let root=0,groups=[0,0],logical=[0,0],slots=0;
   for(let j=0;j<3;j++){
    const q=t.p[j],v=profiles[j],m=live(q);
    assert(!(q.ready&q.active)&&(!q.reserved||!(q.ready|q.active)),"exclusive phases");
    assert(!q.waiting||!m,"waiting exclusive");assert((m&~v.mask)===0,"recipient subset");
    if(m){root+=v.bytes;groups[v.group]+=v.bytes;slots++;}
    for(let r=0;r<2;r++)if(bit(m,r))logical[r]+=v.bytes;
    if(t.sealed[v.group])assert(!q.waiting&&!q.reserved&&!q.ready,"sealed ingress");
   }
   assert(root===t.root&&key(groups)===key(t.group)&&key(logical)===key(t.logical)&&slots===t.slots,"credit conservation");
   assert(root===groups[0]+groups[1],"ancestor conservation");
   assert(root<=rootCap,"root capacity");assert(groups.every((x,j)=>x<=groupCap[j]),"group capacity");
   assert(logical.every((x,j)=>x<=recipientCap[j]),"recipient capacity");assert(slots<=slotCap,"slot capacity");
   assert(!s.closed||t.closed,"root monotonic");assert(s.sealed.every((v,j)=>!v||t.sealed[j]),"group monotonic");
   assert(!t.closed||t.sealed.every(Boolean),"root seal propagation");
   assert(new Set(t.queue).size===t.queue.length&&t.p.every((q,j)=>q.waiting===t.queue.includes(j)),"queue conservation");
   transitions++;const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t);assert(todo.length<100000,"state budget");}
  }
  if(!mutant)for(const [k,v] of Object.entries(cover))assert(v>0,"uncovered "+k);
  return {states:seen.size,transitions,denied,cover};
 }
 const positive=run(),controls={};
 for(const [m,w] of [["rootBypass","root capacity"],["groupBypass","group capacity"],["recipientBypass","recipient capacity"],["earlyRefund","credit conservation"],["staleCancel","exact epoch"],["closeSibling","sibling isolation"]]){
  let got;try{run(m)}catch(e){got=e.message}assert(got===w,m+": "+got+" expected "+w);controls[m]=got;
 }
 return {scope:"BOUNDED_HIERARCHICAL_FIFO_BACKING_REFERENCE",bounds:{profiles,rootCap,groupCap,recipientCap,slotCap,maxEpoch},positive,controls};
}
console.log(JSON.stringify(verify(),null,2));
