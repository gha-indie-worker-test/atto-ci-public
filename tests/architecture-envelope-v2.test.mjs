import {normalize_architecture_v2} from '../reference/architecture-ir/architecture-v2.mjs';
function test_v2(normalize) {
 const h="a".repeat(64),component=id=>({id,implementation:h,contract:h,state:h,placement:h});
 const edge=(kind,protocol=null)=>({from:"A",to:"B",kind,protocol});
 const base={version:2,architecture_id:"Shop",extraction:"complete",components:[component("B"),component("A")],edges:[edge("startup"),edge("rollout"),edge("data","orders.v1"),edge("data","orders.v2"),edge("build")]};
 let n=0;const check=(ok,msg)=>{if(!ok)throw Error(msg);n++};
 const encoded=x=>JSON.stringify(normalize(x));
 const expected=encoded(base);
 check(normalize(base).edges.length===5,"edge collapse");
 check(encoded(normalize(base))===expected,"idempotence");
 check(encoded({...base,architecture_id:"Other"})!==expected,"architecture identity");
 for(const e of base.edges)check(encoded({...base,edges:base.edges.filter(x=>x!==e)})!==expected,"edge identity");
 for(const extraction of ["incomplete","unknown"])check(encoded({...base,extraction})!==expected,"extraction identity");
 const permutations=xs=>xs.length===0?[[]]:xs.flatMap((x,i)=>permutations(xs.filter((_,j)=>j!==i)).map(t=>[x,...t]));
 for(const components of permutations(base.components))for(const edges of permutations(base.edges))check(encoded({...base,components,edges})===expected,"ordering");
 const partial={...base,extraction:"unknown",components:[{...component("A"),state:null},component("B")],edges:[edge("data")]};
 check(normalize(partial).components[0].state===null&&normalize(partial).edges[0].protocol===null,"unknown facts preserved");
 for(const bad of [{...partial,extraction:"complete"},{...base,edges:[edge("data")]},{...base,edges:[edge("build","p")]},{...base,edges:[edge("data","p\n")]},{...base,edges:[edge("data","p"),edge("data","p")]},{...base,components:[component("A"),component("A")]},{...base,edges:[{...edge("data","p"),to:"C"}]},{...base,components:[{...component("A"),implementation:"abc"}]},{...base,version:1},{...base,extraction:true},{...base,edges:Array(2)},{...base,extra:true}]){
  let rejected=false;try{normalize(bad)}catch{rejected=true}check(rejected,"invalid input accepted");
 }
 return n;
}
console.log('Architecture v2 checks passed:',test_v2(normalize_architecture_v2));
