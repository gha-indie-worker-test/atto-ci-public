// Bounded SC lifecycle model, fixed slots, no arbitrary-T mutation or weak-memory proof.
// Run: node formal/left_right_lifecycle_model.mjs
function explore(N, maxTicket, publications, mutant="none") {
  // phase: 0 idle, 1 announced, 2 reading, 3 physically retired, 4 cancelled before acquisition.
  // Ticket remains odd until exact lease release. Cancellation requests alone cannot release a live loan.
  const initial={side:0,ver:0,rep:[0,0],writer:0,scan:0,observed:-1,closing:0,slots:Array.from({length:N},()=>({ticket:0,phase:0,side:-1,value:-1,cancel:0,stale:-1}))};
  const nodes=[{s:initial,p:-1,op:"initial"}], seen=new Set([JSON.stringify(initial)]);
  let edges=0,closed=0,exhausted=0;
  for(let at=0;at<nodes.length;at++){
    const s=nodes[at].s, next=[];
    const add=(op,f)=>{const t=JSON.parse(JSON.stringify(s));f(t);next.push([op,t]);};
    for(let j=0;j<N;j++){
      const q=s.slots[j], name="r"+j;
      if(q.phase===0 && s.closing===0 && (q.ticket<maxTicket || mutant==="wrap_ticket"))add(name+" admit",t=>{const r=t.slots[j];r.ticket=q.ticket===maxTicket?1:q.ticket+1;r.phase=1;r.cancel=0;});
      if(q.phase===1 && !q.cancel)add(name+" acquire",t=>{const r=t.slots[j];r.phase=2;r.side=t.side;r.value=t.rep[t.side];});
      if((q.phase===1||q.phase===2)&&!q.cancel)add(name+" request cancel",t=>{const r=t.slots[j];r.cancel=1;if(q.phase===1)r.phase=4;else if(mutant==="early_cancel")r.ticket++;});
      if(q.phase===2)add(name+" physical retire",t=>{t.slots[j].phase=3;t.slots[j].side=-1;t.slots[j].value=-1;});
      if(q.phase===3||q.phase===4)add(name+" release exact ticket",t=>{const r=t.slots[j];r.stale=r.stale===-1?r.ticket:r.stale;r.ticket++;r.phase=0;r.cancel=0;});
      if(q.stale!==-1 && q.phase===2 && (mutant==="stale_release"||q.ticket===q.stale))add(name+" stale release",t=>{t.slots[j].ticket++;});
    }
    if(!s.closing&&s.writer===0&&s.ver<publications)add("prepare",t=>{t.rep[1-t.side]=t.ver+1;t.writer=1;});
    if(s.writer===1)add("publish",t=>{t.side=1-t.side;t.ver++;t.writer=2;t.scan=0;t.observed=-1;});
    if(s.writer===2){
      if(s.scan===N)add("replay",t=>{t.rep[1-t.side]=t.ver;t.writer=0;t.scan=0;t.observed=-1;});
      else if(s.observed===-1)add("observe slot "+s.scan,t=>{t.observed=t.slots[t.scan].ticket;});
      else if(s.observed%2===0||s.observed!==s.slots[s.scan].ticket)add("drain slot "+s.scan,t=>{t.scan++;t.observed=-1;});
    }
    if(!s.closing)add("request close",t=>{t.closing=1;});
    if(s.closing===1&&s.writer===0&&s.slots.every(r=>r.phase===0 || (mutant==="early_close"&&r.cancel)))add("finish close",t=>{t.closing=2;});
    if(s.closing===2)closed++;
    if(s.slots.some(r=>r.ticket===maxTicket&&r.phase===0))exhausted++;
    for(const [op,t] of next){
      edges++;
      let bad=null;
      if(t.rep[t.side]!==t.ver)bad="published replica mismatch";
      if(t.writer===0&&t.rep[0]!==t.rep[1])bad="quiescent replica mismatch";
      for(let j=0;j<N;j++){const r=t.slots[j];
        if(r.ticket<s.slots[j].ticket||r.ticket>maxTicket)bad="ticket wraps or exceeds bound";
        if((r.phase===0)!==(r.ticket%2===0))bad="physical lease and reader announcement disagree";
        if(r.phase===2&&t.rep[r.side]!==r.value)bad="live snapshot changed";
      }
      if(t.closing===2&&(t.writer!==0||t.slots.some(r=>r.phase!==0)))bad="closed while physical lease live";
      if(bad){const trace=[op];for(let k=at;k>=0;k=nodes[k].p)trace.push(nodes[k].op);return {N,maxTicket,publications,mutant,states:nodes.length,edges,bad,trace:trace.reverse()};}
      const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);nodes.push({s:t,p:at,op});if(nodes.length>400000)throw Error("model bound");}
    }
  }
  return {N,maxTicket,publications,mutant,states:nodes.length,edges,closed,exhausted};
}
function run(){const r=[[1,4,2],[2,4,1],[2,2,2]].map(a=>explore(...a));for(const x of r)if(x.bad||!x.closed||!x.exhausted)throw Error(JSON.stringify(x));for(const m of ["early_cancel","stale_release","wrap_ticket","early_close"]){const x=explore(1,4,1,m);if(!x.bad)throw Error("mutant survived: "+m);r.push(x);}return r;}
console.log(JSON.stringify(run(),null,2));
