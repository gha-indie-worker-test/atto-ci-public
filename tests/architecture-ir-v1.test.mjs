import {normalize_ir} from '../reference/architecture-ir/ir.mjs';
function test_ir(normalize) {
 const a="a".repeat(64), b="b".repeat(64);
 const component=id=>({id,implementation:a,contract:a,state:a,placement:b});
 const base={version:1,complete:true,components:[component("A"),component("B")],edges:[{from:"B",to:"A",kind:"build"},{from:"A",to:"B",kind:"communication"}]};
 let count=0;const check=(x,m)=>{if(!x)throw Error(m);count++};
 const reject=(v)=>{let failed=false;try{normalize(v)}catch{failed=true}check(failed,"expected rejection")};
 const expected=JSON.stringify(normalize(base));
 for(const cs of [base.components,[...base.components].reverse()])for(const es of [base.edges,[...base.edges].reverse()])check(JSON.stringify(normalize({...base,components:cs,edges:es}))===expected,"permutation");
 check(JSON.stringify(normalize(normalize(base)))===expected,"idempotence");
 check(normalize({...base,complete:false}).complete===false,"incomplete preserved");
 check(base.edges[0].from==="B","no mutation");
 reject({...base,version:2});reject({...base,complete:"true"});reject({...base,extra:1});
 reject({...base,components:[component("A"),component("A")]});
 reject({...base,components:[component("bad name")]});
 reject({...base,components:[{...component("A"),state:""}]});
 reject({...base,edges:[{from:"A",to:"C",kind:"build"}]});
 reject({...base,edges:[{from:"A",to:"B",kind:"unknown"}]});
 reject({...base,edges:[base.edges[0],base.edges[0]]});
 reject({...base,components:[component("A\n")]});
 reject({...base,components:[{...component("A"),state:a+"\n"}]});
 reject({...base,components:new Array(2)});
 reject({...base,edges:new Array(2)});
 reject({...base,components:Object.assign([component("A"),component("B")],{extra:true})});
 reject({...base,edges:Object.assign([...base.edges],{extra:true})});
 return count;
}
console.log('IR checks passed:', test_ir(normalize_ir));
