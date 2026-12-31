// Bounded Theatre in-flight admission budget, distinct from mailbox queue occupancy.
// A logical terminal result retains its physical charge until explicit retirement.
// Run: node formal/TheatrePhysicalRetirementReference.mjs
console.log(JSON.stringify((function verify(){
 const cap=2,maxEpoch=2,initial=[0,[["unused",-1,0],["unused",-1,0],["unused",-1,0]]];
 const key=JSON.stringify, live=new Set(["queued","running","cancelled","settled"]);
 function next(s,m){const [epoch,jobs]=s,out=[];const add=(a,i,v)=>{const t=JSON.parse(key(s));if(i===-1)t[0]++;else t[1][i]=v;out.push([a,i,t]);};
 const charged=jobs.filter(([p])=>live.has(p)&&!(m==="cancel-refund"&&p==="cancelled")&&!(m==="settle-refund"&&p==="settled")).length;
 if(epoch<maxEpoch)add("restart",-1);
 jobs.forEach(([p,g,n],i)=>{
 if(p==="unused"&&charged<cap)add("admit",i,["queued",epoch,0]);
 if(p==="queued"&&(g===epoch||m==="stale-dispatch"))add("dispatch",i,["running",g,n]);
 if(p==="queued"||p==="running")add("cancel",i,["cancelled",g,n]);
 if(p==="running"&&(g===epoch||m==="stale-settle"))add("settle",i,["settled",g,n+1]);
 if(p==="settled"&&m==="duplicate-settle")add("settle",i,["settled",g,n+1]);
 if(p==="cancelled"||p==="settled"||(["queued","running"].includes(p)&&g!==epoch))add("retire",i,["retired",g,n]);
 if(p==="retired"&&m==="reopen")add("dispatch",i,["running",g,n]);
 });return out;}
 function check(s,a,i,t){if(t[1].filter(([p])=>live.has(p)).length>cap)return "capacity";
 if(i<0)return null;const [p,g,n]=s[1][i],[q,h,k]=t[1][i];
 if(p==="retired")return "terminal-reopened";
 if(k>1)return "duplicate-settlement";
 if(a==="dispatch"&&(p!=="queued"||g!==s[0]))return "stale-dispatch";
 if(a==="settle"&&(p!=="running"||g!==s[0]))return "stale-settlement";
 if(a!=="admit"&&g!==h)return "generation-changed";
 if(a!=="settle"&&n!==k)return "settlement-changed";
 if(a!=="retire"&&live.has(p)&&!live.has(q))return "premature-release";
 return null;}
 function walk(m){const seen=new Set([key(initial)]),todo=[[initial,[]]];let edges=0;const coverage={};for(let j=0;j<todo.length;j++){const [s,path]=todo[j];for(const [a,i,t] of next(s,m)){edges++;coverage[a]=(coverage[a]||0)+1;const trace=[...path,`${a}:${i}`],err=check(s,a,i,t);if(err)return {error:err,trace};const id=key(t);if(!seen.has(id)){seen.add(id);todo.push([t,trace]);}}}return {states:seen.size,edges,coverage};}
 const good=walk(null);if(good.error||["admit","dispatch","cancel","settle","retire","restart"].some(a=>!good.coverage[a]))throw Error("reference failure or vacuity");
 const controls={};for(const [m,want] of Object.entries({"cancel-refund":"capacity","settle-refund":"capacity","stale-dispatch":"stale-dispatch","stale-settle":"stale-settlement","duplicate-settle":"duplicate-settlement","reopen":"terminal-reopened"})){const r=walk(m);if(r.error!==want)throw Error(`${m}: ${key(r)}`);controls[m]=r;}
 return {bounds:{cap,maxEpoch,requests:3},good,controls,scope:"finite atomic host model; separate in-flight admission budget; no implementation, liveness, or guest claim"};
})(),null,2));
