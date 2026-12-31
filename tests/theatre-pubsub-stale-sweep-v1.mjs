// HOST_ONLY bounded stale topic sweep reference. Serialized registry/bus transitions; no scheduler, physical callback or native refinement.
function verify() {
  function explore(groups, joins, capacity, mutation="none") {
    // Single numeric group ID, monotonically assigned group and member epochs.
    // Each topic carries one subscription with an optional one-byte payload.
    const initial={group:0,nextGroup:1,member:0,nextMember:1,topics:[],slots:0,bytes:0};
    const q=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]);
    let edges=0,sweeps=0,reclaimed=0,denied=0,reads=0;
    for(let i=0;i<q.length;i++){
      const {s,trace}=q[i];
      const live=t=>t.g===s.group&&t.m!==0&&t.m===s.member;
      function push(t,action,invalid=false){
        edges++;
        if(invalid || t.slots!==t.topics.filter(x=>x.m!==0).length ||
           t.bytes!==t.topics.reduce((sum,x)=>sum+x.queued,0) ||
           t.slots>capacity || t.topics.length>groups || t.bytes>capacity ||
           t.topics.some(x=>x.queued!==0&&x.m===0))
          return {violation:true,trace:[...trace,action],before:s,after:t};
        const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push({s:t,trace:[...trace,action]});}return null;
      }
      function replace(k,x){return s.topics.map((t,j)=>j===k?x:t)}
      function accounted(topics){return {...s,topics,slots:topics.filter(x=>x.m!==0).length,bytes:topics.reduce((sum,x)=>sum+x.queued,0)}}
      let bad;
      if(!s.group&&s.nextGroup<=groups)if((bad=push({...s,group:s.nextGroup,nextGroup:s.nextGroup+1},"create group")))return bad;
      if(s.group){
        if((bad=push({...s,group:0,member:0},"close group")))return bad;
        if(!s.member&&s.nextMember<=joins)if((bad=push({...s,member:s.nextMember,nextMember:s.nextMember+1},"join")))return bad;
        if(s.member)if((bad=push({...s,member:0},"leave")))return bad;
        const j=s.topics.findIndex(x=>x.g===s.group);
        if(j<0){if(s.topics.length<groups){if((bad=push(accounted([...s.topics,{g:s.group,m:0,queued:0}]),"define")))return bad;}else denied++;}
        else if(s.member){
          const x=s.topics[j];
          if(!x.m){if(s.slots<capacity){if((bad=push(accounted(replace(j,{...x,m:s.member})),"subscribe")))return bad;}else denied++;}
          if(live(x)){
            if(!x.queued){if((bad=push(accounted(replace(j,{...x,queued:1})),"publish")))return bad;}
            else {reads++;if((bad=push(accounted(replace(j,{...x,queued:0})),"read")))return bad;}
          }else if(x.m)denied++;
        }
      }
      sweeps++;
      const next=s.topics.filter(t=>mutation==="ignore-group"||t.g===s.group).map(t=>{
        if(!t.m)return t;
        const keep=mutation==="ignore-member"||live(t);
        return keep&&mutation!=="remove-live"?t:{...t,m:0,queued:0};
      });
      const expected=s.topics.filter(t=>t.g===s.group).map(t=>live(t)?t:{...t,m:0,queued:0});
      let after=accounted(next);
      reclaimed+=s.slots-after.slots;
      if(mutation==="leak-quota")after={...after,slots:s.slots};
      if((bad=push(after,"sweep",JSON.stringify(next)!==JSON.stringify(expected))))return bad;
    }
    return {violation:false,states:seen.size,edges,sweeps,reclaimed,denied,reads};
  }
  const configs=[];
  for(let g=1;g<=3;g++)for(let c=1;c<=2;c++){const r=explore(g,4,c);if(r.violation)throw Error(JSON.stringify(r));configs.push({groups:g,capacity:c,...r});}
  const controls=["ignore-group","ignore-member","remove-live","leak-quota"].map(m=>({mutation:m,...explore(2,3,2,m)}));
  if(controls.some(r=>!r.violation))throw Error("mutation coverage");
  const totals=Object.fromEntries(["states","edges","sweeps","reclaimed","denied","reads"].map(k=>[k,configs.reduce((a,r)=>a+r[k],0)]));
  return {configurations:configs.length,totals,controls};
}
console.log(JSON.stringify(verify(),null,2));
