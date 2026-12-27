// Abstract C++ memory-model litmus; not hardware execution or a complete standard model.
function analyze(){
 const events=["R.gen0","R.pin.store(1)","R.gen.validate(0)","W1.gen.store(1)","W2.gen.load(1)","W2.pin.load(0)"];
 const po=[["R.gen0","R.pin.store(1)"],["R.pin.store(1)","R.gen.validate(0)"],["R.gen.validate(0)","W1.gen.store(1)"],["W1.gen.store(1)","W2.gen.load(1)"],["W2.gen.load(1)","W2.pin.load(0)"]];
 function topo(edges){const out=[];function visit(prefix,left){if(!left.length){out.push(prefix);return;}for(const e of left){if(edges.filter(x=>x[1]===e).every(x=>prefix.includes(x[0])))visit([...prefix,e],left.filter(y=>y!==e));}}visit([],events);return out;}
 const weak=topo(po);
 // In SC, W2.pin.load reading initial requires it to precede the reader's pin store.
 // That read-from order contradicts the SC program/synchronization order above.
 const scRequiresInitialPin=topo([...po,["W2.pin.load(0)","R.pin.store(1)"]]);
 if(weak.length===0||scRequiresInitialPin.length!==0)throw Error("litmus expectations failed");
 return {weakOrderLinearizations:weak.length,weakWitness:weak[0],scLinearizationsWithInitialPinRead:scRequiresInitialPin.length,
   conclusion:"The acquire/release model has no cross-object happens-before edge publishing the reader pin to W2. SC adds a total order and forbids W2 from reading the initial pin after the pin store."};
}
console.log(JSON.stringify(analyze()));
