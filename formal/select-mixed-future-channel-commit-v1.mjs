// MODEL_ONLY: two independent producers, one serialized arbiter, delayed notice and arm.
// Logical retirement is not physical callback quiescence or weak-memory refinement.
function explore(mut="") {
 const events=["F","C","X","NF","NC","AF","AC","RF","RC"];
 const initial={f:0,c:0,win:0,af:0,ac:0,nf:0,nc:0,rf:0,rc:0,consumed:0,delivery:0};
 const q=[[initial,[]]], seen=new Set([JSON.stringify(initial)]);let edges=0;
 for(let i=0;i<q.length;i++){const [s,tr]=q[i];for(const e of events){const n={...s};edges++;
  if(e==="F"&&!s.f){n.f=1;n.nf=1;}
  if(e==="C"&&!s.c){n.c=1;n.nc=1;}
  if(e==="X"&&(!s.win||mut==="rollback"))n.win=3;
  if(e==="AF"&&!s.af){n.af=1;if(s.win&&s.win!==1)n.rf=1;}
  if(e==="AC"&&!s.ac){n.ac=1;if(s.win&&s.win!==2)n.rc=1;}
  if(e==="NF"&&s.nf){n.nf=0;if(!s.win&&s.f){n.win=1;n.delivery++;}}
  if(e==="NC"&&s.nc){n.nc=0;if((!s.win||mut==="loser-consume")&&s.c){n.win=2;n.consumed++;n.delivery++;}}
  if(e==="RF"&&s.win&&s.win!==1&&s.af)n.rf=1;
  if(e==="RC"&&s.win&&s.win!==2&&s.ac)n.rc=1;
  if(n.win){if(n.af&&n.win!==1&&mut!=="leak")n.rf=1;if(n.ac&&n.win!==2&&mut!=="leak")n.rc=1;}
  let bad=null;if(s.win&&n.win!==s.win)bad="terminal winner immutable";
  if(n.consumed!==Number(n.win===2))bad="only channel winner consumes";
  if(n.delivery!==Number(n.win===1||n.win===2))bad="exactly one delivery";
  if(n.win&&n.win!==1&&n.af&&!n.rf||n.win&&n.win!==2&&n.ac&&!n.rc)bad="armed losers retired";
  if(n.win===1&&!n.f||n.win===2&&!n.c)bad="readiness before commit";
  if(bad)return {bad,trace:[...tr,e],states:seen.size,edges};
  const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);q.push([n,[...tr,e]])}
 }}
 return {states:seen.size,edges};
}
const base=explore();if(base.bad)throw Error(JSON.stringify(base));const mutants={};for(const m of ["rollback","loser-consume","leak"]){const x=explore(m);if(!x.bad)throw Error("undetected "+m);mutants[m]=x;}console.log(JSON.stringify({base,mutants}));
