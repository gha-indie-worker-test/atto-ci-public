import {closed_cut_certificate,check_closed_cut} from '../reference/architecture-verifier/verify.mjs';
function test_closed_cut(generate,check) {
 const ids=["A","B","C","D"],components=ids.map(id=>({id})),pairs=ids.flatMap(a=>ids.filter(b=>b!==a).map(b=>[a,b]));
 let count=0;
 const assert=(ok,msg)=>{if(!ok)throw Error(msg);count++};
 for(let mask=0;mask<2**pairs.length;mask++){
   const edges=pairs.filter((_,i)=>mask&(1<<i)).map(([from,to])=>({from,to,kind:"communication"}));
   const ir={version:1,complete:true,components,edges};
   // Independent oracle: enumerate every possible closed subset containing A but excluding D.
   const cuts=[];
   for(let i=0;i<16;i++){const subset=ids.filter((_,j)=>i&(1<<j));if(subset.includes("A")&&!subset.includes("D")&&edges.every(e=>!subset.includes(e.from)||subset.includes(e.to)))cuts.push(subset)}
   const cert=generate(ir,"A","D");
   assert((cert!==null)===(cuts.length>0),"certificate existence");
   if(cert)assert(check(ir,cert),"generated certificate rejected");
   // Independently enumerate all candidate cuts, including invalid ones.
   for(let i=0;i<16;i++){const cut=ids.filter((_,j)=>i&(1<<j));assert(check(ir,{source:"A",target:"D",cut})===cuts.some(c=>JSON.stringify(c)===JSON.stringify(cut)),"cut checker mismatch")}
 }
 const ir={version:1,complete:true,components,edges:[]};
 for(const cut of [[],["A","D"],["A","A"],["A","unknown"],new Array(1)])assert(!check(ir,{source:"A",target:"D",cut}),"invalid certificate accepted");
 return count;
}
console.log('Closed cut checks passed:',test_closed_cut(closed_cut_certificate,check_closed_cut));
