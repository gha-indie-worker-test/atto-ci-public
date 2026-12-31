import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const r = JSON.parse(await readFile(new URL('contracts/susp-may-v1.json',root),'utf8'));
const aliases = {short:'susp',long:'suspends',hourglass:'⧖',partial:'∂'};
const backends = ['rs-browser','java','llvm','net','wasm-independent','forge','cranelift','js','hdl','atto','realtime'];
test('may-suspend fixture inventory is exact and not a backend receipt', async () => {
  assert.equal(r.schema,'atto.susp-may.v1');
  assert.equal(r.status,'CANDIDATE_NOT_EXECUTED');
  assert.deepEqual(r.aliases,Object.values(aliases));
  assert.deepEqual(r.backend_status,Object.fromEntries(backends.map(x=>[x,'NOT_EXECUTED'])));
  assert.equal(r.cases.length,12);
  const seen = new Set();
  for (const [id,marker] of Object.entries(aliases)) {
    const shapes = {
      no_await: 'pub '+marker+' fnc main(): int { return 42; }\n',
      skipped_await: 'pub '+marker+' fnc main(): int { if false { return await 41; } return 42; }\n',
      unmarked_call: 'pub '+marker+' fnc ready(): int { return 42; }\npub fnc main(): int { return ready(); }\n'
    };
    for (const [scenario,source] of Object.entries(shapes)) {
      const key=id+'_'+scenario;
      const c=r.cases.find(c=>c.id===key);
      assert.ok(c,key);
      assert.ok(!seen.has(key)); seen.add(key);
      assert.equal(c.marker,marker); assert.equal(c.scenario,scenario);
      assert.equal(c.path,'fixtures/susp-may/v1/'+key+'.atto');
      assert.equal(await readFile(new URL(c.path,root),'utf8'),source);
      if (scenario==='unmarked_call') {
        assert.equal(c.kind,'fail'); assert.equal(c.expected_diagnostic_category,'effect');
        assert.equal(c.no_guest_artifact,true);
      } else {
        assert.equal(c.kind,'pass'); assert.equal(c.expected_result,42);
        assert.equal(c.expected_explicit_suspensions,0);
      }
    }
  }
  assert.equal(seen.size,r.cases.length);
});
