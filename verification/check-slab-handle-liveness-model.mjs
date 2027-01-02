// Bounded abstract lifecycle model; not native execution or a compiler refinement proof.
function check() {
 const N=3, MAX=3, LIVE=0x80000000;
 const initial={slots:Array.from({length:N},()=>({g:1,live:false})),queue:[0,1,2],retired:false};
 const key=s=>JSON.stringify(s);
 let frontier=new Map([[key(initial),initial]]), seen=new Set(), transitions=0, probes=0, terminal=0;
 while(frontier.size){
  const next=new Map();
  for(const [k,s] of frontier){if(seen.has(k))continue;seen.add(k);
    if(s.retired)terminal++;
    const q=new Set(s.queue);if(q.size!==s.queue.length)throw Error("duplicate queue slot");
    for(let i=0;i<N;i++){
      const e=s.slots[i];
      if(q.has(i)!==(!e.live&&e.g!==0))throw Error("partition");
      const encoded=(e.g|(e.live?LIVE:0))>>>0;
      for(let g=0;g<=MAX+1;g++){
        const abstract=!s.retired&&e.live&&g===e.g;
        const packed=!s.retired&&((encoded&LIVE)!==0)&&g===(encoded&~LIVE);
        if(abstract!==packed)throw Error("refinement");
        probes++;
      }
    }
    const clone=()=>JSON.parse(JSON.stringify(s));
    const add=z=>{transitions++;let j=key(z);if(!seen.has(j))next.set(j,z)};
    if(!s.retired){
      if(s.queue.length){let z=clone(),i=z.queue.shift();z.slots[i].live=true;add(z)}
      for(let i=0;i<N;i++)if(s.slots[i].live){let z=clone(),e=z.slots[i];e.live=false;if(e.g===MAX)e.g=0;else{e.g++;z.queue.push(i)}add(z)}
      let z=clone();z.retired=true;add(z);
    }
  }
  frontier=next;
 }
 return {reachableStates:seen.size,transitionEdges:transitions,resolutionChecks:probes,retiredStates:terminal};
}
const result = check();
if (result.reachableStates !== 624 || result.transitionEdges !== 925 || result.resolutionChecks !== 9360) throw Error('unexpected model count');
console.log('SLAB_HANDLE_LIVENESS_MODEL_PASS', JSON.stringify(result));
