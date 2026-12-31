// Bounded abstract safety model; not actual scheduler or compiler verification.
function multiSenderModel(){
 const init={closed:false,slots:[0,1].map(()=>({phase:"source",copies:0,commits:0,deliveries:0,disposals:0,closedCommit:false}))};
 const clone=s=>({closed:s.closed,slots:s.slots.map(x=>({...x}))});
 const events=["prepare","register","commit","retry","cancel","reject","recv0","recv1"];
 function step(s,i,event,fault=""){
  const n=clone(s),p=n.slots[i],queued=n.slots.some(x=>x.phase==="queued");
  if(event==="close"){n.closed=true;return n}
  if(event==="prepare"&&p.phase==="source"){p.phase="prepared";p.copies++}
  else if(event==="register"&&p.phase==="prepared"){p.phase="pending"}
  else if(event==="commit"&&p.phase==="pending"&&!queued&&(!n.closed||fault==="closed-commit")){p.phase="queued";p.commits++;p.closedCommit=n.closed}
  else if(event==="commit"&&fault==="early-commit"&&p.phase==="source"&&!queued&&!n.closed){p.phase="queued";p.commits++}
  else if(event==="retry"&&p.phase==="pending"&&fault==="repeat-copy"){p.copies++}
  else if((event==="cancel"||event==="reject")&&["prepared","pending"].includes(p.phase)){p.phase="disposed";p.disposals++}
  else if(event.startsWith("recv")&&p.phase==="queued"){p.phase=event;p.deliveries++}
  else if(event.startsWith("recv")&&fault==="duplicate-delivery"&&p.phase.startsWith("recv")){p.deliveries++}
  return n;
 }
 function valid(s){return s.slots.filter(p=>p.phase==="queued").length<=1&&s.slots.every(p=>
 p.copies<=1&&p.commits<=1&&p.deliveries<=1&&p.disposals<=1&&!p.closedCommit&&
 (p.phase==="source"?p.copies===0:p.copies===1)&&
 (["queued","recv0","recv1"].includes(p.phase)?p.commits===1:p.commits===0)&&
 (p.phase.startsWith("recv")?p.deliveries===1:p.deliveries===0)&&
 (p.phase==="disposed"?p.disposals===1:p.disposals===0))}
 function explore(fault=""){const todo=[init],seen=new Set([JSON.stringify(init)]);let edges=0;for(let j=0;j<todo.length;j++){const s=todo[j];for(const [i,e] of [[0,"close"],...s.slots.flatMap((_,k)=>events.map(e=>[k,e]))]){const n=step(s,i,e,fault);edges++;if(!valid(n))return {violation:true,event:e,sender:i,edges};const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);todo.push(n)}}}return {violation:false,states:todo.length,edges}}
 const normal=explore();if(normal.violation)throw Error("unexpected violation");
 const negative=["early-commit","repeat-copy","duplicate-delivery","closed-commit"].map(f=>({fault:f,...explore(f)}));
 if(negative.some(n=>!n.violation))throw Error("negative control missed");
 return {normal,negative,scope:"two senders, two receiver identities, one-slot channel, single payload per sender; abstract safety only"};
}
console.log(JSON.stringify(multiSenderModel(),null,2));
