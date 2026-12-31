// Bounded atomic reference only: two tenants, one physical device, one loss/recovery cycle.
// Does not prove CUDA driver behavior, memory ordering, liveness, or runtime refinement.
function check(){
 const mutants=["foreign-tenant","stale-device","free-on-loss","submit-on-loss","recover-unproved","writer-overlap","double-notice"];
 const init={d:"ok",lost:0,dg:1,q:[0,1].map(t=>({t,g:0,p:"idle",l:"none",c:false,n:0}))};
 const cp=s=>({d:s.d,lost:s.lost,dg:s.dg,q:s.q.map(x=>({...x}))}),key=JSON.stringify,same=(a,b)=>key(a)===key(b);
 function step(s,a,m=""){const t=cp(s),x=t.q[a.i],o=s.q[a.i],p=t.q[1-a.i],done=()=>{x.p="done";x.l="none";x.n++;};
 switch(a.op){
 case"submit":if((s.d==="ok"||(m==="submit-on-loss"&&s.d==="lost"))&&o.g===0&&o.p==="idle"&&(p.l==="none"||(a.l==="read"&&p.l==="read")||m==="writer-overlap"))Object.assign(x,{g:1,p:"live",l:a.l,c:false,n:0});break;
 case"cancel":if(["live","unknown"].includes(o.p))x.c=true;break;
 case"loss":if(s.d==="ok"&&!s.lost){t.d="lost";t.lost=1;for(const q of t.q)if(q.p==="live"){if(m==="free-on-loss"){q.p="done";q.l="none";q.n++;}else q.p="unknown";}}break;
 case"event":if(s.d==="ok"&&o.p==="live"&&a.t===o.t&&a.dg===s.dg&&a.g===o.g)done();else if(m==="foreign-tenant"&&s.d==="ok"&&o.p==="live"&&a.dg===s.dg&&a.g===o.g)done();else if(m==="stale-device"&&s.d==="ok"&&o.p==="live"&&a.t===o.t&&a.g===o.g)done();else if(m==="double-notice"&&o.p==="done")x.n++;break;
 case"recover":if(s.d==="lost"&&a.proof){t.d="ok";t.dg++;for(const q of t.q)if(q.p==="unknown"){q.p="done";q.l="none";q.n++;}}else if(m==="recover-unproved"&&s.d==="lost"&&!a.proof){t.d="ok";t.dg++;for(const q of t.q)if(q.p==="unknown"){q.p="done";q.l="none";q.n++;}}break;
 }return t;}
 function inv(s,t,a){if(t.q.some(q=>(q.p==="live"||q.p==="unknown")!==(q.l!=="none")))return"retain uncertain lease";if(t.q.some(q=>q.n>1||(q.p==="done"&&q.n!==1)))return"single terminal notice";if(t.d==="lost"&&t.q.some(q=>q.p==="live"))return"loss marks work unknown";if(t.dg!==s.dg&&!(a.op==="recover"&&a.proof&&s.d==="lost"))return"recovery needs proof";if(t.d==="ok"&&s.d==="lost"&&!(a.op==="recover"&&a.proof))return"quiescence proof";if(a.op==="event"&&s.d==="ok"&&(a.t!==s.q[a.i].t||a.dg!==s.dg||a.g!==s.q[a.i].g)&&!same(t.q[a.i],s.q[a.i]))return"reject stale/foreign event";for(let i=0;i<2;i++){if(i!==a.i&&!["loss","recover"].includes(a.op)&&!same(t.q[i],s.q[i]))return"tenant isolation";if(s.d==="lost"&&a.op==="event"&&!same(t.q[i],s.q[i]))return"ignore late event";}if(s.d==="lost"&&a.op==="submit"&&t.q[a.i].g!==s.q[a.i].g)return"quarantine denies admission";if(a.op==="cancel"&&(t.q[a.i].p!==s.q[a.i].p||t.q[a.i].l!==s.q[a.i].l||t.q[a.i].n!==s.q[a.i].n))return"cancel is not quiescence";if(a.op==="loss"&&t.q.some((q,i)=>s.q[i].p==="live"&&q.l==="none"))return"loss preserves leases";if(t.q.every(q=>q.l!=="none")&&t.q.some(q=>q.l==="write"))return"writer exclusive";return null;}
 const A=[];for(let i=0;i<2;i++){for(const l of["read","write"])A.push({i,op:"submit",l});A.push({i,op:"cancel"},{i,op:"event",t:i,dg:1,g:1},{i,op:"event",t:1-i,dg:1,g:1},{i,op:"event",t:i,dg:0,g:1});}A.push({i:0,op:"loss"},{i:0,op:"recover",proof:false},{i:0,op:"recover",proof:true});
 const Q=[init],S=new Set([key(init)]),W={};let edges=0,unknown=0,recovered=0;
 for(let n=0;n<Q.length;n++){const s=Q[n];unknown+=s.q.filter(q=>q.p==="unknown").length;recovered+=Number(s.dg===2);for(const a of A){const t=step(s,a),e=inv(s,t,a);edges++;if(e)throw Error("reference invariant: "+e);const k=key(t);if(!S.has(k)){S.add(k);Q.push(t);}for(const m of mutants)if(!W[m]){const z=step(s,a,m),why=inv(s,z,a);if(why)W[m]=why;}}}
 if(!unknown||!recovered||mutants.some(m=>!W[m]))throw Error("coverage/mutation incomplete "+JSON.stringify({unknown,recovered,W}));
 return{classification:"BOUNDED_TWO_TENANT_DEVICE_LOSS_MODEL_ONLY",states:S.size,edges,unknownStates:unknown,recoveredStates:recovered,mutantsKilled:Object.keys(W).length,witnesses:W};
}
console.log(JSON.stringify(check()));
