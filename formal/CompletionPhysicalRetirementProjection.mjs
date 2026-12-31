// Independent bounded host projection; not production execution, arbitrary concurrency, or allocator proof.
function verify(){
 const P=0,R=1,T=2,C=3;
 const initial=()=>({p:[P,P,P],closed:false,gen:1});
 const copy=s=>({p:s.p.slice(),closed:s.closed,gen:s.gen});
 const ready=s=>s.closed&&!s.p.includes(R);
 function step(s,a,mutant=""){const n=copy(s);let e="denials";
  if(a<3&&(s.p[a]===P||(mutant==="reviveTicket"&&s.p[a]>=T))){n.p[a]=R;e="claims"}
  else if(a>=3&&a<6&&s.p[a-3]===P){n.p[a-3]=C;e="cancellations"}
  else if(a>=6&&a<9&&s.p[a-6]===R){n.p[a-6]=T;e="releases"}
  else if(a===9&&!s.closed){n.closed=true;n.p=n.p.map(x=>x===P?C:mutant==="dropLeaseOnClose"&&x===R?T:x);e="closes"}
  else if(a===10&&!s.closed&&(!s.p.includes(R)||mutant==="advanceLiveLease")){n.gen++;n.p=n.p.map(x=>x===P?C:x);e="advances"}
  else if(a===10&&!s.closed&&s.p.includes(R))e="blocked_advances";
  return [n,e]
 }
 const expected={histories:161051,steps:805255,claims:111429,cancellations:111429,releases:25224,advances:41887,blocked_advances:19164,closes:61051,denials:454235,retained_closed:188384};
 const c=Object.fromEntries(Object.keys(expected).map(k=>[k,0]));
 const observe=s=>{if(s.closed&&s.p.includes(R))c.retained_closed++};
 const require=(v,m)=>{if(!v)throw Error(m)};
 for(let word=0;word<11**5;word++){let s=initial(),x=word;observe(s);for(let d=0;d<5;d++){const [n,e]=step(s,x%11);x=Math.floor(x/11);c[e]++;if(e==="blocked_advances")c.denials++;c.steps++;s=n;observe(s)}s=step(s,9)[0];observe(s);for(let i=0;i<3;i++){s=step(s,i+6)[0];observe(s)}require(ready(s),"cleanup");c.histories++}
 require(JSON.stringify(c)===JSON.stringify(expected),"full transcript drift");
 // Finite quotient: generation is initial or advanced, no ticket registration after initial admission.
 const key=s=>`${s.p.join("")}:${+s.closed}:${Math.min(s.gen,2)}`;
 const states=[initial()],seen=new Set([key(states[0])]);
 const counts={states:0,edges:0,closedRetained:0,advancesBlocked:0,readyAbsorbing:0};
 const mutants={earlyRetirement:0,dropLeaseOnClose:0,advanceLiveLease:0,reviveTicket:0};
 const valid=(s,a,n,retirementReady=ready(n))=>{
  if(retirementReady!==(n.closed&&!n.p.includes(R)))return false;
  if(s.closed&&!n.closed)return false;
  if(s.p.includes(R)&&a===10&&n.gen!==s.gen)return false;
  if(ready(s)&&!retirementReady)return false;
  if(n.closed&&n.p.includes(P))return false;
  for(let j=0;j<3;j++){if(s.p[j]>=T&&n.p[j]!==s.p[j])return false;if(s.p[j]===R&&n.p[j]!==R&&a!==j+6)return false}
  return true
 };
 for(let i=0;i<states.length;i++){const s=states[i];for(let a=0;a<11;a++){const [n]=step(s,a);counts.edges++;require(valid(s,a,n),"invariant");if(s.closed&&s.p.includes(R))counts.closedRetained++;if(s.p.includes(R)&&a===10)counts.advancesBlocked++;if(ready(s))counts.readyAbsorbing++;if(!valid(s,a,n,n.closed))mutants.earlyRetirement++;for(const m of ["dropLeaseOnClose","advanceLiveLease","reviveTicket"])if(!valid(s,a,step(s,a,m)[0]))mutants[m]++;const k=key(n);if(!seen.has(k)){seen.add(k);states.push({...n,gen:Math.min(n.gen,2)})}}}
 counts.states=states.length;
 require(JSON.stringify(counts)===JSON.stringify({states:107,edges:1177,closedRetained:209,advancesBlocked:56,readyAbsorbing:176}),"quotient drift");
 require(Object.values(mutants).every(n=>n>0),"undetected mutant");
 return {transcript:c,quotient:counts,mutants}
}
console.log(JSON.stringify(verify()));
