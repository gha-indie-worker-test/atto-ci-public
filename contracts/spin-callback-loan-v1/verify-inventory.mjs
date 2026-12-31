import assert from 'node:assert/strict';
import {readFileSync,lstatSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
const manifest=JSON.parse(readFileSync(join(root,'manifest.json'),'utf8'));
assert.equal(manifest.schema,'atto.spin-callback-loan.v1');
assert.equal(manifest.status,'NOT_EXECUTED');
assert.deepEqual(manifest.receipts,[]);
assert.deepEqual(manifest.backends.map(b=>b.id),['java','rs','llvm','cranelift','net','wasm','js','forge','wasmtime']);
assert(manifest.backends.every(b=>b.status==='NOT_EXECUTED'));
assert.equal(manifest.cases.length,5);
const expectedFiles=manifest.cases.map(c=>c.id+'.atto').sort();
assert.deepEqual(readdirSync(join(root,'fixtures')).sort(),expectedFiles);
function blob(bytes){return createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex');}
for(const c of manifest.cases){
  assert.match(c.id,/^[a-z-]+$/);
  assert.equal(c.path,'fixtures/'+c.id+'.atto');
  assert.match(c.blob,/^[a-f0-9]{40}$/);
  const file=join(root,c.path);
  assert(lstatSync(file).isFile()&&!lstatSync(file).isSymbolicLink());
  const bytes=readFileSync(file);
  assert.equal(blob(bytes),c.blob);
  assert.notEqual(blob(Buffer.concat([bytes,Buffer.from(' ')])),c.blob);
}
console.log('SPIN_CALLBACK_CORPUS_IDENTITY_ONLY_PASS cases=5 mutations=5 backends=9 guest_execution=NOT_EXECUTED');
