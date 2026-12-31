import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, lstatSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';

const read = path => readFileSync(new URL('../'+path, import.meta.url), 'utf8');
const contract = JSON.parse(read('contracts/core-alloc-std-v2.json'));
const fixture = i => read(contract.cases[i-1].source);
const expected = ['EXIT_1','EXIT_1','EXIT_1','COMPILE_IMMUTABLE','THROWS_BUFFER_BOUNDS',
  'EXIT_1','EXIT_1','COMPILE_SEALED_ALLOC','COMPILE_EFFECT','COMPILE_EFFECT','EXIT_1'];

test('v2 namespace, permission and effect targets are source requirements only', () => {
  assert.equal(contract.release_authorized,false);
  assert.equal(contract.source_policy,'CANONICAL_ATTO_BYTES_ONLY');
  assert.equal(contract.source_owner,'atto-lang/atto-common-source');
  assert.deepEqual(contract.cases.map(c=>c.expected),expected);
  for (const [i,c] of contract.cases.entries()) {
    const id = String(i+1).padStart(2,'0');
    assert.equal(c.id,'CAS-0'+id);
    assert.ok(c.source.startsWith('fixtures/core-alloc-std-v2/'+id+'-'+c.layer+'-') ||
      (i===7 && c.source.endsWith('/08-direct-ownedbytes-negative.atto')));
    const src=fixture(i+1);
    const imports=src.split('\n').filter(line=>line.startsWith('import '));
    const units=imports.map(line=>{
      const m=/^import namespace (\w+) from (core|alloc|std)\.\1;$/.exec(line);
      assert.ok(m,line);
      return 'stdlib/'+m[2]+'/'+m[1]+'.atto';
    });
    assert.deepEqual(units,i===7?[]:c.layer==='std'?['stdlib/alloc/byte_region.atto','stdlib/std/byte_ops.atto']:
      c.layer==='alloc'?['stdlib/alloc/byte_region.atto']:['stdlib/core/'+(i===10?'byte_bounds':'size_math')+'.atto']);
  }
  assert.match(fixture(3),/val bytes = .*allocate_zeroed.*\n  bytes\.write_byte/);
  assert.match(fixture(4),/const bytes = .*allocate_zeroed.*\n  bytes\.write_byte/);
  assert.match(fixture(5),/return bytes\.read_byte\(2\)/);
  assert.match(fixture(8),/OwnedBytes\.allocate_zeroed/);
  assert.match(fixture(9),/then 1 else bytes\.read_byte/);
  assert.match(fixture(10),/then 1 elif byte_ops\.bytes_equal/);
  for (const n of [3,6,7]) assert.doesNotMatch(fixture(n).split('return if ')[1],/read_byte|bytes_equal/);
});

const root=process.env.ATTO_COMMON_SOURCE;
test('exact common-source bytes and transitive library layers', {skip:!root}, () => {
  const git=(...args)=>execFileSync('git',['-C',root,...args]);
  assert.equal(git('rev-parse','HEAD').toString().trim(),contract.source_commit);
  const manifest=JSON.parse(git('show','HEAD:contracts/canonical-stdlib-v1.json')).sources;
  const layers=JSON.parse(git('show','HEAD:contracts/library-layers-v1.json')).sources;
  assert.deepEqual(contract.units.map(u=>u.path).sort(),['stdlib/alloc/byte_region.atto',
    'stdlib/core/byte_bounds.atto','stdlib/core/size_math.atto','stdlib/std/byte_ops.atto']);
  for(const {path,sha256,bytes,layer,imports,capabilities} of contract.units){
    assert.deepEqual(manifest.find(m=>m.path===path),{path,sha256,bytes});
    const m=layers.find(m=>m.path===path);
    assert.deepEqual([m.layer,m.imports,m.capabilities],[layer,imports,capabilities]);
    const file=resolve(root,path);
    assert.ok(lstatSync(file).isFile());
    const data=readFileSync(file);
    assert.deepEqual(data,git('show','HEAD:'+path));
    assert.equal(data.length,bytes);
    assert.equal(createHash('sha256').update(data).digest('hex'),sha256);
    const rank={core:0,alloc:1,std:2};
    for(const dep of imports)assert.ok(contract.units.some(u=>u.path===dep && rank[u.layer]<rank[layer]));
    if(layer==='core')assert.deepEqual(capabilities,['pure']);
    if(layer==='alloc')assert.deepEqual(capabilities,['allocator']);
  }
});
