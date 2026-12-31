// Serialized two-cohort routing model: no physical loader, network, sticky hash or concurrency proof.
function verify(){
 const start={epoch:1,active:0,weights:[10000,0],ready:[true,false],compatible:[true,true],leases:[0,0],retained:[true,false]};
 const key=JSON.stringify;
 const actions=[];for(let v=0;v<2;v++){for(let e=1;e<=3;e++)for(const w of [0,100,10000])actions.push({op:"traffic",v,e,w});for(const op of ["stage","admit","settle","retire","invalidate","restore"])actions.push({op,v})}
 function next(s,a,m){
  const n={...s,weights:[...s.weights],ready:[...s.ready],compatible:[...s.compatible],leases:[...s.leases],retained:[...s.retained]},v=a.v,u=1-v;
  switch(a.op){
   case "stage":if(s.retained[v])return null;n.retained[v]=true;n.ready[v]=true;return n;
   case "traffic":
    if((a.e!==s.epoch&&m!=="skip_cas")||s.epoch===3||s.weights[v]===a.w)return null;
    n.weights[v]=a.w;n.weights[u]=10000-a.w;
    if(m!=="route_unready"&&n.weights.some((w,i)=>w>0&&(!s.ready[i]||!s.retained[i])))return null;
    if(m!=="route_incompatible"&&n.weights.some((w,i)=>w>0&&!s.compatible[i]))return null;
    n.epoch++;return n;
   case "admit":if(!s.weights[v]||!s.ready[v]||!s.compatible[v]||s.leases[v]===1)return null;n.leases[v]++;return n;
   case "settle":if(!s.leases[v])return null;n.leases[v]--;return n;
   case "retire":if(!s.retained[v]||s.weights[v]||(s.leases[v]&&m!=="retire_live"))return null;n.retained[v]=false;n.ready[v]=false;return n;
   case "invalidate":if(!s.compatible[v]||s.weights[v])return null;n.compatible[v]=false;return n;
   case "restore":if(s.compatible[v])return null;n.compatible[v]=true;return n;
   default:throw Error(a.op);
  }
 }
 function check(s,a,n){
  if(n.weights.some(w=>w<0||w>10000)||n.weights[0]+n.weights[1]!==10000)return false;
  for(let i=0;i<2;i++){if(n.weights[i]>0&&(!n.ready[i]||!n.compatible[i]||!n.retained[i]))return false;if(n.leases[i]>0&&!n.retained[i])return false;}
  if(a.op==="traffic")return a.e===s.epoch&&n.epoch===s.epoch+1&&key(n.leases)===key(s.leases);
  return n.epoch===s.epoch&&key(n.weights)===key(s.weights);
 }
 function explore(m){
  const q=[start],seen=new Set([key(start)]);let edges=0,accepted=0,canary=0,rollbackWithLease=0;
  for(let i=0;i<q.length;i++)for(const a of actions){const s=q[i],n=next(s,a,m);edges++;if(!n)continue;accepted++;if(!check(s,a,n))return {states:seen.size,edges,violation:a.op};if(a.op==="traffic"&&n.weights[1]===100)canary++;if(a.op==="traffic"&&s.weights[1]>0&&n.weights[1]===0&&n.leases[1]>0)rollbackWithLease++;const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n)}}
  return {states:seen.size,edges,accepted,canary,rollbackWithLease,violation:null}
 }
 const correct=explore(null);if(correct.violation||!correct.canary||!correct.rollbackWithLease)throw Error(JSON.stringify(correct));
 const mutants={};for(const m of ["skip_cas","route_unready","route_incompatible","retire_live"]){mutants[m]=explore(m);if(!mutants[m].violation)throw Error("escaped "+m)}
 return {correct,mutants};
}
console.log(JSON.stringify(verify(), null, 2));
