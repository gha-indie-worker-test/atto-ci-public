// Independent bounded host model of wake-ticket reservations; no native concurrency or SQLite proof.
function verifyWake(){
 const N=2,MAX=3,init={issued:0,reserved:0,q:[],entries:[null,null]};
 const modes=["unreservedNew","unreservedDirty","unreservedRetry","doubleDirty","forgetRelease"];
 const clone=s=>JSON.parse(JSON.stringify(s));
 function edges(s,mut="none"){
  const out=[], emit=(name,t)=>out.push([name,t]);
  const budget=s.issued+s.reserved<MAX;
  for(let key=0;key<3;key++){
   const t=clone(s);const i=t.entries.findIndex(e=>e&&e.key===key);
   if(i>=0){
    const e=t.entries[i];
    if(e.phase===2&&(!e.dirty||mut==="doubleDirty")){
     if(!budget&&mut!=="unreservedDirty")continue;
     e.dirty=true;t.reserved++;emit("dirty",t);
    }
   }else{
    const slot=t.entries.indexOf(null);
    if(slot!==-1&&(budget||mut==="unreservedNew")){
     t.entries[slot]={key,phase:1,dirty:false,serial:0};t.q.push(slot);t.reserved++;emit("offer",t);
    }
   }
  }
  if(s.q.length&&s.issued<MAX){
   const t=clone(s),i=t.q.shift();if(mut!=="forgetRelease")t.reserved--;
   t.entries[i].phase=2;t.entries[i].serial=++t.issued;emit("take",t);
  }
  for(let i=0;i<N;i++){
   if(s.entries[i]?.phase!==2)continue;
   for(const retry of [false,true]){
    const t=clone(s),e=t.entries[i];
    if(e.dirty||retry){
     if(!e.dirty){
      if(!budget&&mut!=="unreservedRetry"){t.entries[i]=null;emit("exhaustedRetry",t);continue;}
      t.reserved++;
     }
     e.phase=1;e.dirty=false;t.q.push(i);emit("requeue",t);
    }else{t.entries[i]=null;emit("finish",t);}
   }
  }
  return out;
 }
 function valid(s){
  const actual=s.entries.filter(e=>e&&(e.phase===1||e.dirty)).length;
  return actual===s.reserved&&s.issued+s.reserved<=MAX&&s.q.length===s.entries.filter(e=>e?.phase===1).length&&
   new Set(s.q).size===s.q.length&&s.q.every(i=>s.entries[i]?.phase===1)&&
   (s.q.length===0||s.issued<MAX)&&new Set(s.entries.filter(Boolean).map(e=>e.key)).size===s.entries.filter(Boolean).length;
 }
 const states=[init],seen=new Set([JSON.stringify(init)]),witnesses=Object.fromEntries(modes.map(m=>[m,0]));let transitions=0;
 for(let i=0;i<states.length;i++){
  const s=states[i];if(!valid(s))throw Error("state");
  for(const [op,t] of edges(s)){if(!valid(t))throw Error(op);transitions++;const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);states.push(t)}}
  for(const m of modes)for(const [,t] of edges(s,m))if(!valid(t))witnesses[m]++;
 }
 for(const m of modes)if(!witnesses[m])throw Error("unobserved "+m);
 return {states:states.length,transitions,witnesses};
}
console.log(JSON.stringify(verifyWake(),null,2));
