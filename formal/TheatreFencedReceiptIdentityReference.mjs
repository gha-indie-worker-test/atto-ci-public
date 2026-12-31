// Bounded delayed ticket identity reference.
console.log(JSON.stringify((function verify(){
 const init={d:1,e:0,ready:false,closed:false,issued:false,pin:false,minted:0};
 const key=JSON.stringify,bit=(d,e)=>1<<((d-1)*2+e-1);
 const actions=[{op:"publish"},{op:"close"},{op:"retire"},{op:"rotate"},{op:"release"}];
 for(let owner=0;owner<2;owner++)for(let d=1;d<=2;d++)for(let e=1;e<=2;e++)actions.push({op:"acquire",owner,d,e});
 function step(s,a,m){const t={...s};let ok=false;
  if(a.op==="publish"&&!s.closed&&!s.ready&&s.e<2){t.e++;t.ready=true;t.issued=false;t.minted|=bit(s.d,t.e);ok=true;}
  if(a.op==="close"&&!s.closed){t.closed=true;ok=true;}
  if(a.op==="retire"&&s.ready&&!s.pin&&(s.closed||s.issued)){t.ready=false;t.issued=false;ok=true;}
  if(a.op==="rotate"&&s.closed&&!s.ready&&s.d<2){t.d++;t.e=0;t.closed=false;ok=true;}
  if(a.op==="release"&&s.pin){t.pin=false;ok=true;}
  if(a.op==="acquire"&&s.ready&&!s.closed&&!s.issued&&(a.owner===1||(s.minted&bit(a.d,a.e)))&&(a.owner===0||m==="omit-owner")&&(a.d===s.d||m==="omit-domain")&&(a.e===s.e||m==="omit-epoch")){t.issued=true;t.pin=true;ok=true;}
  return {t,ok};
 }
 function walk(m){const seen=new Set([key(init)]),todo=[init];let transitions=0,admissions=0,foreign=0,staleDomain=0,staleEpoch=0;
 for(let i=0;i<todo.length;i++){const s=todo[i];for(const a of actions){const {t,ok}=step(s,a,m);transitions++;
  if(!ok&&key(s)!==key(t))throw Error("reject mutation");
  if(t.pin&&(!t.ready||!t.issued))throw Error("pin debt");
  if(ok&&a.op==="acquire"){if(a.owner!==0)throw Error("foreign");if(a.d!==s.d)throw Error("stale domain");if(a.e!==s.e)throw Error("stale epoch");admissions++;}
  if(!ok&&a.op==="acquire"&&s.ready&&!s.closed&&!s.issued){if(a.owner===1&&a.d===s.d&&a.e===s.e)foreign++;if(a.owner===0&&(s.minted&bit(a.d,a.e))){if(a.d!==s.d&&a.e===s.e)staleDomain++;if(a.d===s.d&&a.e!==s.e)staleEpoch++;}}
  const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t);}
 }}return {states:seen.size,transitions,admissions,foreign,staleDomain,staleEpoch};}
 const positive=walk(null),negative={};for(const [m,w] of Object.entries({"omit-owner":"foreign","omit-domain":"stale domain","omit-epoch":"stale epoch"})){let got="";try{walk(m)}catch(e){got=e.message}if(got!==w)throw Error(m+": "+got);negative[m]=got;}for(const v of Object.values(positive))if(!v)throw Error("vacuous");
 return {bounds:{targetLedgers:1,foreignOwner:1,domains:2,epochs:2,readers:1},positive,negative,scope:"abstract serial ticket identity, foreign owner can present equal numeric identity; not Java refinement"};
})(),null,2));
