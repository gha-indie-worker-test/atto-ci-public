// Finite transition refinement of bounded serialized multi-arm commit.
// Trusted owner lane, distinct descriptor identities, exact held operations.
// One winner, all losers abandoned before result exposure. No scheduler,
// fairness, weak-memory, or source implementation proof.
const copy=s=>JSON.parse(JSON.stringify(s)),key=JSON.stringify;
function gate(i,state){
 const [held,retired,abandoned,outcome,mode]=[
  [true,false,false,1,1], // staged read before retirement
  [true,true,false,1,2], // ready stream record
  [true,true,false,2,1], // ready terminal read
  [true,true,false,0,2], // retired but pending
  [false,true,false,1,2],// ordinary next
  [true,false,true,1,2], // abandoned carrier
  [true,false,false,2,2],// staged terminal before retirement
  [true,true,false,3,2], // ready stream failure
 ][state];
 return {id:i+1,op:i+1,held,retired,abandoned,outcome,mode,consumed:0};
}
const active=(g,token)=>g&&g.op===token&&g.op!==0&&g.held&&!g.abandoned&&g.mode!==0;
function spec(gates,arms,w){
 const t=copy(gates);
 if(arms.length<2||arms.length>64||w<0||w>=arms.length||
 new Set(arms.map(a=>a.id)).size!==arms.length||
 arms.some(a=>!active(gates[a.id-1],a.token)))return {status:"stale",t,exposed:0};
 const a=arms[w],g=gates[a.id-1];
 if(!g.retired||!g.outcome)return {status:"pending",t,exposed:0};
 for(let i=0;i<arms.length;i++){
  const s=gates[arms[i].id-1],j=s.id-1;
  if(i===w)t[j]={...s,op:0,held:false,retired:false,abandoned:false,outcome:0,consumed:s.outcome,mode:s.mode===1||s.outcome!==1?0:2};
  else t[j]={...s,mode:s.mode===1?0:s.mode,...(s.retired?{op:0,held:false,retired:false,abandoned:false}:{abandoned:true})};
 }
 return {status:"ready",t,exposed:g.outcome};
}
function impl(gates,arms,w,mutant=""){
 const t=copy(gates),stale=()=>({status:"stale",t,exposed:0});
 if(arms.length<2||(arms.length>64&&mutant!=="no-cap")||w<0||w>=arms.length)return stale();
 const seen=new Set();
 for(let i=0;i<arms.length;i++){
  const a=arms[i],g=t[a.id-1];
  if((seen.has(a.id)&&mutant!=="alias")||(!active(g,a.token)&&!(mutant==="skip-last"&&i===arms.length-1)))return stale();
  seen.add(a.id);
 }
 const a=arms[w],g=t[a.id-1];
 if(!g.retired&&mutant!=="early-winner"||!g.outcome)return {status:"pending",t,exposed:0};
 const value=g.outcome;g.outcome=0;g.consumed=value;g.mode=g.mode===1||value!==1?0:2;
 const clear=g=>{g.op=0;g.held=g.retired=g.abandoned=false;};
 clear(g);
 for(let i=0;i<arms.length;i++)if(i!==w){
  if(mutant==="skip-loser"&&i===arms.length-1)continue;
  const l=t[arms[i].id-1];if(l.mode===1&&mutant!=="retain-read")l.mode=0;
  if(l.retired||mutant==="early-loser-release")clear(l);else l.abandoned=true;
  if(mutant==="drop-outcome")l.outcome=0;
 }
 return {status:"ready",t,exposed:value};
}
function verify(mutant=""){
 let cases=0,ready=0,pending=0,stale=0,terminal=0,lateLosers=0,bounds=0;
 function check(gates,arms,w){
  const e=spec(gates,arms,w),a=impl(gates,arms,w,mutant);cases++;
  if(key(e)!==key(a))return {mutant,cases,gates,arms,w,expected:e.status,actual:a.status};
  if(a.status==="ready"){
   ready++;if(a.exposed>1)terminal++;
   for(let i=0;i<arms.length;i++)if(i!==w){
    const old=gates[arms[i].id-1],n=a.t[old.id-1];
    if(!old.retired)lateLosers++;
    if(n.outcome!==old.outcome||n.consumed!==old.consumed)throw Error("loser conservation");
   }
  }else if(a.status==="pending")pending++;else stale++;
 }
 for(const n of [2,3,4])for(let mask=0;mask<8**n;mask++){
  const gates=Array.from({length:n},(_,i)=>gate(i,Math.floor(mask/8**i)%8));
  const arms=gates.map(g=>({id:g.id,token:g.op}));
  for(let w=0;w<n;w++){
   let bad=check(gates,arms,w);if(bad)return bad;
   for(let i=0;i<n;i++){
    const invalid=copy(arms);invalid[i].token=0;bad=check(gates,invalid,w);if(bad)return bad;
    if(i>0){invalid[i]=invalid[0];bad=check(gates,invalid,w);if(bad)return bad;}
   }
  }
 }
 // Exercise both sides of the implementation's chosen host cap and every
 // invalid-token position, using all-ready distinct mixed-mode gates.
 for(const n of [0,1,64,65]){
  const gates=Array.from({length:n},(_,i)=>gate(i,1)),arms=gates.map(g=>({id:g.id,token:g.op}));
  for(let w=0;w<Math.max(1,n);w++){
   bounds++;let bad=check(gates,arms,w);if(bad)return bad;
   if(n===64)for(let i=0;i<n;i++){
    const invalid=copy(arms);invalid[i].token=0;bounds++;bad=check(gates,invalid,w);if(bad)return bad;
   }
  }
 }
 return {cases,ready,pending,stale,terminal,lateLosers,bounds};
}
const result=verify();
if(!result.ready||!result.pending||!result.stale||!result.terminal||!result.lateLosers||!result.bounds)throw Error(JSON.stringify(result));
const controls=["no-cap","alias","skip-last","early-winner","skip-loser","retain-read","early-loser-release","drop-outcome"].map(verify);
for(const c of controls)if(!c.expected)throw Error("undetected "+c.mutant);
console.log(JSON.stringify({result,controls:controls.map(c=>({mutant:c.mutant,cases:c.cases,w:c.w,expected:c.expected,actual:c.actual}))},null,2));
