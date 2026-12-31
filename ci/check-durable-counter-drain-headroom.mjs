// Strict reference-only headroom gate. Unknown, incomplete or noisy solver output is not proof.
import {spawnSync} from 'node:child_process';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const labels=['admission-preserves-headroom','claim-preserves-headroom','cancel-preserves-headroom',
'settlement-preserves-headroom','recovery-preserves-headroom','terminal-slot-available',
'pending-drain-never-at-cap','last-admission-reachable','unreserved-admission-mutant','unbudgeted-recovery-mutant'];
const expected=labels.flatMap((l,i)=>{const verdict=i<7?'unsat':'sat';return [l+' '+verdict,verdict]});
function lines(r) {
  assert.equal(r.error,undefined,'subprocess error');
  assert.equal(r.signal,null,'subprocess signal');
  assert.equal(r.status,0,'subprocess exit');
  assert.equal(r.stderr,'','unexpected stderr');
  assert.equal(typeof r.stdout,'string');
  return r.stdout.replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n');
}
function checkSolver(r){assert.deepEqual(lines(r),expected,'exact proof transcript');}
const baseline={status:0,signal:null,error:undefined,stderr:'',stdout:expected.join('\n')+'\n'};
checkSolver(baseline);
const mutations=[
  {...baseline,stdout:baseline.stdout.replace('\nunsat\n','\nunknown\n')},
  {...baseline,stdout:baseline.stdout.replace('\nunsat\n','\nsat\n')},
  {...baseline,stdout:expected.slice(0,-2).join('\n')+'\n'},
  {...baseline,stdout:baseline.stdout+'unsat\n'},
  {...baseline,stdout:[...expected.slice(2,4),...expected.slice(0,2),...expected.slice(4)].join('\n')+'\n'},
  {...baseline,stderr:'solver warning\n'},
  {...baseline,status:1},
  {...baseline,signal:'SIGTERM'},
  {...baseline,error:new Error('timeout')},
];
for(const mutation of mutations)assert.throws(()=>checkSolver(mutation));
const opts={cwd:root,encoding:'utf8',timeout:60000,maxBuffer:1024*1024};
const model=lines(spawnSync(process.execPath,['formal/durable-counter-drain-headroom.mjs'],opts));
assert.equal(model.pop(),'COUNTER_DRAIN_MODEL_PASS');
assert.equal(model.length,3);
const [safe,admission,recovery]=model.map(JSON.parse);
assert.equal(safe.mode,'safe');assert.equal(safe.states,24);assert.equal(safe.edges,31);assert.equal(safe.violation,null);
assert.deepEqual(Object.keys(safe.witness).sort(),['admit','claim','close','deny','recover','settle']);
assert.ok(Object.values(safe.witness).every(v=>v===true));
assert.equal(admission.mode,'admission');assert.ok(admission.violation);
assert.equal(recovery.mode,'unbudgeted_recovery');assert.ok(recovery.violation);
const solver=spawnSync('z3',['formal/durable-counter-drain-headroom.smt2'],opts);
checkSolver(solver);
process.stdout.write(solver.stdout);
console.log('DURABLE_HEADROOM_GATE_PASS unsat=7 sat=3 states=24 edges=31 model_mutations=2 transcript_mutations='+mutations.length);
