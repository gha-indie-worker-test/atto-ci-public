import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const fixture=JSON.parse(readFileSync(new URL("../stack-heap-budget-candidate-v1.json",import.meta.url),"utf8"));

// Candidate transition, with exact widened arithmetic. This is a reference,
// not an adapter for a real compiler or a proof of ownership authentication.
export function transition(caps,state,operation) {
    const c=caps.map(BigInt),s=state.map(BigInt);
    const [domain,kind,size,auth]=operation;
    assert.ok(domain==="stack"||domain==="heap");
    assert.ok(kind==="allocate"||kind==="release");
    assert.equal(typeof auth,"boolean");
    assert.ok(s[0]>=0n&&s[0]<=c[0]&&s[1]>=0n&&s[1]<=c[1]&&s[0]+s[1]<=c[2]);
    const d=domain==="stack"?0:1,n=BigInt(size);
    const next=s.slice();
    next[d]+=kind==="allocate"?n:-n;
    const ok=auth&&n>0n&&next[d]>=0n&&next[d]<=c[d]&&next[0]+next[1]<=c[2];
    return [ok,...(ok?next:s).map(String)];
}
for(const test of fixture.cases)
    assert.deepEqual(transition(test.caps,test.state,test.operation),test.expected,test.id);
let checked=0,admitted=0,denied=0;
for(let sc=0;sc<=4;sc++)for(let hc=0;hc<=4;hc++)for(let tc=0;tc<=8;tc++)
for(let s=0;s<=sc;s++)for(let h=0;h<=hc;h++) {
    if(s+h>tc)continue;
    for(const d of ["stack","heap"])for(const k of ["allocate","release"])
    for(let n=-1;n<=5;n++)for(const a of [false,true]) {
        const [ok,ns,nh]=transition([sc,hc,tc],[s,h],[d,k,n,a]);
        const selected=d==="stack"?s:h,cap=d==="stack"?sc:hc;
        const want=a&&n>0&&(k==="allocate"?selected+n<=cap&&s+h+n<=tc:n<=selected);
        assert.equal(ok,want);
        assert.ok(Number(ns)>=0&&Number(ns)<=sc&&Number(nh)>=0&&Number(nh)<=hc);
        assert.ok(Number(ns)+Number(nh)<=tc);
        if(!ok) assert.deepEqual([ns,nh],[String(s),String(h)]);
        if(d==="stack")assert.equal(nh,String(h));else assert.equal(ns,String(s));
        if(ok) {
            const delta=k==="allocate"?n:-n;
            assert.equal(Number(ns)+Number(nh),s+h+delta);
            admitted++;
        } else denied++;
        checked++;
    }
}
assert.equal(fixture.cases.length,12);
assert.equal(checked,79800);
assert.equal(admitted,6200);
assert.equal(denied,73600);
console.log("STACK_HEAP_BUDGET_REFERENCE_PASS fixtures=12 transitions=79800 admitted=6200 denied=73600");
console.log("EVIDENCE_SCOPE=ABSTRACT_REFERENCE_ONLY_BACKENDS_NOT_EXECUTED");
