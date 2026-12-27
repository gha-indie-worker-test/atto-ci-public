// Execute independent reference Wasm at each optimization level.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const min = -(1n << 63n), max = -min - 1n;
const values = [min,min+1n,-4294967296n,-3037000500n,-3037000499n,-2n,-1n,0n,1n,2n,3037000499n,3037000500n,4294967296n,max-1n,max];
assert.equal(process.argv.length,4,'supply O0 and O2 Wasm paths');
for (const path of process.argv.slice(2)) {
    const bytes = readFileSync(path);
    assert.ok(WebAssembly.validate(bytes));
    const module = new WebAssembly.Module(bytes);
    assert.deepEqual(WebAssembly.Module.imports(module),[]);
    let guest = new WebAssembly.Instance(module,{}).exports;
    let total=0, overflows=0;
    const check = (a,b) => {
        const p = a*b;
        if (p < min || p > max) {
            assert.throws(() => guest.checked_mul(a,b),WebAssembly.RuntimeError);
            assert.equal(guest.read_failure(),1);
            // A Wasm trap does not unwind Clang's linear-memory C stack.
            // Retire the instance rather than assuming it is reusable.
            guest = new WebAssembly.Instance(module,{}).exports;
            overflows++;
        } else {
            assert.equal(guest.checked_mul(a,b),p);
            assert.equal(guest.read_failure(),0);
        }
        total++;
    };
    for (const a of values) for (const b of values) check(a,b);
    let state=0x4d595df4d0f33173n;
    const next=()=>{state=BigInt.asUintN(64,state*6364136223846793005n+1442695040888963407n);return BigInt.asIntN(64,state);};
    for(let i=0;i<20000;i++) {
        const a=next(), b=next();
        check(a,b);check(a,BigInt.asIntN(16,b));check(BigInt.asIntN(32,a),BigInt.asIntN(32,b));
    }
    assert.equal(total,60225);
    assert.equal(overflows,40100);
    console.log(JSON.stringify({path,total,overflows,values:total-overflows}));
}
