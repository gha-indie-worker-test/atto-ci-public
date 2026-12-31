// Independent abstract request cancellation and deferred reclamation model.
function explore(mutation="none"){
 const ops=["start","acquire","read","write","cancel","finish","release"];
 const actions=[];
 for(let actor=0;actor<2;actor++) for(let target=0;target<2;target++)for(let epoch=0;epoch<=2;epoch++)for(const op of ops)actions.push({actor,target,epoch,op});
 // State per domain: epoch, phase (idle/live/draining), loan bit, scratch bit.
 const initial=[[0,0,0,0],[0,0,0,0]], key=JSON.stringify;
 function step(s,a){
  const n=s.map(v=>v.slice()),t=n[a.target];
  if(a.actor!==a.target&&mutation!=="foreign")return [s,"deny"];
  if(a.op==="start"){
   if((t[1]!==0&&!(mutation==="reuse"&&t[1]===2))||t[0]===2||a.epoch!==t[0])return [s,"deny"];
   n[a.target]=[t[0]+1,1,0,0];return [n,"ok"];
  }
  if((a.epoch!==t[0]&&mutation!=="epoch")||t[1]===0)return [s,"deny"];
  if(a.op==="release"&&t[2]){
   t[2]=0;if(t[1]===2){t[1]=0;t[3]=0;}return [n,"ok"];
  }
  if(t[1]!==1&&mutation!=="post-cancel")return [s,"deny"];
  switch(a.op){
   case "acquire":if(t[2])break;t[2]=1;return [n,"ok"];
   case "read":if(t[2])return [s,`value:${t[3]}`];break;
   case "write":if(t[2]){t[3]^=1;return [n,"ok"];}break;
   case "cancel":case "finish":
    if(t[2]&&mutation!=="early-reclaim")t[1]=2;
    else{t[1]=0;t[2]=0;if(mutation!=="dirty")t[3]=0;}
    return [n,"ok"];
  }
  return [s,"deny"];
 }
 function check(s,a,n,out){
  const x=s[a.actor], y=n[a.actor], same=key(s)===key(n), [e,p,l,v]=x;
  if(key(s[1-a.actor])!==key(n[1-a.actor]))return "foreign state changed";
  const admitted=a.actor===a.target&&a.epoch===e&&(
   a.op==="start"?p===0&&e<2:
   a.op==="release"?p!==0&&l===1:
   p===1&&(a.op==="acquire"?l===0:["read","write"].includes(a.op)?l===1:["cancel","finish"].includes(a.op)));
  if(!admitted)return same&&out==="deny"?null:"invalid admission";
  let expected;
  switch(a.op){
   case "start":expected=[e+1,1,0,0];break;
   case "acquire":expected=[e,1,1,v];break;
   case "read":return same&&out===`value:${v}`?null:"bad read";
   case "write":expected=[e,1,1,1-v];break;
   case "release":expected=p===2?[e,0,0,0]:[e,1,0,v];break;
   default:expected=l?[e,2,1,v]:[e,0,0,0];
  }
  return out==="ok"&&key(expected)===key(y)?null:"invalid lifecycle transition";
 }
 const q=[{s:initial,trace:[]}],seen=new Set([key(initial)]),controls=new Set();
 let transitions=0;
 for(let i=0;i<q.length;i++){
  const {s,trace}=q[i];
  for(const a of actions){
   const [n,out]=step(s,a);transitions++;
   const error=check(s,a,n,out);
   if(error)return {mutation,error,trace:[...trace,a]};
   const [e,p,l,v]=s[a.actor];
   if(a.actor===a.target&&a.epoch===e){
    if(a.op==="cancel"&&p===1&&l&&v&&out==="ok")controls.add("cancel-dirty-live-loan");
    if(a.op==="release"&&p===2&&out==="ok")controls.add("drain-release");
    if(a.op==="start"&&p===2&&out==="deny")controls.add("reuse-blocked");
    if(a.op==="write"&&p===2&&out==="deny")controls.add("post-cancel-write-denied");
    if(a.op==="start"&&p===0&&e===2&&out==="deny")controls.add("generation-exhaustion");
    if(a.op==="finish"&&p===1&&!l&&v&&out==="ok")controls.add("finish-dirty-no-loan");
   }
   if(a.actor===a.target&&a.epoch===1&&e===2&&p===1&&a.op==="cancel"&&out==="deny")controls.add("stale-cancel-denied");
   if(a.actor!==a.target&&s[a.target][1]===1&&a.epoch===s[a.target][0]&&a.op==="cancel"&&out==="deny")controls.add("foreign-cancel-denied");
   if(!seen.has(key(n))){seen.add(key(n));q.push({s:n,trace:[...trace,a]});}
  }
 }
 return {mutation,states:seen.size,transitions,controls:[...controls].sort()};
}
function run(){
 const base=explore();
 const required=["cancel-dirty-live-loan","drain-release","finish-dirty-no-loan","foreign-cancel-denied","generation-exhaustion","post-cancel-write-denied","reuse-blocked","stale-cancel-denied"];
 if(base.error||JSON.stringify(base.controls)!==JSON.stringify(required))throw Error(JSON.stringify(base));
 const mutations=["foreign","epoch","reuse","post-cancel","early-reclaim","dirty"].map(explore);
 if(mutations.some(x=>!x.error))throw Error(JSON.stringify(mutations));
 return {status:"HOST_ABSTRACT_ONLY; ALL_BACKENDS=NOT_EXECUTED",base,mutations};
}
console.log(JSON.stringify(run(),null,2));
