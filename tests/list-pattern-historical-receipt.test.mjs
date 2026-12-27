import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const load=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'));
const receipt=load('contracts/receipts/list-pattern-rust-wasm-8487074.json');
const registry=load('contracts/typed-pattern-fragments-v1.json');
const hash=(algorithm,bytes)=>createHash(algorithm).update(bytes).digest('hex');

test('historical receipt binds exactly nine positive canonical List fixtures',()=>{
  assert.equal(receipt.schema,'atto.sequence-patterns.historical-source-ci.v1');
  assert.equal(receipt.compiler.repo,'atto-lang/atto-source.rs');
  assert.equal(receipt.compiler.head,'848707437163afbd8e7345cc7ada699c98474c2c');
  assert.equal(receipt.compiler.tree,'cba32b6900464ae8d928c1f5b8282ad7928782a9');
  assert.equal(receipt.workflow.run_id,46559344736);
  assert.equal(receipt.workflow.job_id,142342474587);
  assert.equal(receipt.workflow.mode,'source');
  assert.equal(receipt.workflow.conclusion,'success');
  assert.equal(receipt.observations.length,9);
  const expectedNames=[
    'list-pattern-guard-once-0.atto','list-pattern-infix-30.atto',
    'list-pattern-anchored-no-match-7.atto','list-pattern-full-width-1.atto',
    'list-pattern-leftmost-3.atto','list-pattern-max-length-32.atto',
    'list-pattern-standalone-rest-11.atto','list-pattern-empty-list-9.atto',
    'list-pattern-empty-rest-13.atto',
  ];
  assert.deepEqual(receipt.observations.map(row=>row.fixture.split('/').at(-1)).sort(),expectedNames.sort());
  for(const row of receipt.observations){
    const target=registry.portable_guest_fixtures.find(f=>f.path===row.fixture);
    assert.ok(target,row.fixture);
    assert.equal(target.kind,'positive');
    assert.equal(row.source_blob_sha,target.blob_sha);
    assert.equal(row.expected_return,String(target.expected_exit_code));
    assert.equal(row.observed_return,row.expected_return);
    assert.equal(row.panic_code,0);
    assert.equal(row.imports,0);
    assert.match(row.guest_sha256,/^[a-f0-9]{64}$/);
    const bytes=readFileSync(new URL('../'+row.fixture,import.meta.url));
    assert.equal(hash('sha256',bytes),row.source_sha256);
    assert.equal(hash('sha1',Buffer.concat([Buffer.from('blob '+bytes.length+'\0'),bytes])),row.source_blob_sha);
  }
});
