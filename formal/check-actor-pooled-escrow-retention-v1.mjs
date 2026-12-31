// Bounded atomic abstract model; not concurrent allocator or native memory proof.
function verify(){
 const check=(v,m)=>{if(!v)throw Error(m)}, sizes=[1,2], bits=[1,2], maxTicket=2, key=JSON.stringify;
 const muts=["forget-pool-charge","skip-reservation","stale-settlement","refund-before-scrub","origin-revoke","double-retain-charge"];
 let totals={configurations:0,states:0,transitions:0,accepted:0,staleRejected:0,pooledReuse:0,trimmed:0,sharedSurvival:0}, killed=Object.fromEntries(muts.map(m=>[m,0]));
 for(const cap of [2,3])for(const budget of [2,3]){
  totals.configurations++;
  const init={alive:3,physical:0,owned:[0,0],reserved:[0,0],slots:sizes.map(()=>({p:"empty",owner:0,origin:0,refs:0,ticket:0}))};
  const idx=a=>a-1;
  function step(s,op,i,a,t,mut=""){
   const n={...s,owned:s.owned.slice(),reserved:s.reserved.slice(),slots:s.slots.map(v=>({...v}))},v=n.slots[i],z=sizes[i],b=3^a;
   const live=x=>Boolean(n.alive&x), fitting=x=>n.owned[idx(x)]+n.reserved[idx(x)]+z<=cap;
   switch(op){
    case "alloc":
     if(!live(a)||!["empty","cached"].includes(v.p)||v.ticket>=maxTicket||!fitting(a))return null;
     if(v.p==="empty"){if(n.physical+z>budget)return null;n.physical+=z;}
     Object.assign(v,{p:"owned",owner:a,origin:a,ticket:v.ticket+1});n.owned[idx(a)]+=z;break;
    case "prepare":
     if(v.p!=="owned"||v.owner!==a||!live(a)||!live(b)||v.ticket>=maxTicket||(!fitting(b)&&mut!=="skip-reservation"))return null;
     v.p="escrow";v.ticket++;if(mut!=="skip-reservation")n.reserved[idx(b)]+=z;break;
    case "commit":case "abort":
     if(v.p!=="escrow"||v.owner!==a||(t!==v.ticket&&mut!=="stale-settlement"))return null;
     if(op==="commit"&&(!live(a)||!live(b)))return null;
     n.reserved[idx(b)]-=z;
     if(op==="commit"){n.owned[idx(a)]-=z;n.owned[idx(b)]+=z;v.owner=b;v.p="owned";}
     else v.p=live(a)?"owned":"dirty";
     break;
    case "freeze":
     if(v.p!=="owned"||v.owner!==a||!live(a))return null;
     n.owned[idx(a)]-=z;v.p="frozen";v.refs=a;v.owner=0;v.origin=a;break;
    case "retain":
     if(v.p!=="frozen"||!live(a)||(v.refs&a))return null;
     v.refs|=a;if(mut==="double-retain-charge")n.physical+=z;break;
    case "drop":
     if(v.p==="owned"&&v.owner===a){v.p="dirty";break;}
     if(v.p!=="frozen"||!(v.refs&a))return null;
     v.refs&=~a;if(!v.refs)v.p="dirty";break;
    case "scrub":
     if(v.p!=="dirty")return null;
     if(v.owner)n.owned[idx(v.owner)]-=z;
     Object.assign(v,{p:"cached",owner:0,origin:0,refs:0});
     if(mut==="forget-pool-charge")n.physical-=z;break;
    case "trim":
     if(v.p!=="cached"&&!(mut==="refund-before-scrub"&&v.p==="dirty"))return null;
     n.physical-=z;v.p="empty";break;
    case "stop":
     if(!live(a))return null;n.alive&=~a;
     for(let j=0;j<n.slots.length;j++){
      const w=n.slots[j],k=sizes[j];
      if(w.p==="escrow"){n.reserved[idx(3^w.owner)]-=k;w.p=w.owner===a?"dirty":"owned";}
      else if(w.p==="owned"&&w.owner===a)w.p="dirty";
      else if(w.p==="frozen"){w.refs&=~a;if(mut==="origin-revoke"&&w.origin===a)w.refs=0;if(!w.refs)w.p="dirty";}
     }break;
    default:throw Error(op)
   }return n;
  }
  function valid(s){
   let physical=0,owned=[0,0],reserved=[0,0];
   for(let i=0;i<2;i++){
    const v=s.slots[i],z=sizes[i];
    if(v.ticket<0||v.ticket>maxTicket)return false;
    if(v.p!=="empty")physical+=z;
    if(["empty","cached"].includes(v.p)&&(v.owner||v.origin||v.refs))return false;
    if(["owned","escrow"].includes(v.p)&&(!bits.includes(v.owner)||!(s.alive&v.owner)||v.refs))return false;
    if(v.p==="frozen"&&(!v.refs||v.owner||(v.refs&~s.alive)))return false;
    if(v.p==="dirty"&&v.refs)return false;
    if(v.owner)owned[idx(v.owner)]+=z;
    if(v.p==="escrow"){if(!(s.alive&(3^v.owner)))return false;reserved[idx(3^v.owner)]+=z;}
   }
   return physical===s.physical&&physical<=budget&&physical>=0&&
      owned.every((x,i)=>x===s.owned[i]&&reserved[i]===s.reserved[i]&&x+reserved[i]<=cap);
  }
  function relation(s,op,i,a,t,n){
   if(!valid(n))return false;
   const v=s.slots[i],w=n.slots[i];
   if(["commit","abort"].includes(op)&&t!==v.ticket)return false;
   if(op==="commit"&&(w.owner!==(3^a)||n.physical!==s.physical))return false;
   if(op==="trim"&&v.p!=="cached")return false;
   if(op==="scrub"&&s.physical!==n.physical)return false;
   if(op==="stop")for(let j=0;j<2;j++)if(s.slots[j].p==="frozen"&&n.slots[j].refs!==(s.slots[j].refs&~a))return false;
   return true;
  }
  const todo=[init],seen=new Set([key(init)]),ops=["alloc","prepare","commit","abort","freeze","retain","drop","scrub","trim","stop"];
  for(let j=0;j<todo.length;j++){
   const s=todo[j];totals.states++;check(valid(s),"bad state");
   for(const op of ops)for(let i=0;i<(op==="stop"?1:2);i++)for(const a of bits)for(const t of (["commit","abort"].includes(op)?[0,1,2]:[0])){
    totals.transitions++;
    const n=step(s,op,i,a,t);
    if(n){totals.accepted++;check(relation(s,op,i,a,t,n),"invalid "+op);
     if(op==="alloc"&&s.slots[i].p==="cached")totals.pooledReuse++;
     if(op==="trim")totals.trimmed++;
     if(op==="stop"&&s.slots.some((v,k)=>v.p==="frozen"&&n.slots[k].p==="frozen"&&(v.refs&a)))totals.sharedSurvival++;
     const k=key(n);if(!seen.has(k)){seen.add(k);todo.push(n)}
    }else if(["commit","abort"].includes(op)&&s.slots[i].p==="escrow"&&s.slots[i].owner===a&&s.slots[i].ticket!==t)totals.staleRejected++;
    for(const m of muts){const bad=step(s,op,i,a,t,m);if(bad&&!relation(s,op,i,a,t,bad))killed[m]++}
   }
  }
 }
 for(const m of muts)check(killed[m]>0,"surviving mutation "+m);
 for(const k of ["staleRejected","pooledReuse","trimmed","sharedSurvival"])check(totals[k]>0,"missing "+k);
 return {...totals,mutationWitnesses:killed};
}
console.log(JSON.stringify(verify()));
