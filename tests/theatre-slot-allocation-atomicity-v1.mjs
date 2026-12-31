// HOST_ONLY atomic locked operation reference. Intermediate allocation state is not observable; failure rolls back before return.
function verify(){
  function explore(cap,maxId,mut="correct"){
    const initial={entries:[],counts:[0,0],used:0,next:1,pending:null};
    const queue=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]);
    let edges=0,failures=0,retries=0,refusals=0;
    for(let i=0;i<queue.length;i++){
      const {s,trace}=queue[i];
      function add(t,label){
        edges++;
        const counts=[0,1].map(a=>t.entries.filter(x=>x.actor===a).length);
        const used=t.entries.reduce((a,x)=>a+x.slots,0);
        if(t.used!==used||t.used>cap||t.counts.some((v,j)=>v!==counts[j]||v>1)||t.entries.some(e=>e.id>=t.next)||new Set(t.entries.map(e=>e.id)).size!==t.entries.length)
          return {violation:true,trace:[...trace,label],before:s,after:t};
        const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);queue.push({s:t,trace:[...trace,label]});}return null;
      }
      let bad;
      for(let actor=0;actor<2;actor++)for(let slots=1;slots<=2;slots++){
        if(s.counts[actor]||s.used+slots>cap||s.next>maxId){refusals++;continue;}
        const e={actor,slots,id:s.next};
        failures+=2;
        if((bad=add(mut==="leak-entry"?{...s,entries:[...s.entries,e]}:s,"receipt insert failure")))return bad;
        if((bad=add(mut==="leak-count"?{...s,counts:s.counts.map((v,j)=>v+(j===actor))}:s,"actor insert failure")))return bad;
        const t={...s,entries:[...s.entries,e],counts:s.counts.map((v,j)=>v+(j===actor)),used:s.used+slots,next:s.next+1};
        retries++;
        if((bad=add(t,"successful reservation")))return bad;
      }
      for(const e of s.entries){
        const t={...s,entries:s.entries.filter(x=>x.id!==e.id),counts:s.counts.map((v,j)=>v-(j===e.actor)),used:s.used-(mut==="wrong-amount"?1:e.slots)};
        if((bad=add(t,"release exact receipt "+e.id)))return bad;
      }
    }
    return {violation:false,states:seen.size,edges,failures,retries,refusals};
  }
  const configs=[];for(let cap=1;cap<=3;cap++)for(let n=1;n<=4;n++)configs.push({cap,n,...explore(cap,n)});
  if(configs.some(x=>x.violation))throw Error("safety failure");
  const controls=["leak-entry","leak-count","wrong-amount"].map(m=>({mutation:m,...explore(3,3,m)}));
  if(controls.some(x=>!x.violation))throw Error("mutation escaped");
  const totals=Object.fromEntries(["states","edges","failures","retries","refusals"].map(k=>[k,configs.reduce((a,x)=>a+x[k],0)]));
  return {configurations:configs.length,totals,controls};
}
console.log(JSON.stringify(verify(),null,2));
