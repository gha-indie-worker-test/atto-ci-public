// Four-event SC order argument; not a C++ weak-memory model checker.
// R: old-slot pin RMW; L: reader validates old generation.
// P: publish new generation; C: subsequent writer checks old slot for reuse.
// With a still-held pin, the unsafe outcome requires L<P and C<R.
const events=["R","L","P","C"];
function perm(xs){return xs.length===0?[[]]:xs.flatMap((x,i)=>perm(xs.filter((_,j)=>i!==j)).map(t=>[x,...t]));}
const orders=perm(events);
const before=(o,a,b)=>o.indexOf(a)<o.indexOf(b);
const program=orders.filter(o=>before(o,"R","L")&&before(o,"P","C"));
const bad=program.filter(o=>before(o,"L","P")&&before(o,"C","R"));
if(orders.length!==24||program.length!==6||bad.length!==0)throw Error("SC order proof failed");
console.log("SC: 24 total orders; 6 preserve program order; 0 allow both stale observations");
// Negative control: remove reader pin-before-validation order, then unsafe SC is possible.
const weakened=orders.filter(o=>before(o,"P","C")&&before(o,"L","P")&&before(o,"C","R"));
if(weakened.length===0)throw Error("negative control failed");
console.log("negative control:",weakened[0].join(" -> "));
// Acquire/release alone does not imply a total SC order: both loads may read
// initial values with no cross-thread synchronizes-with edge. This is an
// analytical store-buffering warning, not an executed hardware counterexample.
