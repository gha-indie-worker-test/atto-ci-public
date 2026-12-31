import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
function oracle(kind,x){const n=BigInt(x),lo=-2147483648n,hi=2147483647n;let y;switch(kind){case "inc":y=n===hi?n:n+1n;break;case "dec":y=n===lo?n:n-1n;break;case "neg":y=n===lo?n:-n;break;case "neg-interior":y=n===lo||n===hi?n:-n;break;case "rhs-and":y=n<hi&&n+1n>0n?1n:0n;break;case "rhs-or":y=n===hi||n+1n>0n?1n:0n;break;default:throw Error("kind");}if(y<lo||y>hi)throw Error("overflow");return Number(y);}
function validate(f){
if(f.status!=="SOURCE_ONLY_UNATTESTED"||f.positive.length!==10||f.negative.length!==8||f.vectors.length!==9)throw Error("inventory");
const all=[...f.positive,...f.negative];if(new Set(all.map(x=>x.id)).size!==all.length||new Set(all.map(x=>x.source)).size!==all.length)throw Error("duplicate");
let count=0;for(const x of f.positive){if(x.expected.length!==f.vectors.length)throw Error("vector count");for(let i=0;i<f.vectors.length;i++){if(oracle(x.oracle,f.vectors[i])!==x.expected[i])throw Error("oracle mismatch "+x.id);count++;}}
for(const x of f.negative){if(x.profileExpectation!=="REJECT_BEFORE_EMISSION"||x.generalRuntimeExpectation!=="CHECKED_OVERFLOW_OR_STATIC_REJECTION")throw Error("negative classification");const w=BigInt(x.overflowWitness);const v=x.id==="min-negation"?-w:w+1n;if(v<=2147483647n&&v>=-2147483648n)throw Error("not overflow witness");}
return {positiveSources:f.positive.length,negativeSources:f.negative.length,valueComparisons:count,overflowWitnesses:f.negative.length};
}
const fixture = JSON.parse(readFileSync(new URL('../fixtures/checked-i32-guarded-guest-v1/manifest.json', import.meta.url), 'utf8'));
test('shared source-only guarded arithmetic oracle', () => { assert.deepEqual(validate(fixture), {"positiveSources":10,"negativeSources":8,"valueComparisons":90,"overflowWitnesses":8}); });
test('reject altered expected value, duplicate fixture and forged evidence', () => { for (const mutate of [f=>{f.positive[0].expected[0]++}, f=>{f.positive[1].id=f.positive[0].id}, f=>{f.status='PASSED'}]) { const clone=structuredClone(fixture);mutate(clone);assert.throws(()=>validate(clone)); }});
