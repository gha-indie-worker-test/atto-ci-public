// Finite abstract crash-publication safety model. No runtime or durable filesystem refinement.
function qualify(mode="correct") {
 const initial={panic:0,control:0,section:0,commit:0,dead:0,lost:0};
 const seen=new Set(), queue=[initial];let edges=0,violations=0,completed=0,notified=0;
 for(let i=0;i<queue.length;i++){
  const s=queue[i], k=JSON.stringify(s); if(seen.has(k))continue;seen.add(k);
  if(s.commit&&(!s.section||!s.panic))violations++;
  if(s.panic&&!s.control&&!s.dead)violations++;
  if(s.commit)completed++;if(s.control)notified++;
  if(s.dead)continue;
  const next=[];
  if(!s.panic)next.push({...s,panic:1,control:mode==="control_deferred"?0:1});
  if(s.panic&&!s.section&&!s.lost)next.push({...s,section:1});
  if(s.panic&&!s.commit&&(s.section||mode==="early_commit"))next.push({...s,commit:1});
  if(!s.commit&&!s.lost)next.push({...s,lost:1});
  next.push({...s,dead:1});
  for(const n of next){edges++;if(!seen.has(JSON.stringify(n)))queue.push(n);}
 }
 return {states:seen.size,edges,violations,completed,notified};
}
const base=qualify(), early=qualify('early_commit'), delayed=qualify('control_deferred');
if(base.violations || !base.completed || !base.notified || !early.violations || !delayed.violations) throw Error('qualification failed');
console.log(JSON.stringify({base,early,delayed}));
