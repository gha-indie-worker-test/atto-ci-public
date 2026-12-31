// Bounded origin-map refinement: scalar operations preserve, other operations forget.
const ops=['new0','new1','literal','store0','store1','barrier0','barrier1'];
let cases=0,witnesses=0,mutants=0,missed=0;
// Concrete oracle has two slots and arbitrary reassignment at a barrier.
// Abstract map intentionally forgets ALL origins except the newest direct new.
function check(seq){
  let concrete=[-1,-1], abstract=null, stale=null, next=0;
  for(const op of seq){
    if(op.startsWith('new')){
      const s=Number(op[3]);concrete[s]=next++;
      abstract=[s,concrete[s]];stale=abstract;
    }else if(op==='literal'){
      // Pure scalar event has no owner-slot effect.
    }else if(op.startsWith('barrier')){
      const s=Number(op[7]);concrete[s]=next++;
      abstract=null;
    }else{
      const s=Number(op[5]);
      if(abstract&&abstract[0]===s){
        witnesses++;
        if(abstract[1]!==concrete[s])throw Error('incorrect origin');
      }else if(concrete[s]>=0)missed++;
      if(stale&&stale[0]===s&&stale[1]!==concrete[s])mutants++;
      abstract=null;stale=null;
    }
  }
  cases++;
}
function visit(seq,depth){if(!depth){check(seq);return;}for(const op of ops)visit([...seq,op],depth-1);}
visit([],7);
if(cases!==823543||!witnesses||!mutants||!missed)throw Error('inventory');
console.log(JSON.stringify({cases,witnesses,staleOriginMutant:mutants,deliberatelyMissing:missed,mismatches:0}));
