// Host-only corpus integrity; historical profile expectations are not backend receipts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = new URL('../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('contracts/return-match-expression-v1.json',root),'utf8'));
const digest = b => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
const base = 'fixtures/return-match-expression-v1/';
const profiles = ['rs','java','llvm','forge','net','wasm','cranelift','js','atto','hdl'];
test('inventory and source identity',()=>{
  assert.equal(manifest.schema,'atto.return-match-expression.v1');
  assert.equal(manifest.source.repo,'atto-lang/atto-source.rs');
  assert.equal(manifest.source.head,'551c1d65bf78978260ca937b89c7840060219f1d');
  assert.equal(manifest.cases.length,17);
  const paths = ['fail','pass'].flatMap(dir=>readdirSync(fileURLToPath(new URL(base+dir+'/',root))).map(f=>base+dir+'/'+f)).sort();
  assert.deepEqual(manifest.cases.map(c=>c.path).sort(),paths);
  assert.equal(new Set(paths).size,17);
  assert.equal(manifest.cases.filter(c=>c.expect.kind==='guest').length,7);
  assert.equal(manifest.cases.filter(c=>c.expect.kind==='diagnostic').length,10);
});
for(const c of manifest.cases) test(c.path,()=>{
  assert.match(c.path,/^fixtures\/return-match-expression-v1\/(pass|fail)\/\d+-return-match-[a-z-]+\.atto$/);
  assert.equal(c.source_path,'tests/fixtures/'+c.path.slice(base.length));
  const b=readFileSync(new URL(c.path,root));
  assert.equal(digest(b),c.git_blob_sha1);
  const s=new TextDecoder('utf-8',{fatal:true}).decode(b);
  assert.match(s,/^\/\/ java: rejects$/m);
  if(c.path.includes('/pass/')){
    assert.equal(c.expect.kind,'guest');
    assert.equal(c.expect.result,Number(s.match(/^\/\/ expect-exit: (\d+)$/m)[1]));
    assert.equal(c.expect.stdout,[...s.matchAll(/^\/\/ expect-stdout: (.*)$/gm)].map(m=>m[1]+'\n').join(''));
  }else{
    assert.equal(c.expect.kind,'diagnostic');
    assert.equal(c.expect.code,s.match(/^\/\/ expect-error: (\w+)$/m)[1]);
    assert.equal(c.expect.no_guest,true);
  }
  assert.equal(c.scope,c.path.includes('/99-return-match-')?'historical_rust_profile_only':'candidate_shared_semantics');
});
test('no backend promotion from host-only checks',()=>{
  assert.equal(manifest.status,'CANDIDATE_NOT_CROSS_BACKEND_CERTIFIED');
  assert.deepEqual(Object.keys(manifest.backends),profiles);
  for(const profile of profiles)assert.equal(manifest.backends[profile],'NOT_EXECUTED');
  assert.equal(manifest.historical_java_comments,'Source provenance only; not current backend outcomes.');
});
