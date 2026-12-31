// Bounded journal/reference model. Abstract rolling anchor, not SHA-256 or a proof of SQLite.
function verifyJournalTruncation(){
 const init={head:0,base:0,snapshot:0,baseAnchor:0,journal:[],refs:[]};
 const modes=["liveReference","splitBase","splitDelete","resetHead","forgetBase","wrongAnchor","deleteSuffix"];
 const clone=s=>JSON.parse(JSON.stringify(s)),fold=(h,v)=>((h*131+v*17+1)%65521);
 function anchor(n){let a=0;for(let v=1;v<=n;v++)a=fold(a,v);return a}
 function edges(s,m="none"){
   const out=[],emit=(op,t,ok=true)=>out.push({op,t,ok});
   if(s.head<5)for(const kind of ["sequenced","legacy","timer"]){const t=clone(s);t.head++;t.journal.push(t.head);t.refs.push({v:t.head,kind});emit("append",t);}
   if(s.snapshot<s.head)emit("snapshot",{...clone(s),snapshot:s.head});
   for(let i=0;i<s.refs.length;i++)if(s.refs[i].kind==="sequenced"&&s.refs[i].v<=s.snapshot){const t=clone(s);t.refs.splice(i,1);emit("settled compact",t);}
   for(let n=s.base+1;n<=s.snapshot;n++){
     const unreferenced=s.refs.every(r=>r.v>n);
     if(unreferenced||m==="liveReference"){
       const t=clone(s);
       if(m!=="splitBase"){t.base=n;t.baseAnchor=m==="wrongAnchor"?anchor(n)^1:anchor(n);}
       if(m!=="splitDelete")t.journal=t.journal.filter(v=>v>n);
       if(m==="resetHead")t.head=n;
       if(m==="deleteSuffix")t.journal.pop();
       emit("truncate",t,unreferenced);
     }
   }
   const crash=clone(s);if(m==="forgetBase"){crash.base=0;crash.baseAnchor=0;}emit("crash",crash);
   return out;
 }
 function valid(s,e){
   const t=e.t;if(!e.ok||t.base<s.base||t.head<s.head||t.snapshot<s.snapshot||t.base>t.snapshot||t.snapshot>t.head||t.baseAnchor!==anchor(t.base))return false;
   if(t.journal.length!==t.head-t.base||t.journal.some((v,i)=>v!==t.base+i+1))return false;
   if(t.refs.some(r=>r.v<=t.base||r.v>t.head))return false;
   if(e.op==="truncate"&&(t.head!==s.head||JSON.stringify(t.refs)!==JSON.stringify(s.refs)))return false;
   let a=t.baseAnchor;for(const v of t.journal)if(v<=t.snapshot)a=fold(a,v);
   return a===anchor(t.snapshot);
 }
 const q=[init],seen=new Set([JSON.stringify(init)]),witnesses=Object.fromEntries(modes.map(m=>[m,0]));let transitions=0;
 for(let i=0;i<q.length;i++){const s=q[i];for(const e of edges(s)){if(!valid(s,e))throw Error(e.op);transitions++;const k=JSON.stringify(e.t);if(!seen.has(k)){seen.add(k);q.push(e.t);}}for(const m of modes)for(const e of edges(s,m))if(!valid(s,e))witnesses[m]++;}
 if(Object.values(witnesses).some(x=>x===0))throw Error(JSON.stringify(witnesses));return {states:q.length,transitions,witnesses};
}
console.log(JSON.stringify(verifyJournalTruncation(),null,2));
