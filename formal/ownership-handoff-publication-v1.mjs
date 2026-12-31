// Finite abstract publication/visibility model, not a C11/LLVM weak-memory proof.
// Two actors, two transfers, values 0..2, one physical loan. Assumes atomic transitions.
// Run: node formal/ownership-handoff-publication-v1.mjs
function verify(){
  const initial={epoch:0,transfers:0,owner:0,phase:"owned",data:0,published:0,views:[0,0],physical:false,admitted:false,cancelled:false};
  function violation(s){
    if(s.epoch!==s.transfers)return "epoch mismatch";
    if(s.phase==="published"&&s.physical)return "publication with physically live loan";
    if(s.phase==="owned"&&s.views[s.owner]!==s.data)return "stale receiver view";
    return null;
  }
  function transitions(s,mutant){
    const out=[];const add=(label,patch)=>out.push([label,{...s,...patch}]);
    if(s.phase==="owned"){
      if(s.data<2&&!s.physical){const views=s.views.slice();views[s.owner]=s.data+1;add("write",{data:s.data+1,views});}
      if(!s.physical)add("loan",{physical:true,admitted:true,cancelled:false});
      if(s.physical&&!s.cancelled)add("cancel",{cancelled:true,admitted:mutant==="cancel-retires"?false:s.admitted});
      if(s.physical)add("physical-retire",{physical:false,admitted:false,cancelled:false});
      if(s.transfers<2&&(!s.admitted||mutant==="allow-live"))add("release-publish",{phase:"published",published:mutant==="skip-release"?s.published:s.data});
    }else{
      for(let ticket=0;ticket<=2;ticket++){
        if(ticket!==s.epoch+1&&mutant!=="accept-stale")continue;
        const owner=1-s.owner,views=s.views.slice();
        if(mutant!=="skip-acquire")views[owner]=s.published;
        add("acquire-"+ticket,{phase:"owned",owner,views,epoch:ticket,transfers:s.transfers+1});
      }
    }
    return out;
  }
  function search(mutant){
    const queue=[{s:initial,path:[]}],seen=new Set([JSON.stringify(initial)]);let edges=0,completed=0;
    for(let i=0;i<queue.length;i++){
      const {s,path}=queue[i],bad=violation(s);
      if(bad)return {violation:bad,witness:path,states:seen.size,edges};
      if(s.transfers===2&&s.phase==="owned")completed++;
      for(const [label,t] of transitions(s,mutant)){
        edges++;const key=JSON.stringify(t);
        if(!seen.has(key)){seen.add(key);queue.push({s:t,path:[...path,label]});}
      }
    }
    return {violation:null,states:seen.size,edges,completed};
  }
  const baseline=search("none");
  if(baseline.violation||baseline.completed===0)throw Error("baseline unsafe or vacuous");
  const mutations={};
  for(const m of ["skip-release","skip-acquire","accept-stale","cancel-retires","allow-live"]){mutations[m]=search(m);if(!mutations[m].violation)throw Error("surviving mutant "+m);}
  return {baseline,mutations};
}
console.log(JSON.stringify(verify(),null,2));
