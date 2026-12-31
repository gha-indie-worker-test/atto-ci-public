// One-publication abstract store-buffer litmus; not a language memory-model implementation.
// Run node formal/left_right_store_buffer_litmus.mjs. SC and dual full fences must pass;
// one-sided fence and unfenced controls must produce counterexamples.
function explore(mode){
 // A single reader announces, selects side, copies a snapshot, then clears its ticket.
 // Writer publishes, reads ticket, and repairs old side if no active reader.
 // Abstract FIFO store buffers for the two control variables; replica writes are modeled
 // as globally visible events. This is a litmus, not complete C++/JMM/Wasm semantics.
 const initial={a:0,t:0,r:0,w:0,side:-1,seen:-1,rep:0,rb:[],wb:[]};
 const nodes=[{s:initial,parent:-1,op:"initial"}],seen=new Set([JSON.stringify(initial)]);
 let edges=0,terminal=0;
 const buffered=mode!=="sc";
 for(let k=0;k<nodes.length;k++){
  const s=nodes[k].s,next=[];
  const add=(op,f)=>{const t=JSON.parse(JSON.stringify(s));f(t);next.push([op,t]);};
  const store=(t,who,key,val)=>{if(buffered)t[who+"b"].push([key,val]);else t[key]=val;};
  const load=(t,who,key)=>{const q=t[who+"b"].filter(x=>x[0]===key);return q.length?q[q.length-1][1]:t[key];};
  for(const who of ["r","w"])if(s[who+"b"].length)add("flush "+who,t=>{const [key,val]=t[who+"b"].shift();t[key]=val;});
  if(s.r===0)add("reader announce",t=>{store(t,"r","t",1);t.r=1;});
  if(s.r===1&&(!(mode==="both_fenced"||mode==="reader_fenced")||s.rb.length===0))add("reader select",t=>{t.side=load(t,"r","a");t.r=2;});
  if(s.r===2)add("reader snapshot",t=>{t.seen=t.side===0?t.rep:1;t.r=3;});
  if(s.r===3)add("reader release",t=>{store(t,"r","t",0);t.r=4;});
  if(s.w===0)add("writer publish",t=>{store(t,"w","a",1);t.w=1;});
  if(s.w===1&&(!(mode==="both_fenced"||mode==="writer_fenced")||s.wb.length===0)&&load(s,"w","t")===0)add("writer observe idle",t=>{t.w=2;});
  if(s.w===2)add("writer repair old replica",t=>{t.rep=1;t.w=3;});
  if(!next.length)terminal++;
  for(const [op,t] of next){
   edges++;
   const bad=(t.r===2||t.r===3)&&t.side===0&&t.rep!==0 ? "writer repairs old side while reader holds old-side lease" : null;
   if(bad){const trace=[op];for(let j=k;j>=0;j=nodes[j].parent)trace.push(nodes[j].op);return {mode,states:nodes.length,edges,bad,trace:trace.reverse()};}
   const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);nodes.push({s:t,parent:k,op});}
  }
 }
 return {mode,states:nodes.length,edges,terminal};
}
function run(){const r=["sc","both_fenced","reader_fenced","writer_fenced","unfenced"].map(explore);for(const x of r){const expect=x.mode!=="sc"&&x.mode!=="both_fenced";if(!!x.bad!==expect)throw Error(JSON.stringify(x));}return r;}
console.log(JSON.stringify(run(),null,2));
