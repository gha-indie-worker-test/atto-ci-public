// Finite abstract trace model, not a compiled guest or backend proof.
import test from 'node:test';
function verifyConstructorArgumentAtomicity(){
  const range=n=>Array.from({length:n},(_,i)=>i);
  function* permutations(xs){if(!xs.length){yield [];return;}for(let i=0;i<xs.length;i++)for(const rest of permutations(xs.filter((_,j)=>j!==i)))yield [xs[i],...rest];}
  function lower(labels,stop,mode="correct"){
    const trace=[],temps=new Map(),fields=[];
    const evaluate=slot=>{trace.push(["evaluate",slot]);if(slot===stop){trace.push(["trap",slot]);return false;}temps.set(slot,slot*19+7);return true;};
    const order=mode==="formal-order"?[...labels].sort((a,b)=>a-b):labels;
    for(const slot of order){
      if(!evaluate(slot))return {trace,fields,published:false};
      if(mode==="early-write"){fields.push([slot,temps.get(slot)]);trace.push(["initialize",slot]);}
      if(mode==="double-eval"&&!evaluate(slot))return {trace,fields,published:false};
    }
    if(mode!=="early-write")for(const slot of range(labels.length)){
      const value=mode==="wrong-slot"?temps.get(labels[slot]):temps.get(slot);
      fields.push([slot,value]);trace.push(["initialize",slot]);
    }
    trace.push(["publish"]);return {trace,fields,published:true};
  }
  function oracle(labels,stop){
    const trap=labels.indexOf(stop);
    const prefix=trap<0?labels:labels.slice(0,trap+1);
    const trace=prefix.map(slot=>["evaluate",slot]);
    if(trap>=0){trace.push(["trap",stop]);return {trace,fields:[],published:false};}
    const fields=range(labels.length).map(slot=>[slot,slot*19+7]);
    return {trace:[...trace,...range(labels.length).map(slot=>["initialize",slot]),["publish"]],fields,published:true};
  }
  let checked=0,success=0,failed=0;const defects={"formal-order":null,"early-write":null,"double-eval":null,"wrong-slot":null};
  for(let n=0;n<=7;n++)for(const labels of permutations(range(n)))for(const stop of [-1,...range(n)]){
    const expected=JSON.stringify(oracle(labels,stop));if(JSON.stringify(lower(labels,stop))!==expected)throw Error("trace mismatch");
    checked++;if(stop<0)success++;else failed++;
    for(const m of Object.keys(defects))if(!defects[m]&&JSON.stringify(lower(labels,stop,m))!==expected)defects[m]={labels,stop};
  }
  if(Object.values(defects).some(x=>!x))throw Error("undetected defect");return {checked,success,failed,defects};
}
test('argument snapshots preserve source order and failure atomicity',()=>console.log(JSON.stringify(verifyConstructorArgumentAtomicity())));
