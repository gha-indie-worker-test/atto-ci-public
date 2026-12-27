// Bounded publication/count/observer schedules, not a weak-memory model.
// Two producers, distinct slots, one observer, each producer invoked once.
const permutations=xs=>xs.length===0?[[]]:xs.flatMap((x,i)=>permutations(xs.filter((_,j)=>i!==j)).map(p=>[x,...p]));
function run(schedule,mode){
 let slots=[false,false],count=0,observed=false,violations=0;
 for(const event of schedule){
  if(event==="O"){observed=count===2;if(observed!==slots.every(Boolean))violations++;continue;}
  const i=Number(event[0]),phase=event[1];
  if(mode==="atomic"){if(phase==="A"&&!slots[i]){slots[i]=true;count++;}}
  else if(mode==="countFirst"){if(phase==="A")count++;else slots[i]=true;}
  else if(mode==="slotFirst"){if(phase==="A")slots[i]=true;else count++;}
  if(count!==slots.filter(Boolean).length&&mode==="atomic")throw Error("atomic invariant");
 }
 if(count!==2||!slots.every(Boolean))throw Error("final conservation");
 return {violations,observed};
}
const sched=permutations(["0A","0B","1A","1B","O"]).filter(p=>p.indexOf("0A")<p.indexOf("0B")&&p.indexOf("1A")<p.indexOf("1B"));
let counts={atomic:0,countFirst:0,slotFirst:0},complete=0;
for(const p of sched){for(const mode of Object.keys(counts)){const r=run(p,mode);counts[mode]+=r.violations;if(mode==="atomic"&&r.observed)complete++;}}
if(sched.length!==30||counts.atomic!==0||counts.countFirst===0||counts.slotFirst===0||complete===0||complete===sched.length)throw Error("incomplete");
console.log(JSON.stringify({schedules:sched.length,atomicCompleted:complete,violations:counts}));
