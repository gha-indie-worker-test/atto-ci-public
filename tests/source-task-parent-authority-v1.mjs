// Bounded parent capability and CONTROL masking model.
function verify(){
 const CAP=2,init={next:0,issued:[false,false],parent:[-1,-1],outer:-1,control:false,closed:false};
 const key=JSON.stringify,check=(b,m)=>{if(!b)throw Error(m)};
 const actions=[{op:"root"},{op:"close"},{op:"enter-control"},{op:"exit-control"},{op:"leave"}];
 for(let id=0;id<CAP;id++){
  actions.push({op:"enter",id},{op:"settle",id});
  for(const exact of [false,true])for(const scheduler of [false,true])actions.push({op:"child",id,exact,scheduler});
 }
 function step(s,a,m=""){
  const n=JSON.parse(key(s));
  switch(a.op){
   case "root":if(s.closed||s.next===CAP)return null;n.issued[n.next++]=true;break;
   case "enter":if(s.outer!==-1||s.control||!s.issued[a.id])return null;n.outer=a.id;break;
   case "leave":if(s.outer===-1||s.control)return null;n.outer=-1;break;
   case "enter-control":if(s.control||s.outer===-1)return null;n.control=true;break;
   case "exit-control":if(!s.control)return null;n.control=false;break;
   case "close":if(s.closed)return null;n.closed=true;break;
   case "settle":if(!s.issued[a.id]||s.outer===a.id)return null;n.issued[a.id]=false;break;
   case "child":
    if(s.closed||s.next===CAP||(!a.exact&&m!=="numeric")||(!a.scheduler&&m!=="wrong-scheduler")||(!s.issued[a.id]&&m!=="stale")||(s.outer!==a.id&&m!=="stale")||(s.control&&m!=="ambient-control"))return null;
    n.parent[n.next]=a.id;n.issued[n.next++]=true;break;
   default:return null;
  }return n;
 }
 const q=[init],seen=new Set([key(init)]),mutants=Object.fromEntries(["numeric","wrong-scheduler","stale","ambient-control"].map(m=>[m,0]));let checks=0,admitted=0,children=0,denials=0,controlDenials=0;
 for(let i=0;i<q.length;i++)for(const a of actions){const s=q[i],n=step(s,a);checks++;
  if(a.op==="child"){
   if(!n){denials++;if(s.control)controlDenials++;}
   else{children++;check(!s.closed&&s.issued[a.id]&&a.exact&&a.scheduler&&s.outer===a.id&&!s.control,"parent authority");check(n.parent[s.next]===a.id&&a.id<s.next,"acyclic lineage");}
  }
  if(n){admitted++;check(n.next>=s.next&&n.next<=CAP,"identity monotonicity");for(let k=0;k<s.next;k++)check(n.parent[k]===s.parent[k],"immutable lineage");const id=key(n);if(!seen.has(id)){seen.add(id);q.push(n);}}
  for(const m of Object.keys(mutants))if(key(step(s,a,m))!==key(n))mutants[m]++;
 }
 check(Object.values(mutants).every(x=>x>0),"negative controls");
 return {states:seen.size,checks,admitted,children,denials,controlDenials,mutants,scope:"two issued identity slots, one outer dispatch and nested CONTROL binding; abstract authorization, no Java refinement"};
}
console.log(JSON.stringify(verify()));
