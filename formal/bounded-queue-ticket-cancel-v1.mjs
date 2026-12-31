// Abstract single claimed ticket, two cancellation contenders, one channel commit, delayed publication.
// No scheduler fairness, pre-claim cancellation, actual JVM memory model or implementation refinement.
function explore(mutation="none") {
 const initial={decision:"none",published:false,ticket:"claimed",ref:true,workers:["idle","idle"],winner:-1,successes:0,callbacks:0,callbackUnderLock:false};
 const key=JSON.stringify,copy=s=>JSON.parse(key(s)),require=(x,m)=>{if(!x)throw Error(m)};
 const check=s=>{
  require(s.successes<=1,"unique cancellation authority");
  require(s.successes===0||s.decision==="cancel","no cancellation after commit");
  require(s.callbacks<=1,"exactly once notification");
  require(s.published===(s.callbacks===1),"publication correspondence");
  require(!s.published||s.decision!=="none","publication follows decision");
  require(!s.callbackUnderLock,"publication outside ticket monitor");
  require(s.ticket==="claimed"||!s.ref,"terminal ticket retains no pending reference");
  require(s.ticket==="claimed"||s.published,"ticket terminal follows publication");
  require(!s.published||s.ticket===(s.decision==="cancel"?"cancelled":"settled"),"ticket follows decision");
 };
 function next(s){
  const out=[];const add=(label,f)=>{const t=copy(s);f(t);out.push([label,t])};
  if(s.decision==="none")add("channel commit",t=>{t.decision="admit"});
  for(let i=0;i<2;i++){
   if(s.workers[i]==="idle")add("snapshot "+i,t=>{t.workers[i]=t.ticket==="claimed"&&t.ref?"snapshot":"lost"});
   if(s.workers[i]==="snapshot")add("cancel admission "+i,t=>{
    if(t.decision==="none"||mutation==="late-cancel"&&t.decision==="admit"||mutation==="double-winner"&&t.decision==="cancel"){
      if(t.decision==="none")t.decision="cancel";
      t.winner=i;t.successes++;t.workers[i]="won";
    }else t.workers[i]="lost";
   });
   if(s.workers[i]==="won"&&s.published)add("return true "+i,t=>{t.workers[i]="returned"});
  }
  if(s.decision!=="none"&&!s.published)add("publish",t=>{
   t.published=true;t.callbacks++;t.ticket=t.decision==="cancel"?"cancelled":"settled";
   if(mutation!=="retain-reference")t.ref=false;
   if(mutation==="locked-publication")t.callbackUnderLock=true;
  });
  return out;
 }
 const seen=new Set([key(initial)]),work=[[initial,[]]];let transitions=0,terminal=0;
 for(let j=0;j<work.length;j++){
  const [s,trace]=work[j];check(s);const edges=next(s);if(!edges.length){terminal++;require(s.published,"terminal path lacks publication");}
  for(const [label,t] of edges){transitions++;try{check(t)}catch(e){return {trace:[...trace,label],failure:e.message}}const k=key(t);if(!seen.has(k)){seen.add(k);work.push([t,[...trace,label]])}}
 }
 return {states:seen.size,transitions,terminal};
}
const expected={"states":40,"transitions":69,"terminal":3};
const mutations=[["late-cancel",{"trace":["channel commit","snapshot 0","cancel admission 0"],"failure":"no cancellation after commit"}],["double-winner",{"trace":["snapshot 0","cancel admission 0","snapshot 1","cancel admission 1"],"failure":"unique cancellation authority"}],["retain-reference",{"trace":["channel commit","publish"],"failure":"terminal ticket retains no pending reference"}],["locked-publication",{"trace":["channel commit","publish"],"failure":"publication outside ticket monitor"}]];
const actual=explore();if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error(JSON.stringify(actual));console.log('baseline',JSON.stringify(actual));
for(const [m,e] of mutations){const a=explore(m);if(JSON.stringify(a)!==JSON.stringify(e))throw Error(JSON.stringify({m,a,e}));console.log(m,JSON.stringify(a));}
