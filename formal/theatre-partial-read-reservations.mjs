// MODEL ONLY: crash-safe distributed partial lock acquisition, canonical order, and fenced recovery.
// Durable state updates, current resource-side fencing and truthful availability are assumptions.
// One reader and one writer; no real transport, Raft, starvation or eventual progress proof.
const result=(function run(){
  function explore(n,defect="none"){
    const all=(1<<n)-1,first=x=>x&-x,last=x=>1<<Math.floor(Math.log2(x));
    // r/w: 0 idle, 1 acquire, 2 active/committed, 3 completed/applied, 4 aborted.
    // [r,w,reader locks,writer locks,applied,samples,new samples,current epoch,
    //  reservation owner, reader online,writer online,reachable,publish epoch]
    const initial=[0,0,0,0,0,0,0,1,0,1,1,all,0];
    const q=[{s:initial,p:-1,e:"initial"}],seen=new Set([initial.join(",")]);
    let edges=0;const coverage={};
    for(let i=0;i<q.length;i++){
      const {s}=q[i],[r,w,rl,wl,applied,samples,newSamples,epoch,owner,ro,wo,reachable,published]=s;
      const wantR=first(all^rl),wantW=defect==="reverse_writer"?last(all^wl):first(all^wl);
      const why=(rl&wl)?"overlapping exclusive reservations":
        r===2&&rl!==all?"read started before full durable reservation":
        w===2&&wl!==all?"commit lost write reservation":
        r===3&&samples!==all?"incomplete snapshot published":
        r===3&&newSamples!==0&&newSamples!==all?"torn snapshot published":
        r===3&&published!==owner?"stale incarnation published snapshot":
        (r===1&&w===1&&!!(wantR&wl)&&!!(wantW&rl))?"circular lock wait":
        applied&&w!==2&&w!==3?"application without committed writer":
        w===3&&applied!==all?"writer completed before all applications":"";
      if(why){const trace=[];for(let j=i;j>=0;j=q[j].p)trace.push(q[j].e);return {n,defect,why,trace:trace.reverse(),state:s}}
      const hit=e=>coverage[e]=(coverage[e]||0)+1;
      const add=(e,updates)=>{const t=s.slice();for(const [k,v] of updates)t[k]=v;edges++;hit(e);const key=t.join(",");if(!seen.has(key)){seen.add(key);q.push({s:t,p:i,e})}};
      for(let b=1;b<=all;b<<=1)add(reachable&b?"partition participant":"heal participant",[[11,reachable^b]]);
      if(ro&&epoch===1)add("reader crash",[[9,0]]);
      if(!ro)add("reader restart",[[9,1],[7,2]]);
      add(wo?"writer crash":"writer restart",[[10,1-wo]]);
      if(r===0&&ro)add("begin read",[[0,1],[8,epoch]]);
      if(w===0&&wo)add("begin write",[[1,1]]);
      if((r===1||r===2)&&ro&&owner!==epoch)add("adopt durable reader locks",[[8,epoch]]);
      if(r===1&&ro&&owner===epoch){
        if(wantR&&(reachable&wantR)&&(!(wl&wantR)||defect==="ignore_writer_lock"))add("reserve next reader participant",[[2,rl|wantR]]);
        if(rl===all||defect==="early_read"&&rl)add("activate reader",[[0,2]]);
      }
      if(r===2&&ro&&owner===epoch){
        for(let b=1;b<=all;b<<=1)if((reachable&b)&&!(samples&b)&&(rl&b))
          add("persist sample",[[5,samples|b],[6,newSamples|(applied&b)]]);
        if(samples===all)add("publish current read",[[0,3],[12,owner]]);
      }
      if(r===2&&ro&&owner!==epoch&&samples===all&&defect==="stale_finish")
        // Capture current authority independently, not the delayed caller's.
        add("publish delayed read",[[0,3],[8,epoch],[12,owner]]);
      if((r===1||r===2)&&ro&&owner===epoch)add("durably abort reader",[[0,4]]);
      if(r>=3||defect==="expire_reader"&&r===2&&!ro)
        for(let b=1;b<=all;b<<=1)if((rl&b)&&(reachable&b))add("release reader participant",[[2,rl^b]]);
      if(w===1&&wo){
        if(wantW&&(reachable&wantW)&&!(rl&wantW))add("reserve next writer participant",[[3,wl|wantW]]);
        if(wl===all||defect==="partial_write_commit"&&wl)add("commit writer",[[1,2]]);
        add("durably abort writer",[[1,4]]);
      }
      if(w===2&&wo){
        for(let b=1;b<=all;b<<=1)if((reachable&b)&&(wl&b)&&!(applied&b))add("apply participant",[[4,applied|b]]);
        if(applied===all)add("complete writer",[[1,3]]);
      }
      if(w>=3||defect==="early_writer_release"&&w===2)
        for(let b=1;b<=all;b<<=1)if((wl&b)&&(reachable&b))add("release writer participant",[[3,wl^b]]);
      if(r===1&&rl&&rl!==all&&!ro)hit("crashed partial acquisition");
      if(r===2&&owner!==epoch&&ro)hit("stale reader blocked before adoption");
      if(w===2&&applied&&applied!==all)hit("partially applied writer");
      if(r===3&&newSamples===0)hit("old snapshot");
      if(r===3&&newSamples===all)hit("new snapshot");
      if(r===1&&wantR&wl||w===1&&wantW&rl)hit("conflict blocked");
    }
    if(defect!=="none")throw Error("undetected "+defect);
    for(const e of ["crashed partial acquisition","stale reader blocked before adoption","partially applied writer","old snapshot","new snapshot","conflict blocked","adopt durable reader locks","release reader participant","release writer participant"])
      if(!coverage[e])throw Error("unreachable "+e);
    return {n,defect,states:q.length,edges,coverage};
  }
  const result=[];
  for(const n of [2,3]){
    result.push(explore(n));
    for(const defect of ["reverse_writer","ignore_writer_lock","early_read","stale_finish","expire_reader","partial_write_commit","early_writer_release"]){
      const bad=explore(n,defect);if(!bad.why)throw Error("negative control");result.push(bad);
    }
  }
  return result;
})();
console.log(JSON.stringify(result,null,2));
