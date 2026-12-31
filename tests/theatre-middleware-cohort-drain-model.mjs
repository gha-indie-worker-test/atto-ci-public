// Host-only finite abstract model: no actual middleware or guest execution.
function explore(mutant="none") {
  // Two child actors under one restart transaction, at most one request each.
  // r = [admitted, parentSettled, downstreamState(0/1/2), observerCancelled, replied, cleanupAck]
  const init={phase:0,r:[[0,0,0,0,0,0],[0,0,0,0,0,0]]};
  const key=s=>JSON.stringify(s);
  const q=[init], seen=new Set([key(init)]);
  let transitions=0,denied=0,published=0,replies=0,drainedAfterCancel=0;
  for(let i=0;i<q.length;i++){
    const s=q[i];
    for(let a=0;a<2;a++)for(const op of ["admit","next","settle","cancel","complete","reply","ack","close","stage","publish"]){
      if(a===1&&["close","stage","publish"].includes(op))continue;
      const t=JSON.parse(key(s)),r=t.r[a],p=s.r[a];
      let ok=false;
      if(op==="admit"&&s.phase===0&&!p[0]){r[0]=1;ok=true;}
      if(op==="next"&&s.phase===0&&p[0]&&(!p[1]||mutant==="late-next")&&(p[2]===0||(mutant==="repeat-next"&&p[2]===2))&&!p[3]){r[2]=1;ok=true;}
      if(op==="settle"&&p[0]&&!p[1]){r[1]=1;ok=true;}
      if(op==="cancel"&&p[0]&&!p[3]&&!p[4]){r[3]=1;ok=true;}
      if(op==="complete"&&p[2]===1){r[2]=2;ok=true;if(p[3])drainedAfterCancel++;}
      if(op==="reply"&&(s.phase===0||mutant==="closed-reply")&&p[0]&&p[1]&&p[2]!==1&&(!p[3]||mutant==="cancel-reply")&&!p[4]){r[4]=1;ok=true;replies++;}
      if(op==="ack"&&s.phase===1&&!p[5]&&(!p[0]||p[1])&&(p[2]!==1||(mutant==="observer-drain"&&p[3]))){r[5]=1;ok=true;}
      if(op==="close"&&s.phase===0){t.phase=1;ok=true;}
      if(op==="stage"&&s.phase===1&&(s.r.every(x=>x[5])||(mutant==="partial-cohort"&&s.r.some(x=>x[5])))){t.phase=2;ok=true;}
      if(op==="publish"&&(s.phase===2||(mutant==="early-publish"&&s.phase===1))){t.phase=3;ok=true;published++;}
      if(!ok){denied++;continue;}
      transitions++;
      let violation=null;
      if(op==="next"&&(p[1]||p[2]!==0))violation="continuation-once-before-settlement";
      if(op==="reply"&&(s.phase!==0||p[3]))violation="reply-admission-fence";
      if(t.r.some(x=>x[5]&&(x[2]===1||(x[0]&&!x[1]))))violation="physical-drain-before-ack";
      if(t.phase>=2&&!t.r.every(x=>x[5]))violation="whole-cohort-drain-before-publication";
      if(violation)return {violation,from:s,op,actor:a,to:t};
      const k=key(t);if(!seen.has(k)){seen.add(k);q.push(t);}
    }
  }
  return {states:seen.size,transitions,denied,published,replies,drainedAfterCancel};
}
const mutants = ["late-next","repeat-next","closed-reply","cancel-reply","observer-drain","partial-cohort","early-publish"];
const good=explore();
const bad=Object.fromEntries(mutants.map(m=>[m,explore(m)]));
if(good.violation||!good.published||!good.drainedAfterCancel||!good.replies||Object.values(bad).some(x=>!x.violation))throw Error('model checks failed');
console.log(JSON.stringify({good,mutations:bad}));
