// Bounded reusable generation-fenced publisher model.
console.log(JSON.stringify((function verify(){
 const N=3,E=2,init={closed:false,p:[0,0,0],e:[0,0,0],q:[],w:[],active:-1};
 const key=JSON.stringify,actions=[["close",0,0]];
 for(let i=0;i<N;i++){actions.push(["submit",i,0]);for(let e=1;e<=E;e++)for(const op of ["cancel","finish","collect"])actions.push([op,i,e]);}
 actions.push(["take",0,0]);
 function walk(mut){
  const seen=new Set([key(init)]),todo=[init];let transitions=0,stale=0,reused=0,waits=0,activeClose=0;
  for(let k=0;k<todo.length;k++){const s=todo[k];for(const [op,i,e] of actions){
   let t={...s,p:s.p.slice(),e:s.e.slice(),q:s.q.slice(),w:s.w.slice()},ok=false;
   function promote(){while(!t.closed&&t.q.length<1&&t.w.length){const j=mut==="lifo"?t.w.pop():t.w.shift();if(j!==s.w[0]&&s.w.includes(j)&&s.w.length>1)throw Error("FIFO");t.p[j]=2;t.q.push(j);}}
   const exact=s.e[i]===e||mut==="stale";
   if(op==="submit"&&!s.closed&&!s.p[i]&&s.e[i]<E){t.e[i]++;t.p[i]=1;t.w.push(i);if(s.e[i])reused++;if(s.q.length)waits++;promote();ok=true;}
   if(op==="cancel"&&exact){if(s.p[i]===1){t.w.splice(t.w.indexOf(i),1);t.p[i]=6;ok=true;}else if(s.p[i]===2){t.q.splice(t.q.indexOf(i),1);t.p[i]=6;promote();ok=true;}else if(s.p[i]===3){t.p[i]=4;ok=true;}}
   if(op==="take"&&!s.closed&&s.active<0&&s.q.length){const j=t.q.shift();t.p[j]=3;t.active=j;promote();ok=true;}
   if(op==="finish"&&exact&&s.active===i){t.p[i]=s.p[i]===4?6:5;t.active=-1;ok=true;}
   if(op==="collect"&&exact&&(s.p[i]===5||s.p[i]===6)){t.p[i]=0;ok=true;}
   if(op==="close"&&!s.closed){t.closed=true;for(const j of [...s.q,...s.w])t.p[j]=6;t.q=[];t.w=[];if(s.active>=0){activeClose++;t.p[s.active]=4;if(mut==="early-close"){t.p[s.active]=6;t.active=-1;}}ok=true;}
   transitions++;
   if(["cancel","finish","collect"].includes(op)&&s.e[i]!==e){if(ok)throw Error("stale");stale++;}
   if(!ok&&key(s)!==key(t))throw Error("reject mutation");
   if(t.q.length>1||t.w.length>N||t.q.length!==t.p.filter(x=>x===2).length||t.w.length!==t.p.filter(x=>x===1).length||new Set([...t.w,...t.q]).size!==t.w.length+t.q.length||t.w.some(j=>t.p[j]!==1)||t.q.some(j=>t.p[j]!==2))throw Error("queue debt");
   if(t.p.filter(x=>x===3||x===4).length!==Number(t.active>=0)||t.active>=0&&![3,4].includes(t.p[t.active]))throw Error("active debt");
   if(op==="close"&&s.active>=0&&t.active!==s.active)throw Error("early close");
   if(t.closed&&(t.q.length||t.w.length||t.p.includes(3)))throw Error("closed debt");
   if(t.e.some((v,j)=>v<s.e[j]||v>E))throw Error("epoch");
   const z=key(t);if(!seen.has(z)){seen.add(z);todo.push(t);}
  }}return {states:seen.size,transitions,stale,reused,waits,activeClose};
 }
 const positive=walk(null),negative={};for(const [m,w] of Object.entries({"stale":"stale","lifo":"FIFO","early-close":"early close"})){let got="";try{walk(m)}catch(e){got=e.message}if(got!==w)throw Error(m+":"+got);negative[m]=got;}for(const v of Object.values(positive))if(!v)throw Error("vacuous");return {bounds:{publishers:N,epochs:E,waitingCapacity:N,admittedCapacity:1,activeCapacity:1},positive,negative,scope:"bounded serialized lifecycle; no CAS or scheduler refinement"};
})(),null,2));
