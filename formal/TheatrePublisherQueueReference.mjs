// Finite bounded publisher admission reference.
console.log(JSON.stringify((function verify(){
 const initial={p:[0,0,0],q:[],a:-1}; // idle, queued, active, revoked, done, cancelled
 const key=JSON.stringify;
 function walk(mut){const todo=[initial],seen=new Set([key(initial)]);let transitions=0,blocked=0,queuedCancel=0,activeCancel=0,finished=0;
 for(let k=0;k<todo.length;k++){const s=todo[k];for(const op of ["submit","cancel","take","finish"])for(let i=0;i<3;i++){
  const t={p:s.p.slice(),q:s.q.slice(),a:s.a};let ok=false;
  if(op==="submit"&&s.p[i]===0){if(s.q.length<2||mut==="over-admit"){t.p[i]=1;t.q.push(i);ok=true;}else blocked++;}
  if(op==="cancel"&&s.p[i]===1){t.p[i]=5;if(mut!=="leak-credit")t.q.splice(t.q.indexOf(i),1);ok=true;queuedCancel++;}
  if(op==="cancel"&&s.p[i]===2){t.p[i]=3;if(mut==="early-release")t.a=-1;ok=true;activeCancel++;}
  if(op==="take"&&s.a===-1&&s.q.length&&i===(mut==="non-fifo"?s.q.at(-1):s.q[0])){t.q.splice(t.q.indexOf(i),1);t.p[i]=2;t.a=i;ok=true;}
  if(op==="finish"&&s.a===i){t.p[i]=s.p[i]===3?5:4;t.a=-1;ok=true;finished++;}
  transitions++;
  if(!ok&&key(s)!==key(t))throw Error("failure atomicity");
  if(t.q.length>2)throw Error("capacity");
  if(t.q.length!==t.p.filter(x=>x===1).length||new Set(t.q).size!==t.q.length||t.q.some(x=>t.p[x]!==1))throw Error("queue debt");
  if(t.p.filter(x=>x===2||x===3).length!==Number(t.a!==-1)||(t.a!==-1&&![2,3].includes(t.p[t.a])))throw Error("active debt");
  if(op==="take"&&ok&&i!==s.q[0])throw Error("FIFO");
  if(op==="cancel"&&ok&&s.p[i]===2&&t.a!==i)throw Error("premature release");
  const z=key(t);if(!seen.has(z)){seen.add(z);todo.push(t);}
 }}return {states:seen.size,transitions,blocked,queuedCancel,activeCancel,finished};}
 const positive=walk(null),negative={};for(const [m,w] of Object.entries({"over-admit":"capacity","leak-credit":"queue debt","early-release":"active debt","non-fifo":"FIFO"})){let got="";try{walk(m)}catch(e){got=e.message}if(got!==w)throw Error(m+":"+got);negative[m]=got;}for(const v of Object.values(positive))if(!v)throw Error("vacuous");return {bounds:{publishers:3,queueCapacity:2,activeCapacity:1,requestsPerPublisher:1},positive,negative,scope:"serialized finite model, FIFO among admitted requests, no scheduler fairness proof"};
})(),null,2));
