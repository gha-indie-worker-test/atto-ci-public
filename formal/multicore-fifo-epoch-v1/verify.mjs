// Bounded reference model only. No production runtime or wall-clock guarantee.
// Assumes atomic work-conserving epochs, bounded quanta, and independently progressing I/O/CONTROL.
// Wakeups in canonical actor order; no OS-thread interleavings, FFI, affinity or migration model.
function checkScheduler(mode = "reference") {
  let states=0, transitions=0, maxAge=0, saturated=0, parallel=0;
  function require(ok, msg) { if (!ok) throw new Error(msg); }
  for (let n=2;n<=5;n++) for(let w=1;w<=3;w++) {
    const bound=Math.ceil(n/w)-1;
    const start={q:Array.from({length:n},(_,i)=>i),age:Array(n).fill(0)};
    const key=s=>JSON.stringify([s.q,s.age]);
    const seen=new Set([key(start)]), pending=[start];
    for(let i=0;i<pending.length;i++) {
      const s=pending[i]; states++;
      require(new Set(s.q).size===s.q.length,"duplicate runnable identity");
      const k=Math.min(w,s.q.length);
      let selected=s.q.slice(0,k);
      if(mode==="duplicate" && k>=2) selected[1]=selected[0];
      if(mode==="idle" && k>=2) selected.pop();
      require(selected.length===k,"idle worker with queued work");
      require(new Set(selected).size===selected.length,"duplicate worker claim");
      if(k>=2) parallel++;
      const tail=s.q.slice(k);
      const sleeping=Array.from({length:n},(_,a)=>a).filter(a=>!s.q.includes(a));
      const ioServed=!(mode==="coupled_io" && k===w);
      const controlServed=!(mode==="coupled_control" && k===w);
      if(k===w) saturated++;
      require(ioServed,"I/O progress blocked by CPU");
      require(controlServed,"CONTROL progress blocked by CPU");
      // After one bounded epoch, any selected actor may sleep or requeue.
      // Any actor asleep at epoch start may independently wake once.
      for(let yieldMask=0;yieldMask<(1<<k);yieldMask++) {
        const yielded=selected.filter((_,j)=>yieldMask&(1<<j));
        for(let wakeMask=0;wakeMask<(1<<sleeping.length);wakeMask++){
          const wake=sleeping.filter((_,j)=>wakeMask&(1<<j));
          const q=mode==="front" ? [...yielded,...tail,...wake] : [...tail,...yielded,...wake];
          const age=Array(n).fill(0);
          for(const a of tail) {
            age[a]=s.age[a]+1; maxAge=Math.max(maxAge,age[a]);
            require(age[a]<=bound,`FIFO wait bound violated: n=${n}, w=${w}, actor=${a}`);
          }
          require(new Set(q).size===q.length,"duplicate next runnable identity");
          transitions++;
          const next={q,age}, id=key(next);
          if(!seen.has(id)){seen.add(id);pending.push(next);}
        }
      }
    }
  }
  require(parallel>0&&saturated>0,"missing coverage");
  return {states,transitions,maxAge,saturated,parallel};
}
function run() {
 const result=checkScheduler();
 const expected={duplicate:"duplicate worker claim",idle:"idle worker",front:"FIFO wait bound",coupled_io:"I/O progress",coupled_control:"CONTROL progress"};
 const mutants={};
 for(const [mode,reason] of Object.entries(expected)){
   let caught=false;
   try {checkScheduler(mode);} catch(e){if(!String(e.message).includes(reason))throw e; caught=true;}
   if(!caught)throw Error("surviving mutant "+mode);
   mutants[mode]="REJECTED";
 }
 return {result,mutants};
}
console.log(JSON.stringify(run()));
