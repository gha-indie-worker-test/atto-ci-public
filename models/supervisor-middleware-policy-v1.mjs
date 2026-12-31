// Abstract hierarchical policy snapshot model: root, two branches, three leaves; atomic events, one invocation per leaf.
// Run: node models/supervisor-middleware-policy-v1.mjs
function verify(){
 // Root and two branches; one invocation per leaf; policy snapshots are published atomically.
 // Root epoch changes together with branch A epoch during a bundle publication.
 const initial={root:1,a:1,b:1,phase:0,retired:[false,false,false],live:[0,0,0],rootPin:[0,0,0],localPin:[0,0,0],allowed:[true,true,true]};
 const actions=["start","suspend","resume","finish","cancel","cleanup","deny"].flatMap(k=>[k+"0",k+"1",k+"2"]).concat(["prepare","publish","abort","replaceB","retireRoot","retireA","retireB"]);
 const variants=["partial_publish","stale_start","mixed_resume","cross_branch","descendant_bypass","retire_live","cancel_unpins","abort_changes_policy"];
 const branch=i=>i===2?"b":"a";
 function step(s,op,mut){
  const t=JSON.parse(JSON.stringify(s)),i=Number(op.slice(-1)),k=op.slice(0,-1);
  if(k==="start"&&s.live[i]===0&&(s.allowed[i]||mut==="descendant_bypass")){
   t.live[i]=1;t.rootPin[i]=mut==="stale_start"?1:s.root;t.localPin[i]=s[branch(i)];
  }
  if(k==="suspend"&&s.live[i]===1)t.live[i]=2;
  if(k==="resume"&&s.live[i]===2){t.live[i]=1;if(mut==="mixed_resume")t.rootPin[i]=s.root;}
  if(k==="finish"&&s.live[i]===1||k==="cleanup"&&s.live[i]===3){t.live[i]=0;t.rootPin[i]=0;t.localPin[i]=0;}
  if(k==="cancel"&&(s.live[i]===1||s.live[i]===2)){t.live[i]=3;if(mut==="cancel_unpins"){t.rootPin[i]=0;t.localPin[i]=0;}}
  if(k==="deny"&&s.allowed[i])t.allowed[i]=false;
  if(op==="prepare"&&s.phase===0&&s.root===1)t.phase=1;
  if(op==="publish"&&s.phase===1){t.phase=0;t.root=2;if(mut!=="partial_publish")t.a=2;}
  if(op==="abort"&&s.phase===1){t.phase=0;if(mut==="abort_changes_policy")t.a=2;}
  if(op==="replaceB"&&s.b===1){t.b=2;if(mut==="cross_branch")t.a=2;}
  for(const [j,key,name] of [[0,"root","retireRoot"],[1,"a","retireA"],[2,"b","retireB"]]){
   const pinned=s.live.some((v,z)=>v&&(j===0?s.rootPin[z]===1:branch(z)===key&&s.localPin[z]===1));
   if(op===name&&s[key]===2&&(!pinned||mut==="retire_live"))t.retired[j]=true;
  }
  return t;
 }
 function check(s,op,t){
  if(t.root!==t.a)return "partial ancestor policy publication";
  if(op==="replaceB"&&(t.a!==s.a||t.root!==s.root))return "sibling policy changed";
  if(op==="abort"&&(t.a!==s.a||t.root!==s.root||t.b!==s.b))return "abort modified published policy";
  for(let i=0;i<3;i++){
   if(!s.live[i]&&t.live[i]&&(!s.allowed[i]||t.rootPin[i]!==s.root||t.localPin[i]!==s[branch(i)]))return "admission violates effective snapshot";
   if(s.live[i]&&t.live[i]&&(s.rootPin[i]!==t.rootPin[i]||s.localPin[i]!==t.localPin[i]))return "live invocation lost pinned snapshot";
   if(t.live[i]&&(!t.rootPin[i]||!t.localPin[i]))return "live invocation has missing pins";
   if(t.live[i]&&(t.rootPin[i]===1&&t.retired[0]||t.localPin[i]===1&&t.retired[branch(i)==="a"?1:2]))return "retired policy still referenced";
  }
  return null;
 }
 function explore(mut){
  const q=[{s:initial,parent:-1,op:""}],seen=new Set([JSON.stringify(initial)]);let transitions=0;const witnesses={oldAndNew:false,isolatedBranch:false,cleanupPinned:false};
  for(let j=0;j<q.length;j++){const s=q[j].s;
   if(s.root===2&&s.rootPin.includes(1)&&s.rootPin.includes(2))witnesses.oldAndNew=true;
   if(s.b===2&&s.root===1&&s.a===1)witnesses.isolatedBranch=true;
   if(s.root===2&&s.live.some((v,i)=>v===3&&s.rootPin[i]===1))witnesses.cleanupPinned=true;
   for(const op of actions){const t=step(s,op,mut),err=check(s,op,t);transitions++;if(err){const trace=[op];for(let k=j;k>0;k=q[k].parent)trace.push(q[k].op);return {err,trace:trace.reverse()};}const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push({s:t,parent:j,op});}}
  }
  return {states:seen.size,transitions,witnesses};
 }
 const baseline=explore("none");if(baseline.err||!Object.values(baseline.witnesses).every(Boolean))throw Error(JSON.stringify(baseline));
 const detected={};for(const m of variants){const r=explore(m);if(!r.err)throw Error("undetected "+m);detected[m]=r;}
 return {baseline,detected};
}
console.log(JSON.stringify(verify(), null, 2));
