// Abstract edge identity lifecycle, serialized transitions, not production refinement.
function explore(fault=""){
 const MAX=6, init={next:1,group:0,permit:0,actor:[false,false],edges:[0,0],members:[false,false],old:[[],[]]};
 const key=s=>JSON.stringify(s),clone=s=>JSON.parse(key(s));
 const ops=[{k:"create"},{k:"rotate"},{k:"close"}];
 for(let i=0;i<2;i++)for(const k of ["register","retire","join","leave"])ops.push({k,i});
 function step(s,o){
  const n=clone(s),i=o.i;
  const mint=()=>n.next===MAX?0:n.next++;
  const clear=j=>{if(n.edges[j])n.old[j].push(n.edges[j]);n.edges[j]=0;n.members[j]=false;};
  switch(o.k){
   case "create":if(!n.group){let e=mint();if(e){n.group=e;n.permit=e;}}break;
   case "rotate":if(n.group){let e=mint();if(e){n.permit=e;if(fault==="rotate_edge")for(let j=0;j<2;j++)if(n.edges[j])n.edges[j]=e;}}break;
   case "register":n.actor[i]=true;break;
   case "join":if(n.actor[i]&&n.group&&!n.edges[i]){
    let e=mint();if(e){n.edges[i]=fault==="reuse_edge"&&n.old[i].length?n.old[i][0]:e;n.members[i]=true;}
    else if(fault==="wrap"){n.edges[i]=1;n.members[i]=true;}
   }break;
   case "leave":if(n.edges[i])clear(i);break;
   case "retire":if(n.actor[i]){if(fault!=="retire_leak")clear(i);n.actor[i]=false;}break;
   case "close":if(n.group){n.group=0;n.permit=0;for(let j=0;j<2;j++)if(fault!=="close_leak")clear(j);}break;
  }return n;
 }
 function verify(s,o,n){
  const a=(v,m)=>{if(!v)throw Error(m)};
  a(n.next>=s.next&&n.next<=MAX,"frontier monotonicity");
  a((n.group===0)===(n.permit===0),"group/permit coherence");
  for(let i=0;i<2;i++){
   a(n.members[i]===!!n.edges[i],"index coherence");
   a(!n.edges[i]||(n.group&&n.actor[i]&&n.edges[i]<n.next&&!n.old[i].includes(n.edges[i])),"stale membership identity or invalid authority");
   a(n.old[i].every(x=>x<n.next),"historic frontier");
   if(s.edges[i]&&n.edges[i])a(s.edges[i]===n.edges[i],"existing edge changed identity");
   if(!s.edges[i]&&n.edges[i])a(n.edges[i]===s.next&&n.next===s.next+1,"new edge not freshly minted");
  }
  if(o.k==="rotate"&&s.group)a(n.group===s.group&&key(n.edges)===key(s.edges),"rotation changed active edges");
 }
 const todo=[init],seen=new Set([key(init)]),w=new Set();let edges=0;
 for(let j=0;j<todo.length;j++)for(const o of ops){const s=todo[j],n=step(s,o);verify(s,o,n);edges++;
 if(o.k==="join"&&s.old[o.i].length&&n.edges[o.i]&&!s.edges[o.i])w.add("fresh_rejoin");
 if(o.k==="rotate"&&n.permit!==s.permit&&s.edges.some(Boolean))w.add("rotate_live");
 if(o.k==="join"&&s.next===MAX&&s.group&&s.actor[o.i]&&!s.edges[o.i])w.add("exhaustion");
 if(o.k==="close"&&s.edges.some(Boolean))w.add("close_live");
 if(o.k==="retire"&&s.edges[o.i])w.add("retire_live");
 const k=key(n);if(!seen.has(k)){seen.add(k);todo.push(n)}}
 if(w.size!==5)throw Error("missing witness");
 return {states:todo.length,transitions:edges,witnesses:[...w].sort()};
}
function run(){const r=explore(),mutants={};for(const f of ["rotate_edge","reuse_edge","wrap","retire_leak","close_leak"]){let caught=false;try{explore(f)}catch(e){if(e.message==="missing witness")throw e;caught=true;mutants[f]=e.message}if(!caught)throw Error("undetected "+f)}return {...r,mutants,evidence:"BOUNDED_MEMBERSHIP_IDENTITY_REFERENCE_ONLY"}}
console.log(JSON.stringify(run(),null,2));
