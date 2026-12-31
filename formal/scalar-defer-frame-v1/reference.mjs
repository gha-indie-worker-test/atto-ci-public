// Independent bounded oracle for ordinary returning cleanup callbacks.
// Enumerate every ternary status sequence (0, 17, -19) for 1..8 captures.
// No guest/runtime/compiler execution is claimed here.
function check(ok,reason){if(!ok)throw Error(reason)}
function execute(statuses,mutant='none'){
  const cells=statuses.map((_,i)=>i+1), seen=[];
  let top=cells.length, result=0, out=99;
  while(top>0){
    const index=mutant==='fifo'?cells.length-top:top-1;
    const value=cells[index];
    seen.push(value);
    const rc=statuses[value-1];
    if(rc!==0&&(result===0||mutant==='overwrite'))result=rc;
    if(mutant!=='retain')cells[index]=0;
    top--;
    if(mutant==='early'&&rc!==0)break;
  }
  if(result===0||mutant==='publish')out=42;
  return {seen,result,out,retired:cells.every(v=>v===0)};
}
const mutants=['fifo','overwrite','retain','early','publish'];
const killed=Object.fromEntries(mutants.map(m=>[m,0]));
let cases=0;
for(let n=1;n<=8;n++){
  for(let code=0;code<3**n;code++){
    let k=code;
    const statuses=Array.from({length:n},()=>{let r=k%3;k=Math.floor(k/3);return [0,17,-19][r]});
    const expectedStatus=[...statuses].reverse().find(x=>x!==0)??0;
    const expected={seen:Array.from({length:n},(_,i)=>n-i),result:expectedStatus,out:expectedStatus===0?42:99,retired:true};
    const matches=x=>JSON.stringify(x)===JSON.stringify(expected);
    check(matches(execute(statuses)),'refinement n='+n+' code='+code);
    for(const m of mutants)if(!matches(execute(statuses,m)))killed[m]++;
    cases++;
  }
}
check(cases===9840,'case count');
for(const m of mutants)check(killed[m]>0,'surviving mutant '+m);
console.log('SCALAR_DEFER_FRAME_REFERENCE_PASS '+JSON.stringify({cases,killed}));
