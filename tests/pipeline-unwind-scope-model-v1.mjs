// Bounded model of successful child return and subsequent parent exit; not compiler execution.
function scopeModel(){
 const modes=["normal","raise","cancel"], kinds=["defer","recover"];
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const all=(n)=>{let out=[[]];for(let i=0;i<n;i++)out=out.concat(out.filter(x=>x.length===i).flatMap(x=>kinds.map(k=>[...x,k])));return out;};
 function machine(parent,child,end,capture,mut=""){
  let frames=[{id:"P",slots:parent.map((k,i)=>({k,id:"P"+i}))},{id:"C",slots:child.map((k,i)=>({k,id:"C"+i}))}], trace=[],live=new Set(frames.flatMap(f=>f.slots.map(s=>s.id)));
  function exit(f,mode){
   let pending=[];const release=s=>{if(!live.delete(s.id))throw Error("release twice");trace.push("drop:"+s.id);};
   for(const s of [...f.slots].reverse()){
    if(s.k==="defer"){trace.push("invoke:"+s.id);release(s);}
    else if(mode==="raise"&&mut!=="interleave")pending.push(s);
    else {if(mode==="raise"){trace.push("invoke:"+s.id);mode="normal";}release(s);}
   }
   for(const s of pending){if(mode==="raise"){trace.push("invoke:"+s.id);mode="normal";}release(s);}
   trace.push("retire:"+f.id);
  }
  let c=frames.pop(),p=frames[0];
  if(mut==="transfer"){p.slots.push(...c.slots);c.slots=[];}
  exit(c,"normal");trace.push("resume:P");
  if(capture==="success"){p.slots.push({k:"defer",id:"Pcap"});live.add("Pcap");trace.push("register:Pcap");}
  if(capture==="fail"&&mut==="partial"){p.slots.push({k:"defer",id:"Pcap"});live.add("Pcap");}
  exit(p,capture==="fail"?"raise":end);
  if(live.size)throw Error("live slots");
  return trace;
 }
 function oracle(p,c,end,capture){
  const a=[];for(let i=c.length-1;i>=0;i--){if(c[i]==="defer")a.push("invoke:C"+i);a.push("drop:C"+i);}
  a.push("retire:C","resume:P");if(capture==="success")a.push("register:Pcap","invoke:Pcap","drop:Pcap");
  const raising=capture==="fail"||end==="raise";
  for(let i=p.length-1;i>=0;i--){if(p[i]==="defer")a.push("invoke:P"+i,"drop:P"+i);else if(!raising)a.push("drop:P"+i);}
  if(raising){const winner=p.lastIndexOf("recover");for(let i=p.length-1;i>=0;i--){if(p[i]==="recover"){if(i===winner)a.push("invoke:P"+i);a.push("drop:P"+i);}}}
  a.push("retire:P");return a;
 }
 let cases=0,transfer=0,partial=0,interleave=0;
 for(const p of all(4))for(const c of all(4))for(const end of modes)for(const capture of ["none","success","fail"]){let e=oracle(p,c,end,capture);if(!eq(machine(p,c,end,capture),e))throw Error("scope mismatch");cases++;if(!eq(machine(p,c,end,capture,"transfer"),e))transfer++;if(!eq(machine(p,c,end,capture,"partial"),e))partial++;if(!eq(machine(p,c,end,capture,"interleave"),e))interleave++;}
 if(!transfer||!partial||!interleave)throw Error("mutation controls failed");
 return {cases,transfer,partial,interleave};
}
console.log(JSON.stringify(scopeModel()));
