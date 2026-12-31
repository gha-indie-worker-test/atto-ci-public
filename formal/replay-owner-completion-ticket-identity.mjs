import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const source = readFileSync(new URL('./owner_completion_ticket_identity.smt2', import.meta.url), 'utf8');
const expected = [...Array(7).fill('unsat'), ...Array(3).fill('sat')];
function solve(input) {
    const result = spawnSync('z3', ['-in','-smt2'], {input, encoding:'utf8', timeout:30000, maxBuffer:65536});
    assert.ifError(result.error);
    assert.equal(result.status,0);
    assert.equal(result.signal,null);
    assert.equal(result.stderr,'');
    const rows=result.stdout.trimEnd().split('\n');
    assert.equal(rows.length,expected.length);
    assert(rows.every(x=>x==='sat'||x==='unsat'));
    return rows;
}
assert.deepEqual(solve(source),expected);
const mutants=[
 ['issuer','(= issuer ticket_issuer) (= slot ticket_slot)','(= slot ticket_slot)',0],
 ['slot','(= issuer ticket_issuer) (= slot ticket_slot)','(= issuer ticket_issuer)',1],
 ['generation','(= generation ticket_generation) (= phase 1)))','(= phase 1)))',2],
 ['phase','(= generation ticket_generation) (= phase 1)))','(= generation ticket_generation)))',3],
 ['denial_mutation','(ite allow (ite (= op 0) incoming 0) value)','(ite allow (ite (= op 0) incoming 0) incoming)',4],
];
for(const [name,old,replacement,index] of mutants){
    assert.notEqual(old,replacement);
    assert.equal(source.split(old).length,2);
    assert.equal(expected[index],'unsat');
    assert.equal(solve(source.replace(old,replacement))[index],'sat',name);
    console.log('OWNER_TICKET_MUTANT_DETECTED',name);
}
console.log('OWNER_TICKET_IDENTITY_PASS unsat=7 sat=3 mutants=5 ABSTRACT_ONLY');
