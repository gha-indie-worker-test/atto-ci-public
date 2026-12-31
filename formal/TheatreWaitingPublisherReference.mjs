// Bounded FIFO waiting admission and concurrent close abstraction.
console.log(JSON.stringify((function verify(){
 const N=4, init={closed:false,p:Array(N).fill(0),wait:[],q:[],active:-1};
 const key=JSON.stringify;
 const actions=[["close",0],["promote",0],...Array.from({length:N},(_,i)=>["submit","cancel","take","finish"].map(op=>[op,i])).flat()];
 function walk(mut){
  const todo=[init],seen=new Set([key(init)]);let transitions=0,blocked=0,promotions=0,waitingCancel=0,closeLive=0,finishes=0;
  for(let k=0;k<todo.length;k++){const s=todo[k];for(const [op,i] of actions){
   let t={...s,p:s.p.slice(),wait:s.wait.slice(),q:s.q.slice()},ok=false;
   if(op==="submit"&&!s.closed&&s.p[i]===0){if(s.q.length<2&&(!s.wait.length||mut==="bypass")){t.p[i]=2;t.q.push(i);}else{t.p[i]=1;t.wait.push(i);blocked++;}ok=true;}
   if(op==="promote"&&!s.closed&&s.q.length<2&&s.wait.length){const j=mut==="lifo"?t.wait.pop():t.wait.shift();t.p[j]=2;t.q.push(j);ok=true;promotions++;}
   if(op==="cancel"){if(s.p[i]===1){t.p[i]=6;if(mut!=="leak-wait")t.wait.splice(t.wait.indexOf(i),1);ok=true;waitingCancel++;}
    else if(s.p[i]===2){t.p[i]=6;t.q.splice(t.q.indexOf(i),1);ok=true;}else if(s.p[i]===3){t.p[i]=4;ok=true;}}
   if(op==="take"&&!s.closed&&s.active===-1&&s.q[0]===i){t.q.shift();t.p[i]=3;t.active=i;ok=true;}
   if(op==="finish"&&s.active===i){t.p[i]=s.p[i]===4?6:5;t.active=-1;ok=true;finishes++;}
   if(op==="close"&&!s.closed){t.closed=true;for(const j of [...t.wait,...t.q])t.p[j]=6;t.wait=[];t.q=[];if(t.active!==-1){closeLive++;if(mut==="early-close"){t.p[t.active]=6;t.active=-1;}else t.p[t.active]=4;}ok=true;}
   transitions++;
   if(!ok&&key(s)!==key(t))throw Error("rejection changed state");
   if(t.q.length>2||t.wait.length>N)throw Error("capacity");
   if(t.wait.length!==t.p.filter(x=>x===1).length||new Set(t.wait).size!==t.wait.length||t.wait.some(j=>t.p[j]!==1))throw Error("waiting debt");
   if(t.q.length!==t.p.filter(x=>x===2).length||new Set(t.q).size!==t.q.length||t.q.some(j=>t.p[j]!==2))throw Error("admission debt");
   if(t.p.filter(x=>x===3||x===4).length!==Number(t.active!==-1)||(t.active!==-1&&![3,4].includes(t.p[t.active])))throw Error("active debt");
   if(op==="submit"&&ok&&s.wait.length&&t.p[i]===2)throw Error("waiting bypass");
   if(op==="promote"&&ok&&t.q.at(-1)!==s.wait[0])throw Error("non-FIFO promotion");
   if(op==="close"&&ok&&s.active!==-1&&t.active!==s.active)throw Error("premature close");
   if(t.closed&&(t.wait.length||t.q.length||t.p.includes(3)))throw Error("closed admission");
   const z=key(t);if(!seen.has(z)){seen.add(z);todo.push(t);}
  }}
  return {states:seen.size,transitions,blocked,promotions,waitingCancel,closeLive,finishes};
 }
 const positive=walk(null),negative={};
 for(const [m,w] of Object.entries({"bypass":"waiting bypass","lifo":"non-FIFO promotion","leak-wait":"waiting debt","early-close":"premature close"})){
  let got="";try{walk(m)}catch(e){got=e.message}if(got!==w)throw Error(m+":"+got);negative[m]=got;
 }
 for(const v of Object.values(positive))if(!v)throw Error("vacuous");
 return {bounds:{publishers:N,waitingCapacity:N,admittedCapacity:2,activeCapacity:1,requestsPerPublisher:1},positive,negative,scope:"serialized bounded safety; no unconditional scheduling fairness"};
})(),null,2));
