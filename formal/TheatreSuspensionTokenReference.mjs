// Bounded generation-fenced suspension and transient readiness reference.
console.log(JSON.stringify((function verify(){
 const N=3,E=2, init={closed:false,ready:false,signals:0,p:[0,0,0],e:[0,0,0]};
 const actions=[["signal",0,0],["take",0,0],["close",0,0]];
 for(let i=0;i<N;i++){actions.push(["arm",i,0]);for(let e=1;e<=E;e++)for(const op of ["dispatch","cancel","collect"])actions.push([op,i,e]);}
 const key=JSON.stringify;
 function walk(mut){
 const seen=new Set([key(init)]),todo=[init];let transitions=0,stale=0,rearms=0,claims=0,closedLive=0,reuse=0;
 for(let k=0;k<todo.length;k++){const s=todo[k];for(const [op,i,e] of actions){
  const t={...s,p:s.p.slice(),e:s.e.slice()};let ok=false;const exact=s.e[i]===e||mut==="stale";
  if(op==="arm"&&!s.closed&&s.p[i]===0&&s.e[i]<E){t.e[i]++;if(s.e[i])reuse++;t.p[i]=s.ready?2:1;ok=true;}
  if(op==="signal"&&!s.closed&&!s.ready&&s.signals<2){t.ready=true;t.signals++;for(let j=0;j<N;j++)if(t.p[j]===1){t.p[j]=2;if(mut==="notify-one")break;}ok=true;}
  if(op==="take"&&s.ready){t.ready=false;ok=true;}
  if(op==="dispatch"&&exact&&s.p[i]===2){if(s.ready||mut==="trust-wake"){t.p[i]=3;t.ready=false;claims++;}else{t.p[i]=1;rearms++;}ok=true;}
  if(op==="cancel"&&exact&&(s.p[i]===1||s.p[i]===2)){t.p[i]=4;ok=true;}
  if(op==="collect"&&exact&&(s.p[i]===3||s.p[i]===4)){t.p[i]=0;ok=true;}
  if(op==="close"&&!s.closed){t.closed=true;t.ready=false;for(let j=0;j<N;j++)if(t.p[j]===1||t.p[j]===2){closedLive++;if(mut!=="close-leak")t.p[j]=4;}ok=true;}
  transitions++;
  if(["dispatch","cancel","collect"].includes(op)&&s.e[i]!==e){stale++;if(ok)throw Error("stale token");}
  if(!ok&&key(t)!==key(s))throw Error("failure atomicity");
  if(op==="dispatch"&&ok&&t.p[i]===3&&!s.ready)throw Error("unavailable permit");
  if(t.ready&&t.p.includes(1))throw Error("parked while ready");
  if(t.closed&&(t.ready||t.p.includes(1)||t.p.includes(2)))throw Error("closed suspension debt");
  if(t.e.some((v,j)=>v<s.e[j]||v>E))throw Error("generation");
  const z=key(t);if(!seen.has(z)){seen.add(z);todo.push(t);}
 }}
 return {states:seen.size,transitions,stale,rearms,claims,closedLive,reuse};
 }
 const positive=walk(null),negative={};for(const [m,w] of Object.entries({"stale":"stale token","notify-one":"parked while ready","trust-wake":"unavailable permit","close-leak":"closed suspension debt"})){let got="";try{walk(m)}catch(e){got=e.message}if(got!==w)throw Error(m+":"+got);negative[m]=got;}for(const v of Object.values(positive))if(!v)throw Error("vacuous");return {bounds:{slots:N,generations:E,signals:2},positive,negative,scope:"serialized finite reference, not C++ refinement or scheduler liveness proof"};
})(),null,2));
