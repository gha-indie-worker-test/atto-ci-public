// Finite transition oracle for generation/handle admission, not guest execution.
function generationModel(){
  const init={g:1,active:1,issued:1,lease:0,leaseIssued:0,retired:false};
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const events=[];
  for(const g of [1,2]) {
    for(const bit of [1,2])for(const op of ["retain","read","drop"])events.push({op,g,bit});
    for(const op of ["upgrade","end","revoke","recycle"])events.push({op,g,bit:1});
  }
  function step(s,e,fault=""){
    const n={...s};
    if(s.g!==e.g&&!(fault==="stale-release"&&e.op==="drop"))return n;
    const live=(s.active&e.bit)!==0;
    if(e.op==="retain"||e.op==="upgrade"){
      if(s.retired||(!s.active&&fault!=="revive")||(e.op==="retain"&&!live))return n;
      const unavailable=fault==="reissue"?s.active:s.issued;
      const free=(~unavailable)&3; if(!free)return n;
      const bit=free&-free;n.active|=bit;n.issued|=bit;
    }else if(e.op==="read"&&live&&!s.retired&&!s.leaseIssued){n.lease=1;n.leaseIssued=1;}
    else if(e.op==="drop"&&live)n.active&=~e.bit;
    else if(e.op==="end"&&s.lease)n.lease=0;
    else if(e.op==="revoke")n.retired=true;
    else if(e.op==="recycle"&&s.g<2&&!s.active&&(!s.lease||fault==="early-recycle"))return {...init,g:s.g+1};
    return n;
  }
  function invariant(s,e,n){
    if((n.active&~n.issued)||(n.lease&~n.leaseIssued))return false;
    if(s.g!==e.g)return same(s,n);
    if(n.g!==s.g)return e.op==="recycle"&&!s.active&&!s.lease&&n.g===s.g+1;
    if((s.issued&~n.issued)||(s.leaseIssued&~n.leaseIssued))return false;
    const added=n.active&~s.active;
    if(added&&(s.retired||!s.active||(added&s.issued)))return false;
    if((n.lease&~s.lease)&&(s.retired||!s.active||s.leaseIssued))return false;
    return true;
  }
  function explore(fault=""){
    const queue=[init],seen=new Set([JSON.stringify(init)]);let transitions=0;
    for(let i=0;i<queue.length;i++)for(const e of events){
      const n=step(queue[i],e,fault);transitions++;
      if(!invariant(queue[i],e,n))return {violation:true,event:e,transitions};
      const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);queue.push(n);}
    }return {violation:false,states:queue.length,transitions};
  }
  const normal=explore();if(normal.violation)throw Error("safe model failed");
  const faults=["stale-release","reissue","early-recycle","revive"].map(fault=>({fault,...explore(fault)}));
  if(faults.some(x=>!x.violation))throw Error("negative control missed");
  return {normal,faults,scope:"two generations, two strong IDs, one lease ID; abstract transition-level safety, not proof of C++ memory model or guest"};
}
console.log(JSON.stringify(generationModel(),null,2));
