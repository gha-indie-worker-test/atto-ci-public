// Atto closure CFG lifetime certificate reference V1; abstract two-cell model only.
function run(){
 // A complete, trusted CFG of individual atomic operations, two owned
 // cells in one activation, no aliases or hidden calls. A drop is complete
 // before its outgoing edge. All exceptional edges must be supplied.
 // A certificate is an overapproximation of reachable (node, live-mask)
 // pairs. Entry inclusion + edge closure proves soundness by induction,
 // even for cycles. It is not proof of termination or MIR extraction.
 const ops=["begin0","begin1","use0","use1","drop0","drop1","suspend","nop","exit"];
 function step(op,mask){
   if(op==="exit"||op==="suspend")return mask===0?mask:-1;
   if(op==="nop")return mask;
   const bit=1<<Number(op.at(-1));
   if(op.startsWith("begin"))return mask&bit?-1:mask|bit;
   if(!(mask&bit))return -1;
   return op.startsWith("drop")?mask^bit:mask;
 }
 function shape(cfg){
   return Array.isArray(cfg)&&cfg.length>0&&cfg.length<=64&&Array.from(cfg).every(n=>n&&ops.includes(n.op)&&Array.isArray(n.next)&&
    n.next.length<=cfg.length&&new Set(n.next).size===n.next.length&&Array.from(n.next).every(i=>Number.isInteger(i)&&i>=0&&i<cfg.length)&&
    (n.op==="exit"?n.next.length===0:n.next.length>0));
 }
 function verify(cfg,cert,overlap,mut=0){
   if(!shape(cfg)||typeof overlap!=="boolean"||!Array.isArray(cert)||cert.length!==cfg.length||
      !Array.from(cert).every(x=>Number.isInteger(x)&&x>=0&&x<=15)||!(cert[0]&1))return false;
   for(let i=0;i<cfg.length;i++)for(let m=0;m<4;m++)if(cert[i]&(1<<m)){
     const {op,next}=cfg[i];
     if(mut!==1&&overlap&&m===3)return false;
     let out=step(op,m);
     if(mut===2&&op==="suspend")out=m;
     if(mut===3&&op==="exit")out=m;
     if(mut===4&&op.startsWith("use"))out=m;
     if(out<0||(mut!==1&&overlap&&out===3))return false;
     if(mut!==5)for(const j of next)if(!(cert[j]&(1<<out)))return false;
   }
   return true;
 }
 function propose(cfg){
   const c=cfg.map(()=>0);c[0]=1;
   let changed=true;
   while(changed){
     changed=false;
     for(let i=0;i<cfg.length;i++)for(let m=0;m<4;m++)if(c[i]&(1<<m)){
       const out=step(cfg[i].op,m);if(out<0)continue;
       for(const j of cfg[i].next){const before=c[j];c[j]|=1<<out;if(c[j]!==before)changed=true;}
     }
   }
   return c;
 }
 // Independent concrete interpreter: separate booleans, path worklist,
 // direct ownership transitions, no bitset certificate generation.
 function oracle(cfg,overlap){
   const todo=[[0,false,false]],seen=new Set();
   while(todo.length){
     let [i,a,b]=todo.pop();const key=[i,a,b].join(":");if(seen.has(key))continue;seen.add(key);
     if(overlap&&a&&b)return false;
     const {op,next}=cfg[i];
     switch(op){
       case "begin0":if(a)return false;a=true;break;
       case "begin1":if(b)return false;b=true;break;
       case "use0":if(!a)return false;break;
       case "use1":if(!b)return false;break;
       case "drop0":if(!a)return false;a=false;break;
       case "drop1":if(!b)return false;b=false;break;
       case "suspend":case "exit":if(a||b)return false;break;
       case "nop":break;
       default:throw Error("invalid oracle op");
     }
     if(overlap&&a&&b)return false;
     for(const j of next)todo.push([j,a,b]);
   }
   return true;
 }
 let cases=0,accepted=0;const mutations=[0,0,0,0,0];
 // Exhaust all three-node operation assignments and all nonempty outgoing
 // successor subsets. Exit nodes have exactly zero successors.
 const successors=Array.from({length:7},(_,m)=>[0,1,2].filter(i=>(m+1)&(1<<i)));
 for(const a of ops)for(const b of ops)for(const c of ops){
   for(const x of a==="exit"?[[]]:successors)for(const y of b==="exit"?[[]]:successors)for(const z of c==="exit"?[[]]:successors){
     const cfg=[{op:a,next:x},{op:b,next:y},{op:c,next:z}],cert=propose(cfg);
     for(const overlap of [false,true]){
       const want=oracle(cfg,overlap),got=verify(cfg,cert,overlap);
       if(want!==got)throw Error("oracle disagreement");
       cases++;if(got)accepted++;
       for(let m=1;m<=4;m++)if(verify(cfg,cert,overlap,m)!==want)mutations[m-1]++;
     }
   }
 }
 // Directed certificate omission witness plus cleanup and branch joins.
 const linear=xs=>xs.map((op,i)=>({op,next:i+1<xs.length?[i+1]:[]}));
 const valid=linear(["begin0","use0","drop0","begin1","drop1","exit"]);
 if(!verify(valid,propose(valid),true))throw Error("reuse rejected");
 const incomplete=propose(valid);incomplete[1]=0;
 if(verify(valid,incomplete,true)||!verify(valid,incomplete,true,5))throw Error("omission mutation");mutations[4]++;
 const fork=[{op:"nop",next:[1,3]},{op:"begin0",next:[2]},{op:"drop0",next:[5]},{op:"begin1",next:[4]},{op:"drop1",next:[5]},{op:"exit",next:[]}];
 if(!verify(fork,propose(fork),true))throw Error("branch reuse rejected");
 const malformed=[null,[],[{op:"nop",next:[]}],[{op:"exit",next:[0]}],[{op:"nop",next:[1]}],[{op:"nop",next:[0,0]}],Array(1),[{op:"nop",next:Array(1)}]];
 for(const cfg of malformed)if(verify(cfg,[1],false))throw Error("malformed graph admitted");
 for(const bad of [null,[],[0],[16],[1.5],[-1],Array(1)])if(verify([{op:"exit",next:[]}],bad,false))throw Error("malformed certificate admitted");
 if(cases!==2*57**3||accepted===0||accepted===cases||mutations.some(n=>n===0))throw Error("vacuous suite");
 return {cases,accepted,rejected:cases-accepted,mutations,malformed:15,directed:3};
}
console.log(JSON.stringify(run()));
