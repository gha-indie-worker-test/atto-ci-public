// HOST_ONLY: finite interleavings of atomic abstract actions, not a native concurrency proof.
function verify(){
 const clone=x=>JSON.parse(JSON.stringify(x)), key=JSON.stringify;
 const assert=(v,m)=>{if(!v)throw Error(m)};
 const initial=()=>({owner:0,gen:1,version:0,active:[true,true],phase:"live",pins:[],mail:0,charge:[1,0],backing:1,retained:0,scrubs:0,tickets:[null,null,null]});
 const can=(s,a)=>s.phase==="live"&&s.owner===a&&s.active[a];
 function step(s,op,mut=""){
   const t=clone(s),a=op.a??0,b=1-a;
   switch(op.k){
    case "snapshot":t.tickets[op.id]=can(s,a)?{a,gen:s.gen,version:s.version}:null;break;
    case "commit":{const q=s.tickets[op.id];if(!q||q.a!==a||!s.active[b]||s.mail||s.pins.length||!can(s,a)||(mut!=="stale_snapshot"&&(q.version!==s.version||q.gen!==s.gen)))return s;
      t.owner=b;t.gen++;t.version++;t.mail=1;t.charge[a]--;t.charge[b]++;if(mut==="double_charge")t.charge[a]++;break;}
    case "consume":if(s.owner!==a||!s.active[a]||!s.mail)return s;t.mail=0;t.version++;break;
    case "pin":if(!can(s,a)||s.pins.includes(op.id)||s.mail)return s;t.pins.push(op.id);t.pins.sort();t.version++;break;
    case "unpin":if(s.owner!==a||!s.pins.includes(op.id))return s;t.pins=t.pins.filter(x=>x!==op.id);t.version++;break;
    case "stop":if(!s.active[a])return s;t.active[a]=false;t.version++;if(s.owner===a){t.phase="retiring";t.mail=0;}else if(mut==="sender_stop_frees")t.phase="retiring";break;
    case "scrub":if(s.owner!==a||s.phase!=="retiring"||(s.pins.length&&mut!=="early_scrub"))return s;t.phase="scrubbed";t.scrubs++;t.version++;break;
    case "retain":if(s.owner!==a||s.phase!=="scrubbed"||s.pins.length)return s;t.charge[a]--;t.owner=-1;t.phase="free";t.retained=1;if(mut==="early_refund")t.backing=0;t.version++;break;
    case "trim":if(s.phase!=="free"||!s.retained)return s;t.retained=0;t.backing=0;t.version++;break;
    default:throw Error(op.k)
   }
   return t;
 }
 function inv(s){
   assert(s.gen>=1&&s.version>=0,"identity");
   assert(s.charge.every((v,a)=>v===(s.owner===a?1:0)),"logical charge");
   assert(s.backing===(s.owner>=0?1:0)+s.retained,"physical charge");
   assert(s.phase!=="live"||s.active[s.owner],"live after stop");
   assert(s.phase!=="retiring"||!s.active[s.owner],"unrelated actor retired");
   assert(s.phase!=="scrubbed"||s.pins.length===0,"scrub with pin");
   assert(s.phase!=="free"||(s.owner===-1&&s.scrubs===1&&!s.pins.length),"early recycle");
   assert(!s.mail||(s.phase==="live"&&s.active[s.owner]),"orphan mail");
 }
 const op=(k,a=0,id=0)=>({k,a,id});
 const scenarios=[
  {name:"competing snapshots and receiver stop",lanes:[[op("snapshot",0,0),op("commit",0,0)],[op("snapshot",0,1),op("commit",0,1)],[op("stop",1),op("scrub",1),op("retain",1)]]},
  {name:"pin and stop versus transfer",lanes:[[op("snapshot",0,0),op("commit",0,0)],[op("pin",0,0),op("pin",0,1),op("unpin",0,0),op("unpin",0,1)],[op("stop",0),op("scrub",0),op("retain",0),op("trim")]]},
  {name:"roundtrip versus stale snapshot",lanes:[[op("snapshot",0,0),op("commit",0,0)],[op("snapshot",0,1),op("commit",0,1),op("consume",1)],[op("snapshot",1,2),op("commit",1,2),op("consume",0)]]},
  {name:"sender stop after transfer",lanes:[[op("snapshot",0,0),op("commit",0,0)],[op("stop",0)],[op("consume",1),op("stop",1),op("scrub",1),op("retain",1),op("trim")]]}
 ];
 const mutations=["stale_snapshot","double_charge","sender_stop_frees","early_scrub","early_refund"];
 const killed=Object.fromEntries(mutations.map(m=>[m,0]));
 let schedules=0,transitions=0,denied=0;const coverage={};
 for(const {name,lanes} of scenarios){
   let count=0;
   function walk(s,at){
    inv(s);
    if(at.every((i,l)=>i===lanes[l].length)){count++;schedules++;return}
    for(let l=0;l<lanes.length;l++){if(at[l]===lanes[l].length)continue;
      const o=lanes[l][at[l]],before=key(s),next=step(s,o);inv(next);assert(key(s)===before,"mutated input");
      if(o.k==="commit"&&next!==s){
       const q=s.tickets[o.id];assert(q.gen===s.gen&&q.version===s.version&&next.gen===s.gen+1&&next.backing===s.backing,"commit guard");
      }
      transitions++;if(next===s)denied++;else coverage[o.k]=(coverage[o.k]??0)+1;
      for(const m of mutations){const bad=step(s,o,m);if(key(bad)!==key(next))killed[m]++;}
      const p=at.slice();p[l]++;walk(next,p);
    }
   }walk(initial(),lanes.map(()=>0));coverage[name]=count;
 }
 // Explicit full round trip; independent tickets for each attempt.
 let s=initial();s=step(s,op("snapshot",0,0));s=step(s,op("snapshot",0,1));s=step(s,op("commit",0,1));s=step(s,op("consume",1));s=step(s,op("snapshot",1,2));s=step(s,op("commit",1,2));s=step(s,op("consume",0));assert(s.owner===0&&s.gen===3,"roundtrip");assert(step(s,op("commit",0,0))===s,"stale roundtrip ticket");assert(step(s,op("commit",0,0),"stale_snapshot")!==s,"stale control");killed.stale_snapshot++;
 // Stop sender after committed transfer, retain after receiver stop, trim separately.
 s=initial();for(const o of [op("snapshot",0,0),op("commit",0,0),op("stop",0),op("consume",1),op("stop",1),op("scrub",1),op("retain",1)]){s=step(s,o);inv(s)}assert(s.backing===1&&s.retained===1&&s.charge[1]===0,"retained pool accounting");s=step(s,op("trim"));inv(s);assert(s.backing===0,"trim refund");
 for(const m of mutations)assert(killed[m]>0,"surviving mutation "+m);
 return {schedules,transitions,denied,coverage,killed};
}
console.log(JSON.stringify(verify(),null,2));
