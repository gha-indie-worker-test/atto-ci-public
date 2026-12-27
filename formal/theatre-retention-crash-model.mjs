// Bounded serialized transaction/retention model; no SQLite implementation or power-loss proof.
function explore(w,lag,mode="correct"){
 const max=6,init={durable:{tail:0,cp:0,floor:0,rows:[]},work:null,op:null,stage:0};
 const q=[init],seen=new Set([JSON.stringify(init)]),paths=[[]];
 let transitions=0,crashes=0,commits=0,retries=0,denials=0,prunes=0;
 for(let i=0;i<q.length;i++){
  const s=q[i],d=s.durable,trace=paths[i],fail=reason=>({reason,trace});
  const expectedFloor=Math.min(d.cp,Math.max(0,d.tail-w));
  const expected=Array.from({length:d.tail-expectedFloor},(_,j)=>expectedFloor+j+1);
  if(d.cp<0||d.cp>d.tail||d.tail-d.cp>lag||d.floor!==expectedFloor||JSON.stringify(d.rows)!==JSON.stringify(expected)||d.rows.length>Math.max(w,lag))return fail("durable retention invariant");
  for(let seq=0;seq<=max+1;seq++){
   const expectedStatus=seq<=expectedFloor?"expired":seq<=d.tail?"retry":seq!==d.tail+1?"gap":d.tail-d.cp>=lag?"backpressure":seq>max?"exhausted":"new";
   const actual=seq<=d.floor?(mode==="expired-retry"?"new":"expired"):d.rows.includes(seq)?"retry":seq!==d.tail+1?"gap":d.tail-d.cp>=lag?"backpressure":seq>max?"exhausted":"new";
   if(expectedStatus!==actual)return fail("retry decision mismatch");
   if(actual==="retry")retries++;else if(actual!=="new")denials++;
  }
  const add=(event,t)=>{transitions++;const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push(t);paths.push([...trace,event]);}};
  if(!s.work){
   if(d.tail<max&&d.tail-d.cp<lag)add("begin operation",{...s,work:{...d,rows:[...d.rows]},op:"commit",stage:0});
   if(d.cp<d.tail)add("begin checkpoint",{...s,work:{...d,rows:[...d.rows]},op:"checkpoint",stage:0});
   continue;
  }
  const a=s.work;
  add("process crash",{durable:d,work:null,op:null,stage:0});crashes++;
  if(s.stage===0){
   add("first write",{...s,work:s.op==="commit"?{...a,rows:[...a.rows,a.tail+1]}:{...a,cp:a.tail},stage:1});
  }else if(s.stage===1){
   add("tail write",{...s,work:s.op==="commit"?{...a,tail:a.tail+1}:a,stage:2});
  }else if(s.stage===2){
   const floor=mode==="overprune"?Math.max(a.cp,Math.max(0,a.tail-w)):Math.min(a.cp,Math.max(0,a.tail-w));
   const rows=a.rows.filter(x=>x>floor);if(rows.length<a.rows.length)prunes++;
   add("delete rows",{...s,work:{...a,rows},durable:mode==="torn-delete"?{...d,rows}:d,stage:3});
  }else if(s.stage===3){
   add("record floor",{...s,work:{...a,floor:mode==="skip-floor"?a.floor:Math.min(a.cp,Math.max(0,a.tail-w))},stage:4});
  }else{
   add("atomic commit",{durable:a,work:null,op:null,stage:0});commits++;
  }
  if(mode==="partial-commit"&&s.stage===1)add("premature commit",{durable:a,work:null,op:null,stage:0});
 }
 return {states:q.length,transitions,crashes,commits,retries,denials,prunes};
}
function verify(){
 const runs=[];
 for(const [w,lag] of [[1,1],[1,3],[3,1],[2,3],[3,2]]){
  const result=explore(w,lag);if(result.reason||!result.crashes||!result.prunes||!result.retries)throw Error(JSON.stringify(result));
  runs.push({w,lag,...result});
 }
 const faults={};
 for(const mode of ["overprune","torn-delete","skip-floor","expired-retry","partial-commit"]){
  const v=explore(1,3,mode);if(!v.reason)throw Error("surviving "+mode);faults[mode]=v;
 }
 return {runs,faults};
}
console.log(JSON.stringify(verify()));
