// Host abstract model: one already-admitted child, separate observer, settlement and physical cleanup.
function verify() {
 const initial={parent:0,child:0,observer:0,cleanup:false,published:false,retired:false};
 const ops=["parentOk","parentFail","childOk","childFail","observeCancel","observeOk","observeFail","cleanup","publish","retire"];
 const mutants=["observerSettles","publishEarly","retireEarly"];
 function step(s,op,m){
   const t={...s};
   if(op==="parentOk"&&!s.parent)t.parent=1;
   if(op==="parentFail"&&!s.parent)t.parent=2;
   if(op==="childOk"&&!s.child)t.child=1;
   if(op==="childFail"&&!s.child)t.child=2;
   if(op.startsWith("observe")&&!s.observer){t.observer=op==="observeOk"?1:2;if(m==="observerSettles"&&!s.child)t.child=t.observer;}
   if(op==="cleanup"&&s.child)t.cleanup=true;
   if(op==="publish"&&s.parent&&(s.child||m==="publishEarly"))t.published=true;
   if(op==="retire"&&s.published&&(s.cleanup||m==="retireEarly"))t.retired=true;
   return t;
 }
 function check(s,op,t){
   if(op.startsWith("observe")&&t.child!==s.child)return "observer changed owned completion";
   if(t.published&&(!t.parent||!t.child))return "published before downstream completion";
   if(t.retired&&(!t.cleanup||!t.published))return "retired before physical cleanup";
   return null;
 }
 function explore(m){
   const q=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]);let transitions=0,witness=false;
   for(let i=0;i<q.length;i++){const {s,trace}=q[i];if(s.parent===2&&s.child===1&&s.observer===2&&s.retired)witness=true;
     for(const op of ops){const t=step(s,op,m);transitions++;const err=check(s,op,t);if(err)return {err,trace:[...trace,op]};const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push({s:t,trace:[...trace,op]});}}
   }return {states:seen.size,transitions,witness};
 }
 const baseline=explore("none");if(baseline.err||!baseline.witness)throw Error("baseline failed");
 const detected={};for(const m of mutants){const r=explore(m);if(!r.err)throw Error("undetected "+m);detected[m]=r;}
 return {baseline,detected};
}
console.log(JSON.stringify(verify(),null,2));
