// Bounded candidate refinement, not a production runtime or concurrent proof.
// Two actor slots, one loan each; two nonwrapping incarnations/receipt IDs.
// Receipt provenance is assumed; no claim that numeric tuples are unforgeable.
// Compare explicit receipt sets to independent per-slot scalar representation.
function verifyArenaIncarnation(){
 const ids=[0,1], max=2;
 const ops=[];
 for(const a of ids){
   for(const kind of ["open","retire","loan","reclaim"])ops.push({kind,a});
   for(const b of ids)for(let e=1;e<=max;e++)for(let n=1;n<=max;n++)ops.push({kind:"release",a,b,e,n});
 }
 const blank=()=>({epoch:0,phase:"vacant",issued:0});
 const start={arenas:ids.map(blank),receipts:[]};
 const low={epoch:[0,0],phase:[0,0],issued:[0,0],live:[0,0]};
 const serial=JSON.stringify;
 const key=(a,e,n)=>[a,e,n].join(":");
 const eq=(x,y)=>serial(x)===serial(y);
 const observe=s=>({arenas:ids.map(a=>({epoch:s.epoch[a],phase:["vacant","open","retiring"][s.phase[a]],issued:s.issued[a]})),receipts:ids.filter(a=>s.live[a]!==0).map(a=>key(a,s.epoch[a],s.live[a]))});
 function spec(s,o){
   const t={arenas:s.arenas.map(x=>({...x})),receipts:s.receipts.slice()},r=t.arenas[o.a];
   const has=t.receipts.some(x=>x.startsWith(o.a+":"));
   const no=()=>[false,s];
   switch(o.kind){
     case "open":if(r.phase!=="vacant"||r.epoch===max)return no();r.epoch++;r.issued=0;r.phase="open";break;
     case "retire":if(r.phase!=="open")return no();r.phase="retiring";break;
     case "loan":if(r.phase!=="open"||has||r.issued===max)return no();r.issued++;t.receipts.push(key(o.a,r.epoch,r.issued));t.receipts.sort();break;
     case "release":{const k=key(o.b,o.e,o.n);if(o.a!==o.b||r.phase==="vacant"||!t.receipts.includes(k))return no();t.receipts=t.receipts.filter(x=>x!==k);break;}
     case "reclaim":if(r.phase!=="retiring"||has)return no();r.phase="vacant";break;
   }
   return [true,t];
 }
 function impl(s,o,m=""){
   const t={epoch:s.epoch.slice(),phase:s.phase.slice(),issued:s.issued.slice(),live:s.live.slice()},a=o.a;
   const no=()=>[false,s],yes=()=>[true,t];
   if(o.kind==="open"){
     if(t.phase[a]!==0||(t.epoch[a]===max&&m!=="wrap-incarnation"))return no();
     t.epoch[a]=t.epoch[a]===max?1:t.epoch[a]+1;t.issued[a]=0;t.phase[a]=1;
   }else if(o.kind==="retire"){
     if(t.phase[a]!==1)return no();t.phase[a]=2;
   }else if(o.kind==="loan"){
     if((t.phase[a]!==1&&!(m==="late-loan"&&t.phase[a]===2))||t.live[a]!==0||(t.issued[a]===max&&m!=="wrap-receipt"))return no();
     t.issued[a]=t.issued[a]===max?1:t.issued[a]+1;t.live[a]=t.issued[a];
   }else if(o.kind==="release"){
     if(t.phase[a]===0||t.live[a]===0||(o.b!==a&&m!=="wrong-owner")||(o.e!==t.epoch[a]&&m!=="stale-incarnation")||(o.n!==t.live[a]&&m!=="stale-receipt"))return no();
     t.live[a]=0;
   }else if(o.kind==="reclaim"){
     if(t.phase[a]!==2||(t.live[a]!==0&&m!=="early-free"))return no();t.phase[a]=0;
   }
   return yes();
 }
 function inv(t){
   return ids.every(a=>t.epoch[a]>=0&&t.epoch[a]<=max&&t.issued[a]>=0&&t.issued[a]<=max&&t.live[a]>=0&&t.live[a]<=t.issued[a]&&(t.phase[a]!==0||t.live[a]===0));
 }
 const mutations=["wrap-incarnation","wrap-receipt","late-loan","wrong-owner","stale-incarnation","stale-receipt","early-free"];
 const killed=Object.fromEntries(mutations.map(m=>[m,0]));
 const todo=[[start,low]],seen=new Set([serial(start)]);
 let edges=0,denials=0;
 for(let at=0;at<todo.length;at++){
   const [s,t]=todo[at];
   if(!inv(t)||!eq(s,observe(t)))throw Error("state refinement");
   for(const o of ops){
     const [ok,s2]=spec(s,o),[pass,t2]=impl(t,o);
     if(ok!==pass||!inv(t2)||!eq(s2,observe(t2)))throw Error(serial({s,o,s2,t2}));
     if(!ok){denials++;if(!eq(s,s2)||!eq(t,t2))throw Error("denial stutter");}
     for(const m of mutations){const [a,b]=impl(t,o,m);if(a!==ok||!inv(b)||!eq(s2,observe(b)))killed[m]++;}
     edges++;
     const k=serial(s2);if(!seen.has(k)){seen.add(k);todo.push([s2,t2]);}
   }
 }
 if(Object.values(killed).some(n=>n===0))throw Error("surviving fault");
 return {states:seen.size,actions:ops.length,edges,denials,killed};
}
console.log(JSON.stringify(verifyArenaIncarnation()));
