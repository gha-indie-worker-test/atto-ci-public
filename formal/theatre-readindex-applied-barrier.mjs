// Bounded abstract ReadIndex consumer, not Raft election/transport proof.
// One committed write, one read request, two leader generations, five voters
// abstracted as distinct acknowledgment masks. A read may return only after
// current-generation majority and application through its captured index.
const pop=x=>{let n=0;while(x){x&=x-1;n++}return n};
function explore(mode="correct"){
 // [generation, commit, applied, requestGeneration, barrier, acks, live,
 //  response(0 none,1 old,2 new), responseGeneration, responseCommit,
 //  responseAcks,responseApplied]
 const initial=[1,0,0,0,0,0,1,0,0,0,0,0],q=[{s:initial,p:-1,e:"initial"}],seen=new Set([initial.join(",")]);
 let edges=0,returns=0,restarts=0,blocked=0;
 for(let i=0;i<q.length;i++){
  const {s}=q[i],[g,c,a,r,b,m,live,out,og,oc,om,oa]=s;
  if(out){
   const why=og!==r?"stale generation response":pop(om)<3?"minority response":oa<b?"response before application":out!==b+1?"wrong read snapshot":"";
   if(why){const trace=[];for(let j=i;j>0;j=q[j].p)trace.push(q[j].e);return {mode,why,trace:trace.reverse()}}
   returns++;continue;
  }
  const add=(d,e)=>{const t=s.slice();for(const [k,v] of d)t[k]=v;edges++;const key=t.join(",");if(!seen.has(key)){seen.add(key);q.push({s:t,p:i,e})}};
  if(!c)add([[1,1]],"commit write");
  if(a<c)add([[2,c]],"apply committed write");
  if(live&&!r)add([[3,g],[4,c]],"begin unique read");
  if(r&&live&&g===r)for(let bit=1;bit<=16;bit*=2)if(!(m&bit))add([[5,m|bit]],"ack current request "+bit);
  if(live&&g===1)add([[0,2],[6,0]],"restart/lose authority");
  if(!live){restarts++;add([[6,1]],"new leader online")}
  if(r&&live){
    if(g!==r||pop(m)<3||a<b)blocked++;
    if((g===r||mode==="reuse_old_read")&&(pop(m)>=3||mode==="minority")&&(a>=b||mode==="skip_apply")){
      // Model indexed snapshot availability: the read requires applied>=b.
      const value=mode==="skip_apply"&&a<b?a:b;
      add([[7,value+1],[8,g],[9,c],[10,m],[11,a]],"return read");
    }
  }
 }
 if(mode!=="correct")throw Error("undetected "+mode);
 if(!returns||!restarts||!blocked)throw Error("vacuous");
 return {mode,states:q.length,edges,returns,restarts,blocked};
}
console.log(JSON.stringify([explore(),...["reuse_old_read","minority","skip_apply"].map(explore)],null,2));
