function verify(){
  // Abstract scheduler/replica protocol, SC, two carrier slots, one migrating
  // actor. No forced clearing of a physical reader's ticket.
  function explore(mutant){
    const start={active:0,rep:[0,0],gen:0,phase:0,carrier:0,dest:0,slot:[0,0],selected:-1,readGen:-1,cancel:false,migrate:false,cursor:0,seen:-1,repair:false};
    const q=[{s:start,prev:-1,op:"initial"}],visited=new Set([JSON.stringify(start)]);
    let edges=0,wait=0,migrations=0,cancellations=0,repairs=0;
    for(let k=0;k<q.length;k++){
      const s=q[k].s;
      function add(op,fn){
        const t=JSON.parse(JSON.stringify(s));fn(t);edges++;
        let bad="";
        if(t.phase===2&&(t.rep[t.selected]!==t.readGen||t.slot[t.carrier]%2!==1))bad="physical read lost its immutable replica or ticket";
        if(t.rep[t.active]!==t.gen)bad="active generation corrupted";
        if(t.phase!==0&&t.cancel&&t.migrate)bad="inconsistent scheduler request";
        if(bad){let trace=[op];for(let j=k;j>=0;j=q[j].prev)trace.push(q[j].op);return {mutant,bad,trace:trace.reverse(),states:q.length,edges};}
        const key=JSON.stringify(t);if(!visited.has(key)){visited.add(key);q.push({s:t,prev:k,op});if(q.length>250000)throw Error("state bound");}
      }
      let e;
      if(s.phase===0&&!s.cancel&&s.slot[s.carrier]<4){e=add("announce",t=>{t.slot[t.carrier]++;t.phase=1;});if(e)return e;}
      if(s.phase===1){e=add("select",t=>{t.phase=2;t.selected=t.active;t.readGen=t.gen;});if(e)return e;}
      if(s.phase===2){e=add("copy completes and physically retire",t=>{t.slot[t.carrier]++;t.phase=0;t.selected=-1;t.readGen=-1;});if(e)return e;}
      if(!s.cancel&&!s.migrate){e=add("request cancel",t=>{t.cancel=true;if(mutant==="force_cancel"&&t.phase!==0)t.slot[t.carrier]++;});if(e)return e;}
      if(!s.cancel&&!s.migrate){e=add("request migration",t=>{t.migrate=true;t.dest=1-t.carrier;if(mutant==="force_migrate"&&t.phase!==0)t.carrier=t.dest;});if(e)return e;}
      if(s.phase===0&&s.migrate){migrations++;e=add("migrate only after retirement",t=>{t.carrier=t.dest;t.migrate=false;});if(e)return e;}
      if(s.phase===0&&s.cancel){cancellations++;} // cancelled terminal reader; writer can still repair
      if(!s.repair&&s.gen<2){e=add("publish",t=>{t.rep[1-t.active]=t.gen+1;t.active=1-t.active;t.gen++;t.repair=true;t.cursor=0;t.seen=-1;});if(e)return e;}
      if(s.repair&&s.cursor<2&&s.seen===-1){e=add("observe slot",t=>{t.seen=t.slot[t.cursor];});if(e)return e;}
      if(s.repair&&s.cursor<2&&s.seen!==-1){
        if(s.seen%2&&s.slot[s.cursor]===s.seen&&mutant!=="skip_wait")wait++;
        else{e=add("advance one slot",t=>{t.cursor++;t.seen=-1;});if(e)return e;}
      }
      if(s.repair&&s.cursor===2){repairs++;e=add("repair",t=>{t.rep[1-t.active]=t.gen;t.repair=false;});if(e)return e;}
    }
    return {mutant,states:q.length,edges,wait,migrations,cancellations,repairs};
  }
  const baseline=explore("none"),controls=["force_cancel","force_migrate","skip_wait"].map(explore);
  if(baseline.bad||!baseline.wait||!baseline.migrations||!baseline.cancellations||!baseline.repairs||controls.some(x=>!x.bad))throw Error("vacuous model");
  return {baseline,controls};
}
console.log(JSON.stringify(verify(),null,2));
