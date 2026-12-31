// Serialized finite model, not production resource or scheduler evidence.
function verifyReceiptRetirement(){
  const assert=(p,m)=>{if(!p)throw Error(m)};
  // Two independent domains with the same actor number; two generations,
  // two initially charged resources per domain. Resource 0/1/2 =
  // physically held / physically returned with receipt / receipt consumed.
  // Phase 0/1/2/3 = active / stopped / notice published / retired.
  const initial=()=>({g:1,p:0,r:[0,0]});
  const start=[initial(),initial()];
  const key=JSON.stringify;
  const ops=[];
  for(let d=0;d<2;d++){
    for(const k of ["stop","notice","retire","restart"])ops.push({k,d});
    for(let g=1;g<=2;g++)for(let i=0;i<2;i++){
      ops.push({k:"return",d,g,i});
      for(let issuer=0;issuer<2;issuer++)ops.push({k:"ack",d,g,i,issuer});
    }
  }
  function step(s,o,mut=""){
    const t=s.map(x=>({g:x.g,p:x.p,r:[...x.r]})),x=t[o.d];
    switch(o.k){
      case "stop":if(x.p!==0)return s;x.p=1;break;
      case "return":if(x.p>1||x.g!==o.g||x.r[o.i]!==0)return s;x.r[o.i]=1;break;
      case "ack":
        if(x.p>1||(mut!=="generation"&&x.g!==o.g)||
          (mut!=="domain"&&o.issuer!==o.d)||
          (mut!=="unreturned"&&x.r[o.i]!==1))return s;
        if(x.r[o.i]===2)return s;
        x.r[o.i]=2;break;
      case "notice":if(x.p!==1||(mut!=="earlyNotice"&&x.r.some(v=>v!==2)))return s;x.p=2;break;
      case "retire":if(x.p!==2)return s;x.p=3;break;
      case "restart":if(x.p!==3||x.g===2)return s;t[o.d]={g:x.g+1,p:0,r:[0,0]};break;
      default:throw Error("operation");
    }
    return t;
  }
  function invariant(s,t,o){
    const a=s[o.d],b=t[o.d];assert(key(s[1-o.d])===key(t[1-o.d]),"peer isolation");
    if(o.g!==undefined&&o.g!==a.g)assert(key(s)===key(t),"generation mismatch");
    if(o.k==="ack"&&o.issuer!==o.d)assert(key(s)===key(t),"foreign receipt");
    if(b.p>=2)assert(b.r.every(v=>v===2),"premature notice/retire");
    if(b.g!==a.g){
      assert(o.k==="restart"&&a.p===3&&a.r.every(v=>v===2)&&b.g===a.g+1,"invalid reuse");
      assert(b.p===0&&b.r.every(v=>v===0),"new generation not independently charged");
    }else{
      assert(b.p>=a.p,"phase regression");
      for(let i=0;i<2;i++){
        assert(b.r[i]>=a.r[i]&&b.r[i]<=a.r[i]+1,"invalid discharge");
        if(b.r[i]!==a.r[i])assert(i===o.i&&((o.k==="return"&&a.r[i]===0)||(o.k==="ack"&&a.r[i]===1)),"wrong receipt transition");
      }
    }
  }
  const todo=[start],seen=new Set([key(start)]),coverage=new Set();
  let transitions=0,changed=0,stale=0,foreign=0,replay=0;
  for(let j=0;j<todo.length;j++){
    const s=todo[j];
    for(const o of ops){
      const t=step(s,o);invariant(s,t,o);transitions++;
      if(key(s)!==key(t)){changed++;coverage.add(o.k);}
      else if(o.k==="ack"){
        const x=s[o.d];if(o.g!==x.g&&o.issuer===o.d&&x.r[o.i]===1&&x.p<=1)stale++;
        if(o.g===x.g&&o.issuer!==o.d&&x.r[o.i]===1&&x.p<=1)foreign++;
        if(o.g===x.g&&o.issuer===o.d&&x.r[o.i]===2&&x.p<=1)replay++;
      }
      if(!seen.has(key(t))){seen.add(key(t));todo.push(t);}
    }
  }
  assert(coverage.size===6&&stale>0&&foreign>0&&replay>0,"vacuous receipt coverage");
  assert(todo.some(s=>s.every(x=>x.g===2&&x.p===3)),"both domains cannot retire");
  const mutants=["generation","domain","unreturned","earlyNotice"];
  for(const mut of mutants){
    let found=false;
    outer:for(const s of todo)for(const o of ops){try{invariant(s,step(s,o,mut),o)}catch{found=true;break outer;}}
    assert(found,"undetected "+mut);
  }
  return {qualification:"MODEL_ONLY",states:seen.size,transitions,changed,stale,foreign,replay,mutants:mutants.length};
}
console.log(JSON.stringify(verifyReceiptRetirement()));
