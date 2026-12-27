// Abstract FIFO grant queue; one pending or admitted request per producer.
// Conditional fairness: at most two earlier grants while capacity returns and head is serviced.
// No runtime scheduler, wall-clock guarantee, payload fanout or thread synchronization proof.
function verify(){
 const check=(v,m)=>{if(!v)throw Error(m)}, key=JSON.stringify, copy=x=>JSON.parse(key(x));
 const N=3,C=2,E=2;
 const ops=[{k:"close"}];
 for(let p=0;p<N;p++){ops.push({k:"request",p},{k:"admit",p});for(let e=1;e<=E+1;e++)ops.push({k:"cancel",p,e},{k:"finish",p,e});}
 function walk(mutant=""){
  const init={closed:false,epochs:[0,0,0],phase:[0,0,0],queue:[]},todo=[init],seen=new Set([key(init)]);
  let transitions=0,denied=0;const coverage={full:0,cancelHead:0,cancelMiddle:0,stale:0,rank:0,finishClosed:0,closePending:0,exhausted:0};
  for(let n=0;n<todo.length;n++)for(const a of ops){
   const s=todo[n],t=copy(s),p=a.p,used=s.phase.filter(v=>v===2).length;let ok=false;
   if(a.k==="request"&&!s.closed&&s.phase[p]===0&&s.epochs[p]<E){t.epochs[p]++;t.phase[p]=1;t.queue.push(p);ok=true;}
   if(a.k==="request"&&!s.closed&&s.phase[p]===0&&s.epochs[p]===E)coverage.exhausted++;
   if(a.k==="admit"&&!s.closed&&s.phase[p]===1){
    if(used===C)coverage.full++;
    if((used<C||mutant==="overbook")&&(s.queue[0]===p||mutant==="bypass")){
     t.queue.splice(t.queue.indexOf(p),1);t.phase[p]=2;ok=true;
    }
   }
   if(a.k==="cancel"&&s.phase[p]===1&&(a.e===s.epochs[p]||mutant==="staleCancel")){
    const at=t.queue.indexOf(p);if(at===0)coverage.cancelHead++;if(at===1&&t.queue.length===3)coverage.cancelMiddle++;
    t.queue.splice(at,1);t.phase[p]=0;ok=true;
   }
   if(a.k==="finish"&&s.phase[p]===2&&a.e===s.epochs[p]){
    t.phase[p]=0;ok=true;if(s.closed)coverage.finishClosed++;
   }
   if(a.k==="close"&&!s.closed){
    t.closed=true; if(s.queue.length)coverage.closePending++;
    for(const i of s.queue)t.phase[i]=0;t.queue=[];
    if(mutant==="dropActive")for(let i=0;i<N;i++)t.phase[i]=0;
    ok=true;
   }
   if((a.k==="cancel"||a.k==="finish")&&s.phase[p]&&a.e!==s.epochs[p]){coverage.stale++;check(!ok,"exact ticket");}
   if(!ok){denied++;check(key(s)===key(t),"denial atomicity");}
   if(ok&&a.k==="admit")check(s.queue[0]===p,"FIFO admission");
   if(ok&&a.k==="close")check(s.phase.every((v,i)=>v!==2||t.phase[i]===2),"active retention");
   check(t.phase.filter(v=>v===2).length<=C,"slot capacity");
   check(new Set(t.queue).size===t.queue.length&&t.phase.every((v,i)=>(v===1)===t.queue.includes(i)),"queue conservation");
   check(!t.closed||!t.queue.length,"closed ingress");
   if(ok&&a.k==="admit")for(const q of t.queue){check(t.queue.indexOf(q)===s.queue.indexOf(q)-1,"rank descent");coverage.rank++;}
   if(ok&&a.k==="request")check(key(t.queue.slice(0,-1))===key(s.queue),"no overtaking");
   if(ok&&a.k==="cancel")check(key(t.queue)===key(s.queue.filter(i=>i!==p)),"cancel preserves FIFO");
   transitions++;const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t);check(todo.length<100000,"state limit");}
  }
  if(!mutant)for(const [k,v] of Object.entries(coverage))check(v>0,"uncovered "+k);
  return {states:seen.size,transitions,denied,coverage};
 }
 const positive=walk(),controls={};
 for(const [m,w] of [["overbook","slot capacity"],["bypass","FIFO admission"],["staleCancel","exact ticket"],["dropActive","active retention"]]){
  let got;try{walk(m)}catch(e){got=e.message}check(got===w,m+": "+got);controls[m]=got;
 }
 return {scope:"BOUNDED_FIFO_PRODUCER_ADMISSION_REFERENCE",bounds:{producers:N,slots:C,epochs:E},positive,controls};
}
console.log(JSON.stringify(verify(),null,2));
