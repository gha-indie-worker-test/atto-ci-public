// Bounded linearization model, not a concurrent implementation proof.
function verify(){
 const assert=(v,m)=>{if(!v)throw Error(m)};
 const key=s=>JSON.stringify(s);
 const initial={p:0,g:0,w:0,n:0,k:0,t:[0,0],live:[false,false],charge:0};
 function step(s,a,budget,mutation=""){
  const q={...s,t:[...s.t],live:[...s.live]};
  const deny=()=>null;
  switch(a.op){
   case "reserve":if(s.p!==0||s.g>=2||a.w>budget-s.charge)return deny();q.p=1;q.g++;q.w=a.w;q.n=a.n;q.charge+=a.w;break;
   case "init":if(s.p!==1||s.k===s.n)return deny();q.k++;break;
   case "publish":if(s.p!==1||s.k!==s.n)return deny();q.p=2;break;
   case "acquire":if((s.p!==2&&!(mutation==="drainAdmission"&&s.p===3))||s.live[a.i]||s.t[a.i]>=2||!a.auth||a.g!==s.g)return deny();q.t[a.i]++;q.live[a.i]=true;break;
   case "release":if(!s.live[a.i]||!a.auth||a.g!==s.g||(mutation!=="staleTicket"&&a.t!==s.t[a.i]))return deny();q.live[a.i]=false;break;
   case "drain":if(s.p!==1&&s.p!==2)return deny();q.p=3;break;
   case "drop":if(s.p!==3||s.live.some(Boolean)||!s.k)return deny();q.k--;break;
   case "reclaim":if(s.p!==3||(mutation!=="prematureReclaim"&&s.live.some(Boolean))||s.k!==0)return deny();q.p=0;q.charge-=s.w;q.w=0;q.n=0;break;
   default:throw Error("unknown action");
  }return q;
 }
 const actions=[{op:"init"},{op:"publish"},{op:"drain"},{op:"drop"},{op:"reclaim"}];
 for(let w=1;w<=2;w++)for(let n=0;n<=2;n++)actions.push({op:"reserve",w,n});
 for(let i=0;i<2;i++)for(let g=0;g<=2;g++)for(const auth of [false,true]){
  actions.push({op:"acquire",i,g,auth});
  for(let t=0;t<=2;t++)actions.push({op:"release",i,g,t,auth});
 }
 let states=0,edges=0,denied=0,dualLease=0;const witnesses={drainAdmission:null,staleTicket:null,prematureReclaim:null};
 for(const budget of [0,1,2]){
  const queue=[initial],seen=new Set([key(initial)]);
  for(let j=0;j<queue.length;j++){
   const s=queue[j];states++;
   const active=s.live.filter(Boolean).length;if(active===2)dualLease++;
   assert(s.charge===s.w&&s.charge>=0&&s.charge<=budget,"quota");
   assert(s.k>=0&&s.k<=s.n&&s.g>=0&&s.g<=2,"range");
   assert(s.p!==0||(!s.w&&!s.n&&!s.k&&!active),"free");
   assert(s.p===0||s.w>0,"reservation");
   assert(s.p!==1||!active,"building");
   assert(s.p!==2||s.k===s.n,"publication");
   assert(!active||((s.p===2||s.p===3)&&s.k===s.n),"lease");
   for(const a of actions){
    const q=step(s,a,budget);
    // Independent set-membership authorization oracle; no ticket count is authority.
    if(a.op==="release"){
     const authorized=new Set(s.live.flatMap((v,i)=>v?[`${s.g}:${i}:${s.t[i]}`]:[]));
     assert(Boolean(q)===(a.auth&&authorized.has(`${a.g}:${a.i}:${a.t}`)),"release membership");
    }
    if(a.op==="acquire")assert(Boolean(q)===(a.auth&&a.g===s.g&&s.p===2&&!s.live[a.i]&&s.t[a.i]<2),"acquire admission");
    if(a.op==="reclaim")assert(Boolean(q)===(s.p===3&&s.k===0&&active===0),"reclaim gate");
    if(!q)denied++;else{
     edges++;assert(q.g>=s.g&&q.t.every((v,i)=>v>=s.t[i]),"nonwrapping identities");
     assert(q.charge>=s.charge||a.op==="reclaim","refund");
     if(a.op==="release")assert(q.live.filter(Boolean).length===active-1,"release exactly one");
     if(a.op==="drop")assert(q.k===s.k-1&&!active,"drop while borrowed");
     if(a.op==="drain")assert(q.charge===s.charge&&q.live.every((v,i)=>v===s.live[i]),"drain preserves");
     const k=key(q);if(!seen.has(k)){seen.add(k);queue.push(q)}
    }
    for(const m of Object.keys(witnesses))if(!witnesses[m]&&!q){const bad=step(s,a,budget,m);if(bad&&(m!=="staleTicket"||(a.t>0&&a.t<s.t[a.i])))witnesses[m]={state:s,action:a,result:bad}}
   }
  }
 }
 assert(dualLease>0&&Object.values(witnesses).every(Boolean),"vacuous coverage");
 return {states,edges,denied,dualLease,witnesses};
}
console.log(JSON.stringify(verify()));
