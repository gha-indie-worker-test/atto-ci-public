// Finite sequential reference for lossy, noncritical telemetry only.
// Not a production queue, concurrent memory-model proof, or real-time guarantee.
function check() {
 const alphabet=["p0","p1","take","close"];
 let histories=0,steps=0,mutants={overwriteOldest:0,acceptClosed:0,dropOnClose:0,duplicateRead:0};
 function transition(s,op,mode) {
   let {pending,closed,next}=s, output="empty";
   if(op[0]==="p"){
     if(closed && mode!=="acceptClosed")output="closed";
     else {const old=pending; const fresh={seq:next++,value:Number(op[1])}; pending=mode==="overwriteOldest"&&old?old:fresh;output=old?"replaced":"accepted";}
   } else if(op==="close"){closed=true;if(mode==="dropOnClose")pending=null;output="closed";}
   else if(pending){output=`${pending.seq}:${pending.value}`;if(mode!=="duplicateRead")pending=null;}
   else output=closed?"closed":"empty";
   return {state:{pending,closed,next},output};
 }
 function oracle(trace) {
   let stop=trace.indexOf("close"); if(stop<0)stop=trace.length;
   const pubs=trace.map((op,i)=>({op,i})).filter(e=>e.i<stop&&e.op[0]==="p");
   return trace.map((op,i)=>{
     if(op==="close")return "closed";
     const previousTake=trace.slice(0,i).lastIndexOf("take");
     const available=pubs.filter(e=>e.i<i&&e.i>previousTake);
     const last=available[available.length-1];
     if(op==="take")return last?`${pubs.indexOf(last)}:${last.op[1]}`:i>stop?"closed":"empty";
     return i>stop?"closed":last?"replaced":"accepted";
   });
 }
 function run(trace,mode){let s={pending:null,closed:false,next:0};return trace.map(op=>{let t=transition(s,op,mode);s=t.state;return t.output;});}
 function visit(trace,depth){
   const expected=JSON.stringify(oracle(trace));
   if(JSON.stringify(run(trace,"baseline"))!==expected)throw Error("baseline mismatch "+trace);
   histories++;steps+=trace.length;
   for(const m of Object.keys(mutants))if(JSON.stringify(run(trace,m))!==expected)mutants[m]++;
   if(depth>0)for(const op of alphabet)visit([...trace,op],depth-1);
 }
 visit([],7);
 if(histories!==21845||Object.values(mutants).some(n=>n===0))throw Error("coverage failure");
 return {histories,steps,mutants};
}
console.log(JSON.stringify(check()));
