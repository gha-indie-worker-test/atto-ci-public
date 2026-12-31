// HOST_ONLY finite reference model; not compiler, allocator instrumentation or guest evidence.
function checkFixedVector(){
  const ops=["push0","push1","pop","borrow","release","read0","read1"];
  let transitions=0, denied=0, traces=0;
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  function step(s,op){
    const t={...s,slots:s.slots.slice()};
    if(op.startsWith("push")){
      if(s.loan||s.len===s.slots.length)return [s,"denied"];
      t.slots[t.len++]=Number(op.slice(-1));return [t,"ok"];
    }
    if(op==="pop"){
      if(s.loan||!s.len)return [s,"denied"];
      const v=t.slots[--t.len];t.slots[t.len]=null;return [t,v];
    }
    if(op==="borrow"){if(s.loan)return [s,"denied"];t.loan=true;return [t,"ok"];}
    if(op==="release"){if(!s.loan)return [s,"denied"];t.loan=false;return [t,"ok"];}
    const i=Number(op.slice(-1));return [s,i<s.len?s.slots[i]:"denied"];
  }
  function oracle(a,loan,n,op){
    if(op==="borrow")return loan?[a,loan,"denied"]:[a,true,"ok"];
    if(op==="release")return loan?[a,false,"ok"]:[a,loan,"denied"];
    if(op.startsWith("read")){const i=Number(op.slice(-1));return [a,loan,a[i]===undefined?"denied":a[i]];}
    if(loan)return [a,loan,"denied"];
    if(op==="pop")return a.length?[a.slice(0,-1),loan,a[a.length-1]]:[a,loan,"denied"];
    return a.length<n?[[...a,Number(op.slice(-1))],loan,"ok"]:[a,loan,"denied"];
  }
  function walk(s,a,loan,n,depth){
    traces++;
    if(!depth)return;
    for(const op of ops){
      const before=JSON.stringify(s),[t,out]=step(s,op),[b,l,expected]=oracle(a,loan,n,op);
      transitions++;
      assert(out===expected,"result mismatch");
      assert(t.len===b.length&&t.loan===l&&t.slots.length===n,"state mismatch");
      assert(JSON.stringify(t.slots.slice(0,t.len))===JSON.stringify(b),"live prefix");
      assert(t.slots.slice(t.len).every(v=>v===null),"uninitialized suffix");
      assert(JSON.stringify(s)===before,"input mutation");
      if(out==="denied"){denied++;assert(JSON.stringify(t)===before,"denial changed state");}
      walk(t,b,l,n,depth-1);
    }
  }
  for(let n=0;n<=4;n++)walk({slots:Array(n).fill(null),len:0,loan:false},[],false,n,5);
  // Negative controls: corrupt live-prefix length, permit growth while loaned, and write beyond fixed capacity.
  let mutants=0;
  for(const [s,op,mutant] of [
    [{slots:[null],len:0,loan:false},"push1",{slots:[1],len:0,loan:false}],
    [{slots:[null],len:0,loan:true},"push1",{slots:[1],len:1,loan:true}],
    [{slots:[],len:0,loan:false},"push1",{slots:[1],len:1,loan:false}]
  ]){
    const a=s.slots.slice(0,s.len),[b,l]=oracle(a,s.loan,s.slots.length,op);
    if(mutant.len!==b.length||mutant.loan!==l||mutant.slots.length!==s.slots.length||JSON.stringify(mutant.slots.slice(0,mutant.len))!==JSON.stringify(b))mutants++;
  }
  assert(mutants===3,"mutant escaped");
  return {transitions,denied,traces,mutants};
}
console.log(JSON.stringify(checkFixedVector()));
