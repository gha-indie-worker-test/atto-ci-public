function verifyTicketScan(){
  // SC refinement-oriented model of LeftRightSnapshotV1.h (not C++ memory-model proof).
  // Each copy reads two fields separately; writer prepare/flip/observe/check/repair
  // are split. One serialized writer, two reusable trusted slots, bounded tickets.
  function explore(mutant){
    const init={a:0,rep:[[0,0],[0,0]],pub:0,w:0,c:0,o:-1,rs:[{t:0,p:0,side:-1,v:-1},{t:0,p:0,side:-1,v:-1}]};
    const q=[{s:init,prev:-1,op:"initial"}],seen=new Set([JSON.stringify(init)]);
    let edges=0,wait=0,late=0,reuse=0,complete=0,changed=0;
    for(let k=0;k<q.length;k++){
      const s=q[k].s;
      const add=(op,f)=>{const t=JSON.parse(JSON.stringify(s));f(t);edges++;
        let bad="";
        for(const r of t.rs)if(r.side>=0&&r.p>=2&&r.p<=3&&t.rep[r.side].some(v=>v!==r.v))bad="selected replica changed before copy completed";
        if(t.rep[t.a].some(v=>v!==t.pub))bad="active replica inconsistent";
        if(bad){const trace=[op];for(let j=k;j>=0;j=q[j].prev)trace.push(q[j].op);return {mutant,states:q.length,edges,bad,trace:trace.reverse()};}
        const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push({s:t,prev:k,op});if(q.length>500000)throw Error("state bound");}
      };
      let err;
      for(let i=0;i<2;i++){
        const r=s.rs[i];
        if(r.p===0&&r.t<4){
          if(r.t>=2)reuse++;
          err=add("announce "+i,t=>{let x=t.rs[i];x.t++;x.p=1;if(mutant==="select_before_announce"&&x.side<0){/* separate preselection below */}});if(err)return err;
        }
        if(mutant==="select_before_announce"&&r.p===0&&r.t<4&&r.side<0){
          err=add("premature select "+i,t=>{t.rs[i].side=s.a;t.rs[i].v=s.pub;});if(err)return err;
        }
        if(r.p===1){
          if(s.w>=2)late++;
          err=add("select "+i,t=>{let x=t.rs[i];if(x.side<0){x.side=s.a;x.v=s.pub;}x.p=2;if(mutant==="early_retire")x.t++;});if(err)return err;
        }
        if(r.p===2){err=add("copy field 1 "+i,t=>{t.rs[i].p=3;});if(err)return err;}
        if(r.p===3){err=add("copy field 2 and retire "+i,t=>{let x=t.rs[i];if(mutant!=="early_retire")x.t++;x.p=0;x.side=-1;x.v=-1;});if(err)return err;}
      }
      if(s.w===0&&s.pub<2){err=add("prepare inactive",t=>{t.rep[1-s.a]=[s.pub+1,s.pub+1];t.w=1;});if(err)return err;}
      if(s.w===1){err=add("flip active",t=>{t.a=1-s.a;t.pub++;t.w=2;t.c=0;t.o=-1;});if(err)return err;}
      if(s.w===2&&s.c<2&&s.o===-1){err=add("observe slot "+s.c,t=>{t.o=s.rs[s.c].t;});if(err)return err;}
      if(s.w===2&&s.c<2&&s.o!==-1){
        if((s.o&1)&&s.rs[s.c].t===s.o&&mutant!=="skip_wait")wait++;
        else {if(s.rs[s.c].t!==s.o)changed++;err=add("advance cursor "+s.c,t=>{t.c++;t.o=-1;});if(err)return err;}
      }
      if(s.w===2&&s.c===2){err=add("repair inactive",t=>{t.rep[1-s.a]=t.rep[s.a].slice();t.w=0;});if(err)return err;}
      if(s.pub===2&&s.w===0&&s.rs.every(r=>r.t===4&&r.p===0))complete++;
    }
    return {mutant,states:q.length,edges,wait,late,reuse,changed,complete};
  }
  const baseline=explore("none"),controls=["skip_wait","early_retire","select_before_announce"].map(explore);
  if(baseline.bad||!baseline.wait||!baseline.late||!baseline.reuse||!baseline.changed||!baseline.complete||controls.some(x=>!x.bad))throw Error("vacuous or invalid model");
  return {baseline,controls};
}
console.log(JSON.stringify(verifyTicketScan(),null,2));
