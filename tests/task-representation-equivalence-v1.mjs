// Bounded source-free differential reference; not compiled Atto or physical scheduler evidence.
// Run: node tests/task-representation-equivalence-v1.mjs
// See atto-lang/atto-spec#622 and conformance #1677.
function run() {
  const assert=(v,m)=>{if(!v)throw Error(m)};
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const cancelled=Symbol("cancelled");
  function stackful(depth,mask,cancelAt){
    let local=0,gates=0; const trace=[];
    function* frame(d){
      const saved=10*d+ ++local;
      yield ["enter",d,saved,local];
      try{
        yield ["await",d,Boolean(mask&(1<<(d-1)))];
        yield ["resume",d,saved,local];
        const child=d<depth?yield* frame(d+1):0;
        return saved+child;
      }finally{yield ["cleanup",d,saved,local]}
    }
    function* root(){try{const result=yield* frame(1);yield ["done",result,local]}catch(e){if(e!==cancelled)throw e;yield ["cancelled",local]}}
    const it=root();let next=it.next();
    while(!next.done){const e=next.value;trace.push(e);const gate=e[0]==="await"||e[0]==="resume";next=gate&&gates++===cancelAt?it.throw(cancelled):it.next()}
    return trace;
  }
  function stackless(depth,mask,cancelAt,mutant=""){
    let local=0,gates=0,top=0,result=0;const frames=[],trace=[];
    const emit=(e)=>{trace.push(e);return (e[0]==="await"||e[0]==="resume")&&gates++===cancelAt};
    const push=(d)=>{const saved=10*d+ ++local;frames.push({d,saved,pc:0});top=frames.length;emit(["enter",d,saved,local])};
    push(1);
    while(top){
      const f=frames[top-1];let stop=false;
      if(f.pc===0){f.pc=1;stop=emit(["await",f.d,Boolean(mask&(1<<(f.d-1)))]);if(mutant==="forget"&&!(mask&(1<<(f.d-1))))f.saved=0}
      else if(f.pc===1){f.pc=2;stop=emit(["resume",f.d,f.saved,local]);if(mutant==="duplicate")emit(["enter",f.d,f.saved,local])}
      else if(f.pc===2){f.pc=3;if(f.d<depth)push(f.d+1)}
      else{result+=f.saved;emit(["cleanup",f.d,f.saved,local]);frames.pop();top--}
      if(stop){while(top){const x=frames[--top];if(mutant!=="skip_cleanup"||top!==0)emit(["cleanup",x.d,x.saved,local])}emit(["cancelled",local]);return trace}
    }
    emit(["done",result,local]);return trace;
  }
  let scenarios=0,successes=0,cancellations=0;
  for(let d=1;d<=4;d++)for(let m=0;m<(1<<d);m++)for(let c=-1;c<2*d;c++){
    const a=stackful(d,m,c),b=stackless(d,m,c);
    assert(eq(a,b),`trace disagreement ${d}/${m}/${c}`);
    const clean=a.filter(e=>e[0]==="cleanup").map(e=>e[1]);
    const entered=a.filter(e=>e[0]==="enter").map(e=>e[1]);
    assert(eq(clean,entered.slice().reverse()),"cleanup order");
    const end=a[a.length-1];if(c===-1){assert(eq(end,["done",11*d*(d+1)/2,d]),"result");successes++}else{assert(end[0]==="cancelled","terminal cancellation");cancellations++}
    scenarios++;
  }
  for(const [mutant,c] of [["forget",-1],["duplicate",-1],["skip_cleanup",1]])assert(!eq(stackful(3,0,c),stackless(3,0,c,mutant)),`surviving mutant: ${mutant}`);
  return {scenarios,successes,cancellations,mutationControls:3};
}
console.log(JSON.stringify(run()));
