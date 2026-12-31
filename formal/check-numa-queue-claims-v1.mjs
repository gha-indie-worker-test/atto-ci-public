// Candidate linearized queue protocol only; not a refinement of current dispatchers.
function verifyClaims(){
 const req=(ok,msg)=>{if(!ok)throw Error(msg)};
 function explore(m){
  // two queue slots, two actors, up to two incarnations per slot; claim
  // owner is either original carrier or thief. Shutdown is monotone.
  const init={closed:false,free:2,slots:[{g:0,p:0,owner:0,entered:0},{g:0,p:0,owner:0,entered:0}]};
  const seen=new Set([JSON.stringify(init)]),q=[init];let edges=0,denied=0;
  const check=s=>{
   req(s.free===2-s.slots.filter(a=>a.p===1).length,"queue permit conservation");
   req(s.free>=0&&s.free<=2,"invalid queue credit");
   for(const a of s.slots){
    req(a.entered<=1,"duplicate execution");
    req(a.p!==2||a.owner!==0,"running without owner");
    req(a.p!==1||a.entered===0,"pending entered");
   }
  };
  for(let i=0;i<q.length;i++){
   const s=q[i],out=[];check(s);
   if(!s.closed)out.push({...s,closed:true});
   for(let k=0;k<2;k++){
    const a=s.slots[k];const add=(p,d=0)=>{const slots=s.slots.slice();slots[k]={...a,...p};out.push({...s,slots,free:s.free+d})};
    if(!s.closed&&[0,3,4].includes(a.p)&&a.g<2&&s.free>0)add({g:a.g+1,p:1,owner:0,entered:0},-1);
    // shutdown drains pending work; duplicate delayed claims are fenced.
    if(a.p===1&&(s.closed||m==="cancelAny"))add({p:4},1);
    if(s.closed&&a.p===4&&m==="doubleRefund")add({},1);
    for(let gen=1;gen<=2;gen++)for(const owner of [1,2]){
     if((a.p===1||m==="duplicate"&&a.p===2)&&(gen===a.g||m==="stale")&&(!s.closed||m==="afterClose")){
      req(gen===a.g,"stale queue claim");req(!s.closed,"post-close admission");
      add({p:2,owner,entered:a.entered+1},a.p===1?1:0);
     }else denied++;
    }
    if(a.p===2)add({p:3});
   }
   for(const n of out){edges++;check(n);const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);q.push(n)}}
  }
  return {states:seen.size,edges,denied};
 }
 const normal=explore("none"),mutations=[];
 for(const [m,want] of [["doubleRefund","queue permit conservation"],["duplicate","duplicate execution"],["stale","stale queue claim"],["afterClose","post-close admission"]]){
  let got="";try{explore(m)}catch(e){got=e.message}req(got===want,m+": "+got);mutations.push(m);
 }
 return {...normal,mutations};
}
console.log(JSON.stringify(verifyClaims()));
